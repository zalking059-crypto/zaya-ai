import { build } from 'esbuild';
import fs from 'node:fs';

fs.mkdirSync('public/vendor', { recursive: true });

await build({
  entryPoints: ['src/vendor-entry.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  outfile: 'public/vendor/vendor.js',
  legalComments: 'none',
  logLevel: 'info',
});

console.log('vendor bundle written to public/vendor/vendor.js');
