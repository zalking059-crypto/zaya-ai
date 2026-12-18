/**
 * Generates PWA icons from the original SVG mark.
 *   192 / 512  "any"
 *   512        "maskable" (safe-zone padding, full-bleed background)
 *   180        apple-touch-icon
 */
import sharp from 'sharp';
import fs from 'node:fs';

const OUT = 'public/assets/icons';
fs.mkdirSync(OUT, { recursive: true });

const svg = fs.readFileSync('public/assets/logo-512.svg');

await sharp(svg).resize(512, 512).png().toFile(`${OUT}/icon-512.png`);
await sharp(svg).resize(192, 192).png().toFile(`${OUT}/icon-192.png`);
await sharp(svg).resize(180, 180).png().toFile(`${OUT}/apple-touch-icon.png`);

// maskable: shrink the artwork into the 80% safe zone, fill the rest with the navy tile
const inner = await sharp(svg).resize(360, 360).png().toBuffer();
await sharp({
  create: { width: 512, height: 512, channels: 4, background: { r: 16, g: 24, b: 39, alpha: 1 } },
})
  .composite([{ input: inner, top: 76, left: 76 }])
  .png()
  .toFile(`${OUT}/maskable-512.png`);

// favicon
await sharp(svg).resize(32, 32).png().toFile('public/favicon.png');

console.log('icons generated:', fs.readdirSync(OUT).join(', '));
