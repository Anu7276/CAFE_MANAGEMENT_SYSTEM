const express = require('express');
const router = express.Router();
const { getSalesSummary, getDailySettlement, exportReportsCsv } = require('../controllers/reportController');
const { protect, requirePermission } = require('../middleware/auth');
const { validateQuery, reportQuerySchema } = require('../middleware/validate');

router.get('/summary', protect, requirePermission('reports:read'), validateQuery(reportQuerySchema), getSalesSummary);
router.get('/settlement', protect, requirePermission('reports:read'), validateQuery(reportQuerySchema), getDailySettlement);
router.get('/export', protect, requirePermission('reports:read'), exportReportsCsv);

module.exports = router;
