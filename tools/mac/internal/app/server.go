// Package app serves only Highwire's offline assets on the IPv4 loopback interface.
package app

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// LocalStorage is tied to this exact scheme, IP and port. Never silently switch
// to a different port when a second program occupies this one.
const DefaultAddress = "127.0.0.1:49271"
const signature = "highwire-local-v1"
const statusPath = "/_highwire/ready"
const livePath = "/_highwire/live/"
const scriptPath = "/_highwire/launcher.js"

// Only a tab loaded from this particular launch can hold the server open.
// EventSource disconnects on tab or browser closure. The grace period covers
// refresh, a page restored from the browser cache and transient reconnects.
const tabClient = `(() => {
  let stream
  const connect = () => { stream ??= new EventSource("/_highwire/live/TOKEN") }
  window.addEventListener("pageshow", connect)
  window.addEventListener("pagehide", () => { stream?.close(); stream = null })
  connect()
})()`

type lifetime struct {
	mu      sync.Mutex
	active  int
	expires time.Time
	timer   *time.Timer
	grace   time.Duration
	stop    func()
}

func (l *lifetime) schedule(delay time.Duration) {
	l.expires = time.Now().Add(delay)
	if l.timer == nil {
		l.timer = time.AfterFunc(delay, func() {
			l.mu.Lock()
			defer l.mu.Unlock()
			// A timer callback might have been enqueued just before a refresh.
			if l.active == 0 && !time.Now().Before(l.expires) {
				l.stop()
			}
		})
	} else {
		l.timer.Reset(delay)
	}
}
func (l *lifetime) opened() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.active++
	l.timer.Stop()
}
func (l *lifetime) closed() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.active--
	if l.active == 0 {
		l.schedule(l.grace)
	}
}
func (l *lifetime) finish() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.timer.Stop()
}

type Game struct {
	roots   [2]*os.Root
	address string
	html    []byte
	client  string
	live    string
	life    lifetime
}

func Open(root, address string, quit func()) (*Game, error) {
	host, _, err := net.SplitHostPort(address)
	if err != nil || host != "127.0.0.1" {
		return nil, errors.New("Highwire only supports IPv4 loopback")
	}
	g := &Game{address: address}
	for i, folder := range [...]string{"dist", "public"} {
		g.roots[i], err = os.OpenRoot(filepath.Join(root, folder))
		if err != nil {
			for _, r := range g.roots {
				if r != nil {
					r.Close()
				}
			}
			return nil, fmt.Errorf("missing %s game folder: %w", folder, err)
		}
	}
	// Keep the on-disk build identical to the Node version. Only the app's
	// entry page has a small local tab-lifetime client inserted at runtime.
	index, err := g.roots[0].Open("index.html")
	if err == nil {
		g.html, err = io.ReadAll(io.LimitReader(index, 1<<20))
		index.Close()
	}
	if err != nil || !bytes.Contains(g.html, []byte("</body>")) {
		for _, r := range g.roots {
			r.Close()
		}
		return nil, errors.New("the game entry page is missing or invalid")
	}
	g.html = bytes.Replace(g.html, []byte("</body>"), []byte(`<script src="`+scriptPath+`"></script></body>`), 1)
	var entropy [16]byte
	rand.Read(entropy[:])
	token := hex.EncodeToString(entropy[:])
	g.live = livePath + token
	g.client = strings.Replace(tabClient, "TOKEN", token, 1)
	g.life.grace = 5 * time.Second
	g.life.stop = quit
	g.life.schedule(2 * time.Minute)
	return g, nil
}

func (g *Game) Close() {
	g.life.finish()
	for _, r := range g.roots {
		r.Close()
	}
}

