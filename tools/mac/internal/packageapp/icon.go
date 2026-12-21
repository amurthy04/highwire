package packageapp

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/png"
	"math"
	"sort"
)

// Reproduce the artwork in public/icon.svg in the macOS icon safe area.
// Drawing once at double resolution keeps even the 16px Finder icon smooth.
func badge() *image.RGBA {
	const n = 2048
	const scale = 26 // artwork occupies 52/64 of the canvas
	const inset = (n - 64*scale) / 2
	const radius = 14 * scale
	const safe = 32*scale - radius
	im := image.NewRGBA(image.Rect(0, 0, n, n))
	shapes := [][]image.Point{
		{{32, 15}, {36, 20}, {35, 24}, {40, 30}, {37, 43}, {32, 52}, {27, 43}, {24, 30}, {29, 24}, {28, 20}},
		{{29, 27}, {21, 16}, {9, 6}, {19, 20}, {29, 31}},
		{{30, 33}, {16, 23}, {5, 13}, {13, 26}, {28, 36}},
		{{28, 33}, {16, 34}, {6, 51}, {17, 38}, {28, 37}},
		{{28, 38}, {18, 42}, {15, 59}, {22, 44}, {30, 41}},
	}
	ink := color.RGBA{255, 255, 255, 255}
	for y := inset; y < n-inset; y++ {
		dy := max(0, math.Abs(float64(y)+.5-n/2)-safe)
		edge := int(math.Round(n/2 - safe - math.Sqrt(radius*radius-dy*dy)))
		fill := color.RGBA{uint8(242 - 54*y/n), uint8(33 - 22*y/n), uint8(61 - 27*y/n), 255}
		for x := edge; x < n-edge; x++ {
			im.SetRGBA(x, y, fill)
		}
		row := (float64(y-inset) + .5) / scale
		for _, polygon := range shapes {
			cuts := [12]int{}
			count := 0
			a := polygon[len(polygon)-1]
			for _, b := range polygon {
				if (float64(a.Y) > row) != (float64(b.Y) > row) {
					x := float64(a.X) + (row-float64(a.Y))*float64(b.X-a.X)/float64(b.Y-a.Y)
					cuts[count] = inset + int(math.Round(scale*x))
					count++
				}
				a = b
			}
			sort.Ints(cuts[:count])
			for j := 0; j < count; j += 2 {
				for x := cuts[j]; x < cuts[j+1]; x++ {
					im.SetRGBA(x, y, ink)
					im.SetRGBA(n-x-1, y, ink)
				}
			}
		}
	}
	return im
}

func half(src *image.RGBA) *image.RGBA {
	n := src.Rect.Dx() / 2
	dst := image.NewRGBA(image.Rect(0, 0, n, n))
	for y := 0; y < n; y++ {
		for x := 0; x < n; x++ {
			for c := 0; c < 4; c++ {
				i := 2*y*src.Stride + 8*x + c
				sum := int(src.Pix[i]) + int(src.Pix[i+4]) + int(src.Pix[i+src.Stride]) + int(src.Pix[i+src.Stride+4])
				dst.Pix[y*dst.Stride+4*x+c] = byte((sum + 2) / 4)
			}
		}
	}
	return dst
}

func icon() ([]byte, error) {
	var b bytes.Buffer
	b.WriteString("icns\x00\x00\x00\x00")
	im := badge()
	put := binary.BigEndian.PutUint32
	for _, tags := range [][]string{{"ic10"}, {"ic09", "ic14"}, {"ic08", "ic13"}, {"ic07"}, {"icp6", "ic12"}, {"icp5", "ic11"}, {"icp4"}} {
		im = half(im)
		var frame bytes.Buffer
		if err := png.Encode(&frame, im); err != nil {
			return nil, err
		}
		for _, tag := range tags {
			off := b.Len()
			b.WriteString(tag + "\x00\x00\x00\x00")
			b.Write(frame.Bytes())
			put(b.Bytes()[off+4:], uint32(frame.Len()+8))
		}
	}
	put(b.Bytes()[4:], uint32(b.Len()))
	return b.Bytes(), nil
}
