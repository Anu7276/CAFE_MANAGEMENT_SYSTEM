# Security & Secret Rotation Guide (`SECURITY_ROTATION.md`)

## 1. Git History Scan Summary

- Ran `node scripts/scan-secrets.js` across the working tree and recent git history on `main`.
- No live RSA/EC private keys, AWS keys, GitHub PATs, or live Razorpay (`rzp_live_...`) keys were found in the current working tree or recent commits.
- Earlier prototype commits contained sample/dev placeholder strings (e.g., `DevAdmin@Emerald2026`, `emerald_super_secret_cafe_jwt_key_2026`, `emerald_table_token_default_secret_key`, and sample GSTIN/FSSAI values). Those defaults are now blocked by `server/config/validateSecrets.js` and `server/scripts/seed.js` in production.

## 2. Secret Rotation Procedure (Before Going Live)

Even though only dev/sample strings were ever committed, treat any previously used secret as compromised and rotate all production credentials:

1. **`JWT_SECRET`**:
   - Generate a fresh 64-byte hex string: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
   - Update in Render/Railway environment variables. All existing staff sessions will be invalidated cleanly.
2. **`TABLE_SIGNING_SECRET`**:
   - Generate a **different** 64-byte hex string.
   - Update in Render/Railway, then re-print/regenerate table QR sheets from **Admin → Tables & QR**.
3. **`ADMIN_PASSWORD`**:
   - Set a unique 16+ character passphrase in `ADMIN_PASSWORD` and run `node server/scripts/seed.js` to rotate the owner hash in MongoDB.
4. **`RAZORPAY_KEY_SECRET` & `RAZORPAY_WEBHOOK_SECRET`**:
   - Rotate in Razorpay Dashboard → Account & Settings → API Keys / Webhooks, then update Render/Railway.
5. **`CLOUDINARY_API_SECRET`**:
   - Regenerate in Cloudinary Console → Settings → Access Keys if ever shared.
