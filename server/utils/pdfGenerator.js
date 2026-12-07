const PDFDocument = require('pdfkit');

function formatIstDateTime(dateInput) {
  return new Date(dateInput || Date.now()).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

function renderPdfToBuffer(buildFn) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    buildFn(doc);
    doc.end();
  });
}

/**
 * Generates a GST-compliant Tax Invoice PDF buffer for a café order.
 */
function generateInvoicePdfBuffer(order, settings = {}) {
  const cafeName = settings.cafeName || 'Café Emerald';
  const address = settings.address || 'MG Road, Pune, Maharashtra 411001';
  const phone = settings.phone || '';
  const gstin = settings.gstin || 'N/A';
  const fssai = settings.fssai || 'N/A';
  const invoiceNo = order.invoiceNumber || `CE/INV/${order.orderNumber}`;
  const cgstRate = Number(settings.cgstRate ?? 2.5);
  const sgstRate = Number(settings.sgstRate ?? 2.5);
  const cgst = Number(order.cgst ?? (Number(order.tax || 0) / 2)).toFixed(2);
  const sgst = Number(order.sgst ?? (Number(order.tax || 0) / 2)).toFixed(2);

  return renderPdfToBuffer((doc) => {
    // Header
    doc.fontSize(20).fillColor('#071a12').text(cafeName, { align: 'center' });
    doc.fontSize(10).fillColor('#475569').text(address, { align: 'center' });
    if (phone) doc.text(`Phone: ${phone}`, { align: 'center' });
    doc.moveDown(0.3);
    doc.fontSize(10).fillColor('#0f172a').text(`GSTIN: ${gstin}   |   FSSAI: ${fssai}   |   SAC: 996331`, { align: 'center' });

    doc.moveDown(1);
    doc.fontSize(14).fillColor('#071a12').text('TAX INVOICE', { align: 'center', underline: true });
    doc.moveDown(0.8);

    // Invoice metadata
    doc.fontSize(10).fillColor('#0f172a');
    doc.text(`Invoice Number: ${invoiceNo}`);
    doc.text(`Order Number: #${order.orderNumber}   |   Table: ${order.table}`);
    doc.text(`Date (IST): ${formatIstDateTime(order.createdAt)}`);
    doc.text(`Payment Method: ${String(order.paymentMethod || 'counter').toUpperCase()}   |   Status: ${String(order.paymentStatus || 'pending').toUpperCase()}`);
    if (order.razorpayPaymentId) {
      doc.text(`Razorpay Payment ID: ${order.razorpayPaymentId}`);
    }

    doc.moveDown(1);
    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#cbd5e1').stroke();
    doc.moveDown(0.5);

    // Table header
    const startY = doc.y;
    doc.font('Helvetica-Bold').fontSize(10);
    doc.text('Item', 48, startY, { width: 240 });
    doc.text('Qty', 300, startY, { width: 50, align: 'right' });
    doc.text('Rate (INR)', 360, startY, { width: 80, align: 'right' });
    doc.text('Amount (INR)', 450, startY, { width: 97, align: 'right' });
    doc.moveDown(0.6);
    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#cbd5e1').stroke();
    doc.moveDown(0.4);

    // Line items
    doc.font('Helvetica').fontSize(10);
    for (const item of order.items || []) {
      const y = doc.y;
      const label = item.size ? `${item.name} (${item.size})` : item.name;
      const lineTotal = (Number(item.price) * Number(item.qty)).toFixed(2);
      doc.text(label, 48, y, { width: 240 });
      doc.text(String(item.qty), 300, y, { width: 50, align: 'right' });
      doc.text(Number(item.price).toFixed(2), 360, y, { width: 80, align: 'right' });
      doc.text(lineTotal, 450, y, { width: 97, align: 'right' });
      doc.moveDown(0.5);
    }

    doc.moveDown(0.4);
    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#cbd5e1').stroke();
    doc.moveDown(0.6);

    // Totals
    const writeSummaryRow = (label, value, bold = false) => {
      const y = doc.y;
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 10);
      doc.text(label, 300, y, { width: 140, align: 'right' });
      doc.text(`INR ${value}`, 450, y, { width: 97, align: 'right' });
      doc.moveDown(0.5);
    };

    writeSummaryRow('Subtotal:', Number(order.subtotal || 0).toFixed(2));
    if (Number(order.discount) > 0) {
      writeSummaryRow(`Discount (${order.couponCode || 'PROMO'}):`, `-${Number(order.discount).toFixed(2)}`);
    }
    writeSummaryRow(`CGST (${cgstRate}%):`, cgst);
    writeSummaryRow(`SGST (${sgstRate}%):`, sgst);
    writeSummaryRow('Grand Total:', Number(order.total || 0).toFixed(2), true);

    doc.moveDown(1.5);
    doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('Thank you for dining with Café Emerald! This is a computer-generated tax invoice.', { align: 'center' });
  });
}

