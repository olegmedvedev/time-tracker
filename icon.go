package main

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"math"
)

// trayIcon draws a green disc with a play triangle when running and a hollow
// grey ring when stopped, so the states differ by shape and not only by colour.
func trayIcon(running bool) []byte {
	const size, samples = 32, 4
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	for y := range size {
		for x := range size {
			var fill, mark int
			for sy := range samples {
				for sx := range samples {
					// Offsets from the centre, in units of the icon size.
					dx := (float64(x)+(float64(sx)+0.5)/samples)/size - 0.5
					dy := (float64(y)+(float64(sy)+0.5)/samples)/size - 0.5
					radius := math.Hypot(dx, dy)
					if radius > 0.48 || (!running && radius < 0.3) {
						continue
					}
					fill++
					if running && dx > -0.14 && math.Abs(dy) < 0.24*(0.26-dx)/0.4 {
						mark++
					}
				}
			}
			if fill == 0 {
				continue
			}
			c := color.NRGBA{156, 163, 175, 0}
			if running {
				mix := func(base int) uint8 { return uint8((base*(fill-mark) + 255*mark) / fill) }
				c = color.NRGBA{mix(22), mix(163), mix(74), 0}
			}
			c.A = uint8(255 * fill / (samples * samples))
			img.SetNRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		panic(err)
	}
	return buf.Bytes()
}
