package main

import (
	"bytes"
	"encoding/binary"
	"io"
	"net"
	"testing"
	"time"
)

func buildUDPGWFrameIPv4(flags uint8, conid uint16, ip net.IP, port uint16, payload []byte) []byte {
	ip4 := ip.To4()
	bodyLen := 3 + 6 + len(payload)
	out := make([]byte, 2+bodyLen)
	binary.LittleEndian.PutUint16(out[0:2], uint16(bodyLen))
	out[2] = flags
	binary.LittleEndian.PutUint16(out[3:5], conid)
	copy(out[5:9], ip4)
	binary.BigEndian.PutUint16(out[9:11], port)
	copy(out[11:], payload)
	return out
}

func TestIsUDPGWTarget(t *testing.T) {
	if !isUDPGWTarget("127.0.0.1", 7300) {
		t.Fatal("127.0.0.1:7300 must match UDPGW")
	}
	if !isUDPGWTarget("localhost", 7200) {
		t.Fatal("localhost:7200 must match UDPGW")
	}
	if isUDPGWTarget("127.0.0.1", 9222) {
		t.Fatal("127.0.0.1:9222 must NOT match UDPGW")
	}
	if isUDPGWTarget("8.8.8.8", 7300) {
		t.Fatal("public IP:7300 must NOT match UDPGW")
	}
}

func TestUDPGWRoundTripAndAccounting(t *testing.T) {
	allowPrivateDest = true
	defer func() { allowPrivateDest = false }()

	// Start a local UDP echo server.
	udpConn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 0})
	if err != nil {
		t.Fatal(err)
	}
	defer udpConn.Close()
	echoAddr := udpConn.LocalAddr().(*net.UDPAddr)

	go func() {
		buf := make([]byte, 2048)
		for {
			n, raddr, err := udpConn.ReadFromUDP(buf)
			if err != nil {
				return
			}
			_, _ = udpConn.WriteToUDP(append([]byte("pong:"), buf[:n]...), raddr)
		}
	}()

	clientSide, serverSide := net.Pipe()
	defer clientSide.Close()

	trackers := NewTrackerRegistry()
	done := make(chan struct{})
	go func() {
		defer close(done)
		serveUDPGW(serverSide, "u1", trackers)
	}()

	// Send keepalive first (must be ignored cleanly).
	ka := make([]byte, 5)
	binary.LittleEndian.PutUint16(ka[0:2], 3)
	ka[2] = udpgwFlagKeepalive
	binary.LittleEndian.PutUint16(ka[3:5], 7)
	if _, err := clientSide.Write(ka); err != nil {
		t.Fatal(err)
	}

	// Send real UDP datagram over conid=42.
	msg := []byte("hello-udp")
	frame := buildUDPGWFrameIPv4(0, 42, echoAddr.IP, uint16(echoAddr.Port), msg)
	if _, err := clientSide.Write(frame); err != nil {
		t.Fatal(err)
	}

	_ = clientSide.SetReadDeadline(time.Now().Add(3 * time.Second))
	var lenBuf [2]byte
	if _, err := io.ReadFull(clientSide, lenBuf[:]); err != nil {
		t.Fatalf("read reply len: %v", err)
	}
	rlen := int(binary.LittleEndian.Uint16(lenBuf[:]))
	rbuf := make([]byte, rlen)
	if _, err := io.ReadFull(clientSide, rbuf); err != nil {
		t.Fatalf("read reply body: %v", err)
	}
	if rbuf[0] != 0 {
		t.Fatalf("unexpected flags: %d", rbuf[0])
	}
	if gotID := binary.LittleEndian.Uint16(rbuf[1:3]); gotID != 42 {
		t.Fatalf("conid = %d, want 42", gotID)
	}
	if gotPort := binary.BigEndian.Uint16(rbuf[7:9]); gotPort != uint16(echoAddr.Port) {
		t.Fatalf("port = %d, want %d", gotPort, echoAddr.Port)
	}
	wantPayload := []byte("pong:hello-udp")
	if !bytes.Equal(rbuf[9:], wantPayload) {
		t.Fatalf("payload = %q, want %q", rbuf[9:], wantPayload)
	}

	stats := trackers.SnapshotAndReset()
	wantBytes := uint64(len(msg) + len(wantPayload))
	if stats["u1"] != wantBytes {
		t.Fatalf("counted bytes = %d, want %d", stats["u1"], wantBytes)
	}

	_ = clientSide.Close()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("serveUDPGW did not exit cleanly")
	}
}

