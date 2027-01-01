package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/subtle"
	"crypto/x509"
	"database/sql"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
	"golang.org/x/crypto/ssh"
)

// SSHUser is the authenticated identity handed to the session handler.
type SSHUser struct {
	Username string
	MaxIP    int
}

// sshSettings mirrors a A2vpn proxies row of type 'ssh':
// settings JSON = {"password": "...", "max_ip": 2}.
// The panel stores the password in PLAINTEXT (operator's choice, so it
// can be shown/copied); older accounts store a bcrypt hash ($2b$/$2a$).
// Presence of the proxies row means SSH is enabled for the user.
type sshSettings struct {
	Password string `json:"password"`
	MaxIP    int    `json:"max_ip"`
}

// isBcryptHash reports whether s looks like a bcrypt hash ($2b$/$2a$).
func isBcryptHash(s string) bool {
	return strings.HasPrefix(s, "$2b$") || strings.HasPrefix(s, "$2a$")
}

// verifySSHPassword checks the supplied password against the stored
// value. A legacy bcrypt hash is verified with bcrypt; a plaintext
// value is compared in constant time. Both paths are constant-time.
func verifySSHPassword(stored string, password []byte) bool {
	if isBcryptHash(stored) {
		return bcrypt.CompareHashAndPassword([]byte(stored), password) == nil
	}
	if len(stored) != len(password) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(stored), password) == 1
}

// ---------------------------------------------------------------------------
// Auth rate limiting (BLUEPRINT §3.4 — mandatory, sketch did not include it)
// ---------------------------------------------------------------------------

const (
	maxFailedAuthPerMinute = 5
	authBlockDuration      = 10 * time.Minute
	limiterSweepThreshold  = 1024 // sweep stale entries once the map grows past this
)

// AuthRateLimiter counts failed password attempts per source IP.
// After maxFailedAuthPerMinute failures inside a 1-minute window the IP
// is refused for authBlockDuration. Success clears the record.
type AuthRateLimiter struct {
	mu       sync.Mutex
	attempts map[string]*authAttempt
}

type authAttempt struct {
	failures     int
	windowStart  time.Time
	blockedUntil time.Time
}

func NewAuthRateLimiter() *AuthRateLimiter {
	return &AuthRateLimiter{attempts: make(map[string]*authAttempt)}
}

// Allow reports whether ip may attempt authentication right now.
func (l *AuthRateLimiter) Allow(ip string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	a, ok := l.attempts[ip]
	if !ok {
		return true
	}
	now := time.Now()
	if !a.blockedUntil.IsZero() {
		if now.Before(a.blockedUntil) {
			return false
		}
		// Block expired: start a fresh window.
		delete(l.attempts, ip)
		return true
	}
	if now.Sub(a.windowStart) >= time.Minute {
		delete(l.attempts, ip)
		return true
	}
	return true
}

// RecordFailure registers a failed attempt; returns true if this failure
// just triggered a block.
func (l *AuthRateLimiter) RecordFailure(ip string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if len(l.attempts) > limiterSweepThreshold {
		l.sweepLocked(now)
	}
	a, ok := l.attempts[ip]
	if !ok || now.Sub(a.windowStart) >= time.Minute {
		a = &authAttempt{failures: 0, windowStart: now}
		l.attempts[ip] = a
	}
	a.failures++
	if a.failures >= maxFailedAuthPerMinute {
		a.blockedUntil = now.Add(authBlockDuration)
		return true
	}
	return false
}

// sweepLocked drops entries whose window and block have both expired, so
// internet scanners cannot grow the map without bound. Caller holds l.mu.
func (l *AuthRateLimiter) sweepLocked(now time.Time) {
	for ip, a := range l.attempts {
		if now.Before(a.blockedUntil) {
			continue
		}
		if now.Sub(a.windowStart) >= time.Minute {
			delete(l.attempts, ip)
		}
	}
}

// RecordSuccess clears the failure record for ip.
func (l *AuthRateLimiter) RecordSuccess(ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.attempts, ip)
}

// Unblock removes any active rate-limit block or failure counter for ip.
// Returns true if an entry existed and was cleared.
func (l *AuthRateLimiter) Unblock(ip string) bool {
	if l == nil || ip == "" {
		return false
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if _, ok := l.attempts[ip]; !ok {
		return false
	}
	delete(l.attempts, ip)
	return true
}

// BlockedAuthIP is one currently blocked source IP in the admin status API.
type BlockedAuthIP struct {
	IP               string    `json:"ip"`
	BlockedUntil     time.Time `json:"blocked_until"`
	RemainingSeconds int64     `json:"remaining_seconds"`
}

// BlockedSnapshot returns IPs whose auth block has not expired yet.
func (l *AuthRateLimiter) BlockedSnapshot() []BlockedAuthIP {
	if l == nil {
		return []BlockedAuthIP{}
	}
	now := time.Now()
	l.mu.Lock()
	defer l.mu.Unlock()
	out := []BlockedAuthIP{}
	for ip, a := range l.attempts {
		if a.blockedUntil.After(now) {
			out = append(out, BlockedAuthIP{
				IP:               ip,
				BlockedUntil:     a.blockedUntil.UTC(),
				RemainingSeconds: int64(time.Until(a.blockedUntil).Seconds()),
			})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].IP < out[j].IP })
	return out
}

