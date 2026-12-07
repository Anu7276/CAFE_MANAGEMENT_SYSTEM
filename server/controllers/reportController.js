const Order = require('../models/Order');
const {
  getIstDateKey,
  getIstStartOfDayMs,
  getIstHour,
  parseIstDateRange
} = require('../utils/istTime');

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function escapeCsvCell(val) {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsvWithBom(headers, rows) {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  // UTF-8 BOM so Microsoft Excel opens Hindi & Gujarati characters properly
  return '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
}

/**
 * Get comprehensive sales analytics and reports grouped in Asia/Kolkata (IST)
 */
const getSalesSummary = async (req, res, next) => {
  try {
    const { startDate, endDate } = req.query;
    let orders = await Order.find();

    // Strictly exclude test orders from sales totals and reports
    orders = orders.filter((o) => !o.isTest && !o.isDeleted);

    const { startMs, endMs } = parseIstDateRange(startDate, endDate);
    const filteredOrders = orders.filter((o) => {
      const ts = new Date(o.createdAt).getTime();
      if (startMs !== null && ts < startMs) return false;
      if (endMs !== null && ts > endMs) return false;
      return true;
    });

    const now = new Date();
    const todayDateKey = getIstDateKey(now);
    const startOfTodayIst = getIstStartOfDayMs(now);

    const todayOrders = orders.filter((o) => new Date(o.createdAt).getTime() >= startOfTodayIst);
    const validTodayOrders = todayOrders.filter((o) => !['rejected', 'failed'].includes(o.status));
    const validAllOrders = filteredOrders.filter((o) => !['rejected', 'failed'].includes(o.status));

    const todayRevenue = validTodayOrders.reduce((sum, o) => sum + (Number(o.total) || 0), 0);
    const todayTax = validTodayOrders.reduce((sum, o) => sum + (Number(o.tax) || 0), 0);
    const todaySubtotal = validTodayOrders.reduce((sum, o) => sum + (Number(o.subtotal) || 0), 0);
    const todayRefunds = validTodayOrders.reduce((sum, o) => sum + (Number(o.refundedAmount) || 0), 0);
    const todayOrdersCount = todayOrders.length;
    const todayCompletedCount = todayOrders.filter((o) => o.status === 'served').length;
    const todayPendingCount = todayOrders.filter((o) => ['new', 'preparing', 'ready'].includes(o.status)).length;
    const todayAverageOrderValue = todayOrdersCount > 0 ? Math.round(todayRevenue / todayOrdersCount) : 0;

    const allTimeRevenue = validAllOrders.reduce((sum, o) => sum + (Number(o.total) || 0), 0);
    const allTimeOrdersCount = filteredOrders.length;

    // Top Selling Items
    const itemMap = {};
    for (const order of validAllOrders) {
      if (Array.isArray(order.items)) {
        for (const item of order.items) {
          const key = item.name;
          if (!itemMap[key]) {
            itemMap[key] = {
              name: item.name,
              category: item.category || 'other',
              emoji: item.emoji || '☕',
              qtySold: 0,
              revenue: 0
            };
          }
          itemMap[key].qtySold += Number(item.qty) || 1;
          itemMap[key].revenue += (Number(item.price) || 0) * (Number(item.qty) || 1);
        }
      }
    }

    const topItems = Object.values(itemMap)
      .sort((a, b) => b.qtySold - a.qtySold)
      .slice(0, 10);

    // Sales by Category
    const categoryMap = {};
    for (const item of Object.values(itemMap)) {
      const cat = item.category || 'other';
      if (!categoryMap[cat]) {
        categoryMap[cat] = { category: cat, revenue: 0, count: 0 };
      }
      categoryMap[cat].revenue += item.revenue;
      categoryMap[cat].count += item.qtySold;
    }
    const salesByCategory = Object.values(categoryMap);

    // Hourly Sales Distribution (Today in IST)
    const hourlySales = Array(24)
      .fill(0)
      .map((_, hour) => ({
        hour: `${hour.toString().padStart(2, '0')}:00`,
        orders: 0,
        revenue: 0
      }));

    for (const order of validTodayOrders) {
      const hour = getIstHour(order.createdAt);
      hourlySales[hour].orders += 1;
      hourlySales[hour].revenue += Number(order.total) || 0;
    }

    // Daily sales grouped by IST YYYY-MM-DD
    const dailyMap = {};
    for (const order of validAllOrders) {
      const dayKey = getIstDateKey(order.createdAt);
      if (!dailyMap[dayKey]) {
        dailyMap[dayKey] = {
          date: dayKey,
          ordersCount: 0,
          grossRevenue: 0,
          refunds: 0,
          netRevenue: 0,
          gst: 0
        };
      }
      const gross = Number(order.total) || 0;
      const refunded = Number(order.refundedAmount) || 0;
      dailyMap[dayKey].ordersCount += 1;
      dailyMap[dayKey].grossRevenue = round2(dailyMap[dayKey].grossRevenue + gross);
      dailyMap[dayKey].refunds = round2(dailyMap[dayKey].refunds + refunded);
      dailyMap[dayKey].netRevenue = round2(dailyMap[dayKey].grossRevenue - dailyMap[dayKey].refunds);
      dailyMap[dayKey].gst = round2(dailyMap[dayKey].gst + (Number(order.tax) || 0));
    }
    const dailySales = Object.values(dailyMap).sort((a, b) => b.date.localeCompare(a.date));

    // Payment Methods Breakdown
    const paymentMethods = {
      counter: 0,
      upi: 0,
      cash: 0,
      card: 0,
      netbanking: 0,
      wallet: 0
    };
    for (const order of validTodayOrders) {
      const method = (order.paymentMethod || 'counter').toLowerCase();
      paymentMethods[method] = round2((paymentMethods[method] || 0) + (Number(order.total) || 0));
    }

    res.json({
      success: true,
      data: {
        timezone: 'Asia/Kolkata',
        todayDateKey,
        today: {
          revenue: round2(todayRevenue),
          subtotal: round2(todaySubtotal),
          tax: round2(todayTax),
          refunds: round2(todayRefunds),
          netRevenue: round2(todayRevenue - todayRefunds),
          ordersCount: todayOrdersCount,
          completedCount: todayCompletedCount,
          pendingCount: todayPendingCount,
          averageOrderValue: todayAverageOrderValue,
          hourlySales,
          paymentMethods
        },
        allTime: {
          revenue: round2(allTimeRevenue),
          ordersCount: allTimeOrdersCount
        },
        dailySales,
        topItems,
        salesByCategory
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Daily settlement report: totals by payment method, gross, refunds, net, and GST collected
 * for any date range in Asia/Kolkata (IST).
 */
const getDailySettlement = async (req, res, next) => {
  try {
    const { startDate, endDate } = req.query;
    const { startMs, endMs } = parseIstDateRange(startDate, endDate);

    let orders = await Order.find();
    orders = orders.filter((o) => {
      if (o.isTest || o.isDeleted) return false;
      if (['rejected', 'failed'].includes(o.status)) return false;
      const ts = new Date(o.createdAt).getTime();
      if (startMs !== null && ts < startMs) return false;
      if (endMs !== null && ts > endMs) return false;
      return true;
    });

    const byDate = {};
    const totalsByMethod = { counter: 0, cash: 0, upi: 0, card: 0, netbanking: 0, wallet: 0 };
    let grossTotal = 0;
    let refundsTotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let gstTotal = 0;

    for (const o of orders) {
      const dateKey = getIstDateKey(o.createdAt);
      if (!byDate[dateKey]) {
        byDate[dateKey] = {
          date: dateKey,
          ordersCount: 0,
          gross: 0,
          refunds: 0,
          net: 0,
          cgst: 0,
          sgst: 0,
          gst: 0,
          byMethod: { counter: 0, cash: 0, upi: 0, card: 0, netbanking: 0, wallet: 0 }
        };
      }

      const gross = Number(o.total) || 0;
      const refunded = Number(o.refundedAmount) || 0;
      const cgst = Number(o.cgst) || 0;
      const sgst = Number(o.sgst) || 0;
      const gst = Number(o.tax) || round2(cgst + sgst);
      const method = (o.paymentMethod || 'counter').toLowerCase();

      byDate[dateKey].ordersCount += 1;
      byDate[dateKey].gross = round2(byDate[dateKey].gross + gross);
      byDate[dateKey].refunds = round2(byDate[dateKey].refunds + refunded);
      byDate[dateKey].net = round2(byDate[dateKey].gross - byDate[dateKey].refunds);
      byDate[dateKey].cgst = round2(byDate[dateKey].cgst + cgst);
      byDate[dateKey].sgst = round2(byDate[dateKey].sgst + sgst);
      byDate[dateKey].gst = round2(byDate[dateKey].gst + gst);
      byDate[dateKey].byMethod[method] = round2((byDate[dateKey].byMethod[method] || 0) + gross);

      totalsByMethod[method] = round2((totalsByMethod[method] || 0) + gross);
      grossTotal = round2(grossTotal + gross);
      refundsTotal = round2(refundsTotal + refunded);
      cgstTotal = round2(cgstTotal + cgst);
      sgstTotal = round2(sgstTotal + sgst);
      gstTotal = round2(gstTotal + gst);
    }

    const days = Object.values(byDate).sort((a, b) => b.date.localeCompare(a.date));

    res.json({
      success: true,
      data: {
        timezone: 'Asia/Kolkata',
        summary: {
          ordersCount: orders.length,
          gross: grossTotal,
          refunds: refundsTotal,
          net: round2(grossTotal - refundsTotal),
          cgst: cgstTotal,
          sgst: sgstTotal,
          gst: gstTotal,
          byMethod: totalsByMethod
        },
        days
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * CSV Export with UTF-8 BOM for orders, settlement, or refunds
 */
const exportReportsCsv = async (req, res, next) => {
  try {
    const { type = 'orders', startDate, endDate } = req.query;
    const { startMs, endMs } = parseIstDateRange(startDate, endDate);

    let orders = await Order.find();
    orders = orders.filter((o) => {
      if (o.isTest || o.isDeleted) return false;
      const ts = new Date(o.createdAt).getTime();
      if (startMs !== null && ts < startMs) return false;
      if (endMs !== null && ts > endMs) return false;
      return true;
    });

    let csv = '';
    let filename = `cafe-emerald-${type}-${getIstDateKey(new Date())}.csv`;

    if (type === 'refunds') {
      const headers = ['Date (IST)', 'Order #', 'Credit Note', 'Refund ID', 'Amount (INR)', 'Status', 'Reason'];
      const rows = [];
      for (const o of orders) {
        for (const r of o.refunds || []) {
          rows.push([
            getIstDateKey(r.createdAt || o.createdAt),
            o.orderNumber,
            r.creditNoteNumber || o.creditNoteNumber || '',
            r.refundId || '',
            round2(r.amount),
            r.status || 'processed',
            r.reason || ''
          ]);
        }
      }
      csv = toCsvWithBom(headers, rows);
    } else if (type === 'settlement') {
      const byDate = {};
      for (const o of orders.filter((ord) => !['rejected', 'failed'].includes(ord.status))) {
        const dateKey = getIstDateKey(o.createdAt);
        if (!byDate[dateKey]) {
          byDate[dateKey] = { date: dateKey, count: 0, gross: 0, refunds: 0, gst: 0, upi: 0, cash: 0, card: 0 };
        }
        const d = byDate[dateKey];
        d.count += 1;
        d.gross = round2(d.gross + (Number(o.total) || 0));
        d.refunds = round2(d.refunds + (Number(o.refundedAmount) || 0));
        d.gst = round2(d.gst + (Number(o.tax) || 0));
        const method = (o.paymentMethod || 'counter').toLowerCase();
        if (method === 'upi') d.upi = round2(d.upi + (Number(o.total) || 0));
        else if (method === 'card') d.card = round2(d.card + (Number(o.total) || 0));
        else d.cash = round2(d.cash + (Number(o.total) || 0));
      }
      const headers = ['Date (IST)', 'Orders', 'Gross (INR)', 'Refunds (INR)', 'Net (INR)', 'GST (INR)', 'UPI', 'Cash/Counter', 'Card'];
      const rows = Object.values(byDate)
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((d) => [d.date, d.count, d.gross, d.refunds, round2(d.gross - d.refunds), d.gst, d.upi, d.cash, d.card]);
      csv = toCsvWithBom(headers, rows);
    } else {
      const headers = ['Date (IST)', 'Order #', 'Invoice #', 'Table', 'Status', 'Payment Method', 'Payment Status', 'Subtotal', 'CGST', 'SGST', 'Total', 'Refunded', 'Note'];
      const rows = orders.map((o) => [
        getIstDateKey(o.createdAt),
        o.orderNumber,
        o.invoiceNumber || '',
        o.table,
        o.status,
        o.paymentMethod,
        o.paymentStatus,
        round2(o.subtotal),
        round2(o.cgst),
        round2(o.sgst),
        round2(o.total),
        round2(o.refundedAmount),
        o.note || ''
      ]);
      csv = toCsvWithBom(headers, rows);
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getSalesSummary,
  getDailySettlement,
  exportReportsCsv
};
