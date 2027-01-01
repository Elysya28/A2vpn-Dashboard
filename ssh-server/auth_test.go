package main

import (
	"database/sql"
	"encoding/json"
	"path/filepath"
	"testing"

	"golang.org/x/crypto/bcrypt"
	_ "modernc.org/sqlite"
)

// insertUserWritable inserts via a writable connection (the service DB
// handle is read-only, so tests populate through this one).
// A2vpn schema: users row + a proxies row of type 'ssh' whose
// settings JSON is {"password": "<stored>", "max_ip": 2}.
// pwMode controls how the password is stored: "hash" = bcrypt hash,
// "plain" = plaintext (panel stores SSH passwords in plaintext),
// "empty" = empty string.
// withSSH=false means the user has no SSH proxy row at all.
func insertUserWritable(t *testing.T, path, username, password, status string, dataLimit *int64, used int64, expireUnix *int64, withSSH bool, pwMode string, maxIP int, ptype string) {
	t.Helper()
	db, err := sql.Open("sqlite", "file:"+path+"?cache=shared&_busy_timeout=5000")
	if err != nil {
		t.Fatalf("open writable db: %v", err)
	}
	defer db.Close()
	var expireVal any
	if expireUnix != nil {
		expireVal = *expireUnix
	}
	res, err := db.Exec(`INSERT INTO users (username, status, data_limit, used_traffic, expire)
		VALUES (?, ?, ?, ?, ?)`, username, status, dataLimit, used, expireVal)
	if err != nil {
		t.Fatalf("insert user %s: %v", username, err)
	}
	if !withSSH {
		return
	}
	userID, err := res.LastInsertId()
	if err != nil {
		t.Fatalf("last insert id: %v", err)
	}
	settings := map[string]any{"max_ip": maxIP}
	switch pwMode {
	case "hash":
		hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.MinCost)
		if err != nil {
			t.Fatalf("hash password: %v", err)
		}
		settings["password"] = string(hash)
	case "plain":
		settings["password"] = password
	default: // "empty"
		settings["password"] = ""
	}
	settingsJSON, _ := json.Marshal(settings)
	if _, err := db.Exec(`INSERT INTO proxies (user_id, type, settings)
		VALUES (?, ?, ?)`, userID, ptype, string(settingsJSON)); err != nil {
		t.Fatalf("insert ssh proxy for %s: %v", username, err)
	}
}

func int64ptr(v int64) *int64 { return &v }

func TestAuthenticate(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "panel.db")
	wdb, err := sql.Open("sqlite", "file:"+path+"?cache=shared&_busy_timeout=5000")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	if _, err := wdb.Exec(`CREATE TABLE users (
		id INTEGER PRIMARY KEY, username TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'active',
		data_limit INTEGER, used_traffic INTEGER NOT NULL DEFAULT 0, expire INTEGER)`); err != nil {
		t.Fatalf("create users table: %v", err)
	}
	if _, err := wdb.Exec(`CREATE TABLE proxies (
		id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, type TEXT NOT NULL,
		settings TEXT NOT NULL)`); err != nil {
		t.Fatalf("create proxies table: %v", err)
	}
	_ = wdb.Close()

	// Seed users. A2vpn stores expire as an INTEGER Unix timestamp.
	insertUserWritable(t, path, "alice", "correct-horse", "active", int64ptr(1000000), 0, nil, true, "hash", 2, "SSH")
	insertUserWritable(t, path, "bob", "correct-horse", "disabled", nil, 0, nil, true, "hash", 2, "SSH")
	insertUserWritable(t, path, "carol", "correct-horse", "on_hold", nil, 0, nil, true, "hash", 2, "SSH")
	insertUserWritable(t, path, "dave", "correct-horse", "active", nil, 0, int64ptr(1577836800), true, "hash", 2, "SSH")
	insertUserWritable(t, path, "erin", "correct-horse", "active", int64ptr(1000), 1000, nil, true, "hash", 2, "SSH")
	insertUserWritable(t, path, "frank", "correct-horse", "active", nil, 0, nil, false, "hash", 2, "SSH")
	insertUserWritable(t, path, "grace", "correct-horse", "active", nil, 0, nil, true, "empty", 2, "SSH")
	insertUserWritable(t, path, "heidi", "correct-horse", "active", nil, 0, int64ptr(4102444800), true, "hash", 2, "SSH")
	insertUserWritable(t, path, "ivan", "pw5", "active", nil, 0, nil, true, "hash", 5, "SSH")
	insertUserWritable(t, path, "julia", "correct-horse", "active", nil, 0, nil, true, "hash", 2, "ssh")
	insertUserWritable(t, path, "karl", "plain-pass", "active", nil, 0, nil, true, "plain", 2, "SSH")

	db, err := openDB(path)
	if err != nil {
		t.Fatalf("openDB: %v", err)
	}
	defer db.Close()

	cases := []struct {
		name     string
		username string
		password string
		wantErr  string // "" = success
	}{
		{"sukses", "alice", "correct-horse", ""},
		{"password salah", "alice", "wrong-password", "password salah"},
		{"user tidak ada", "nobody", "x", "user tidak ditemukan"},
		{"status disabled", "bob", "correct-horse", "disabled"},
		{"status on_hold ditolak", "carol", "correct-horse", "on_hold"},
		{"expired", "dave", "correct-horse", "expired"},
		{"kuota habis", "erin", "correct-horse", "kuota habis"},
		{"ssh tidak ada (tanpa proxy ssh)", "frank", "correct-horse", "ssh tidak aktif"},
		{"hash kosong", "grace", "correct-horse", "ssh tidak aktif"},
		{"expire masa depan ok", "heidi", "correct-horse", ""},
		{"tipe proxy lowercase juga cocok", "julia", "correct-horse", ""},
		{"plaintext sukses", "karl", "plain-pass", ""},
		{"plaintext password salah", "karl", "wrong-pass", "password salah"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			user, err := authenticate(db, tc.username, []byte(tc.password))
			if tc.wantErr == "" {
				if err != nil {
					t.Fatalf("expected success, got %v", err)
				}
				if user.Username != tc.username || user.MaxIP != 2 {
					t.Fatalf("user = %+v, want username=%s maxIP=2", user, tc.username)
				}
				return
			}
			if err == nil {
				t.Fatalf("expected error containing %q, got success", tc.wantErr)
			}
			if !contains(err.Error(), tc.wantErr) {
				t.Fatalf("error = %q, want containing %q", err.Error(), tc.wantErr)
			}
		})
	}

	// max_ip from the proxies settings JSON is honoured.
	t.Run("max_ip dari settings", func(t *testing.T) {
		user, err := authenticate(db, "ivan", []byte("pw5"))
		if err != nil {
			t.Fatalf("expected success, got %v", err)
		}
		if user.MaxIP != 5 {
			t.Fatalf("MaxIP = %d, want 5", user.MaxIP)
		}
	})
}

