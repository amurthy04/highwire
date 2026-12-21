// Package packageapp creates a self-contained, offline Apple Silicon ZIP.
// Only the two game asset directories and explicit release files are included.
package packageapp

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	_ "embed"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

//go:embed Info.plist
var plist []byte

//go:embed Start-Here.txt
var notes []byte

const contents = "Highwire/Highwire.app/Contents/"
const resources = contents + "Resources/"
const executable = contents + "MacOS/Highwire"

var required = []string{
	"dist/index.html", "server.mjs", "public/icon.svg",
	"public/geo/index.bin", "public/geo/places.bin", "public/geo/streets.bin",
	"public/hero/suit.glb", "public/hero/suit.ao", "public/hero/suit.lod",
	"public/combat/doom.rig", "public/combat/sentry.rig", "public/combat/switchback.rig",
	"public/combat/tempest.rig", "public/combat/murmuration.rig",
	"public/city/midtown.gi", "public/city/midtown.scatter", "public/city/stone.webp", "public/city/masonry.webp",
	"public/world/canary.ibl", "public/street/people.hwc", "public/roofs/index.json", "public/elevation/index.json",
	"public/audio/music.mp3", "public/audio/action.mp3", "public/audio/world.mp3",
	"public/credits.txt", "public/geo/credits.txt", "public/audio/credits.txt",
	"public/combat/CREDITS.txt", "public/fonts/OpenSans-LICENSE.txt",
}

type item struct {
	name string
	file string
	info fs.FileInfo
	data []byte
}

type Plan struct {
	items []item
	Size  int64
}

func (p *Plan) Count() int { return len(p.items) }

func Prepare(repo, launcher, license string) (*Plan, error) {
	binary, err := os.ReadFile(launcher)
	if err != nil {
		return nil, err
	}
	if err = VerifyLauncher(binary); err != nil {
		return nil, err
	}
	emblem, err := icon()
	if err != nil {
		return nil, err
	}
	p := &Plan{items: []item{
		{name: "Highwire/Start Here.txt", data: notes},
		{name: contents + "Info.plist", data: plist},
		{name: executable, data: binary},
		{name: resources + "Highwire.icns", data: emblem},
	}}
	for _, it := range p.items {
		p.Size += int64(len(it.data))
	}
	paths := make(map[string]string)
	add := func(filename, relative string) error {
		info, err := os.Lstat(filename)
		if err != nil {
			return err
		}
		key := strings.ToLower(relative)
		if prev, ok := paths[key]; ok {
			return fmt.Errorf("Mac path collision between %s and %s", prev, relative)
		}
		paths[key] = relative
		if info.IsDir() && (relative == "dist" || relative == "public" || strings.HasPrefix(relative, "dist/") || strings.HasPrefix(relative, "public/")) {
			paths[key] = relative + "/"
			return nil
		}
		if !info.Mode().IsRegular() || info.Size() == 0 {
			return fmt.Errorf("expected a nonempty regular file at %s", filename)
		}
		p.items = append(p.items, item{name: resources + relative, file: filename, info: info})
		p.Size += info.Size()
		return nil
	}
	if err = add(license, "Go-LICENSE.txt"); err != nil {
		return nil, err
	}
	if err = add(filepath.Join(repo, "server.mjs"), "server.mjs"); err != nil {
		return nil, err
	}
	for _, folder := range []string{"dist", "public"} {
		err = filepath.WalkDir(filepath.Join(repo, folder), func(filename string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if d.Name() == ".DS_Store" && d.Type().IsRegular() {
				return nil
			}
			if strings.HasPrefix(d.Name(), ".") || strings.ContainsAny(d.Name(), "\\:\n\r\x00") {
				return fmt.Errorf("unexpected hidden or unsafe asset name in %s", filename)
			}
			relative, err := filepath.Rel(repo, filename)
			if err != nil {
				return err
			}
			return add(filename, filepath.ToSlash(relative))
		})
		if err != nil {
			return nil, err
		}
	}
	for _, name := range required {
		if paths[strings.ToLower(name)] != name {
			return nil, fmt.Errorf("missing required release file %s", name)
		}
	}
	if err = checkRenderData(repo); err != nil {
		return nil, err
	}
	page, err := os.ReadFile(filepath.Join(repo, "dist", "index.html"))
	if err != nil {
		return nil, err
	}
	if !bytes.Contains(page, []byte("</body>")) || len(page) > 1<<20 {
		return nil, errors.New("invalid dist/index.html")
	}
	hasScript := false
	links := regexp.MustCompile(`(?:src|href)=["']([^"']+)["']`).FindAllSubmatch(page, -1)
	for _, m := range links {
		url := string(m[1])
		if !strings.HasPrefix(url, "/") || strings.HasPrefix(url, "//") {
			return nil, fmt.Errorf("expected a local asset URL in index.html, found %q", url)
		}
		found := false
		for _, folder := range []string{"dist", "public"} {
			if paths[strings.ToLower(folder+url)] == folder+url {
				found = true
			}
		}
		if !found {
			return nil, fmt.Errorf("missing asset %s referenced by index.html", url)
		}
		if strings.HasPrefix(url, "/assets/") && strings.HasSuffix(url, ".js") {
			hasScript = true
		}
	}
	if !hasScript {
		return nil, errors.New("build the game with npm run build first")
	}
	return p, nil
}