func remoteIP(addr net.Addr) string {
	if addr == nil {
		return ""
	}
	host, _, err := net.SplitHostPort(addr.String())
	if err != nil {
		return addr.String()
	}
	return host
}

// ---------------------------------------------------------------------------
// Host key
// ---------------------------------------------------------------------------

// loadOrGenerateHostKey loads the Ed25519 host key from path, or generates
// and persists one on first start. It is NEVER regenerated on later starts
// — clients that pinned the key would reject the connection otherwise.
func loadOrGenerateHostKey(path string) (ssh.Signer, error) {
	if data, err := os.ReadFile(path); err == nil {
		signer, err := ssh.ParsePrivateKey(data)
		if err != nil {
			return nil, fmt.Errorf("parse host key %s: %w", path, err)
		}
		return signer, nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("read host key %s: %w", path, err)
	}

	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, fmt.Errorf("generate host key: %w", err)
	}
	der, err := x509.MarshalPKCS8PrivateKey(priv)
	if err != nil {
		return nil, fmt.Errorf("marshal host key: %w", err)
	}
	pemBytes := pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der})
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, fmt.Errorf("create host key dir: %w", err)
	}
	if err := os.WriteFile(path, pemBytes, 0o600); err != nil {
		return nil, fmt.Errorf("write host key %s: %w", path, err)
	}
	log.Printf("generated new Ed25519 host key at %s", path)
	signer, err := ssh.ParsePrivateKey(pemBytes)
	if err != nil {
		return nil, fmt.Errorf("parse generated host key: %w", err)
	}
	return signer, nil
}

// ---------------------------------------------------------------------------
// Server config + authentication
// ---------------------------------------------------------------------------

func newServerConfig(db *sql.DB, trackers *TrackerRegistry, limiter *AuthRateLimiter, hostKeyPath string, bannerFiles ...string) (*ssh.ServerConfig, error) {
	signer, err := loadOrGenerateHostKey(hostKeyPath)
	if err != nil {
		return nil, err
	}
	bannerFile := env("SSH_BANNER_FILE", filepath.Join(filepath.Dir(hostKeyPath), "banner.txt"))
	if len(bannerFiles) > 0 && bannerFiles[0] != "" {
		bannerFile = bannerFiles[0]
	}
	cfg := &ssh.ServerConfig{
		MaxAuthTries: 3,
		// Pre-auth banner, re-read per connection (see banner.go).
		BannerCallback: func(ssh.ConnMetadata) string { return readBanner(bannerFile) },
		// PasswordCallback runs inside this process, so the username is
		// known directly from ssh.ConnMetadata — no PAM/localAddr
		// binding (the fatal flaw of blueprint v1).
		PasswordCallback: func(c ssh.ConnMetadata, password []byte) (*ssh.Permissions, error) {
			ip := remoteIP(c.RemoteAddr())
			if limiter != nil && !limiter.Allow(ip) {
				log.Printf("auth rate-limited: ip=%s user=%s", ip, c.User())
				return nil, errors.New("terlalu banyak percobaan gagal, coba lagi nanti")
			}
			user, err := authenticate(db, c.User(), password)
			if err != nil {
				if limiter != nil {
					if blocked := limiter.RecordFailure(ip); blocked {
						log.Printf("auth blocked after %d failures: ip=%s", maxFailedAuthPerMinute, ip)
					}
				}
				log.Printf("auth failed: user=%s ip=%s: %v", c.User(), ip, err)
				return nil, err
			}
			if limiter != nil {
				limiter.RecordSuccess(ip)
			}
			if trackers != nil {
				if rem, blocked := trackers.IsInCooldown(user.Username); blocked {
					log.Printf("ssh cooldown active: user=%s ip=%s remaining=%ds", user.Username, ip, rem)
					return nil, errors.New("akun sedang cooldown batas IP, coba lagi nanti")
				}
				if !trackers.CheckIPLimit(user.Username, ip, user.MaxIP) {
					return nil, errors.New("melebihi batas Max IP, akun masuk cooldown")
				}
			}
			return &ssh.Permissions{
				Extensions: map[string]string{
					"username": user.Username,
					"max_ip":   strconv.Itoa(user.MaxIP),
				},
			}, nil
		},
	}
	cfg.AddHostKey(signer)
	return cfg, nil
}

