// Pre-baked raster stand-ins for the procedural textures that were being
// rebuilt at paint time: SVG feTurbulence noise tiles and CSS
// radial-gradient star tiles. A bitmap is decoded once and then only ever
// moved by the compositor, which is what keeps Firefox's WebRender off
// the slow path. Deterministic (seeded), so a re-run reproduces the
// committed files byte for byte.
//
//   public/textures/grain-256.png       film grain, 256px seamless tile
//   public/textures/crt-static-160.png  CRT dead-air snow, 160px tile
//   public/textures/hero-stars.png      landing hero star field, 512px
//                                       tile authored at 2x
//
//   node scripts/make-perf-textures.mjs

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'public', 'textures')

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Box–Muller; one normal deviate per call.
function gaussian(rnd) {
  const u = Math.max(rnd(), 1e-9)
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd())
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// Per-pixel noise is uncorrelated, so every tile below is seamless by
// construction — the turbulence it replaces ran at ~0.9 cycles/px, which
// measures as uncorrelated neighbours too.

// Film grain for normal blending: white and black specks whose alpha is
// the grain. The old sheet was full-strength noise pushed through
// soft-light at ~3.5% opacity, i.e. about a level of luminance either
// way; these alphas are kept low enough that the same sheet opacity moves
// a pixel by a level or two at most and leaves flat black/white fields
// reading as flat. Alpha is quantized to keep the file small.
function grainTile(size) {
  const rnd = mulberry32(0x67a41c)
  const data = Buffer.alloc(size * size * 2)
  for (let i = 0; i < size * size; i++) {
    const n = gaussian(rnd)
    const strength = clamp(Math.abs(n) - 0.35, 0, 2.2)
    data[i * 2] = n > 0 ? 255 : 0
    data[i * 2 + 1] = Math.round((strength * 30) / 6) * 6
  }
  return sharp(data, { raw: { width: size, height: size, channels: 2 } })
    .png({ compressionLevel: 9, palette: true, colours: 32, dither: 0 })
    .toBuffer()
}

// The snow the CRT shows between channels. Matches the measured output of
// the old stack (feTurbulence over #070706, then grayscale → brightness
// 0.7 → contrast 1.2): mean 56, sigma 19, clipped to 0..128.
function crtStaticTile(size) {
  const rnd = mulberry32(0xc47)
  const data = Buffer.alloc(size * size)
  for (let i = 0; i < size * size; i++) {
    data[i] = Math.round(clamp(56 + gaussian(rnd) * 19, 0, 128))
  }
  return sharp(data, { raw: { width: size, height: size, channels: 1 } })
    .toColourspace('b-w')
    .png({ compressionLevel: 9 })
    .toBuffer()
}

// The three star populations of the dark landing hero (globals.css,
// .lx-hero-stars): same colours, dot sizes and per-area density as the
// 210/260/320px gradient tiles they replace. Authored at 2x so the dots
// stay crisp on HiDPI; the CSS shows the tile at 512px.
const STAR_KINDS = [
  { rgb: [190, 210, 255], alpha: 0.32, radius: 0.63, period: 210 },
  { rgb: [255, 255, 255], alpha: 0.22, radius: 0.525, period: 260 },
  { rgb: [165, 195, 255], alpha: 0.17, radius: 0.84, period: 320 }
]

function starTile(cssSize, scale) {
  const size = cssSize * scale
  const rnd = mulberry32(0x57a25)
  const data = Buffer.alloc(size * size * 4)
  const placed = []
  const MIN_GAP = 56

  // Shortest distance on the torus, so stars keep their spacing across
  // the tile seam as well.
  const tooClose = (x, y) =>
    placed.some(([px, py]) => {
      const dx = Math.min(Math.abs(px - x), cssSize - Math.abs(px - x))
      const dy = Math.min(Math.abs(py - y), cssSize - Math.abs(py - y))
      return Math.hypot(dx, dy) < MIN_GAP
    })

  for (const kind of STAR_KINDS) {
    const count = Math.round((cssSize * cssSize) / (kind.period * kind.period))
    for (let s = 0; s < count; s++) {
      let x
      let y
      do {
        x = 4 + rnd() * (cssSize - 8)
        y = 4 + rnd() * (cssSize - 8)
      } while (tooClose(x, y))
      placed.push([x, y])

      // 4×4 supersampled disc coverage.
      const cx = x * scale
      const cy = y * scale
      const r = kind.radius * scale
      for (let py = Math.floor(cy - r - 1); py <= Math.ceil(cy + r + 1); py++) {
        for (let px = Math.floor(cx - r - 1); px <= Math.ceil(cx + r + 1); px++) {
          let hits = 0
          for (let sy = 0; sy < 4; sy++) {
            for (let sx = 0; sx < 4; sx++) {
              const dx = px + (sx + 0.5) / 4 - cx
              const dy = py + (sy + 0.5) / 4 - cy
              if (dx * dx + dy * dy <= r * r) hits++
            }
          }
          if (!hits) continue
          const i = (py * size + px) * 4
          data[i] = kind.rgb[0]
          data[i + 1] = kind.rgb[1]
          data[i + 2] = kind.rgb[2]
          data[i + 3] = Math.round(255 * kind.alpha * (hits / 16))
        }
      }
    }
  }
  return sharp(data, { raw: { width: size, height: size, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toBuffer()
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const write = (name, buf) => {
    fs.writeFileSync(path.join(OUT, name), buf)
    console.log(`public/textures/${name}  ${(buf.length / 1024).toFixed(1)}kb`)
  }
  write('grain-256.png', await grainTile(256))
  write('crt-static-160.png', await crtStaticTile(160))
  write('hero-stars.png', await starTile(512, 2))
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
