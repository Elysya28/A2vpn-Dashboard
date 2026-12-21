package main

import (
	"net"
	"testing"
)

func TestCheckDestIP(t *testing.T) {
	blocked := []string{
		"127.0.0.1", "127.1.2.3", "::1", "10.1.2.3", "172.16.0.5", "172.31.255.1",
		"192.168.1.1", "169.254.169.254", "169.254.0.23", "100.88.222.5",
		"0.0.0.0", "224.0.0.1", "fe80::1", "fc00::1", "::ffff:127.0.0.1",
	}
	for _, s := range blocked {
		if err := checkDestIP(net.ParseIP(s)); err == nil {
			t.Errorf("%s harus diblokir", s)
		}
	}
	allowed := []string{"8.8.8.8", "1.1.1.1", "142.250.4.100", "2606:4700:4700::1111", "172.32.0.1"}
	for _, s := range allowed {
		if err := checkDestIP(net.ParseIP(s)); err != nil {
			t.Errorf("%s harus diizinkan: %v", s, err)
		}
	}
}

func TestGuardedDialerBlocksLoopback(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	c, err := guardedDialer(0).Dial("tcp", ln.Addr().String())
	if err == nil {
		c.Close()
		t.Fatal("dial ke loopback harus gagal")
	}
}