func TestUDPGWBlocksPrivateNonDNSAndAllowsDNSFlag(t *testing.T) {
	// Start a mock DNS server on loopback while allowPrivateDest is FALSE!
	dnsConn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 0})
	if err != nil {
		t.Fatal(err)
	}
	defer dnsConn.Close()
	udpgwTestDNSAddr = dnsConn.LocalAddr().(*net.UDPAddr)
	defer func() { udpgwTestDNSAddr = nil }()

	go func() {
		buf := make([]byte, 512)
		for {
			n, raddr, err := dnsConn.ReadFromUDP(buf)
			if err != nil {
				return
			}
			_, _ = dnsConn.WriteToUDP(append([]byte("dns:"), buf[:n]...), raddr)
		}
	}()

	// Also start a private non-DNS listener that MUST NOT receive anything.
	secretConn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 0})
	if err != nil {
		t.Fatal(err)
	}
	defer secretConn.Close()
	secretPort := uint16(secretConn.LocalAddr().(*net.UDPAddr).Port)
	secretHit := make(chan struct{}, 1)
	go func() {
		buf := make([]byte, 64)
		if _, _, err := secretConn.ReadFromUDP(buf); err == nil {
			secretHit <- struct{}{}
		}
	}()

	clientSide, serverSide := net.Pipe()
	defer clientSide.Close()
	go serveUDPGW(serverSide, "u2", nil)

	// 1) Attempt to hit 127.0.0.1:secretPort via UDPGW -> must be blocked.
	bad := buildUDPGWFrameIPv4(0, 1, net.IPv4(127, 0, 0, 1), secretPort, []byte("probe"))
	if _, err := clientSide.Write(bad); err != nil {
		t.Fatal(err)
	}

	// 2) Send DNS query (UDPGW_CLIENT_FLAG_DNS) with fake origAddr 8.8.8.8:53 -> must succeed
	// and reply must carry origAddr 8.8.8.8:53.
	q := buildUDPGWFrameIPv4(udpgwFlagDNS, 2, net.IPv4(8, 8, 8, 8), 53, []byte("q"))
	if _, err := clientSide.Write(q); err != nil {
		t.Fatal(err)
	}

	_ = clientSide.SetReadDeadline(time.Now().Add(3 * time.Second))
	var lenBuf [2]byte
	if _, err := io.ReadFull(clientSide, lenBuf[:]); err != nil {
		t.Fatalf("read dns reply len: %v", err)
	}
	rbuf := make([]byte, binary.LittleEndian.Uint16(lenBuf[:]))
	if _, err := io.ReadFull(clientSide, rbuf); err != nil {
		t.Fatalf("read dns reply: %v", err)
	}
	if !net.IP(rbuf[3:7]).Equal(net.IPv4(8, 8, 8, 8)) {
		t.Fatalf("origAddr IP = %v, want 8.8.8.8", net.IP(rbuf[3:7]))
	}
	if !bytes.Equal(rbuf[9:], []byte("dns:q")) {
		t.Fatalf("dns reply payload = %q", rbuf[9:])
	}

	select {
	case <-secretHit:
		t.Fatal("private UDP port should have been blocked by checkDestIP")
	case <-time.After(100 * time.Millisecond):
	}
}
