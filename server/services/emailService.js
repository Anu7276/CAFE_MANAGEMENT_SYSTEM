const { logger } = require('../config/logger');

/**
 * Optional Email Service (Resend HTTP API via RESEND_API_KEY)
 * When EMAIL_PROVIDER / RESEND_API_KEY is not configured, returns { configured: false } cleanly.
 */
async function sendInvoiceEmail({ to, order, pdfBuffer, cafeName = 'Café Emerald' }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM || 'orders@cafeemerald.local';

  if (!apiKey) {
    logger.info({ to, orderNumber: order.orderNumber }, '[Email] RESEND_API_KEY not configured; skipping email send');
    return { sent: false, configured: false, reason: 'Email provider not configured' };
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: `Your ${cafeName} Tax Invoice #${order.invoiceNumber || order.orderNumber}`,
      html: `<p>Thank you for visiting <strong>${cafeName}</strong>!</p><p>Attached is your GST Tax Invoice for Order #${order.orderNumber} (Total: ₹${Number(order.total).toFixed(2)}).</p>`,
      attachments: [
        {
          filename: `invoice-${order.orderNumber}.pdf`,
          content: pdfBuffer.toString('base64')
        }
      ]
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Email provider error (${response.status}): ${errText}`);
  }

  const data = await response.json();
  return { sent: true, configured: true, id: data.id };
}

module.exports = {
  sendInvoiceEmail
};