/**
 * Generates a GST Credit Note PDF buffer for a refunded order.
 */
function generateCreditNotePdfBuffer(order, refund = null, settings = {}) {
  const cafeName = settings.cafeName || 'Café Emerald';
  const address = settings.address || 'MG Road, Pune, Maharashtra 411001';
  const gstin = settings.gstin || 'N/A';
  const fssai = settings.fssai || 'N/A';
  const targetRefund = refund || (order.refunds && order.refunds[order.refunds.length - 1]) || {
    refundId: 'N/A',
    amount: order.refundedAmount || order.total,
    reason: 'Customer refund',
    creditNoteNumber: order.creditNoteNumber || `CE-CN/${order.orderNumber}`,
    createdAt: new Date().toISOString()
  };

  const refundAmount = Number(targetRefund.amount || 0);
  const totalTaxRate = Number(settings.cgstRate ?? 2.5) + Number(settings.sgstRate ?? 2.5);
  const taxableValue = refundAmount / (1 + totalTaxRate / 100);
  const taxReversal = refundAmount - taxableValue;

  return renderPdfToBuffer((doc) => {
    doc.fontSize(20).fillColor('#071a12').text(cafeName, { align: 'center' });
    doc.fontSize(10).fillColor('#475569').text(address, { align: 'center' });
    doc.fontSize(10).fillColor('#0f172a').text(`GSTIN: ${gstin}   |   FSSAI: ${fssai}   |   SAC: 996331`, { align: 'center' });

    doc.moveDown(1);
    doc.fontSize(14).fillColor('#991b1b').text('GST CREDIT NOTE', { align: 'center', underline: true });
    doc.moveDown(0.8);

    doc.fontSize(10).fillColor('#0f172a');
    doc.text(`Credit Note Number: ${targetRefund.creditNoteNumber || order.creditNoteNumber}`);
    doc.text(`Original Tax Invoice: ${order.invoiceNumber || order.orderNumber}`);
    doc.text(`Order Number: #${order.orderNumber}   |   Table: ${order.table}`);
    doc.text(`Refund ID: ${targetRefund.refundId}`);
    doc.text(`Date (IST): ${formatIstDateTime(targetRefund.createdAt)}`);
    doc.text(`Status: ${String(targetRefund.status || 'processed').toUpperCase()}`);
    doc.text(`Reason: ${targetRefund.reason || 'Customer requested refund'}`);

    doc.moveDown(1);
    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#cbd5e1').stroke();
    doc.moveDown(0.6);

    doc.font('Helvetica').fontSize(10);
    doc.text(`Taxable Value Reversed: INR ${taxableValue.toFixed(2)}`);
    doc.text(`CGST Reversal: INR ${(taxReversal / 2).toFixed(2)}`);
    doc.text(`SGST Reversal: INR ${(taxReversal / 2).toFixed(2)}`);
    doc.moveDown(0.4);
    doc.font('Helvetica-Bold').fontSize(12).text(`Total Credit Note Amount: INR ${refundAmount.toFixed(2)}`);

    doc.moveDown(1.5);
    doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('This Credit Note is issued against the referenced GST Tax Invoice.', { align: 'center' });
  });
}

module.exports = {
  generateInvoicePdfBuffer,
  generateCreditNotePdfBuffer
};