// Do not stage a second full copy of the map. Stream files directly, preserving
// the executable bit for Archive Utility and skipping recompression of tiles.
func (it item) write(w *zip.Writer) error {
	h := &zip.FileHeader{Name: it.name, Method: zip.Store, Modified: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)}
	h.SetMode(0644)
	if it.name == executable {
		h.SetMode(0755)
	}
	if it.info != nil {
		h.Modified = it.info.ModTime().UTC()
	}
	switch path.Ext(it.name) {
	case ".txt", ".plist", ".html", ".js", ".mjs", ".json", ".css", ".svg", ".rig", ".glb", "":
		h.Method = zip.Deflate
	}
	out, err := w.CreateHeader(h)
	if err != nil {
		return err
	}
	if it.file == "" {
		_, err = out.Write(it.data)
		return err
	}
	src, err := os.Open(it.file)
	if err != nil {
		return err
	}
	defer src.Close()
	info, err := src.Stat()
	if err != nil {
		return err
	}
	if !os.SameFile(info, it.info) || info.Size() != it.info.Size() || !info.ModTime().Equal(it.info.ModTime()) {
		return fmt.Errorf("asset changed during packaging: %s", it.file)
	}
	n, err := io.Copy(out, src)
	if err == nil && n != it.info.Size() {
		return io.ErrUnexpectedEOF
	}
	return err
}

func (p *Plan) writeZIP(w io.Writer) error {
	z := zip.NewWriter(w)
	for _, it := range p.items {
		if err := it.write(z); err != nil {
			return fmt.Errorf("%s: %w", it.name, err)
		}
	}
	return z.Close()
}

func (p *Plan) Save(filename string) (string, error) {
	dir := filepath.Dir(filename)
	out, err := os.CreateTemp(dir, ".highwire-*.zip")
	if err != nil {
		return "", err
	}
	defer os.Remove(out.Name())
	hash := sha256.New()
	err = p.writeZIP(io.MultiWriter(out, hash))
	if e := out.Close(); err == nil {
		err = e
	}
	if err != nil {
		return "", err
	}
	digest := fmt.Sprintf("%x", hash.Sum(nil))
	checksum, err := os.CreateTemp(dir, ".highwire-*.sha256")
	if err != nil {
		return "", err
	}
	defer os.Remove(checksum.Name())
	_, err = fmt.Fprintf(checksum, "%s  %s\n", digest, filepath.Base(filename))
	if e := checksum.Close(); err == nil {
		err = e
	}
	if err != nil {
		return "", err
	}
	if err = os.Rename(out.Name(), filename); err != nil {
		return "", err
	}
	if err = os.Rename(checksum.Name(), filename+".sha256"); err != nil {
		return "", err
	}
	return digest, nil
}
