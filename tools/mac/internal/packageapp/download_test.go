package packageapp

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"
)

func TestServeDownloads(t *testing.T) {
	// Exercise real loopback requests with a small binary and a deflated file.
	dir := t.TempDir()
	asset := filepath.Join(dir, "tile.bin")
	if err := os.WriteFile(asset, bytes.Repeat([]byte{0, 1, 255}, 8192), 0600); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(asset)
	if err != nil {
		t.Fatal(err)
	}
	p := Plan{
		items: []item{
			{name: "Highwire/Start Here.txt", data: notes},
			{name: resources + "public/tile.bin", file: asset, info: info},
		},
		Size: info.Size() + int64(len(notes)),
	}
	var want bytes.Buffer
	if err := p.writeZIP(&want); err != nil {
		t.Fatal(err)
	}
	type announcement struct {
		url, digest string
		size        int
	}
	ready := make(chan announcement, 1)
	done := make(chan error, 1)
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	go func() {
		done <- p.Serve(ctx, func(link, digest string, size int) {
			ready <- announcement{link, digest, size}
		})
	}()
	var got announcement
	select {
	case got = <-ready:
	case err := <-done:
		t.Fatalf("server did not start: %v", err)
	case <-time.After(5 * time.Second):
		t.Fatal("download not ready")
	}
	u, err := url.Parse(got.url)
	if err != nil || u.Scheme != "http" || u.Hostname() != "127.0.0.1" || u.Port() == "" || u.Path != "/Highwire-Mac.zip" {
		t.Fatalf("unexpected download URL %q", got.url)
	}
	digest := fmt.Sprintf("%x", sha256.Sum256(want.Bytes()))
	if got.digest != digest || got.size != want.Len() {
		t.Fatalf("wrong announcement %+v", got)
	}
	// A later game rebuild must not alter resumable transfers.
	if err := os.WriteFile(asset, []byte("changed"), 0600); err != nil {
		t.Fatal(err)
	}
	client := &http.Client{Timeout: 5 * time.Second}
	defer client.CloseIdleConnections()
	request := func(method, path string, status int, headers ...string) (http.Header, []byte) {
		t.Helper()
		req, err := http.NewRequest(method, "http://"+u.Host+path, nil)
		if err != nil {
			t.Fatal(err)
		}
		for i := 0; i < len(headers); i += 2 {
			if headers[i] == "Host" {
				req.Host = headers[i+1]
			} else {
				req.Header.Set(headers[i], headers[i+1])
			}
		}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		body, err := io.ReadAll(res.Body)
		if err != nil || res.StatusCode != status {
			t.Fatalf("%s %s got %d, want %d: %v", method, path, res.StatusCode, status, err)
		}
		return res.Header, body
	}
	h, body := request("HEAD", u.Path, 200)
	etag := `"` + digest + `"`
	if len(body) != 0 || h.Get("Content-Length") != strconv.Itoa(want.Len()) || h.Get("ETag") != etag ||
		h.Get("Accept-Ranges") != "bytes" || h.Get("Content-Type") != "application/zip" ||
		h.Get("Content-Disposition") != `attachment; filename="Highwire-Mac.zip"` {
		t.Fatalf("bad download headers %v", h)
	}
	_, body = request("GET", u.Path, 200)
	if !bytes.Equal(body, want.Bytes()) {
		t.Fatal("served ZIP differs from package output")
	}
	h, body = request("GET", u.Path+".sha256", 200)
	if string(body) != digest+"  Highwire-Mac.zip\n" || h.Get("ETag") != fmt.Sprintf(`"%x"`, sha256.Sum256(body)) {
		t.Fatal("bad checksum or checksum ETag")
	}
	request("GET", u.Path, 304, "If-None-Match", etag)
	h, body = request("GET", u.Path, 206, "Range", "bytes=4-127", "If-Range", etag)
	if !bytes.Equal(body, want.Bytes()[4:128]) || h.Get("Content-Range") != fmt.Sprintf("bytes 4-127/%d", want.Len()) {
		t.Fatalf("bad partial download %v", h)
	}
	_, body = request("GET", u.Path, 206, "Range", "bytes=-22")
	if !bytes.Equal(body, want.Bytes()[want.Len()-22:]) {
		t.Fatal("bad ZIP tail")
	}
	request("GET", u.Path, 416, "Range", "bytes=999999-")
	request("GET", u.Path, 403, "Host", "example.invalid")
	request("GET", u.Path, 403, "Origin", "https://example.invalid")
	request("POST", u.Path, 405)
	for _, path := range []string{"/", "/tile.bin", "/server.mjs", "/%2e%2e/Highwire-Mac.zip", u.Path + "/"} {
		request("GET", path, 404)
	}
	stop()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(6 * time.Second):
		t.Fatal("server did not shut down")
	}
	if resp, err := client.Get(got.url); err == nil {
		resp.Body.Close()
		t.Fatal("server still accepting requests after shutdown")
	}
}

func TestServeNeverAnnouncesFailedArchive(t *testing.T) {
	p := Plan{items: []item{{name: "missing", file: filepath.Join(t.TempDir(), "missing")}}}
	ready := func(string, string, int) { t.Fatal("announced a failed archive") }
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := p.Serve(ctx, ready); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected missing input, got %v", err)
	}
	cancel()
	if err := p.Serve(ctx, ready); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected cancellation, got %v", err)
	}
}
