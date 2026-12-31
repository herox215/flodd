// A PNG of pixels in red, green, blue and alpha, for the pictures of shared links. They cover the whole window, so the alpha is left out.
import zlib from "node:zlib"

export function png({ w, h, bytes }) {
  const wide = w * 3, rows = Buffer.alloc((wide + 1) * h)
  let above = new Uint8Array(wide)
  for (let y = 0; y < h; y++) {
    const row = new Uint8Array(wide)
    for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) row[x * 3 + k] = bytes[(y * w + x) * 4 + k]
    // Each row says how it follows from what is left of it or above it, and takes the way with the smallest numbers.
    const ways = [(v, a, b) => v, (v, a) => v - a, (v, a, b) => v - b, (v, a, b) => v - (a + b >> 1), (v, a, b, c) => v - nearest(a, b, c)]
    let least = Infinity
    ways.forEach((way, kind) => {
      const line = new Uint8Array(wide)
      let sum = 0
      for (let i = 0; i < wide; i++) {
        line[i] = way(row[i], row[i - 3] ?? 0, above[i], above[i - 3] ?? 0)
        sum += Math.min(line[i], 256 - line[i])
      }
      if (sum >= least) return
      least = sum
      rows[y * (wide + 1)] = kind
      rows.set(line, y * (wide + 1) + 1)
    })
    above = row
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, 2], 8) // 8 bits, and three colours
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(rows, { level: 6 })), chunk("IEND", Buffer.alloc(0))])
}

function nearest(a, b, c) {
  const p = a + b - c, [x, y, z] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
  return x <= y && x <= z ? a : y <= z ? b : c
}

function chunk(name, body) {
  const all = Buffer.alloc(body.length + 12)
  all.writeUInt32BE(body.length, 0)
  all.write(name, 4, "latin1")
  all.set(body, 8)
  all.writeUInt32BE(zlib.crc32(all.subarray(4, body.length + 8)), body.length + 8)
  return all
}
