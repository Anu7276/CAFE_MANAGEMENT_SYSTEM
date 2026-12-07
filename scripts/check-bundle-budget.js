#!/usr/bin/env node
/**
 * Client Bundle-Size Budget Checker
 * Verifies gzipped JS bundle sizes stay within mobile-first 4G performance budgets.
 */

import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_ASSETS = path.resolve(__dirname, '../client/dist/assets');

const MAX_CHUNK_GZIP_KB = 150;
const MAX_TOTAL_JS_GZIP_KB = 350;

if (!fs.existsSync(DIST_ASSETS)) {
  console.error('❌ client/dist/assets not found. Run client build first.');
  process.exit(1);
}

const jsFiles = fs.readdirSync(DIST_ASSETS).filter((f) => f.endsWith('.js'));
let totalGzipBytes = 0;
let failed = false;

console.log('\n📦 Checking Client JS Bundle-Size Budget (gzipped)...');
for (const file of jsFiles) {
  const buf = fs.readFileSync(path.join(DIST_ASSETS, file));
  const gzBytes = zlib.gzipSync(buf).length;
  totalGzipBytes += gzBytes;
  const gzKb = gzBytes / 1024;
  console.log(`  - ${file}: ${gzKb.toFixed(2)} kB gzip`);
  if (gzKb > MAX_CHUNK_GZIP_KB) {
    console.error(`  ❌ Chunk ${file} exceeds ${MAX_CHUNK_GZIP_KB} kB gzip budget!`);
    failed = true;
  }
}

const totalKb = totalGzipBytes / 1024;
console.log(`  Total JS: ${totalKb.toFixed(2)} kB gzip (budget: <= ${MAX_TOTAL_JS_GZIP_KB} kB)`);

if (totalKb > MAX_TOTAL_JS_GZIP_KB) {
  console.error(`❌ Total JS gzip size (${totalKb.toFixed(2)} kB) exceeds ${MAX_TOTAL_JS_GZIP_KB} kB!`);
  failed = true;
}

if (failed) process.exit(1);
console.log('✓ Bundle-size budget check passed.\n');
