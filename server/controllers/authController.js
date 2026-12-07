const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const { getJwtSecret } = require('../middleware/auth');

// Pre-computed bcrypt hash for constant-time comparison when email does not exist
const DUMMY_BCRYPT_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

function signAccessToken(id, role) {
  return jwt.sign({ id, role, type: 'access' }, getJwtSecret(), {
    expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '1h'
  });
}

function signRefreshToken(id, role) {
  return jwt.sign({ id, role, type: 'refresh' }, getJwtSecret(), {
    expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d'
  });
}

function buildCookieOptions(maxAgeMs) {
  const isProd = process.env.NODE_ENV === 'production';
  const cookieDomain = process.env.COOKIE_DOMAIN;

  const cookieOptions = {
    httpOnly: true,
    secure: isProd,
    maxAge: maxAgeMs
  };

  if (cookieDomain) {
    cookieOptions.domain = cookieDomain.startsWith('.') ? cookieDomain : `.${cookieDomain}`;
    cookieOptions.sameSite = 'lax';
  } else {
    cookieOptions.sameSite = isProd ? 'none' : 'lax';
  }

  return cookieOptions;
}

const setAuthCookies = (res, accessToken, refreshToken) => {
  res.cookie('emerald_token', accessToken, buildCookieOptions(60 * 60 * 1000)); // 1h
  if (refreshToken) {
    res.cookie('emerald_refresh_token', refreshToken, buildCookieOptions(7 * 24 * 60 * 60 * 1000)); // 7d
  }
};

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email });

    if (!user) {
      // Timing-safe path: always run bcrypt.compare so response time does not reveal account existence
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    if (User.isLocked(user)) {
      const waitMinutes = Math.ceil((new Date(user.lockUntil).getTime() - Date.now()) / 60000);
      return res.status(423).json({
        success: false,
        message: `Account is temporarily locked due to excessive failed attempts. Try again in ${waitMinutes} minute(s).`
      });
    }

    const isMatch = await User.comparePassword(password, user.passwordHash);
    if (!isMatch) {
      await User.registerFailedAttempt(user._id);
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    await User.resetFailedAttempts(user._id);

    const token = signAccessToken(user._id, user.role);
    const refreshToken = signRefreshToken(user._id, user.role);
    setAuthCookies(res, token, refreshToken);

    await AuditLog.logAction({
      userId: user._id,
      userEmail: user.email,
      userRole: user.role,
      action: 'staff_login',
      entity: 'User',
      entityId: user._id,
      details: { role: user.role },
      ip: req.ip
    });

    res.json({
      success: true,
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role
      },
      data: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        token
      }
    });
  } catch (error) {
    next(error);
  }
};

const refresh = async (req, res) => {
  const refreshToken = req.cookies?.emerald_refresh_token || req.body?.refreshToken;
  if (!refreshToken) {
    return res.status(401).json({ success: false, message: 'Refresh token required' });
  }

  try {
    const decoded = jwt.verify(refreshToken, getJwtSecret());
    if (decoded.type && decoded.type !== 'refresh') {
      return res.status(401).json({ success: false, message: 'Invalid refresh token type' });
    }
    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(401).json({ success: false, message: 'User no longer exists' });
    }

    const newAccessToken = signAccessToken(user._id, user.role);
    const newRefreshToken = signRefreshToken(user._id, user.role);
    setAuthCookies(res, newAccessToken, newRefreshToken);

    res.json({
      success: true,
      token: newAccessToken,
      data: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        token: newAccessToken
      }
    });
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid or expired refresh token' });
  }
};

const register = async (req, res, next) => {
  try {
    const { name, email, password, role } = req.body;
    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(400).json({ success: false, message: 'User already exists' });
    }

    const newUser = await User.create({ name, email, password, role });
    const token = signAccessToken(newUser._id, newUser.role);
    const refreshToken = signRefreshToken(newUser._id, newUser.role);
    setAuthCookies(res, token, refreshToken);

    res.status(201).json({
      success: true,
      data: {
        _id: newUser._id,
        name: newUser.name,
        email: newUser.email,
        role: newUser.role,
        token
      }
    });
  } catch (error) {
    next(error);
  }
};

const logout = async (req, res) => {
  const clearOptions = buildCookieOptions(0);
  delete clearOptions.maxAge;
  res.clearCookie('emerald_token', clearOptions);
  res.clearCookie('emerald_refresh_token', clearOptions);
  res.json({ success: true, message: 'Logged out successfully' });
};

const getMe = async (req, res) => {
  res.json({
    success: true,
    data: {
      _id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role
    }
  });
};

const listStaff = async (req, res, next) => {
  try {
    const staff = await User.find();
    res.json({ success: true, count: staff.length, data: staff });
  } catch (error) {
    next(error);
  }
};

const createStaff = async (req, res, next) => {
  try {
    const { name, email, password, role = 'staff' } = req.body;
    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(400).json({ success: false, message: 'User with this email already exists' });
    }

    const allowedRoles = ['owner', 'manager', 'kitchen', 'cashier', 'staff'];
    const targetRole = allowedRoles.includes(role) ? role : 'staff';

    const newStaff = await User.create({
      name,
      email,
      password,
      role: targetRole
    });

    await AuditLog.logAction({
      userId: req.user?._id,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      action: 'staff_created',
      entity: 'User',
      entityId: newStaff._id,
      details: { email: newStaff.email, role: newStaff.role },
      ip: req.ip
    });

    res.status(201).json({
      success: true,
      data: {
        _id: newStaff._id,
        name: newStaff.name,
        email: newStaff.email,
        role: newStaff.role
      }
    });
  } catch (error) {
    next(error);
  }
};

const deleteStaff = async (req, res, next) => {
  try {
    const target = await User.findById(req.params.id);
    if (!target) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (target.role === 'owner') {
      return res.status(403).json({ success: false, message: 'Cannot delete the primary owner account' });
    }

    if (target._id === req.user._id) {
      return res.status(400).json({ success: false, message: 'You cannot delete your own active account' });
    }

    await User.findByIdAndDelete(req.params.id);

    await AuditLog.logAction({
      userId: req.user?._id,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      action: 'staff_deleted',
      entity: 'User',
      entityId: req.params.id,
      details: { email: target.email, role: target.role },
      ip: req.ip
    });

    res.json({ success: true, message: 'Staff member removed successfully' });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  login,
  refresh,
  register,
  logout,
  getMe,
  listStaff,
  createStaff,
  deleteStaff
};
