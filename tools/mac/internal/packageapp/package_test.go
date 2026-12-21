package packageapp

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/xml"
	"fmt"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"highwire.local/mac/internal/app"
)

func release(t *testing.T) (repo, launcher, license string) {
	t.Helper()
	launcher = os.Getenv("HIGHWIRE_BINARY")
	if launcher == "" {
		t.Skip("run sh tools/mac/build.sh check to cross-compile the macOS launcher")
	}
	repo = t.TempDir()
	license = filepath.Join(repo, "LICENSE")
	write := func(name, data string) {
		p := filepath.Join(repo, name)
		if err := os.MkdirAll(filepath.Dir(p), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	for _, f := range required {
		write(f, "fixture")
	}
	glb, ao, lod := fixtureSuit()
	write("public/hero/suit.glb", string(glb))
	write("public/hero/suit.ao", string(ao))
	write("public/hero/suit.lod", string(lod))
	fixtureLighting(write)
	write("LICENSE", "license")
	write("dist/index.html", `<html><body><script type="module" src="/assets/game-abc12345.js"></script></body></html>`)
	write("dist/assets/game-abc12345.js", "game()")
	write("public/geo/d/55.bin", "\x1f\x8b\xab\xcd")
	write("public/.DS_Store", "not part of this game")
	write("work/not-for-release.txt", "outside release paths")
	return
}

func TestBundle(t *testing.T) {
	repo, launcher, license := release(t)
	p, err := Prepare(repo, launcher, license)
	if err != nil {
		t.Fatal(err)
	}
	out := filepath.Join(t.TempDir(), "Highwire-Mac.zip")
	digest, err := p.Save(out)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(out)
	if err != nil {
		t.Fatal(err)
	}
	sum, err := os.ReadFile(out + ".sha256")
	if err != nil || digest != fmt.Sprintf("%x", sha256.Sum256(raw)) || string(sum) != digest+"  Highwire-Mac.zip\n" {
		t.Fatal("incorrect ZIP checksum")
	}
	reader, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		t.Fatal(err)
	}
	files := map[string][]byte{}
	for _, f := range reader.File {
		if !strings.HasPrefix(f.Name, "Highwire/") || strings.Contains(f.Name, "..") || strings.Contains(f.Name, ".DS_Store") || strings.Contains(f.Name, "/work/") {
			t.Fatalf("unexpected release file %s", f.Name)
		}
		r, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		b, err := io.ReadAll(r) // also validates the ZIP entry CRC
		r.Close()
		if err != nil {
			t.Fatal(err)
		}
		if !f.Mode().IsRegular() || (f.Name == executable && f.Mode().Perm() != 0755) || (f.Name != executable && f.Mode().Perm() != 0644) {
			t.Fatalf("invalid permissions on %s", f.Name)
		}
		files[f.Name] = b
	}
	if len(files) != p.Count() {
		t.Fatal("duplicate or missing ZIP entry")
	}
	for _, f := range append([]string{"Go-LICENSE.txt", "Highwire.icns", "dist/assets/game-abc12345.js"}, required...) {
		if len(files[resources+f]) == 0 {
			t.Fatalf("missing %s", f)
		}
	}
	if string(files[resources+"public/geo/d/55.bin"]) != "\x1f\x8b\xab\xcd" {
		t.Fatal("changed binary data")
	}
	if string(files[resources+"public/city/site11.scatter"]) != "\x1f\x8bsite11.scatter" {
		t.Fatal("missing or altered lighting data")
	}
	if err = checkSuit(files[resources+"public/hero/suit.glb"], files[resources+"public/hero/suit.ao"], files[resources+"public/hero/suit.lod"]); err != nil {
		t.Fatal(err)
	}
	if err = VerifyLauncher(files[executable]); err != nil {
		t.Fatal(err)
	}
	files[executable][65536] ^= 0x80
	if err = VerifyLauncher(files[executable]); err == nil {
		t.Fatal("accepted a corrupted Apple Silicon binary")
	}
	if !bytes.Contains(files["Highwire/Start Here.txt"], []byte(app.DefaultAddress)) {
		t.Fatal("missing local URL")
	}
	var pl struct {
		Keys   []string `xml:"dict>key"`
		Values []string `xml:"dict>string"`
	}
	if err = xml.Unmarshal(files[contents+"Info.plist"], &pl); err != nil {
		t.Fatal(err)
	}
	fields := map[string]string{}
	for i, v := range pl.Values {
		fields[pl.Keys[i]] = v
	}
	if fields["CFBundlePackageType"] != "APPL" || fields["CFBundleExecutable"] != "Highwire" || fields["CFBundleIconFile"] != "Highwire.icns" || fields["LSMinimumSystemVersion"] != "13.0" {
		t.Fatalf("unexpected plist values: %v", fields)
	}
	checkIcon(t, files[resources+"Highwire.icns"])
}

func checkIcon(t *testing.T, b []byte) {
	t.Helper()
	get := binary.BigEndian.Uint32
	if len(b) < 8 || string(b[:4]) != "icns" || int(get(b[4:])) != len(b) {
		t.Fatal("bad icon header")
	}
	expected := map[string]int{"icp4": 16, "icp5": 32, "icp6": 64, "ic07": 128, "ic08": 256, "ic09": 512, "ic10": 1024, "ic11": 32, "ic12": 64, "ic13": 256, "ic14": 512}
	for b = b[8:]; len(b) > 0; {
		if len(b) < 8 {
			t.Fatal("truncated icon")
		}
		tag, n := string(b[:4]), int(get(b[4:]))
		if n < 8 || n > len(b) {
			t.Fatal("invalid icon size")
		}
		data, err := png.Decode(bytes.NewReader(b[8:n]))
		if err != nil {
			t.Fatal(err)
		}
		if data.Bounds().Dx() != expected[tag] || data.Bounds().Dy() != expected[tag] {
			t.Fatalf("invalid dimensions for %s", tag)
		}
		delete(expected, tag)
		b = b[n:]
	}
	if len(expected) != 0 {
		t.Fatalf("missing icon sizes %v", expected)
	}
}

func TestPackageRejectsUnexpectedAndMissingFiles(t *testing.T) {
	repo, launcher, license := release(t)
	if err := os.Symlink(license, filepath.Join(repo, "public", "unexpected")); err != nil {
		t.Fatal(err)
	}
	if _, err := Prepare(repo, launcher, license); err == nil || !strings.Contains(err.Error(), "regular file") {
		t.Fatalf("expected symlink error, got %v", err)
	}
	if err := os.Rename(filepath.Join(repo, "public", "unexpected"), filepath.Join(repo, "outside")); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(filepath.Join(repo, "dist", "assets", "game-abc12345.js"), filepath.Join(repo, "dist", "assets", "other.js")); err != nil {
		t.Fatal(err)
	}
	if _, err := Prepare(repo, launcher, license); err == nil || !strings.Contains(err.Error(), "missing asset") {
		t.Fatalf("expected stale index error, got %v", err)
	}
}
