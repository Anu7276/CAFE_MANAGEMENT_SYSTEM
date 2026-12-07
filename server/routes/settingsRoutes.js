const express = require('express');
const router = express.Router();
const { getSettings, updateSettings, getAuditLogs } = require('../controllers/settingsController');
const { protect, requirePermission, requireOwner } = require('../middleware/auth');
const { validateBody, validateQuery, updateSettingsSchema, auditQuerySchema } = require('../middleware/validate');

// Public can read general settings (acceptingOrders, cafeName)
router.get('/', getSettings);

// Protected update for staff / manager / owner (field-level checks inside controller)
router.patch('/', protect, requirePermission('settings:accepting_orders'), validateBody(updateSettingsSchema), updateSettings);

// Audit logs restricted to owner
router.get('/audit-logs', protect, requireOwner, validateQuery(auditQuerySchema), getAuditLogs);

module.exports = router;