// parseExpire converts the users.expire column value to a time.
// A2vpn stores expire as an INTEGER Unix timestamp (seconds); SQLite
// returns it as int64 and MySQL as int64 as well. String/DateTime
// values are also accepted (naive values are treated as UTC).
func parseExpire(v any) (time.Time, bool, error) {
	if v == nil {
		return time.Time{}, false, nil
	}
	switch t := v.(type) {
	case time.Time:
		return t, true, nil
	case int64:
		if t == 0 {
			return time.Time{}, false, nil
		}
		return time.Unix(t, 0).UTC(), true, nil
	case float64:
		if t == 0 {
			return time.Time{}, false, nil
		}
		return time.Unix(int64(t), 0).UTC(), true, nil
	case []byte:
		return parseExpireString(string(t))
	case string:
		return parseExpireString(t)
	default:
		return time.Time{}, false, fmt.Errorf("format expire tidak dikenali: %T", v)
	}
}

func parseExpireString(s string) (time.Time, bool, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return time.Time{}, false, nil
	}
	layouts := []string{
		time.RFC3339Nano,
		"2006-01-02 15:04:05.999999999-07:00",
		"2006-01-02 15:04:05.999999999",
		"2006-01-02T15:04:05.999999999-07:00",
		"2006-01-02T15:04:05.999999999",
		"2006-01-02 15:04:05",
		"2006-01-02T15:04:05",
		"2006-01-02",
	}
	for _, layout := range layouts {
		if tm, err := time.Parse(layout, s); err == nil {
			return tm.UTC(), true, nil
		}
	}
	return time.Time{}, false, fmt.Errorf("format expire tidak dikenali: %q", s)
}

// authenticate is the ONLY place credentials are checked. Read-only query;
// it never writes to the panel DB.
func authenticate(db *sql.DB, username string, password []byte) (*SSHUser, error) {
	if strings.TrimSpace(username) == "" || len(password) == 0 {
		return nil, errors.New("username/password kosong")
	}
	var settingsRaw any
	var status string
	var dataLimit sql.NullInt64
	var usedTraffic int64
	var expireRaw any
	// A2vpn schema: SSH is a row in the proxies table (type='ssh')
	// whose settings JSON holds the bcrypt password hash + max_ip.
	// No SSH row for the user means SSH is not enabled for them.
	// NOTE: SQLAlchemy stores the ProxyTypes enum member NAME ('SSH'),
	// not its value ('ssh'), in the proxies.type column — match both
	// so hand-written rows with the lowercase value keep working.
	err := db.QueryRow(
		`SELECT p.settings, u.status, u.data_limit, u.used_traffic, u.expire
		 FROM users u JOIN proxies p ON p.user_id = u.id
		 WHERE u.username = ? AND p.type IN ('SSH', 'ssh')`, username,
	).Scan(&settingsRaw, &status, &dataLimit, &usedTraffic, &expireRaw)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, errors.New("user tidak ditemukan atau ssh tidak aktif")
		}
		return nil, fmt.Errorf("query user: %w", err)
	}

	var settingsJSON []byte
	switch v := settingsRaw.(type) {
	case []byte:
		settingsJSON = v
	case string:
		settingsJSON = []byte(v)
	case nil:
		settingsJSON = []byte("{}")
	default:
		return nil, errors.New("proxy settings tidak valid")
	}
	var ssh *sshSettings
	if err := json.Unmarshal(settingsJSON, &ssh); err != nil || ssh == nil {
		return nil, errors.New("ssh tidak aktif untuk user ini")
	}
	if ssh.Password == "" {
		return nil, errors.New("ssh tidak aktif untuk user ini")
	}
	// Only "active" may connect. on_hold, disabled, limited and expired
	// are all refused (BLUEPRINT §3.4).
	if status != "active" {
		return nil, fmt.Errorf("akun berstatus %s", status)
	}
	if expire, ok, err := parseExpire(expireRaw); err != nil {
		return nil, err
	} else if ok && time.Now().UTC().After(expire) {
		return nil, errors.New("akun sudah expired")
	}
	if dataLimit.Valid && dataLimit.Int64 > 0 && usedTraffic >= dataLimit.Int64 {
		return nil, errors.New("kuota habis")
	}
	// Stored value is either a legacy bcrypt hash ($2b$/$2a$) or a
	// plaintext password (panel stores SSH passwords in plaintext so
	// they can be shown/copied); verify accordingly.
	if !verifySSHPassword(ssh.Password, password) {
		return nil, errors.New("password salah")
	}
	maxIP := ssh.MaxIP
	if maxIP < 1 {
		maxIP = 1
	}
	return &SSHUser{Username: username, MaxIP: maxIP}, nil
}

