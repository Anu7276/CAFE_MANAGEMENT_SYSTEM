#!/usr/bin/env node
/**
 * Build-time i18n Completeness & WCAG AA Contrast Checker
 * 1. Fails if any translation key in `en` is missing or empty in `hi` or `gu`.
 * 2. Verifies WCAG AA contrast ratio (>= 4.5:1 for normal text, >= 3.0:1 for large text)
 *    for all Café Emerald brand color pairs.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pathToFileURL } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// 1. i18n Check
const translationsPath = path.join(ROOT_DIR, 'client/src/i18n/translations.js');
const { translations } = await import(pathToFileURL(translationsPath).href);

const enKeys = Object.keys(translations.en || {});
const languages = Object.keys(translations);
const missing = [];

for (const lang of languages) {
  if (lang === 'en') continue;
  const dict = translations[lang] || {};
  for (const key of enKeys) {
    if (!dict[key] || typeof dict[key] !== 'string' || dict[key].trim() === '') {
      missing.push(`${lang}.${key}`);
    }
  }
}

if (missing.length > 0) {
  console.error('❌ i18n check failed! Missing translation keys:');
  missing.forEach((m) => console.error(`  - ${m}`));
  process.exit(1);
}
console.log(`✓ i18n check passed: ${enKeys.length} keys verified across [${languages.join(', ')}]`);

// 2. WCAG AA Contrast Check
function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg, bg) {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const brandPairs = [
  { name: 'White text on Emerald Dark', fg: '#ffffff', bg: '#071a12', min: 4.5 },
  { name: 'White text on Emerald Surface', fg: '#ffffff', bg: '#0d281e', min: 4.5 },
  { name: 'Mint Green on Emerald Dark', fg: '#38d39f', bg: '#071a12', min: 4.5 },
  { name: 'Emerald Dark on Mint Green button', fg: '#071a12', bg: '#38d39f', min: 4.5 },
  { name: 'Emerald Dark on Cream Card', fg: '#071a12', bg: '#f6f8f5', min: 4.5 },
  { name: 'Coral Red Price on Card Scrim', fg: '#ff7b87', bg: '#030e09', min: 4.5 },
  { name: 'Cream Text on Card Scrim', fg: '#ebf8f0', bg: '#030e09', min: 4.5 }
];

let contrastFailed = false;
for (const pair of brandPairs) {
  const ratio = contrastRatio(pair.fg, pair.bg);
  const ok = ratio >= pair.min;
  if (!ok) {
    console.error(`❌ Contrast FAIL: ${pair.name} (${pair.fg} on ${pair.bg}) = ${ratio.toFixed(2)}:1 < ${pair.min}:1`);
    contrastFailed = true;
  } else {
    console.log(`  ✓ ${pair.name}: ${ratio.toFixed(2)}:1 (AA >= ${pair.min}:1)`);
  }
}

if (contrastFailed) {
  process.exit(1);
}
console.log('✓ WCAG AA contrast check passed for all brand color pairs.');
