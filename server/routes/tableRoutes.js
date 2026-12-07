const express = require('express');
const router = express.Router();
const { getTables, getTableQr, deleteTable } = require('../controllers/tableController');
const { protect, requirePermission } = require('../middleware/auth');

// Protected tables and QR generator endpoints
router.get('/', protect, requirePermission('tables:read'), getTables);
router.get('/:table/qr', protect, requirePermission('tables:read'), getTableQr);
router.delete('/:table', protect, requirePermission('tables:write'), deleteTable);

module.exports = router;
