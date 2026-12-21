package packageapp

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"time"
)

const downloadName = "Highwire-Mac.zip"

// Reserve space once. Growing a full city archive by doubling its backing
// array would briefly require several times the size of the download.
type archiveBuffer struct {
	data bytes.Buffer
	ctx  context.Context
}

func (b *archiveBuffer) Write(data []byte) (int, error) {
	if err := b.ctx.Err(); err != nil {
		return 0, err
	}
	if len(data) > b.data.Available() {
		return 0, errors.New("ZIP exceeds reserved memory")
	}
	return b.data.Write(data)
}

// Serve takes one immutable snapshot and announces its URL only after the
// complete ZIP and checksum are available. Cancel ctx to stop the listener.
func (p *Plan) Serve(ctx context.Context, ready func(url, digest string, size int)) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	// Allow for deflate overhead, two copies of every name, local and
	// central headers, data descriptors and the final directory record.
	reserve := p.Size + p.Size/100 + 128
	for _, it := range p.items {
		reserve += int64(256 + 2*len(it.name))
	}
	if reserve < 0 || int64(int(reserve)) != reserve {
		return errors.New("ZIP is too large for this platform")
	}
	buf := archiveBuffer{ctx: ctx}
	buf.data.Grow(int(reserve))
	hash := sha256.New()
	if err := p.writeZIP(io.MultiWriter(&buf, hash)); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	digest := fmt.Sprintf("%x", hash.Sum(nil))
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	defer listener.Close()
	addr := listener.Addr().String()
	server := &http.Server{
		Handler:           downloadHandler(addr, buf.data.Bytes(), digest),
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       30 * time.Second,
		MaxHeaderBytes:    16 << 10,
	}
	done := make(chan error, 1)
	go func() { done <- server.Serve(listener) }()
	ready("http://"+addr+"/"+downloadName, digest, buf.data.Len())
	select {
	case err = <-done:
		return err
	case <-ctx.Done():
	}
	wait, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if server.Shutdown(wait) != nil {
		server.Close()
	}
	if err = <-done; errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func downloadHandler(addr string, archive []byte, digest string) http.Handler {
	checksum := []byte(digest + "  " + downloadName + "\n")
	checksumTag := fmt.Sprintf("%x", sha256.Sum256(checksum))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Cache-Control", "private, no-store")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Cross-Origin-Resource-Policy", "same-origin")
		if origin := r.Header.Get("Origin"); r.Host != addr || (origin != "" && origin != "http://"+addr) {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			h.Set("Allow", "GET, HEAD")
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		var data []byte
		var name, tag string
		switch r.URL.EscapedPath() {
		case "/" + downloadName:
			name, data, tag = downloadName, archive, digest
			h.Set("Content-Type", "application/zip")
		case "/" + downloadName + ".sha256":
			name, data, tag = downloadName+".sha256", checksum, checksumTag
			h.Set("Content-Type", "text/plain; charset=utf-8")
		default:
			http.NotFound(w, r)
			return
		}
		h.Set("ETag", `"`+tag+`"`)
		h.Set("Content-Disposition", `attachment; filename="`+name+`"`)
		// Each request gets a separate seek position for concurrent resumes.
		http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(data))
	})
}
