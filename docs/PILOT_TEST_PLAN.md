# Café Emerald — Pilot Test Plan

Run this 30-minute end-to-end pilot in staging or soft-launch mode before full opening:

1. **QR Scan & Menu Load (Mobile 4G)**:
   - Scan Table 1 signed QR on iOS Safari and Android Chrome.
   - Verify invalid QR (`/t/invalid`) shows the friendly rescan screen.
   - Switch language between **EN**, **हिं**, and **ગુજ** and verify all labels render cleanly.
2. **Pay at Counter Flow**:
   - Add 2 items (one with size customization) → enter barista note → select **Pay at Counter** → Place Order.
   - Verify Kitchen KDS chimes and displays the order; tap **Start Preparing → Mark Ready → Mark Served** and confirm live updates on the customer's phone.
   - Cashier taps **Mark Cash Paid** and downloads the GST Invoice PDF.
3. **Online UPI Flow**:
   - Place a ₹10 order with **UPI** → complete Razorpay checkout → verify `payment_pending` transitions to `new` automatically and appears on KDS.
4. **Partial Refund & Credit Note**:
   - Owner issues a ₹5 partial refund from `/admin` → verify Credit Note PDF downloads and Settlement CSV reflects Gross, Refunds, and Net.
5. **Offline & Reconnect**:
   - Toggle airplane mode briefly on mobile; verify cached menu loads and live tracker reconnects automatically when back online.
