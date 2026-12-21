package main

import (
	"bufio"
	"encoding/binary"
	"io"
	"log"
	"net"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// BadVPN UDPGW wire protocol constants (ambrop72/badvpn protocol/udpgw_proto.h
// + protocol/packetproto.h). SSH VPN clients (HTTP Custom, HTTP Injector,
// NetMod, DarkTunnel, tun2socks) open a direct-tcpip channel to
// 127.0.0.1:7300 (or 7100-7900) and speak this framing to tunnel UDP/DNS.
const (
	udpgwFlagKeepalive = 1 << 0
	udpgwFlagRebind    = 1 << 1
	udpgwFlagDNS       = 1 << 2
	udpgwFlagIPv6      = 1 << 3

	udpgwMaxConns     = 256
	udpgwConnIdleTime = 60 * time.Second
	udpgwMaxPayload   = 65507
)

// udpgwTestDNSAddr overrides the DNS resolver in tests when non-nil.
var udpgwTestDNSAddr *net.UDPAddr

var (
	dnsCacheMu   sync.Mutex
	dnsCacheAddr *net.UDPAddr
	dnsCacheExp  time.Time
)

func udpgwPortsSpec() string {
	return strings.TrimSpace(env("SSH_UDPGW_PORTS", "7000-7999"))
}

// isUDPGWTarget reports whether a direct-tcpip destination should be served
// by the built-in BadVPN UDPGW handler (loopback host + configured UDPGW port).
func isUDPGWTarget(host string, port uint32) bool {
	if port == 0 || port > 65535 {
		return false
	}
	if !strings.EqualFold(host, "localhost") {
		ip := net.ParseIP(host)
		if ip == nil || !ip.IsLoopback() {
			return false
		}
	}
	spec := udpgwPortsSpec()
	if spec == "" || strings.EqualFold(spec, "off") || spec == "0" {
		return false
	}
	for _, part := range strings.Split(spec, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if loStr, hiStr, ok := strings.Cut(part, "-"); ok {
			lo, err1 := strconv.ParseUint(strings.TrimSpace(loStr), 10, 16)
			hi, err2 := strconv.ParseUint(strings.TrimSpace(hiStr), 10, 16)
			if err1 == nil && err2 == nil && uint32(lo) <= port && port <= uint32(hi) {
				return true
			}
			continue
		}
		if p, err := strconv.ParseUint(part, 10, 16); err == nil && uint32(p) == port {
			return true
		}
	}
	return false
}

// resolveUDPGWDNS returns the UDP address used for UDPGW_CLIENT_FLAG_DNS
// queries, reading /etc/resolv.conf (cached 30s) with 1.1.1.1:53 as fallback.
func resolveUDPGWDNS() *net.UDPAddr {
	if udpgwTestDNSAddr != nil {
		return udpgwTestDNSAddr
	}
	now := time.Now()
	dnsCacheMu.Lock()
	defer dnsCacheMu.Unlock()
	if dnsCacheAddr != nil && now.Before(dnsCacheExp) {
		return dnsCacheAddr
	}
	addr := &net.UDPAddr{IP: net.IPv4(1, 1, 1, 1), Port: 53}
	if data, err := os.ReadFile("/etc/resolv.conf"); err == nil {
		for _, line := range strings.Split(string(data), "\n") {
			line = strings.TrimSpace(line)
			if strings.HasPrefix(line, "#") || line == "" {
				continue
			}
			fields := strings.Fields(line)
			if len(fields) >= 2 && fields[0] == "nameserver" {
				if ip := net.ParseIP(fields[1]); ip != nil {
					addr = &net.UDPAddr{IP: ip, Port: 53}
					break
				}
			}
		}
	}
	dnsCacheAddr = addr
	dnsCacheExp = now.Add(30 * time.Second)
	return addr
}

type udpgwAddr struct {
	isIPv6 bool
	ip     [16]byte
	port   uint16
}

func (a udpgwAddr) netIP() net.IP {
	if a.isIPv6 {
		ip := make(net.IP, 16)
		copy(ip, a.ip[:16])
		return ip
	}
	return net.IPv4(a.ip[0], a.ip[1], a.ip[2], a.ip[3])
}

type udpgwConn struct {
	conid    uint16
	origAddr udpgwAddr
	pconn    *net.UDPConn
	lastUsed atomic.Int64
	closed   atomic.Bool
}

func (c *udpgwConn) close() {
	if c.closed.CompareAndSwap(false, true) {
		_ = c.pconn.Close()
	}
}

type udpgwSession struct {
	rw       io.ReadWriteCloser
	username string
	trackers *TrackerRegistry

	writeMu sync.Mutex

	mu     sync.Mutex
	closed bool
	conns  map[uint16]*udpgwConn
	wg     sync.WaitGroup
}

// serveUDPGW runs a BadVPN UDPGW session over rw until EOF or error.
func serveUDPGW(rw io.ReadWriteCloser, username string, trackers *TrackerRegistry) {
	s := &udpgwSession{
		rw:       rw,
		username: username,
		trackers: trackers,
		conns:    make(map[uint16]*udpgwConn),
	}
	defer s.closeAll()

	r := bufio.NewReaderSize(rw, 32*1024)
	var lenBuf [2]byte
	frameBuf := make([]byte, 65535)

	for {
		if _, err := io.ReadFull(r, lenBuf[:]); err != nil {
			return
		}
		frameLen := int(binary.LittleEndian.Uint16(lenBuf[:]))
		if frameLen == 0 {
			continue
		}
		if _, err := io.ReadFull(r, frameBuf[:frameLen]); err != nil {
			return
		}
		s.handleFrame(frameBuf[:frameLen])
	}
}

func (s *udpgwSession) handleFrame(data []byte) {
	if len(data) < 3 {
		return
	}
	flags := data[0]
	conid := binary.LittleEndian.Uint16(data[1:3])
	rest := data[3:]

	if flags&udpgwFlagKeepalive != 0 {
		return
	}

	var orig udpgwAddr
	var payload []byte
	if flags&udpgwFlagIPv6 != 0 {
		if len(rest) < 18 {
			return
		}
		orig.isIPv6 = true
		copy(orig.ip[:16], rest[:16])
		orig.port = binary.BigEndian.Uint16(rest[16:18])
		payload = rest[18:]
	} else {
		if len(rest) < 6 {
			return
		}
		copy(orig.ip[:4], rest[:4])
		orig.port = binary.BigEndian.Uint16(rest[4:6])
		payload = rest[6:]
	}
	if len(payload) > udpgwMaxPayload || orig.port == 0 {
		return
	}

	con := s.getConn(conid, orig, flags)
	if con == nil {
		return
	}
	con.lastUsed.Store(time.Now().UnixNano())
	if n, err := con.pconn.Write(payload); err == nil && n > 0 && s.trackers != nil {
		s.trackers.AddBytes(s.username, uint64(n))
	}
}

func (s *udpgwSession) getConn(conid uint16, orig udpgwAddr, flags uint8) *udpgwConn {
	rebind := flags&udpgwFlagRebind != 0

	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return nil
	}
	if existing, ok := s.conns[conid]; ok {
		if !rebind && existing.origAddr == orig && !existing.closed.Load() {
			s.mu.Unlock()
			return existing
		}
		delete(s.conns, conid)
		existing.close()
	}
	s.mu.Unlock()

	origIP := orig.netIP()
	var target *net.UDPAddr
	if flags&udpgwFlagDNS != 0 {
		target = resolveUDPGWDNS()
	} else if err := checkDestIP(origIP); err != nil {
		// If a client leaks a private/router DNS IP (e.g. 192.168.1.1:53)
		// without setting UDPGW_CLIENT_FLAG_DNS, safely serve it via the
		// system DNS resolver instead of dropping DNS.
		if orig.port == 53 {
			target = resolveUDPGWDNS()
		} else {
			if debugAccounting {
				log.Printf("udpgw denied: user=%s dest=%s:%d: %v", s.username, origIP, orig.port, err)
			}
			return nil
		}
	} else {
		target = &net.UDPAddr{IP: origIP, Port: int(orig.port)}
	}

	network := "udp4"
	if target.IP.To4() == nil {
		network = "udp6"
	}
	pconn, err := net.DialUDP(network, nil, target)
	if err != nil {
		if debugAccounting {
			log.Printf("udpgw dial failed: user=%s target=%s: %v", s.username, target, err)
		}
		return nil
	}

	con := &udpgwConn{
		conid:    conid,
		origAddr: orig,
		pconn:    pconn,
	}
	con.lastUsed.Store(time.Now().UnixNano())

	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		con.close()
		return nil
	}
	if prev, ok := s.conns[conid]; ok {
		delete(s.conns, conid)
		prev.close()
	}
	for len(s.conns) >= udpgwMaxConns {
		var oldestID uint16
		var oldestTS int64
		first := true
		for id, c := range s.conns {
			ts := c.lastUsed.Load()
			if first || ts < oldestTS {
				oldestID = id
				oldestTS = ts
				first = false
			}
		}
		if first {
			break
		}
		victim := s.conns[oldestID]
		delete(s.conns, oldestID)
		victim.close()
	}
	s.conns[conid] = con
	s.wg.Add(1)
	s.mu.Unlock()

	go s.readLoop(con)
	return con
}