func (g *Game) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Cross-Origin-Resource-Policy", "same-origin")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Cache-Control", "no-store")
	if !strings.EqualFold(r.Host, g.address) || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != "http://"+g.address) {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		h.Set("Allow", "GET, HEAD")
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	switch r.URL.Path {
	case statusPath:
		h.Set("X-Highwire-Launcher", signature)
		w.WriteHeader(http.StatusNoContent)
	case "/", "/index.html":
		h.Set("Content-Type", "text/html; charset=utf-8")
		http.ServeContent(w, r, "index.html", time.Time{}, bytes.NewReader(g.html))
	case scriptPath:
		h.Set("Content-Type", "text/javascript; charset=utf-8")
		http.ServeContent(w, r, "launcher.js", time.Time{}, strings.NewReader(g.client))
	case g.live:
		if r.Method != "GET" || !strings.Contains(r.Header.Get("Accept"), "text/event-stream") {
			http.NotFound(w, r)
			return
		}
		g.life.opened()
		defer g.life.closed()
		h.Set("Content-Type", "text/event-stream")
		ctl := http.NewResponseController(w)
		_ = ctl.SetWriteDeadline(time.Time{})
		if _, err := io.WriteString(w, "retry: 800\ndata: ready\n\n"); err != nil {
			return
		}
		if err := ctl.Flush(); err != nil {
			return
		}
		<-r.Context().Done()
	default:
		g.asset(w, r)
	}
}

var mimeByExtension = map[string]string{
	".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8",
	".txt": "text/plain; charset=utf-8", ".json": "application/json",
	".svg": "image/svg+xml", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
	".webp": "image/webp", ".woff": "font/woff", ".woff2": "font/woff2",
	".mp3": "audio/mpeg", ".glb": "model/gltf-binary", ".wasm": "application/wasm",
}

func validFile(s string) bool {
	if !fs.ValidPath(s) || s == "." || strings.Contains(s, "\\") {
		return false
	}
	for _, p := range strings.Split(s, "/") {
		if strings.HasPrefix(p, ".") {
			return false
		}
	}
	return strings.IndexFunc(s, func(r rune) bool { return r < 32 || r == 127 }) < 0
}

func (g *Game) asset(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/")
	if !validFile(name) {
		http.NotFound(w, r)
		return
	}
	for i, dir := range g.roots {
		f, err := dir.Open(name)
		if err != nil {
			continue
		}
		info, err := f.Stat()
		if err != nil || !info.Mode().IsRegular() {
			f.Close()
			continue
		}
		defer f.Close()
		h := w.Header()
		ext := strings.ToLower(path.Ext(name))
		mime := mimeByExtension[ext]
		// Region, elevation, character and light data stay compressed so
		// the game can validate each header before decoding it itself.
		if mime == "" {
			mime = "application/octet-stream"
		}
		h.Set("Content-Type", mime)
		h.Set("Cache-Control", "private, no-cache")
		if i == 0 && strings.HasPrefix(name, "assets/") && (ext == ".css" || ext == ".js") && strings.Contains(path.Base(name), "-") {
			h.Set("Cache-Control", "private, max-age=31536000, immutable")
		}
		h.Set("ETag", fmt.Sprintf(`"%x-%x"`, info.Size(), info.ModTime().UnixNano()))
		if strings.Contains(r.Header.Get("Range"), ",") {
			h.Set("Content-Range", fmt.Sprintf("bytes */%d", info.Size()))
			w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
			return
		}
		http.ServeContent(w, r, name, info.ModTime(), f)
		return
	}
	http.NotFound(w, r)
}

// Run owns the listener after a successful bind. Cancel also interrupts an
// outstanding tab stream during a user-initiated process shutdown.
func Run(ctx context.Context, l net.Listener, resources string, opened func(url string) error) error {
	defer l.Close()
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	addr := l.Addr().String()
	game, err := Open(resources, addr, cancel)
	if err != nil {
		return err
	}
	defer game.Close()
	server := &http.Server{
		Handler: game, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 45 * time.Second,
		WriteTimeout: 2 * time.Minute, MaxHeaderBytes: 32 << 10,
		BaseContext: func(net.Listener) context.Context { return ctx },
	}
	result := make(chan error, 1)
	go func() { result <- server.Serve(l) }()
	if err = opened("http://" + addr + "/"); err == nil {
		select {
		case err = <-result:
			server.Close()
			return err
		case <-ctx.Done():
		}
	}
	cancel()
	wait, done := context.WithTimeout(context.Background(), 2*time.Second)
	defer done()
	if server.Shutdown(wait) != nil {
		server.Close()
	}
	<-result
	return err
}
