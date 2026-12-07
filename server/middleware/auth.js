const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const DEV_EPHEMERAL_JWT = crypto.randomBytes(32).toString('hex');

function getJwtSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: JWT_SECRET is required in production.');
  }
  return DEV_EPHEMERAL_JWT;
}

/**
 * Role-based Permission Matrix
 * - owner: everything
 * - manager: menu, orders, reports, tables, settings:accepting_orders, refunds up to configurable limit
 * - kitchen: view orders, change kitchen statuses only
 * - cashier: view orders, take payments, mark paid, view tables
 * - staff: legacy floor-staff alias (orders read/status/mark_paid, items availability, tables read, settings:accepting_orders)
 */
const STAFF_ROLES = ['owner', 'manager', 'kitchen', 'cashier', 'staff'];

const ROLE_PERMISSIONS = {
  owner: ['*'],
  manager: [
    'orders:read',
    'orders:status',
    'orders:mark_paid',
    'orders:refund',
    'orders:invoice',
    'items:read',
    'items:write',
    'items:availability',
    'tables:read',
    'tables:write',
    'reports:read',
    'settings:accepting_orders'
  ],
  kitchen: [
    'orders:read',
    'orders:status',
    'orders:kot'
  ],
  cashier: [
    'orders:read',
    'orders:mark_paid',
    'orders:invoice',
    'tables:read'
  ],
  staff: [
    'orders:read',
    'orders:status',
    'orders:mark_paid',
    'orders:invoice',
    'orders:kot',
    'items:read',
    'items:availability',
    'tables:read',
    'settings:accepting_orders'
  ]
};

function normalizeRole(role) {
  if (role === 'admin') return 'owner';
  return role || 'staff';
}

function hasPermission(role, permission) {
  const normalized = normalizeRole(role);
  const perms = ROLE_PERMISSIONS[normalized] || [];
  return perms.includes('*') || perms.includes(permission);
}

const protect = async (req, res, next) => {
  // Cookie or Authorization header ONLY (no ?token= query param)
  let token = req.cookies?.emerald_token;

  if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({ success: false, message: 'Authentication required. No token found.' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(401).json({ success: false, message: 'User session expired or user no longer exists.' });
    }
    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
  }
};

const requireRole = (allowedRoles = STAFF_ROLES) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const userRole = normalizeRole(req.user.role);
  if (!allowedRoles.includes(userRole)) {
    return res.status(403).json({
      success: false,
      message: `Forbidden: requires one of the following roles: [${allowedRoles.join(', ')}]`
    });
  }
  next();
};

const requirePermission = (permission) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const userRole = normalizeRole(req.user.role);
  if (!hasPermission(userRole, permission)) {
    return res.status(403).json({
      success: false,
      message: `Forbidden: role '${userRole}' lacks permission '${permission}' (requires owner or authorized role).`
    });
  }
  next();
};

const requireOwner = requireRole(['owner']);
const adminOnly = requireRole(STAFF_ROLES);

module.exports = {
  protect,
  requireRole,
  requirePermission,
  requireOwner,
  adminOnly,
  hasPermission,
  normalizeRole,
  getJwtSecret,
  ROLE_PERMISSIONS,
  STAFF_ROLES
};
