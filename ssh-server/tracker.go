package main

import (
	"io"
	"log"
	"net"
	"os"
	"sort"
	"sync"
	"sync/atomic"
	"time"
)

// debugAccounting enables per-chunk accounting logs (SSH_DEBUG_ACCOUNTING=1).
// Intended only for troubleshooting; never enable in production (log spam).
var debugAccounting = os.Getenv("SSH_DEBUG_ACCOUNTING") == "1"

// sessionConn is the minimal interface a tracked SSH session must satisfy.
// *ssh.ServerConn implements it; tests use a fake.
type sessionConn interface {
	Close() error
}

// SessionInfo is the admin-visible metadata for one live SSH session.
type SessionInfo struct {
	ID          uint64    `json:"id"`
	Username    string    `json:"username"`
	RemoteAddr  string    `json:"remote_addr"`
	ConnectedAt time.Time `json:"connected_at"`
	MaxIP       int       `json:"max_ip"`
}

type trackedSession struct {
	conn sessionConn
	info SessionInfo
}

// UserTracker holds one user's live sessions and byte counter.
type UserTracker struct {
	UsedBytes atomic.Uint64
	mu        sync.Mutex
	sessions  []trackedSession
}

const sshIPCooldownDuration = 120 * time.Second

// CooldownUser represents an SSH user temporarily suspended for exceeding max_ip.
type CooldownUser struct {
	Username         string    `json:"username"`
	IPs              []string  `json:"ips"`
	CooldownUntil    time.Time `json:"cooldown_until"`
	RemainingSeconds int64     `json:"remaining_seconds"`
}

// TrackerRegistry maps username -> *UserTracker.
type TrackerRegistry struct {
	mu         sync.RWMutex
	trackers   map[string]*UserTracker
	nextID     atomic.Uint64
	cooldownMu sync.Mutex
	cooldowns  map[string]*CooldownUser
}

func NewTrackerRegistry() *TrackerRegistry {
	return &TrackerRegistry{
		trackers:  make(map[string]*UserTracker),
		cooldowns: make(map[string]*CooldownUser),
	}
}

func extractHostIP(addr string) string {
	if addr == "" {
		return ""
	}
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return addr
	}
	return host
}

// IsInCooldown reports whether username is currently in IP-limit cooldown.
func (r *TrackerRegistry) IsInCooldown(username string) (int64, bool) {
	if r == nil {
		return 0, false
	}
	now := time.Now()
	r.cooldownMu.Lock()
	defer r.cooldownMu.Unlock()
	cd, ok := r.cooldowns[username]
	if !ok {
		return 0, false
	}
	if !now.Before(cd.CooldownUntil) {
		delete(r.cooldowns, username)
		return 0, false
	}
	rem := int64(cd.CooldownUntil.Sub(now).Seconds())
	if rem < 1 {
		rem = 1
	}
	return rem, true
}

// ClearCooldown lifts an active IP-limit cooldown for username.
func (r *TrackerRegistry) ClearCooldown(username string) bool {
	if r == nil || username == "" {
		return false
	}
	r.cooldownMu.Lock()
	defer r.cooldownMu.Unlock()
	if _, ok := r.cooldowns[username]; !ok {
		return false
	}
	delete(r.cooldowns, username)
	return true
}

