#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROUTES_DIR = path.resolve(__dirname, '../server/routes');
const SERVER_FILE = path.resolve(__dirname, '../server/server.js');

const serverSrc = fs.readFileSync(SERVER_FILE, 'utf8');
if (!serverSrc.includes("app.use('/api', apiLimiter)")) {
  console.error('❌ Global apiLimiter is missing on /api in server.js');
  process.exit(1);
}

const routeFiles = fs.readdirSync(ROUTES_DIR).filter((f) => f.endsWith('.js'));

const PUBLIC_ALLOWLIST = new Set([
  'authRoutes.js:POST /login',
  'authRoutes.js:POST /refresh',
  'authRoutes.js:POST /register',
  'authRoutes.js:POST /logout',
  'itemRoutes.js:GET /',
  'itemRoutes.js:GET /:id',
  'orderRoutes.js:POST /',
  'orderRoutes.js:POST /:id/cancel',
  'orderRoutes.js:GET /track/:token',
  'orderRoutes.js:GET /track/:token/invoice.pdf',
  'orderRoutes.js:GET /track/:token/credit-note.pdf',
  'paymentRoutes.js:POST /razorpay/create-order',
  'paymentRoutes.js:POST /razorpay/verify',
  'paymentRoutes.js:POST /webhook',
  'settingsRoutes.js:GET /'
]);

const errors = [];
let totalRoutes = 0;

for (const file of routeFiles) {
  const content = fs.readFileSync(path.join(ROUTES_DIR, file), 'utf8');
  const lines = content.split(/\r?\n/);

  for (const line of lines) {
    const match = line.match(/router\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]\s*,(.*)/i);
    if (!match) continue;

    totalRoutes++;
    const method = match[1].toUpperCase();
    const routePath = match[2];
    const rest = match[3];
    const key = `${file}:${method} ${routePath}`;

    const hasAuth =
      rest.includes('protect') ||
      rest.includes('requireOwner') ||
      rest.includes('requireRole') ||
      rest.includes('requirePermission');

    if (!hasAuth && !PUBLIC_ALLOWLIST.has(key)) {
      errors.push(`Missing auth check on ${key}`);
    }

    const needsBodyValidation = ['POST', 'PUT', 'PATCH'].includes(method) &&
      !key.includes('/webhook') &&
      !key.includes('/logout') &&
      !key.includes('/refresh') &&
      !key.includes('/restore');

    if (needsBodyValidation && !rest.includes('validateBody')) {
      errors.push(`Missing Zod validateBody on ${key}`);
    }
  }
}

console.log(`\n🛡️ Audited ${totalRoutes} Express routes across ${routeFiles.length} route files.`);
if (errors.length > 0) {
  console.error('❌ Route security audit failed:');
  errors.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}
console.log('✓ Route security audit passed: all protected routes have RBAC auth and Zod validation.\n');
