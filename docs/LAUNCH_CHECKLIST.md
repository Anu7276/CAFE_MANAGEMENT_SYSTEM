# Café Emerald — Production Launch Checklist

- [ ] **Secrets & Environment**: `NODE_ENV=production`, `JWT_SECRET` (32+ chars), `TABLE_SIGNING_SECRET` (32+ chars, distinct from `JWT_SECRET`), `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12+ chars) set on Render/Railway.
- [ ] **Database & Redis**: MongoDB Atlas cluster provisioned with IP allowlist & backup policy (`docs/BACKUP_PLAN.md`); Redis Cloud URL configured for multi-instance Socket.IO & rate limiting.
- [ ] **Migrations & Seed**: `node server/scripts/migrate.js` and `node server/scripts/seed.js` executed against production MongoDB.
- [ ] **Razorpay Live**: `RAZORPAY_KEY_ID` (`rzp_live_...`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` configured; webhook subscribed to `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`.
- [ ] **Cloudinary**: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` configured.
- [ ] **Legal & GST**: `GSTIN`, `FSSAI`, café address, and phone set in **Admin → Store Controls**.
- [ ] **Domain & CORS**: `CLIENT_URL`, `PUBLIC_URL`, and `COOKIE_DOMAIN` match deployed frontend/backend domains.
- [ ] **Health & Monitoring**: `/health` and `/ready` return `200 OK`; `SENTRY_DSN` and `VITE_SENTRY_DSN` configured.
- [ ] **Table QRs**: Print signed table QR sheets from **Admin → Tables & QR** and place on tables.
