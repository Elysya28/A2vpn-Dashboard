package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
)

// maxBannerBytes caps the banner so a huge file cannot be pushed to every
// connecting client.
const maxBannerBytes = 4096

// readBanner returns the pre-auth SSH banner stored in path, or "" when the
// file is missing/empty. It is read on every connection so the text can be
// changed without restarting the service. The result always ends in CRLF
// as required by RFC 4252 §5.4.
func readBanner(path string) string {
	data, err := os.ReadFile(path)
	if err != nil || len(data) == 0 {
		return ""
	}
	if len(data) > maxBannerBytes {
		data = data[:maxBannerBytes]
	}
	s := strings.ReplaceAll(string(data), "\r\n", "\n")
	s = strings.TrimRight(s, "\n")
	if s == "" {
		return ""
	}
	return strings.ReplaceAll(s, "\n", "\r\n") + "\r\n"
}

// bannerText returns the banner without transport line endings, for the
// admin status API and dashboard editor.
func bannerText(path string) string {
	s := strings.ReplaceAll(readBanner(path), "\r\n", "\n")
	return strings.TrimRight(s, "\n")
}

// writeBanner atomically replaces the banner file. An empty banner is a
// valid value and disables the pre-auth banner.
func writeBanner(path, text string) error {
	if path == "" {
		return errors.New("banner file path is empty")
	}
	text = strings.ReplaceAll(text, "\r\n", "\n")
	text = strings.TrimRight(text, "\n")
	if len(text) > maxBannerBytes {
		return errors.New("banner is too large")
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".banner-*.tmp")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return err
	}
	if text != "" {
		if _, err := tmp.WriteString(text + "\n"); err != nil {
			_ = tmp.Close()
			return err
		}
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmpName, path)
}
