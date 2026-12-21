package main

import (
	"fmt"
	"net"
	"syscall"
	"time"
)

// allowPrivateDest disables the destination guard. Production never sets
// it; tests that tunnel to a loopback echo server do.
var allowPrivateDest = false

// blockedNets are ranges a tunnelling user must never reach: they hold the
// host's own services (panel, Chrome debug port, VNC, admin APIs...) and
// cloud metadata endpoints.
var blockedNets = mustParseCIDRs(
	"0.0.0.0/8",
	"10.0.0.0/8",
	"100.64.0.0/10", // CGNAT; Tencent/Alibaba metadata lives here (100.88.x)
	"127.0.0.0/8",
	"169.254.0.0/16", // link-local, cloud metadata
	"172.16.0.0/12",
	"192.168.0.0/16",
	"224.0.0.0/4",
	"240.0.0.0/4",
	"::/128",
	"::1/128",
	"fc00::/7",
	"fe80::/10",
	"ff00::/8",
)

func mustParseCIDRs(cidrs ...string) []*net.IPNet {
	out := make([]*net.IPNet, 0, len(cidrs))
	for _, c := range cidrs {
		_, n, err := net.ParseCIDR(c)
		if err != nil {
			panic(err)
		}
		out = append(out, n)
	}
	return out
}

// checkDestIP returns an error when ip is not a permitted tunnel target.
func checkDestIP(ip net.IP) error {
	if allowPrivateDest {
		return nil
	}
	if ip4 := ip.To4(); ip4 != nil {
		ip = ip4
	}
	for _, n := range blockedNets {
		if n.Contains(ip) {
			return fmt.Errorf("tujuan %s diblokir (jaringan internal)", ip)
		}
	}
	// Any address assigned to this host's own interfaces.
	if addrs, err := net.InterfaceAddrs(); err == nil {
		for _, a := range addrs {
			if ipn, ok := a.(*net.IPNet); ok && ipn.IP.Equal(ip) {
				return fmt.Errorf("tujuan %s diblokir (alamat host sendiri)", ip)
			}
		}
	}
	return nil
}

// guardedDialer checks the *resolved* IP at connect time (inside Control),
// so DNS tricks and rebinding cannot bypass the filter.
func guardedDialer(timeout time.Duration) *net.Dialer {
	return &net.Dialer{
		Timeout:   timeout,
		KeepAlive: 30 * time.Second,
		Control: func(network, address string, _ syscall.RawConn) error {
			host, _, err := net.SplitHostPort(address)
			if err != nil {
				return err
			}
			ip := net.ParseIP(host)
			if ip == nil {
				return fmt.Errorf("alamat tujuan tidak valid: %q", host)
			}
			return checkDestIP(ip)
		},
	}
}
