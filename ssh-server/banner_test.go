package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestReadBanner(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "banner.txt")
	if got := readBanner(p); got != "" {
		t.Fatalf("missing file must give empty banner, got %q", got)
	}
	_ = os.WriteFile(p, []byte("line1\nline2\n\n"), 0o600)
	if got, want := readBanner(p), "line1\r\nline2\r\n"; got != want {
		t.Fatalf("got %q want %q", got, want)
	}
	_ = os.WriteFile(p, make([]byte, maxBannerBytes*3), 0o600)
	if got := readBanner(p); len(got) > maxBannerBytes+2 {
		t.Fatalf("banner not capped: %d bytes", len(got))
	}
}

func TestWriteBanner(t *testing.T) {
	p := filepath.Join(t.TempDir(), "nested", "banner.txt")
	if err := writeBanner(p, "Halo\r\nA2vpn\n"); err != nil {
		t.Fatal(err)
	}
	if got, want := bannerText(p), "Halo\nA2vpn"; got != want {
		t.Fatalf("bannerText = %q, want %q", got, want)
	}
	if err := writeBanner(p, ""); err != nil {
		t.Fatal(err)
	}
	if got := readBanner(p); got != "" {
		t.Fatalf("empty banner = %q, want empty", got)
	}
}
