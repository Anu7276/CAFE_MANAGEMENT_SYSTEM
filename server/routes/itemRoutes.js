const express = require('express');
const router = express.Router();
const {
  getItems,
  getItemById,
  createItem,
  updateItem,
  toggleAvailability,
  deleteItem,
  restoreItem
} = require('../controllers/itemController');
const { protect, requirePermission } = require('../middleware/auth');
const upload = require('../middleware/upload');
const imageGuard = require('../middleware/imageGuard');
const {
  validateBody,
  validateQuery,
  createItemSchema,
  updateItemSchema,
  toggleAvailabilitySchema,
  itemsQuerySchema
} = require('../middleware/validate');

// Public menu items
router.get('/', validateQuery(itemsQuerySchema), getItems);
router.get('/:id', getItemById);

// Staff can toggle availability when items run out during shifts
router.patch('/:id/availability', protect, requirePermission('items:availability'), validateBody(toggleAvailabilitySchema), toggleAvailability);

// Owner / Manager menu mutations (with magic-byte imageGuard & Zod validation)
router.post('/', protect, requirePermission('items:write'), upload.single('imageFile'), imageGuard, validateBody(createItemSchema), createItem);
router.put('/:id', protect, requirePermission('items:write'), upload.single('imageFile'), imageGuard, validateBody(updateItemSchema), updateItem);
router.delete('/:id', protect, requirePermission('items:write'), deleteItem);
router.patch('/:id/restore', protect, requirePermission('items:write'), restoreItem);

module.exports = router;
