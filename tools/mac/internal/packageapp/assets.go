package packageapp

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"os"
	"path/filepath"
	"regexp"
)

// The game can gracefully skip old sidecars, but a release must not silently
// lose the suit's baked occlusion or the two reduced-detail index tables.
func checkSuit(glb, ao, lod []byte) error {
	bad := errors.New("invalid or unpaired hero/suit.glb, suit.ao and suit.lod")
	u := binary.LittleEndian.Uint32
	if len(glb) < 28 || string(glb[:4]) != "glTF" || u(glb[4:]) != 2 || int(u(glb[8:])) != len(glb) || string(glb[16:20]) != "JSON" {
		return bad
	}
	end := 20 + int(u(glb[12:]))
	if end+8 > len(glb) || string(glb[end+4:end+8]) != "BIN\x00" || end+8+int(u(glb[end:])) != len(glb) {
		return bad
	}
	var model struct {
		Meshes []struct {
			Primitives []struct {
				Attributes map[string]int
				Indices    int
			}
		}
		Accessors []struct {
			BufferView, ByteOffset, ComponentType, Count int
			Type                                         string
		}
		BufferViews []struct{ ByteOffset, ByteLength, ByteStride int }
	}
	if json.Unmarshal(glb[20:end], &model) != nil || len(model.Meshes) == 0 || len(model.Meshes[0].Primitives) == 0 {
		return bad
	}
	mesh := model.Meshes[0].Primitives[0]
	i, ok := mesh.Attributes["POSITION"]
	if !ok || i < 0 || i >= len(model.Accessors) || mesh.Indices < 0 || mesh.Indices >= len(model.Accessors) {
		return bad
	}
	pos := model.Accessors[i]
	if pos.BufferView < 0 || pos.BufferView >= len(model.BufferViews) || pos.Type != "VEC3" || pos.ComponentType != 5126 || pos.Count <= 0 || pos.Count > 65536 {
		return bad
	}
	view := model.BufferViews[pos.BufferView]
	bin := glb[end+8:]
	if view.ByteStride != 0 || view.ByteOffset < 0 || view.ByteLength < 0 || view.ByteOffset > len(bin)-view.ByteLength || pos.ByteOffset < 0 || pos.ByteOffset > view.ByteLength-12*pos.Count {
		return bad
	}
	start := view.ByteOffset + pos.ByteOffset
	hash := fnv.New32a()
	hash.Write(bin[start : start+12*pos.Count])
	if len(ao) != 16+2*pos.Count || string(ao[:4]) != "HAO1" || u(ao[4:]) != hash.Sum32() || int(u(ao[8:])) != pos.Count || u(ao[12:]) != 4096 {
		return bad
	}
	if len(lod) < 16 || string(lod[:4]) != "LOD1" || u(lod[4:]) != hash.Sum32() {
		return bad
	}
	mid, far := int(u(lod[8:])), int(u(lod[12:]))
	if far == 0 || mid%3 != 0 || far%3 != 0 || mid >= model.Accessors[mesh.Indices].Count || far >= mid || len(lod) != 16+2*(mid+far) {
		return bad
	}
	for off := 16; off < len(lod); off += 2 {
		if int(binary.LittleEndian.Uint16(lod[off:])) >= pos.Count {
			return bad
		}
	}
	return nil
}

func checkRenderData(repo string) error {
	data := make([][]byte, 3)
	for i, ext := range []string{"glb", "ao", "lod"} {
		b, err := os.ReadFile(filepath.Join(repo, "public", "hero", "suit."+ext))
		if err != nil {
			return err
		}
		data[i] = b
	}
	if err := checkSuit(data[0], data[1], data[2]); err != nil {
		return err
	}

	// Use the same hashes as the live renderer. Keep the source manifests out
	// of the release, which contains only Vite output and read-only assets.
	atlas, err := os.ReadFile(filepath.Join(repo, "src", "city", "atlas.json"))
	if err != nil {
		return err
	}
	scatter, err := os.ReadFile(filepath.Join(repo, "src", "city", "scatter.json"))
	if err != nil {
		return err
	}
	var fields []struct{ ID, Full, Lite string }
	var paths map[string]string
	if json.Unmarshal(atlas, &fields) != nil || json.Unmarshal(scatter, &paths) != nil || len(fields) < 12 || len(fields) != len(paths) {
		return errors.New("incomplete city lighting manifests")
	}
	id := regexp.MustCompile(`^[a-z0-9_-]+$`)
	for _, field := range fields {
		if !id.MatchString(field.ID) || paths[field.ID] == "" {
			return fmt.Errorf("missing or duplicate field %q in scatter.json", field.ID)
		}
		for suffix, want := range map[string]string{".gi": field.Full, "-lite.gi": field.Lite, ".scatter": paths[field.ID]} {
			path := filepath.Join(repo, "public", "city", field.ID+suffix)
			f, err := os.Open(path)
			if err != nil {
				return err
			}
			hash := sha256.New()
			_, err = io.Copy(hash, f)
			f.Close()
			if err != nil {
				return err
			}
			if fmt.Sprintf("%x", hash.Sum(nil)) != want {
				return fmt.Errorf("lighting manifest hash mismatch for %s", path)
			}
		}
		delete(paths, field.ID)
	}
	return nil
}
