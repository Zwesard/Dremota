const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const root = path.join(__dirname, "..");
const directory = path.join(root, "icons");
fs.mkdirSync(directory, { recursive: true });

const moon = [
  [[29, 9], [20, 7], [11, 14], [9, 23]],
  [[9, 23], [7, 32], [13, 39], [22, 40]],
  [[22, 40], [29, 42], [36, 38], [39, 33]],
  [[39, 33], [31, 35], [23, 30], [21, 23]],
  [[21, 23], [19, 17], [23, 11], [29, 9]]
];
const star = [[36, 8], [37, 11], [40, 12], [37, 13], [36, 16], [35, 13], [32, 12], [35, 11]];
const curve = [];
for (const [a, b, c, d] of moon) {
  for (let i = 0; i < 16; i++) {
    const t = i / 16, s = 1 - t;
    curve.push([0, 1].map(k => s ** 3 * a[k] + 3 * s ** 2 * t * b[k] +
      3 * s * t ** 2 * c[k] + t ** 3 * d[k]));
  }
}
function inside(points, x, y) {
  let result = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i], [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) result = !result;
  }
  return result;
}
function sample(x, y) {
  const dx = Math.max(11 - x, 0, x - 37), dy = Math.max(11 - y, 0, y - 37);
  if (dx * dx + dy * dy > 121) return null;
  if (x >= 8 && x <= 40 && y >= 7 && y <= 42 && inside(curve, x, y)) return [255, 255, 255];
  if (x >= 32 && x <= 40 && y >= 8 && y <= 16 && inside(star, x, y)) return [201, 255, 232];
  const t = (x + y) / 96;
  return [15 - 7 * t, 155 - 48 * t, 130 - 39 * t];
}
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(type, data) {
  const name = Buffer.from(type), out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  name.copy(out, 4); data.copy(out, 8);
  let crc = 0xffffffff;
  for (const byte of Buffer.concat([name, data])) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, data.length + 8);
  return out;
}
function png(size) {
  const pixels = Buffer.alloc(size * (size * 4 + 1));
  const samples = 3;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0]; let count = 0;
    for (let sy = 0; sy < samples; sy++) for (let sx = 0; sx < samples; sx++) {
      const color = sample((x + (sx + .5) / samples) * 48 / size, (y + (sy + .5) / samples) * 48 / size);
      if (color) { count++; for (let k = 0; k < 3; k++) sum[k] += color[k]; }
    }
    const offset = y * (size * 4 + 1) + 1 + x * 4;
    if (count) for (let k = 0; k < 3; k++) pixels[offset + k] = Math.round(sum[k] / count);
    pixels[offset + 3] = Math.round(255 * count / (samples * samples));
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4);
  header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),
    chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]);
}
const images = new Map();
for (const size of [16, 32, 48, 64, 96, 128, 256, 512]) {
  const image = png(size);
  images.set(size, image);
  fs.writeFileSync(path.join(directory, `dremota-${size}.png`), image);
}
const sizes = [16, 32, 48, 256], directoryBytes = Buffer.alloc(6 + sizes.length * 16);
directoryBytes.writeUInt16LE(1, 2); directoryBytes.writeUInt16LE(sizes.length, 4);
let offset = directoryBytes.length;
for (const [i, size] of sizes.entries()) {
  const image = images.get(size), pos = 6 + i * 16;
  directoryBytes[pos] = directoryBytes[pos + 1] = size === 256 ? 0 : size;
  directoryBytes.writeUInt16LE(1, pos + 4); directoryBytes.writeUInt16LE(32, pos + 6);
  directoryBytes.writeUInt32LE(image.length, pos + 8); directoryBytes.writeUInt32LE(offset, pos + 12);
  offset += image.length;
}
fs.writeFileSync(path.join(directory, "dremota.ico"), Buffer.concat([directoryBytes, ...sizes.map(s => images.get(s))]));
