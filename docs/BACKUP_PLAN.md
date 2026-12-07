# Café Emerald — MongoDB Atlas Backup & Restore Plan

## 1. Automated Backup Policy (MongoDB Atlas)

- **Tier**: M10+ Dedicated Cluster (recommended for production) or M0/M2 with automated `mongodump` cron.
- **Cloud Backup Schedule (M10+)**:
  - Continuous Cloud Backup / Snapshots every **6 hours** (retained 7 days).
  - Daily snapshot at **02:00 IST** (retained 30 days).
  - Monthly snapshot on the **1st of each month** (retained 12 months for GST audit compliance).
  - **Point-in-Time Recovery (PITR)** enabled with a 7-day oplog window.

## 2. Manual / Fallback `mongodump` Script

For M0/M2 clusters or pre-migration snapshots:

```bash
mongodump --uri="$MONGO_URI" --archive="backup-$(date +%F).gz" --gzip
```

Encrypt and store the archive in a private S3/GCS bucket with server-side encryption (AES-256).

## 3. Quarterly Restore Test Procedure

1. Spin up an isolated **staging** MongoDB Atlas cluster (never test restores on production).
2. Restore the latest daily snapshot (or `mongorestore --gzip --archive=backup-YYYY-MM-DD.gz`).
3. Run `node server/scripts/migrate.js` against the restored database.
4. Verify:
   - `orders` count and latest `invoiceNumber` / `creditNoteNumber` match production.
   - `users` owner login succeeds.
   - `GET /api/reports/settlement` returns expected totals.
5. Record the restore duration (RTO) and data-loss window (RPO) in `docs/PILOT_LOG.md`.
