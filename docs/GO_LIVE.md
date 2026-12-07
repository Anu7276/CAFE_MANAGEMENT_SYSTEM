# Café Emerald — Switching Razorpay from Test Mode to Live Mode

This guide explains how to transition **Café Emerald** from Razorpay Test Mode (`rzp_test_...`) to Live Production Mode (`rzp_live_...`) using **environment variables only**. Zero code changes are required.

---

## 1. Prerequisites

1. **Razorpay Account KYC Approved**: Ensure your Razorpay business account is activated and KYC-verified.
2. **GSTIN & FSSAI Configured**: Log in to the Café Emerald Admin Dashboard → **Store Controls** and verify your legal `GSTIN`, `FSSAI` license number, registered address, and phone number.
3. **Production Secrets Ready**:
   - `NODE_ENV=production`
   - `JWT_SECRET` (≥ 32 random chars)
   - `TABLE_SIGNING_SECRET` (≥ 32 random chars, **different** from `JWT_SECRET`)

---

## 2. Generate Live API Keys in Razorpay

1. Log in to the [Razorpay Dashboard](https://dashboard.razorpay.com/).
2. Toggle the top-left environment switch from **Test Mode** to **Live Mode**.
3. Navigate to **Account & Settings → API Keys → Generate Live Key**.
4. Copy:
   - **Key ID** (`rzp_live_xxxxxxxxxxxxxx`)
   - **Key Secret** (shown once; store in your password manager)

---

## 3. Configure Live Webhook

1. In Razorpay **Live Mode**, go to **Account & Settings → Webhooks → + Add New Webhook**.
2. Set **Webhook URL** to:
   ```
   https://<your-api-domain>/api/payments/webhook
   ```
3. Generate a strong **Webhook Secret** (≥ 32 random chars).
4. Subscribe to these exact **Active Events**:
   - `payment.captured`
   - `payment.failed`
   - `order.paid`
   - `refund.processed`
   - `refund.failed`
5. Save the webhook.

---

## 4. Update Environment Variables (Render / Railway)

Update the following variables in your backend host dashboard (Render or Railway):

| Variable | Value |
| :--- | :--- |
| `RAZORPAY_KEY_ID` | `rzp_live_...` |
| `RAZORPAY_KEY_SECRET` | `<your live key secret>` |
| `RAZORPAY_WEBHOOK_SECRET` | `<your live webhook secret>` |

> **Important:** The backend fails closed in production (`NODE_ENV=production`) if any of these three variables are missing or use a known weak/default value.

---

## 5. Post-Switch Smoke Verification

1. Trigger a **₹1 test order** at Table 1 using a real UPI app (GPay / PhonePe).
2. Confirm:
   - Order transitions from `payment_pending` → `new` and appears on Kitchen KDS.
   - GST Tax Invoice PDF downloads with sequential `CE/YYYY-YY/XXXXXX` number.
   - Issuing a ₹1 refund from the Owner panel creates a Credit Note PDF (`CE-CN/YYYY-YY/XXXXXX`) and reflects in Razorpay Dashboard.
   - Check `/ready` returns `200 OK` (`database: "connected"`).
