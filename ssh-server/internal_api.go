package main

import (
	"crypto/subtle"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"sort"
	"time"
)

// checkSecret compares the request secret with the configured one in
// constant time. A length mismatch is rejected without leaking, via
// comparing fixed-size hashes would be ideal, but subtle.ConstantTimeCompare
// on the raw values after an explicit length check is the standard
// constant-time pattern for this use (timing of the length check itself
// reveals only the length, which is not secret here — the value is).
func checkSecret(r *http.Request, secret string) bool {
	got := r.Header.Get("X-SSH-Service-Secret")
	if len(got) != len(secret) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(got), []byte(secret)) == 1
}

// requireSecret is middleware: every internal-API call must carry the
// correct X-SSH-Service-Secret header.
func requireSecret(secret string, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !checkSecret(r, secret) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		next(w, r)
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// sshRuntimeStatus carries process/config state that the panel's SSH Server
// page needs but that does not live in the session tracker.
type sshRuntimeStatus struct {
	cfg       *Config
	limiter   *AuthRateLimiter
	startedAt time.Time
}

type sshUserSessions struct {
	Username     string        `json:"username"`
	Total        int           `json:"total"`
	PendingBytes uint64        `json:"pending_bytes"`
	Sessions     []SessionInfo `json:"sessions"`
}

func (rt *sshRuntimeStatus) snapshot(trackers *TrackerRegistry) map[string]any {
	listeners := map[string]string{
		"ws":           "",
		"tls":          "",
		"raw":          "",
		"internal_api": "",
		"udpgw_ports":  udpgwPortsSpec(),
	}
	banner := ""
	startedAt := time.Time{}
	if rt != nil {
		startedAt = rt.startedAt
		if rt.cfg != nil {
			listeners["ws"] = rt.cfg.WSListen
			listeners["tls"] = rt.cfg.TLSListen
			listeners["raw"] = rt.cfg.RawListen
			listeners["internal_api"] = rt.cfg.InternalAPI
			banner = bannerText(rt.cfg.BannerFile)
		}
	}

	pending := trackers.PendingBytes()
	byUser := map[string]*sshUserSessions{}
	for _, session := range trackers.SnapshotSessions() {
		group, ok := byUser[session.Username]
		if !ok {
			group = &sshUserSessions{
				Username:     session.Username,
				PendingBytes: pending[session.Username],
				Sessions:     []SessionInfo{},
			}
			byUser[session.Username] = group
		}
		group.Sessions = append(group.Sessions, session)
		group.Total++
	}
	users := make([]sshUserSessions, 0, len(byUser))
	totalSessions := 0
	for _, group := range byUser {
		users = append(users, *group)
		totalSessions += group.Total
	}
	sort.Slice(users, func(i, j int) bool { return users[i].Username < users[j].Username })

	blocked := []BlockedAuthIP{}
	if rt != nil && rt.limiter != nil {
		blocked = rt.limiter.BlockedSnapshot()
	}

	uptimeSeconds := int64(0)
	if !startedAt.IsZero() {
		uptimeSeconds = int64(time.Since(startedAt).Seconds())
		if uptimeSeconds < 0 {
			uptimeSeconds = 0
		}
	}

	cooldownUsers := trackers.CooldownSnapshot()

	return map[string]any{
		"status":         "ok",
		"started_at":     startedAt,
		"uptime_seconds": uptimeSeconds,
		"listeners":      listeners,
		"auth": map[string]any{
			"max_failed_per_minute": maxFailedAuthPerMinute,
			"window_seconds":        60,
			"block_seconds":         int64(authBlockDuration.Seconds()),
			"blocked":               blocked,
		},
		"banner": banner,
		"sessions": map[string]any{
			"total": totalSessions,
			"users": users,
		},
		"cooldown": map[string]any{
			"cooldown_seconds": int64(sshIPCooldownDuration.Seconds()),
			"count":            len(cooldownUsers),
			"users":            cooldownUsers,
		},
	}
}

// newInternalAPIMux builds the internal API handler (127.0.0.1 only).
//
//	GET  /stats  -> {"username": delta_bytes, ...}; counters atomically swapped to 0
//	GET  /status -> listener/session/auth/banner status for the panel
//	PUT  /banner -> replace the pre-auth banner file
//	POST /kick?username=... -> closes all sessions of that user
//	GET  /health -> {"status": "ok"}
func newInternalAPIMux(secret string, trackers *TrackerRegistry, runtimes ...*sshRuntimeStatus) http.Handler {
	var runtime *sshRuntimeStatus
	if len(runtimes) > 0 {
		runtime = runtimes[0]
	}
	mux := http.NewServeMux()

	mux.HandleFunc("GET /stats", requireSecret(secret, func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, trackers.SnapshotAndReset())
	}))

	mux.HandleFunc("GET /status", requireSecret(secret, func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, runtime.snapshot(trackers))
	}))

	mux.HandleFunc("PUT /banner", requireSecret(secret, func(w http.ResponseWriter, r *http.Request) {
		if runtime == nil || runtime.cfg == nil || runtime.cfg.BannerFile == "" {
			http.Error(w, "banner file is not configured", http.StatusNotImplemented)
			return
		}
		var payload struct {
			Banner string `json:"banner"`
		}
		decoder := json.NewDecoder(io.LimitReader(r.Body, maxBannerBytes+1024))
		if err := decoder.Decode(&payload); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}
		if err := writeBanner(runtime.cfg.BannerFile, payload.Banner); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"banner": bannerText(runtime.cfg.BannerFile)})
	}))

	mux.HandleFunc("POST /kick", requireSecret(secret, func(w http.ResponseWriter, r *http.Request) {
		username := r.URL.Query().Get("username")
		if username == "" {
			http.Error(w, "username wajib diisi", http.StatusBadRequest)
			return
		}
		kicked := trackers.Kick(username)
		log.Printf("kick: user=%s sessions=%d", username, kicked)
		writeJSON(w, http.StatusOK, map[string]any{"username": username, "kicked": kicked})
	}))

	mux.HandleFunc("POST /unblock", requireSecret(secret, func(w http.ResponseWriter, r *http.Request) {
		username := r.URL.Query().Get("username")
		ip := r.URL.Query().Get("ip")
		if username == "" && ip == "" && r.Body != nil {
			var payload struct {
				Username string `json:"username"`
				IP       string `json:"ip"`
			}
			_ = json.NewDecoder(io.LimitReader(r.Body, 1024)).Decode(&payload)
			username = payload.Username
			ip = payload.IP
		}
		if username != "" {
			unblocked := trackers.ClearCooldown(username)
			log.Printf("unblock cooldown: user=%s unblocked=%v", username, unblocked)
			writeJSON(w, http.StatusOK, map[string]any{"username": username, "unblocked": unblocked})
			return
		}
		if ip == "" {
			http.Error(w, "username atau ip wajib diisi", http.StatusBadRequest)
			return
		}
		unblocked := false
		if runtime != nil && runtime.limiter != nil {
			unblocked = runtime.limiter.Unblock(ip)
		}
		log.Printf("unblock: ip=%s unblocked=%v", ip, unblocked)
		writeJSON(w, http.StatusOK, map[string]any{"ip": ip, "unblocked": unblocked})
	}))

	mux.HandleFunc("GET /logs", requireSecret(secret, func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"lines": sshLogBuffer.Lines()})
	}))

	mux.HandleFunc("GET /health", requireSecret(secret, func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}))

	return mux
}

// serveInternalAPI runs the internal API server; it only ever binds
// loopback (enforced in loadConfig).
func serveInternalAPI(addr, secret string, trackers *TrackerRegistry, runtimes ...*sshRuntimeStatus) error {
	srv := &http.Server{
		Addr:         addr,
		Handler:      newInternalAPIMux(secret, trackers, runtimes...),
		ReadTimeout:  5 * time.Second,
		WriteTimeout: 5 * time.Second,
	}
	log.Printf("internal API listening on %s", addr)
	return srv.ListenAndServe()
}
