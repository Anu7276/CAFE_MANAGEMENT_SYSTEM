# Café Emerald — Owner Operations Guide

## 1. Staff Roles & Permissions
| Role | Capabilities |
| :--- | :--- |
| **Owner** | Full access: menu, orders, reports, unlimited refunds, staff management, store settings, and audit logs. |
| **Manager** | Menu management, order statuses, mark paid, reports, and refunds up to `Settings.managerRefundLimit` (default ₹500). |
| **Kitchen** | View orders, update kitchen statuses (`preparing`, `ready`, `served`, `rejected`), print KOT. |
| **Cashier** | View orders, mark orders paid, view/print bills, view table QR codes. |

## 2. Payments & Reconciliation
- Online payments (UPI, Cards, NetBanking, Wallets) are processed via Razorpay.
- A background reconciliation job runs every **5 minutes** to recover any `payment_pending` orders whose Razorpay payment was captured, and resolves `unknown` refunds older than 1 hour.
- See [GO_LIVE.md](GO_LIVE.md) for switching from Razorpay Test Mode to Live Mode.

## 3. Refunds & GST Credit Notes
1. On any **PAID** order in `/admin`, click **Refund**.
2. Enter a full or partial amount and a clear reason, then click **Confirm Refund**.
3. The server atomically reserves the refund balance, calls Razorpay (for online orders), and issues a sequential GST Credit Note (`CE-CN/YYYY-YY/XXXXXX`).
4. Both the customer tracker and the admin panel display a **Download Credit Note (PDF)** button.

## 4. Invoices & Reports
- Every paid order receives a sequential GST Tax Invoice (`CE/YYYY-YY/XXXXXX`) with CGST/SGST split and SAC `996331`.
- **Sales Reports** group all figures in **Asia/Kolkata (IST)** regardless of server timezone.
- Use **Orders CSV**, **Settlement CSV**, and **Refunds CSV** to export UTF-8 BOM spreadsheets compatible with Microsoft Excel (including Hindi and Gujarati text).

## 5. Rotating Secrets
See [SECURITY_ROTATION.md](../SECURITY_ROTATION.md) for step-by-step instructions on rotating `JWT_SECRET`, `TABLE_SIGNING_SECRET`, `ADMIN_PASSWORD`, Razorpay keys, and Cloudinary keys.
