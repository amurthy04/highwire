package main

import (
	"net"
	"strings"
	"testing"

	"highwire.local/mac/internal/app"
)

func TestFixedOriginAndBusyPort(t *testing.T) {
	if app.DefaultAddress != "127.0.0.1:49271" {
		t.Fatal("unexpected change to browser save origin")
	}
	fixture, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer fixture.Close()
	addr := fixture.Addr().String()
	conflict, err := net.Listen("tcp4", addr)
	if err == nil {
		conflict.Close()
		t.Fatal("unexpected port reuse")
	}
	message := bindError(addr, err)
	for _, want := range []string{addr, "Close any other Highwire tabs", "Terminal launcher", "wait five seconds"} {
		if !strings.Contains(message, want) {
			t.Fatalf("missing busy-port guidance: %s", message)
		}
	}
}
