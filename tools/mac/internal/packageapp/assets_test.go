package packageapp

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fixtureSuit() (glb, ao, lod []byte) {
	doc := `{"meshes":[{"primitives":[{"attributes":{"POSITION":0},"indices":1}]}],"accessors":[{"bufferView":0,"componentType":5126,"count":4,"type":"VEC3"},{"bufferView":1,"componentType":5123,"count":12,"type":"SCALAR"}],"bufferViews":[{"byteLength":48},{"byteOffset":48,"byteLength":24}]}`
	for len(doc)%4 != 0 {
		doc += " "
	}
	put := binary.LittleEndian.PutUint32
	glb = make([]byte, 28+len(doc)+72)
	copy(glb, "glTF")
	put(glb[4:], 2)
	put(glb[8:], uint32(len(glb)))
	put(glb[12:], uint32(len(doc)))
	copy(glb[16:], "JSON"+doc)
	put(glb[20+len(doc):], 72)
	copy(glb[24+len(doc):], "BIN")
	hash := fnv.New32a()
	hash.Write(glb[28+len(doc) : 28+len(doc)+48])
	ao = make([]byte, 16+8)
	copy(ao, "HAO1")
	put(ao[4:], hash.Sum32())
	put(ao[8:], 4)
	put(ao[12:], 4096)
	lod = make([]byte, 16+18)
	copy(lod, "LOD1")
	put(lod[4:], hash.Sum32())
	put(lod[8:], 6)
	put(lod[12:], 3)
	return
}

func fixtureLighting(write func(string, string)) {
	var atlas []map[string]string
	scatter := make(map[string]string)
	for i := 0; i < 12; i++ {
		id := fmt.Sprintf("site%d", i)
		if i == 0 {
			id = "midtown"
		}
		entry := map[string]string{"id": id}
		for key, suffix := range map[string]string{"full": ".gi", "lite": "-lite.gi", "path": ".scatter"} {
			body := "\x1f\x8b" + id + suffix
			write("public/city/"+id+suffix, body)
			digest := fmt.Sprintf("%x", sha256.Sum256([]byte(body)))
			if key == "path" {
				scatter[id] = digest
			} else {
				entry[key] = digest
			}
		}
		atlas = append(atlas, entry)
	}
	main, _ := json.Marshal(atlas)
	paths, _ := json.Marshal(scatter)
	write("src/city/atlas.json", string(main))
	write("src/city/scatter.json", string(paths))
}

func TestRejectStaleSuitAndLighting(t *testing.T) {
	glb, ao, lod := fixtureSuit()
	if err := checkSuit(glb, ao, lod); err != nil {
		t.Fatal(err)
	}
	for _, d := range [][]byte{glb, ao, lod} {
		d[4] ^= 1
		if checkSuit(glb, ao, lod) == nil {
			t.Fatal("accepted stale suit data")
		}
		d[4] ^= 1
	}
	glb[len(glb)-72] ^= 1
	if checkSuit(glb, ao, lod) == nil {
		t.Fatal("accepted stale vertex order")
	}
	repo, _, _ := release(t)
	if err := os.WriteFile(filepath.Join(repo, "public/city/site11.scatter"), []byte("old bake"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := checkRenderData(repo); err == nil || !strings.Contains(err.Error(), "site11.scatter") {
		t.Fatalf("expected stale lighting rejection, got %v", err)
	}
}
