const { z } = require('zod');

const formatZodError = (err) =>
  err.issues.map((i) => ({
    field: i.path.join('.'),
    message: i.message
  }));

const validateBody = (schema) => (req, res, next) => {
  try {
    req.body = schema.parse(req.body ?? {});
    next();
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: formatZodError(err)
      });
    }
    next(err);
  }
};

const validateQuery = (schema) => (req, res, next) => {
  try {
    req.query = schema.parse(req.query ?? {});
    next();
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        message: 'Invalid query parameters',
        errors: formatZodError(err)
      });
    }
    next(err);
  }
};

const booleanLike = z.preprocess((val) => {
  if (typeof val === 'string') {
    if (val === 'true') return true;
    if (val === 'false') return false;
  }
  return val;
}, z.boolean());

// Auth Schemas
const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters')
});

const registerSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  role: z.enum(['owner', 'manager', 'kitchen', 'cashier', 'staff', 'customer']).default('staff')
});

const createStaffSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().email('Invalid email address'),
  password: z.string().min(8, 'Staff password must be at least 8 characters'),
  role: z.enum(['owner', 'manager', 'kitchen', 'cashier', 'staff']).default('staff')
});

// Order Schemas
const orderItemInputSchema = z.object({
  itemId: z.string().min(1, 'Item ID is required'),
  name: z.string().optional(),
  size: z.string().optional().default(''),
  qty: z.coerce.number().int().min(1, 'Quantity must be at least 1').max(20, 'Maximum 20 per item')
});

const createOrderSchema = z.object({
  table: z.coerce.number().int().positive('Table must be a positive integer'),
  tableSig: z.string().optional(),
  items: z.array(orderItemInputSchema).min(1, 'Order must contain at least 1 item'),
  note: z.string().max(300, 'Note cannot exceed 300 characters').optional().default(''),
  paymentMethod: z.enum(['counter', 'upi', 'card', 'netbanking', 'wallet']).default('counter'),
  couponCode: z.string().max(40).optional(),
  isTest: z.boolean().optional().default(false)
});

const updateOrderStatusSchema = z.object({
  status: z.enum(['new', 'preparing', 'ready', 'served', 'rejected', 'failed', 'partially_refunded', 'refunded']),
  note: z.string().max(300).optional()
});

const cancelOrderSchema = z.object({
  orderToken: z.string().min(16, 'Valid order token is required'),
  reason: z.string().max(300).optional()
});

const markPaidSchema = z.object({
  paymentMethod: z.enum(['cash', 'counter', 'upi', 'card', 'netbanking', 'wallet']).default('cash')
});

const refundOrderSchema = z.object({
  amount: z.coerce.number().positive('Refund amount must be greater than zero').optional(),
  reason: z.string().max(300).optional().default('Customer requested refund')
});

const emailInvoiceSchema = z.object({
  email: z.string().email('Valid recipient email is required')
});

const ordersQuerySchema = z.object({
  status: z.string().optional(),
  table: z.coerce.number().int().positive().optional(),
  paymentStatus: z.string().optional(),
  search: z.string().max(100).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  includeTest: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

// Item Schemas
const createItemSchema = z.object({
  name: z.string().min(2, 'Item name must be at least 2 characters').max(120),
  category: z.string().min(1, 'Category is required'),
  price: z.coerce.number().positive('Price must be greater than zero'),
  description: z.string().max(500).optional().default(''),
  image: z.string().optional(),
  emoji: z.string().optional().default('☕'),
  isVeg: booleanLike.default(true),
  isAvailable: booleanLike.optional().default(true),
  gstRate: z.coerce.number().min(0).max(28).optional(),
  dietaryTags: z.union([z.array(z.string()), z.string()]).optional(),
  sizes: z.union([
    z.array(z.object({
      name: z.string(),
      extra: z.coerce.number().min(0).default(0)
    })),
    z.string()
  ]).optional().default([])
});

const updateItemSchema = createItemSchema.partial();

const toggleAvailabilitySchema = z.object({
  isAvailable: booleanLike.optional()
});

const itemsQuerySchema = z.object({
  category: z.string().optional(),
  search: z.string().max(100).optional(),
  vegOnly: z.enum(['true', 'false']).optional(),
  includeDeleted: z.enum(['true', 'false']).optional()
});

// Payment Schemas
const initiatePaymentSchema = z.object({
  orderToken: z.string().min(16).optional(),
  orderId: z.string().min(1).optional(),
  method: z.enum(['upi', 'card', 'netbanking', 'wallet']).optional().default('upi')
}).refine((data) => Boolean(data.orderToken || data.orderId), {
  message: 'Either orderToken or orderId is required'
});

const verifyPaymentSchema = z.object({
  razorpayOrderId: z.string().min(1, 'razorpayOrderId is required'),
  razorpayPaymentId: z.string().min(1, 'razorpayPaymentId is required'),
  razorpaySignature: z.string().optional(),
  orderToken: z.string().optional()
});

// Settings & Reports Schemas
const updateSettingsSchema = z.object({
  acceptingOrders: booleanLike.optional(),
  cafeName: z.string().min(2).max(100).optional(),
  businessName: z.string().min(2).max(100).optional(),
  tagline: z.string().max(200).optional(),
  gstin: z.string().max(20).optional(),
  fssai: z.string().max(20).optional(),
  address: z.string().max(300).optional(),
  phone: z.string().max(30).optional(),
  cgstRate: z.coerce.number().min(0).max(14).optional(),
  sgstRate: z.coerce.number().min(0).max(14).optional(),
  taxRate: z.coerce.number().min(0).max(28).optional(),
  totalTables: z.coerce.number().int().min(1).max(100).optional(),
  maxOpenOrdersPerTable: z.coerce.number().int().min(1).max(20).optional(),
  requirePaymentBeforeKds: booleanLike.optional(),
  onlinePaymentEnabled: booleanLike.optional(),
  managerRefundLimit: z.coerce.number().min(0).max(100000).optional(),
  enabledPaymentMethods: z.object({
    upi: booleanLike.optional(),
    card: booleanLike.optional(),
    netbanking: booleanLike.optional(),
    wallet: booleanLike.optional(),
    counter: booleanLike.optional()
  }).optional()
});

const reportQuerySchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  format: z.enum(['json', 'csv']).optional()
});

const auditQuerySchema = z.object({
  entity: z.string().optional(),
  action: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

module.exports = {
  validateBody,
  validateQuery,
  loginSchema,
  registerSchema,
  createStaffSchema,
  createOrderSchema,
  updateOrderStatusSchema,
  cancelOrderSchema,
  markPaidSchema,
  refundOrderSchema,
  emailInvoiceSchema,
  ordersQuerySchema,
  createItemSchema,
  updateItemSchema,
  toggleAvailabilitySchema,
  itemsQuerySchema,
  initiatePaymentSchema,
  verifyPaymentSchema,
  updateSettingsSchema,
  reportQuerySchema,
  auditQuerySchema
};