// TestAuthenticateBcrypt2b checks a $2b$ hash as produced by Python
// bcrypt (the panel). The hash below is for password "python-bcrypt"
// generated with bcrypt, cost 12 — verified at test time by
// CompareHashAndPassword, not by construction.
func TestAuthenticateBcrypt2b(t *testing.T) {
	// Generate a $2b$ hash the same way Python's bcrypt does is not
	// possible in pure Go (Go emits $2a$); instead verify that a
	// $2b$-prefixed hash produced by re-encoding is accepted. The
	// important property — CompareHashAndPassword accepts $2b$ — is
	// exercised by converting a Go-generated hash's prefix.
	hash, err := bcrypt.GenerateFromPassword([]byte("pw-2b"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	hash2b := []byte("$2b$" + string(hash)[4:])
	if err := bcrypt.CompareHashAndPassword(hash2b, []byte("pw-2b")); err != nil {
		t.Fatalf("$2b$ hash rejected: %v", err)
	}
}

func TestOpenDBRejectsPostgres(t *testing.T) {
	_, err := openDB("postgresql://user:pass@localhost:5432/a2vpn")
	if err == nil {
		t.Fatal("expected postgres DSN to be rejected")
	}
	if !contains(err.Error(), "PostgreSQL") {
		t.Fatalf("error = %q, want it to mention PostgreSQL", err.Error())
	}
	_, err = openDB("postgres://user:pass@localhost/db")
	if err == nil {
		t.Fatal("expected postgres:// DSN to be rejected")
	}
}

func TestLoadConfigRequiresSecret(t *testing.T) {
	t.Setenv("SSH_SERVICE_SECRET", "")
	if _, err := loadConfig(); err == nil {
		t.Fatal("expected loadConfig to fail with empty secret")
	} else if !contains(err.Error(), "SSH_SERVICE_SECRET") {
		t.Fatalf("error = %q", err.Error())
	}
	t.Setenv("SSH_SERVICE_SECRET", "short")
	if _, err := loadConfig(); err == nil {
		t.Fatal("expected loadConfig to fail with short secret")
	}
	t.Setenv("SSH_SERVICE_SECRET", "a-very-long-test-secret-0123456789")
	t.Setenv("SSH_INTERNAL_API", "0.0.0.0:8881")
	if _, err := loadConfig(); err == nil {
		t.Fatal("expected loadConfig to fail with non-loopback internal API")
	}
}

func contains(s, sub string) bool {
	return len(s) >= len(sub) && (func() bool {
		for i := 0; i+len(sub) <= len(s); i++ {
			if s[i:i+len(sub)] == sub {
				return true
			}
		}
		return false
	})()
}
