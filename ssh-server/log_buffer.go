package main

import (
	"strings"
	"sync"
)

type logRingBuffer struct {
	mu    sync.Mutex
	lines []string
	max   int
	rest  string
}

var sshLogBuffer = &logRingBuffer{max: 500}

func (b *logRingBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	text := b.rest + string(p)
	parts := strings.Split(text, "\n")
	b.rest = parts[len(parts)-1]
	for _, line := range parts[:len(parts)-1] {
		line = strings.TrimRight(line, "\r")
		if line == "" {
			continue
		}
		b.lines = append(b.lines, line)
		if len(b.lines) > b.max {
			b.lines = append([]string{}, b.lines[len(b.lines)-b.max:]...)
		}
	}
	return len(p), nil
}

func (b *logRingBuffer) Lines() []string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return append([]string{}, b.lines...)
}
