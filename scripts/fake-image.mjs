/**
 * Fake image provider for tests.
 * MODE=busy-twice -> two 503s, then a real JPEG
 * MODE=always-busy -> always 503
 */
import http from 'node:http';
import fs from 'node:fs';
import sharp from 'sharp';

const MODE = process.env.MODE || 'busy-twice';
const PORT = Number(process.env.FAKE_IMG_PORT || 4410);
const COUNT_FILE = process.env.FAKE_IMG_COUNT_FILE || '/tmp/fake-img-count.txt';
let count = 0;

const jpeg = await sharp({
  create: { width: 64, height: 64, channels: 3, background: { r: 90, g: 140, b: 230 } },
})
  .jpeg({ quality: 80 })
  .toBuffer();

http
  .createServer((req, res) => {
    count += 1;
    fs.writeFileSync(COUNT_FILE, String(count));
    const busy = MODE === 'always-busy' || (MODE === 'busy-twice' && count <= 2);
    if (busy) {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('Classic API is at its limit');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': String(jpeg.length) });
    res.end(jpeg);
  })
  .listen(PORT, '127.0.0.1', () => console.log(`fake image provider on ${PORT} mode=${MODE}`));