// CooldownSnapshot returns all SSH users currently in IP-limit cooldown.
func (r *TrackerRegistry) CooldownSnapshot() []CooldownUser {
	if r == nil {
		return []CooldownUser{}
	}
	now := time.Now()
	r.cooldownMu.Lock()
	defer r.cooldownMu.Unlock()
	out := make([]CooldownUser, 0, len(r.cooldowns))
	for username, cd := range r.cooldowns {
		if !now.Before(cd.CooldownUntil) {
			delete(r.cooldowns, username)
			continue
		}
		rem := int64(cd.CooldownUntil.Sub(now).Seconds())
		if rem < 1 {
			rem = 1
		}
		out = append(out, CooldownUser{
			Username:         username,
			IPs:              append([]string(nil), cd.IPs...),
			CooldownUntil:    cd.CooldownUntil,
			RemainingSeconds: rem,
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Username < out[j].Username })
	return out
}

// CheckIPLimit verifies whether a new login from ip keeps username within maxIP
// distinct active IPs. If exceeded, all live sessions are kicked and username
// enters cooldown for sshIPCooldownDuration.
func (r *TrackerRegistry) CheckIPLimit(username, ip string, maxIP int) bool {
	if r == nil || maxIP < 1 || ip == "" {
		return true
	}
	ipSet := map[string]struct{}{ip: {}}
	r.mu.RLock()
	t, ok := r.trackers[username]
	r.mu.RUnlock()
	if ok {
		t.mu.Lock()
		for _, s := range t.sessions {
			if h := extractHostIP(s.info.RemoteAddr); h != "" {
				ipSet[h] = struct{}{}
			}
		}
		t.mu.Unlock()
	}
	if len(ipSet) <= maxIP {
		return true
	}
	ips := make([]string, 0, len(ipSet))
	for k := range ipSet {
		ips = append(ips, k)
	}
	sort.Strings(ips)
	r.Kick(username)
	r.cooldownMu.Lock()
	r.cooldowns[username] = &CooldownUser{
		Username:      username,
		IPs:           ips,
		CooldownUntil: time.Now().UTC().Add(sshIPCooldownDuration),
	}
	r.cooldownMu.Unlock()
	log.Printf("ssh max_ip exceeded: user=%s ips=%v limit=%d; cooldown=%s", username, ips, maxIP, sshIPCooldownDuration)
	return false
}

func (r *TrackerRegistry) getOrCreate(username string) *UserTracker {
	r.mu.RLock()
	t, ok := r.trackers[username]
	r.mu.RUnlock()
	if ok {
		return t
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if t, ok := r.trackers[username]; ok {
		return t
	}
	t = &UserTracker{}
	r.trackers[username] = t
	return t
}

// SessionCount returns the number of live sessions for a user.
func (r *TrackerRegistry) SessionCount(username string) int {
	r.mu.RLock()
	t, ok := r.trackers[username]
	r.mu.RUnlock()
	if !ok {
		return 0
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	return len(t.sessions)
}

// Register records a new session. If the session count exceeds maxIP,
// the OLDEST session is closed (blueprint v1 behaviour, §3.6).
// maxIP < 1 is treated as 1.
func (r *TrackerRegistry) Register(username string, conn sessionConn, maxIP int, remoteAddrs ...string) sessionConn {
	if maxIP < 1 {
		maxIP = 1
	}
	remoteAddr := ""
	if len(remoteAddrs) > 0 {
		remoteAddr = remoteAddrs[0]
	}
	t := r.getOrCreate(username)
	t.mu.Lock()
	defer t.mu.Unlock()
	t.sessions = append(t.sessions, trackedSession{
		conn: conn,
		info: SessionInfo{
			ID:          r.nextID.Add(1),
			Username:    username,
			RemoteAddr:  remoteAddr,
			ConnectedAt: time.Now().UTC(),
			MaxIP:       maxIP,
		},
	})
	for len(t.sessions) > maxIP {
		oldest := t.sessions[0]
		t.sessions = t.sessions[1:]
		// Close in a goroutine: Close() can block briefly on a live
		// connection and must not stall the new session's login.
		go oldest.conn.Close()
	}
	return conn
}

// Unregister removes a session that ended on its own (or was kicked).
func (r *TrackerRegistry) Unregister(username string, conn sessionConn) {
	r.mu.RLock()
	t, ok := r.trackers[username]
	r.mu.RUnlock()
	if !ok {
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	for i, s := range t.sessions {
		if s.conn == conn {
			t.sessions = append(t.sessions[:i], t.sessions[i+1:]...)
			return
		}
	}
}

// Kick closes ALL live sessions of a user (internal API /kick).
func (r *TrackerRegistry) Kick(username string) int {
	r.mu.RLock()
	t, ok := r.trackers[username]
	r.mu.RUnlock()
	if !ok {
		return 0
	}
	t.mu.Lock()
	sessions := append([]trackedSession(nil), t.sessions...)
	t.sessions = nil
	t.mu.Unlock()
	for _, s := range sessions {
		_ = s.conn.Close()
	}
	return len(sessions)
}

// SnapshotSessions returns metadata for every live session, sorted by
// username and connection time. It does not reset byte counters.
func (r *TrackerRegistry) SnapshotSessions() []SessionInfo {
	r.mu.RLock()
	trackers := make(map[string]*UserTracker, len(r.trackers))
	for k, v := range r.trackers {
		trackers[k] = v
	}
	r.mu.RUnlock()

	out := []SessionInfo{}
	for _, t := range trackers {
		t.mu.Lock()
		for _, s := range t.sessions {
			out = append(out, s.info)
		}
		t.mu.Unlock()
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Username != out[j].Username {
			return out[i].Username < out[j].Username
		}
		return out[i].ConnectedAt.Before(out[j].ConnectedAt)
	})
	return out
}

// PendingBytes returns each user's not-yet-reported byte counter without
// resetting it. The accounting job still owns the destructive /stats read.
func (r *TrackerRegistry) PendingBytes() map[string]uint64 {
	r.mu.RLock()
	trackers := make(map[string]*UserTracker, len(r.trackers))
	for k, v := range r.trackers {
		trackers[k] = v
	}
	r.mu.RUnlock()

	out := make(map[string]uint64, len(trackers))
	for username, t := range trackers {
		out[username] = t.UsedBytes.Load()
	}
	return out
}

// AddBytes adds n bytes to a user's counter (both directions of a relay).
func (r *TrackerRegistry) AddBytes(username string, n uint64) {
	if n == 0 {
		return
	}
	r.getOrCreate(username).UsedBytes.Add(n)
	if debugAccounting {
		log.Printf("DEBUG accounting: user=%s +%d total=%d", username, n, r.getOrCreate(username).UsedBytes.Load())
	}
}

// SnapshotAndReset atomically swaps every user's counter to 0 and returns
// the deltas (only users with > 0 bytes). Called by GET /stats every
// 10s by the panel job; a delta lost after a failed panel write is an
// accepted trade-off (same as the Xray node-stats pattern, §4.5).
func (r *TrackerRegistry) SnapshotAndReset() map[string]uint64 {
	out := make(map[string]uint64)
	r.mu.RLock()
	trackers := make(map[string]*UserTracker, len(r.trackers))
	for k, v := range r.trackers {
		trackers[k] = v
	}
	r.mu.RUnlock()
	for username, t := range trackers {
		if v := t.UsedBytes.Swap(0); v > 0 {
			out[username] = v
		}
	}
	return out
}

// countingWriter wraps a writer and adds every successfully written byte
// to the user's counter.
type countingWriter struct {
	w        io.Writer
	registry *TrackerRegistry
	username string
}

func (c *countingWriter) Write(p []byte) (int, error) {
	n, err := c.w.Write(p)
	if n > 0 {
		c.registry.AddBytes(c.username, uint64(n))
	}
	return n, err
}

// relayCounted copies src -> dst, counting every byte written to the user.
// It returns when either side closes/errors.
func relayCounted(dst io.Writer, src io.Reader, username string, r *TrackerRegistry) error {
	_, err := relayCountedN(dst, src, username, r)
	return err
}

// relayCountedN is relayCounted that also reports the byte count copied.
func relayCountedN(dst io.Writer, src io.Reader, username string, r *TrackerRegistry) (int64, error) {
	return io.Copy(&countingWriter{w: dst, registry: r, username: username}, src)
}
