package packageapp

import (
	"bytes"
	"crypto/sha256"
	"debug/macho"
	"encoding/binary"
	"errors"
	"fmt"
)

// VerifyLauncher checks the Go linker's per-page seals before shipping a
// cross-built launcher. This checks integrity, not Apple notarization.
func VerifyLauncher(data []byte) error {
	f, err := macho.NewFile(bytes.NewReader(data))
	if err != nil {
		return fmt.Errorf("invalid Mach-O: %w", err)
	}
	defer f.Close()
	if f.Magic != macho.Magic64 || f.Cpu != macho.CpuArm64 || f.Type != macho.TypeExec {
		return errors.New("expected an Apple Silicon 64-bit executable")
	}
	le, be := f.ByteOrder.Uint32, binary.BigEndian.Uint32
	bad := errors.New("invalid ad-hoc CodeDirectory in launcher")
	for _, load := range f.Loads {
		raw := load.Raw()
		if len(raw) < 16 || le(raw) != 0x1d {
			continue
		} // LC_CODE_SIGNATURE
		end, size := int(le(raw[8:])), int(le(raw[12:]))
		if end <= 0 || size < 20 || end+size != len(data) {
			return bad
		}
		blob := data[end:]
		if be(blob) != 0xfade0cc0 || int(be(blob[4:])) != size || be(blob[8:]) != 1 || be(blob[12:]) != 0 {
			return bad
		}
		start := int(be(blob[16:]))
		if start < 20 || start+40 > len(blob) {
			return bad
		}
		cd := blob[start:]
		if be(cd) != 0xfade0c02 || int(be(cd[4:])) != len(cd) || be(cd[12:])&2 == 0 || int(be(cd[32:])) != end ||
			cd[36] != sha256.Size || cd[37] != 2 || cd[39] > 20 {
			return bad
		}
		at, n, page := int(be(cd[16:])), int(be(cd[28:])), 1<<cd[39]
		if at < 40 || n != (end+page-1)/page || at+n*sha256.Size != len(cd) {
			return bad
		}
		for i := 0; i < n; i++ {
			hash := sha256.Sum256(data[i*page : min(end, (i+1)*page)])
			if !bytes.Equal(cd[at:at+sha256.Size], hash[:]) {
				return fmt.Errorf("Mach-O page %d failed SHA-256", i)
			}
			at += sha256.Size
		}
		return nil
	}
	return errors.New("launcher has no code signature")
}