// ---------------------------------------------------------------------------
// Connection / channel handling — tunneling only
// ---------------------------------------------------------------------------

func handleConn(conn *ssh.ServerConn, chans <-chan ssh.NewChannel, reqs <-chan *ssh.Request, trackers *TrackerRegistry) {
	username := conn.User()
	maxIP := 1
	if v := conn.Permissions.Extensions["max_ip"]; v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			maxIP = n
		}
	}
	sess := trackers.Register(username, conn, maxIP, conn.RemoteAddr().String())
	defer trackers.Unregister(username, sess)

	// Global requests (keepalives etc.) are ignored.
	go ssh.DiscardRequests(reqs)
	for ch := range chans {
		if debugAccounting {
			log.Printf("DEBUG channel: user=%s type=%s", username, ch.ChannelType())
		}
		switch ch.ChannelType() {
		case "direct-tcpip":
			go handleDirectTCPIP(username, ch, trackers)
		default:
			// session / exec / pty / tcpip-forward / direct-streamlocal
			// are REJECTED. SSH users may only tunnel; there is no
			// shell, no SFTP, no remote port-forward.
			_ = ch.Reject(ssh.UnknownChannelType, "channel tidak diizinkan: hanya direct-tcpip")
		}
	}
}

type directTCPIPPayload struct {
	DestAddr   string
	DestPort   uint32
	OriginAddr string
	OriginPort uint32
}

func handleDirectTCPIP(username string, ch ssh.NewChannel, trackers *TrackerRegistry) {
	var p directTCPIPPayload
	if err := ssh.Unmarshal(ch.ExtraData(), &p); err != nil {
		_ = ch.Reject(ssh.ConnectionFailed, "payload direct-tcpip tidak valid")
		return
	}
	channel, reqs, err := ch.Accept()
	if err != nil {
		return
	}
	go ssh.DiscardRequests(reqs)

	// Built-in BadVPN UDPGW (e.g. 127.0.0.1:7300 used by HTTP Custom /
	// tun2socks for UDP & DNS diagnostics). Handled in-process so no
	// external badvpn-udpgw daemon is needed and per-packet destination
	// checks + byte accounting still apply.
	if isUDPGWTarget(p.DestAddr, p.DestPort) {
		if debugAccounting {
			log.Printf("DEBUG udpgw: user=%s dest=%s:%d", username, p.DestAddr, p.DestPort)
		}
		serveUDPGW(channel, username, trackers)
		_ = channel.Close()
		return
	}

	target, err := guardedDialer(10*time.Second).Dial("tcp",
		net.JoinHostPort(p.DestAddr, strconv.Itoa(int(p.DestPort))))
	if err != nil {
		log.Printf("direct-tcpip denied/failed: user=%s dest=%s:%d: %v", username, p.DestAddr, p.DestPort, err)
		_ = channel.Close()
		return
	}
	tuneTCPConn(target)
	// Relay both directions; each direction counts bytes to the user.
	// Half-close discipline (NOT full close on first direction end):
	// when the client stops sending (stdin EOF), the target must see EOF
	// via CloseWrite so it can finish and send its reply back; closing
	// the target outright here would discard the in-flight reply (a
	// real bug found in e2e testing: the echo reply was lost and only
	// one direction was ever counted). Both sides are fully closed only
	// after both directions have ended (wg.Wait below).
	if debugAccounting {
		log.Printf("DEBUG direct-tcpip: user=%s dest=%s:%d", username, p.DestAddr, p.DestPort)
	}
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		n, err := relayCountedN(channel, target, username, trackers)
		if debugAccounting {
			log.Printf("DEBUG relay target->channel: user=%s bytes=%d err=%v", username, n, err)
		}
		// Target finished sending: no more data will come from it, so
		// signal EOF to the client; the other direction may still be
		// sending and must not be cut off.
		_ = channel.CloseWrite()
	}()
	go func() {
		defer wg.Done()
		n, err := relayCountedN(target, channel, username, trackers)
		if debugAccounting {
			log.Printf("DEBUG relay channel->target: user=%s bytes=%d err=%v", username, n, err)
		}
		// Client finished sending: half-close the target so it sees
		// EOF and can flush its reply back through the other relay.
		if cw, ok := target.(interface{ CloseWrite() error }); ok {
			_ = cw.CloseWrite()
		}
	}()
	wg.Wait()
	_ = target.Close()
	_ = channel.Close()
}
