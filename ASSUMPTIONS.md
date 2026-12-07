# Engineering & Product Assumptions (`ASSUMPTIONS.md`)

This file records every autonomous decision made while taking **Café Emerald** from prototype to production-ready and deployment-ready.

1. **Missing `outputs/phase1/` Folder**:
   - The prompt referenced `outputs/phase1/server/` as a starting point, but `outputs/phase1/` was not present in the workspace. Many Phase 1–7 improvements were already merged on `main`, while `utils/istTime.js`, `utils/imageUrl.js`, `utils/refundLedger.js`, and `middleware/imageGuard.js` were missing. We implemented all Section 1 & 2 requirements directly on `server/`.
2. **Demo Server Freeze (`cafe-app/server.js`)**:
   - `cafe-app/server.js` is frozen and unmodified; `client/` communicates exclusively with `server/` (`/api` and Socket.IO).
3. **Backward Compatibility for `staff` Role**:
   - Implemented the 4 requested roles (`owner`, `manager`, `kitchen`, `cashier`) with a server-enforced permission matrix in `server/middleware/auth.js`, while retaining `staff` as a general floor-staff alias and `admin` as an alias for `owner` so existing integration tests continue passing.
4. **Manager Refund Limit**:
   - Added `Settings.managerRefundLimit` defaulting to `500` (₹500) so owners can configure the manager refund cap in Store Controls without code changes.
5. **Server-Side Coupon Codes**:
   - Added server-side validation for promotional codes (`EMERALD10` = 10% off capped at ₹100; `WELCOME50` = ₹50 flat off orders ≥ ₹299) recalculated strictly from DB item prices before CGST/SGST.
6. **Optional Email Provider**:
   - Implemented invoice emailing (`POST /api/orders/:id/invoice/email`) via Resend HTTPS API (`RESEND_API_KEY`). When `RESEND_API_KEY` is unset, the endpoint returns a clean non-error JSON response (`sent: false, configured: false`) so deployments without email credentials continue working.
7. **Admin Charts & Bundle-Size Budget**:
   - Implemented Peak Hours (IST) and Payment Method Split charts in `client/src/components/AdminCharts.jsx` using lightweight accessible HTML/SVG bars instead of adding heavy charting dependencies, keeping the total gzipped client JS bundle at ~214 kB (well below the 350 kB budget).
8. **i18n & WCAG AA Build Gate**:
   - Wired `scripts/check-i18n-and-contrast.js` into `client/package.json` `prebuild` so any missing translation key in `en`, `hi`, or `gu` or any WCAG AA contrast regression fails the client build automatically.
9. **Test-Mode `npm audit` Findings**:
   - `npm audit fix --legacy-peer-deps` resolved high-severity server production vulnerabilities (`mongoose`, `engine.io`, `dompurify`). Remaining `ws` (via `socket.io-client` devDependency) and client `esbuild`/`react-router-dom` v7 warnings require breaking major upgrades and are documented for scheduled maintenance.
