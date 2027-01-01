package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"
)

const testSecret = "test-secret-that-is-long-enough"

func TestInternalAPI(t *testing.T) {
	r := NewTrackerRegistry()
	r.AddBytes("alice", 123)
	r.AddBytes("bob", 456)
	c := &fakeConn{}
	r.Register("alice", c, 5)

	srv := httptest.NewServer(newInternalAPIMux(testSecret, r))
	defer srv.Close()

	// No secret -> 401.
	resp, err := http.Get(srv.URL + "/health")
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("health without secret = %d, want 401", resp.StatusCode)
	}
	_ = resp.Body.Close()

	// Wrong secret -> 401.
	req, _ := http.NewRequest("GET", srv.URL+"/health", nil)
	req.Header.Set("X-SSH-Service-Secret", "wrong-secret")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("health with wrong secret = %d, want 401", resp.StatusCode)
	}
	_ = resp.Body.Close()

	get := func(path string) (int, []byte) {
		t.Helper()
		req, _ := http.NewRequest("GET", srv.URL+path, nil)
		req.Header.Set("X-SSH-Service-Secret", testSecret)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, body
	}

	// /health ok.
	if code, body := get("/health"); code != 200 || string(body) != "{\"status\":\"ok\"}\n" {
		t.Fatalf("health = %d %q", code, body)
	}
	// /stats returns deltas, then resets.
	code, body := get("/stats")
	if code != 200 {
		t.Fatalf("stats code = %d", code)
	}
	var stats map[string]uint64
	if err := json.Unmarshal(body, &stats); err != nil {
		t.Fatal(err)
	}
	if stats["alice"] != 123 || stats["bob"] != 456 {
		t.Fatalf("stats = %v", stats)
	}
	if code, body := get("/stats"); code != 200 || string(body) != "{}\n" {
		t.Fatalf("second stats = %d %q, want empty", code, body)
	}

	// /kick closes alice's session.
	req, _ = http.NewRequest("POST", srv.URL+"/kick?username=alice", nil)
	req.Header.Set("X-SSH-Service-Secret", testSecret)
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ = io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != 200 {
		t.Fatalf("kick = %d %s", resp.StatusCode, body)
	}
	var kicked map[string]any
	if err := json.Unmarshal(body, &kicked); err != nil {
		t.Fatal(err)
	}
	if kicked["kicked"] != float64(1) {
		t.Fatalf("kick response = %v, want kicked=1", kicked)
	}
	if !c.closed.Load() {
		t.Fatal("kick did not close the session")
	}
}

func TestInternalAPIStatusAndBanner(t *testing.T) {
	r := NewTrackerRegistry()
	r.AddBytes("alice", 321)
	r.Register("alice", &fakeConn{}, 2, "203.0.113.10:12345")
	limiter := NewAuthRateLimiter()
	for i := 0; i < maxFailedAuthPerMinute; i++ {
		limiter.RecordFailure("198.51.100.20")
	}
	bannerPath := filepath.Join(t.TempDir(), "banner.txt")
	runtime := &sshRuntimeStatus{
		cfg: &Config{
			WSListen:    "0.0.0.0:8880",
			RawListen:   "0.0.0.0:143",
			InternalAPI: "127.0.0.1:8881",
			BannerFile:  bannerPath,
		},
		limiter:   limiter,
		startedAt: time.Now().Add(-time.Minute),
	}
	srv := httptest.NewServer(newInternalAPIMux(testSecret, r, runtime))
	defer srv.Close()

	req, _ := http.NewRequest("PUT", srv.URL+"/banner", bytes.NewBufferString(`{"banner":"Selamat datang"}`))
	req.Header.Set("X-SSH-Service-Secret", testSecret)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("put banner = %d, want 200", resp.StatusCode)
	}

	req, _ = http.NewRequest("GET", srv.URL+"/status", nil)
	req.Header.Set("X-SSH-Service-Secret", testSecret)
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var status struct {
		Banner    string            `json:"banner"`
		Listeners map[string]string `json:"listeners"`
		Auth      struct {
			Blocked []BlockedAuthIP `json:"blocked"`
		} `json:"auth"`
		Sessions struct {
			Total int               `json:"total"`
			Users []sshUserSessions `json:"users"`
		} `json:"sessions"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&status); err != nil {
		t.Fatal(err)
	}
	if status.Banner != "Selamat datang" || status.Listeners["ws"] != "0.0.0.0:8880" {
		t.Fatalf("unexpected status: %+v", status)
	}
	if status.Sessions.Total != 1 || len(status.Sessions.Users) != 1 ||
		status.Sessions.Users[0].PendingBytes != 321 ||
		status.Sessions.Users[0].Sessions[0].RemoteAddr != "203.0.113.10:12345" {
		t.Fatalf("unexpected sessions: %+v", status.Sessions)
	}
	if len(status.Auth.Blocked) != 1 || status.Auth.Blocked[0].IP != "198.51.100.20" {
		t.Fatalf("unexpected blocked IPs: %+v", status.Auth.Blocked)
	}
	// Reading status must not reset accounting counters.
	if got := r.PendingBytes()["alice"]; got != 321 {
		t.Fatalf("pending bytes after status = %d, want 321", got)
	}
}
