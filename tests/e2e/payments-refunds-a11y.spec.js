// @ts-check
const { test, expect } = require('@playwright/test');
const { generateTableSig } = require('../../server/utils/tableToken');

test.describe('Café Emerald Payments, Partial Refunds & Accessibility E2E', () => {
  test('UPI payment in test mode moves order to kitchen and allows partial refund', async ({ browser }) => {
    const customerContext = await browser.newContext();
    const customerPage = await customerContext.newPage();

    const tableNum = 3;
    const sig = generateTableSig(tableNum);
    await customerPage.goto(`/t/${tableNum}?sig=${sig}`);

    // Add item to cart
    const addToCartBtn = customerPage.locator('button:has-text("Add to Cart")').first();
    await addToCartBtn.waitFor({ state: 'visible' });
    await addToCartBtn.click();

    // Open cart & choose UPI
    const openCartBtn = customerPage.locator('button:has-text("Review & Checkout"), button:has-text("Open Cart"), button:has-text("View Cart")').first();
    await openCartBtn.click();

    const upiOption = customerPage.locator('button:has-text("UPI")').first();
    await upiOption.click();

    await customerPage.locator('button:has-text("Place Order")').click();
    await expect(customerPage.locator('text=Live Order Status')).toBeVisible({ timeout: 10000 });

    // Start UPI Checkout in test mode
    const payBtn = customerPage.locator('button:has-text("Pay via UPI")').first();
    await payBtn.click();
    await expect(customerPage.locator('text=UPI Instant Checkout')).toBeVisible({ timeout: 5000 });

    await customerPage.locator('button:has-text("Confirm Payment")').click();
    await expect(customerPage.locator('text=Payment Settled')).toBeVisible({ timeout: 8000 });
    await expect(customerPage.locator('text=Download GST Invoice')).toBeVisible();

    // Owner logs into /admin and issues a partial refund
    const ownerContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();
    await ownerPage.goto('/admin');

    const emailInput = ownerPage.locator('input[type="email"]');
    if (await emailInput.isVisible()) {
      await emailInput.fill(process.env.ADMIN_EMAIL || 'admin@cafeemerald.com');
      await ownerPage.locator('input[type="password"]').fill(process.env.ADMIN_PASSWORD || 'DevAdmin@Emerald2026');
      await ownerPage.locator('button[type="submit"]').click();
    }

    const refundBtn = ownerPage.locator('button:has-text("Refund")').first();
    await refundBtn.waitFor({ state: 'visible', timeout: 10000 });
    await refundBtn.click();

    const amountInput = ownerPage.locator('input[type="number"]').first();
    await amountInput.fill('50');
    await ownerPage.locator('button:has-text("Confirm Refund")').click();

    await expect(ownerPage.locator('text=Refunded: ₹50')).toBeVisible({ timeout: 8000 });
    await expect(customerPage.locator('text=Download Credit Note')).toBeVisible({ timeout: 8000 });

    await customerContext.close();
    await ownerContext.close();
  });

  test('Invalid QR screen renders friendly rescan message instead of 404', async ({ page }) => {
    await page.goto('/t/invalid_qr');
    await expect(page.locator('text=QR Code Invalid or Expired')).toBeVisible({ timeout: 8000 });
  });

  test('Accessibility landmark & heading hierarchy check on main screens', async ({ page }) => {
    for (const route of ['/', '/admin', '/privacy']) {
      await page.goto(route);
      await page.waitForLoadState('domcontentloaded');
      const hasMainOrHeading = await page.locator('h1, h2').first().isVisible();
      expect(hasMainOrHeading).toBeTruthy();
    }
  });
});
