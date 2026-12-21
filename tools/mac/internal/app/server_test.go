package app

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"
)

func fixture(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	for filename, body := range map[string]string{
		"dist/index.html":              `<html><body><script type="module" src="/assets/game-234abCDE.js"></script></body></html>`,
		"dist/assets/game-234abCDE.js": "console.log('ready')",
		"dist/style.css":               "body{}",
		"public/region.bin":            "\x1f\x8b12345678",
		"public/city.gi":               "lighting",
		"public/city/midtown.scatter":  "\x1f\x8bscatter",
		"public/hero/suit.lod":         "LOD1fixture",
		"public/hero/suit.ao":          "HAO1fixture",
		"public/asset.glb":             "gltf",
		"public/music.mp3":             "soundtrack",
		"public/credits.txt":           "artist",
		"public/.hidden":               "hidden",
		"server.mjs":                   "server",
	} {
		p := filepath.Join(root, filename)
		if err := os.MkdirAll(filepath.Dir(p), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink("../server.mjs", filepath.Join(root, "public", "outside")); err != nil {
		t.Fatal(err)
	}
	return root
}

func httpFixture(t *testing.T) (*Game, *httptest.Server, <-chan struct{}) {
	t.Helper()
	stopped := make(chan struct{}, 1)
	s := httptest.NewUnstartedServer(nil)
	g, err := Open(fixture(t), s.Listener.Addr().String(), func() {
		select {
		case stopped <- struct{}{}:
		default:
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	g.life.grace = 100 * time.Millisecond
	s.Config.Handler = g
	s.Start()
	t.Cleanup(func() { s.CloseClientConnections(); s.Close(); g.Close() })
	return g, s, stopped
}

func request(t *testing.T, s *httptest.Server, method, url string, status int, headers ...string) (http.Header, string) {
	t.Helper()
	req, err := http.NewRequest(method, s.URL+url, nil)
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
	res, err := s.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != status {
		t.Fatalf("%s %s got %d, want %d", method, url, res.StatusCode, status)
	}
	return res.Header, string(b)
}

func TestOfflineHTTP(t *testing.T) {
	g, s, _ := httpFixture(t)
	if !Running(g.address) {
		t.Fatal("launcher status missing")
	}
	for _, url := range []string{"/", "/index.html?test=1"} {
		h, b := request(t, s, "GET", url, 200)
		if h.Get("Cache-Control") != "no-store" || !strings.Contains(b, scriptPath) || strings.Contains(b, g.live) {
			t.Fatal("incorrect launch page")
		}
	}
	h, b := request(t, s, "GET", scriptPath, 200)
	if !strings.HasPrefix(h.Get("Content-Type"), "text/javascript") || !strings.Contains(b, g.live) {
		t.Fatal("incorrect tab tracker")
	}
	h, b = request(t, s, "GET", "/assets/game-234abCDE.js", 200, "Origin", s.URL, "Sec-Fetch-Site", "same-origin")
	if !strings.Contains(h.Get("Cache-Control"), "immutable") || !strings.Contains(b, "ready") {
		t.Fatal("bad asset cache")
	}
	for url, mime := range map[string]string{"/style.css": "text/css", "/city.gi": "application/octet-stream", "/music.mp3": "audio/mpeg", "/asset.glb": "model/gltf-binary", "/credits.txt": "text/plain"} {
		h, b = request(t, s, "HEAD", url, 200)
		if !strings.HasPrefix(h.Get("Content-Type"), mime) || h.Get("Content-Length") == "" || b != "" {
			t.Fatalf("invalid headers for %s", url)
		}
	}
	for url, want := range map[string]string{"/city/midtown.scatter": "\x1f\x8bscatter", "/hero/suit.lod": "LOD1fixture", "/hero/suit.ao": "HAO1fixture"} {
		h, b = request(t, s, "GET", url, 200)
		if h.Get("Content-Type") != "application/octet-stream" || h.Get("Content-Encoding") != "" || b != want {
			t.Fatalf("modified renderer input %s", url)
		}
	}
	h, b = request(t, s, "GET", "/region.bin?version=2", 200)
	if b != "\x1f\x8b12345678" || h.Get("Content-Encoding") != "" || h.Get("ETag") == "" {
		t.Fatalf("region data changed: %q", b)
	}
	request(t, s, "GET", "/region.bin", 304, "If-None-Match", h.Get("ETag"))
	h, b = request(t, s, "GET", "/region.bin", 206, "Range", "bytes=2-4")
	if b != "123" || h.Get("Content-Range") != "bytes 2-4/10" {
		t.Fatal("bad region byte range")
	}
	_, b = request(t, s, "GET", "/region.bin", 206, "Range", "bytes=-3")
	if b != "678" {
		t.Fatal("bad suffix range")
	}
	request(t, s, "GET", "/region.bin", 200, "Range", "bytes=1-", "If-Range", `"old"`)
	request(t, s, "GET", "/region.bin", 416, "Range", "bytes=30-40")
	request(t, s, "GET", "/region.bin", 416, "Range", "bytes=1-1,4-6")
}

func TestRejectForeignAndUnsafeRequests(t *testing.T) {
	_, s, _ := httpFixture(t)
	for _, url := range []string{"/server.mjs", "/%2e%2e/server.mjs", "//region.bin", "/outside", "/.hidden", "/assets/", "/assets", "/x%5Cfoo", "/x%00", "/not-here", livePath + "anything"} {
		request(t, s, "GET", url, 404)
	}
	request(t, s, "POST", "/", 405)
	request(t, s, "GET", "/", 403, "Host", "example.invalid")
	request(t, s, "GET", "/", 403, "Origin", "https://example.invalid")
	request(t, s, "GET", "/", 403, "Sec-Fetch-Site", "cross-site")
	if Running("0.0.0.0:1234") {
		t.Fatal("accepted an outside listener")
	}
	if _, err := Open(fixture(t), "0.0.0.0:49271", func() {}); err == nil {
		t.Fatal("accepted non-loopback host")
	}
	impostor := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, s.URL+statusPath, 302) }))
	defer impostor.Close()
	if Running(impostor.Listener.Addr().String()) {
		t.Fatal("followed a redirect to the genuine launcher")
	}
}

func TestTabsRefreshAndQuit(t *testing.T) {
	g, s, quit := httpFixture(t)
	connect := func() io.ReadCloser {
		r, err := http.NewRequest("GET", s.URL+g.live, nil)
		if err != nil {
			t.Fatal(err)
		}
		r.Header.Set("Accept", "text/event-stream")
		resp, err := s.Client().Do(r)
		if err != nil {
			t.Fatal(err)
		}
		if resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "text/event-stream" {
			t.Fatalf("bad tab connection %v", resp.Status)
		}
		return resp.Body
	}
	a, b := connect(), connect()
	a.Close()
	select {
	case <-quit:
		t.Fatal("stopped with a second tab open")
	case <-time.After(g.life.grace * 2):
	}
	b.Close()
	c := connect()
	select {
	case <-quit:
		t.Fatal("stopped on refresh")
	case <-time.After(g.life.grace * 2):
	}
	c.Close()
	select {
	case <-quit:
	case <-time.After(2 * time.Second):
		t.Fatal("app stayed open after last tab closed")
	}
}

func TestBrowserFailureReturnsError(t *testing.T) {
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	want := errors.New("no default browser")
	if err = Run(context.Background(), l, fixture(t), func(string) error { return want }); !errors.Is(err, want) {
		t.Fatalf("expected browser launch failure, got %v", err)
	}
	if Running(l.Addr().String()) {
		t.Fatal("server still running")
	}
}

func TestNativeHeadless(t *testing.T) {
	binary := os.Getenv("HIGHWIRE_TEST_NATIVE")
	if binary == "" {
		t.Skip("run sh tools/mac/build.sh check to exercise the native binary")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, binary, "-root", fixture(t), "--no-open", "-test-port")
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if cmd.ProcessState == nil {
			cancel()
			cmd.Wait()
		}
		if t.Failed() {
			t.Log(stderr.String())
		}
	}()
	line, err := bufio.NewReader(stdout).ReadString('\n')
	if err != nil {
		t.Fatal(err)
	}
	match := regexp.MustCompile(`^Highwire is running at http://(127\.0\.0\.1:[0-9]+)/\n$`).FindStringSubmatch(line)
	if len(match) != 2 || !Running(match[1]) {
		t.Fatalf("native server unavailable on %q", line)
	}
	if err = cmd.Process.Signal(os.Interrupt); err != nil {
		t.Fatal(err)
	}
	if err = cmd.Wait(); err != nil {
		t.Fatal(err)
	}
	if Running(match[1]) {
		t.Fatal("server remained after interrupt")
	}
}

// Running only checks a listener on this machine. It ignores proxies, redirects
// and other applications' home pages. It never stops a conflicting service.
func Running(address string) bool {
	host, _, err := net.SplitHostPort(address)
	if err != nil || host != "127.0.0.1" {
		return false
	}
	c := http.Client{
		Transport:     &http.Transport{Proxy: nil, DisableKeepAlives: true},
		Timeout:       1200 * time.Millisecond,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	r, err := c.Head("http://" + address + statusPath)
	if err != nil {
		return false
	}
	defer r.Body.Close()
	return r.StatusCode == http.StatusNoContent && r.Header.Get("X-Highwire-Launcher") == signature
}