func (s *udpgwSession) readLoop(con *udpgwConn) {
	defer s.wg.Done()
	defer func() {
		con.close()
		s.mu.Lock()
		if s.conns[con.conid] == con {
			delete(s.conns, con.conid)
		}
		s.mu.Unlock()
	}()

	addrLen := 6
	var respFlags uint8
	if con.origAddr.isIPv6 {
		addrLen = 18
		respFlags = udpgwFlagIPv6
	}
	hdrLen := 2 + 3 + addrLen
	buf := make([]byte, hdrLen+udpgwMaxPayload)

	for {
		_ = con.pconn.SetReadDeadline(time.Now().Add(udpgwConnIdleTime))
		n, err := con.pconn.Read(buf[hdrLen:])
		if err != nil {
			return
		}
		con.lastUsed.Store(time.Now().UnixNano())
		if n > 0 && s.trackers != nil {
			s.trackers.AddBytes(s.username, uint64(n))
		}

		pktLen := 3 + addrLen + n
		if pktLen > 65535 {
			continue
		}
		binary.LittleEndian.PutUint16(buf[0:2], uint16(pktLen))
		buf[2] = respFlags
		binary.LittleEndian.PutUint16(buf[3:5], con.conid)
		if con.origAddr.isIPv6 {
			copy(buf[5:21], con.origAddr.ip[:16])
			binary.BigEndian.PutUint16(buf[21:23], con.origAddr.port)
		} else {
			copy(buf[5:9], con.origAddr.ip[:4])
			binary.BigEndian.PutUint16(buf[9:11], con.origAddr.port)
		}

		if err := s.writeFrame(buf[:hdrLen+n]); err != nil {
			_ = s.rw.Close()
			return
		}
	}
}

func (s *udpgwSession) writeFrame(p []byte) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	for len(p) > 0 {
		n, err := s.rw.Write(p)
		if err != nil {
			return err
		}
		p = p[n:]
	}
	return nil
}

func (s *udpgwSession) closeAll() {
	s.mu.Lock()
	s.closed = true
	conns := make([]*udpgwConn, 0, len(s.conns))
	for id, c := range s.conns {
		conns = append(conns, c)
		delete(s.conns, id)
	}
	s.mu.Unlock()
	for _, c := range conns {
		c.close()
	}
	s.wg.Wait()
}
