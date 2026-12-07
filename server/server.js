const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const mongoSanitize = require('express-mongo-sanitize');
const morgan = require('morgan');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
require('dotenv').config();

const { validateProductionSecrets } = require('./config/validateSecrets');
// Enforce strong secrets on startup in production
validateProductionSecrets();

const { initSentry } = require('./config/sentry');
const { connectDB, getStatus } = require('./config/db');
const { setupRedisAdapter } = require('./config/redis');
const { logger, httpLogger } = require('./config/logger');
const { errorHandler } = require('./middleware/error');
const { apiLimiter, getSharedRedisClient } = require('./middleware/rateLimiter');
const { getJwtSecret, STAFF_ROLES } = require('./middleware/auth');
const Order = require('./models/Order');
const mongoose = require('mongoose');
const { startReconciliationJob } = require('./jobs/reconcilePayments');

// Route Imports
const authRoutes = require('./routes/authRoutes');
const itemRoutes = require('./routes/itemRoutes');
const orderRoutes = require('./routes/orderRoutes');
const tableRoutes = require('./routes/tableRoutes');
const reportRoutes = require('./routes/reportRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const paymentRoutes = require('./routes/paymentRoutes');

connectDB();

const app = express();
initSentry(app);
const server = http.createServer(app);

// Production Configuration: Trust Reverse Proxy (Render, Railway, Nginx, Cloudflare)
app.set('trust proxy', Number(process.env.TRUST_PROXY || 1));

// Allowed origins for CORS (supporting sibling subdomains e.g. order.yourcafe.com and api.yourcafe.com)
const allowedOrigins = [
  process.env.CLIENT_URL,
  process.env.PUBLIC_URL,
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000'
].filter(Boolean);

const isAllowedOrigin = (origin) => {
  if (!origin) return true; // Server-to-server, curl, mobile native
  if (process.env.NODE_ENV !== 'production') {
    return allowedOrigins.includes(origin) || origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:');
  }

  const prodOrigins = [process.env.CLIENT_URL, process.env.PUBLIC_URL].filter(Boolean);
  if (prodOrigins.includes(origin)) return true;

  // Sibling subdomain check: allow *.yourcafe.com if COOKIE_DOMAIN is set
  const cookieDomain = process.env.COOKIE_DOMAIN;
  if (cookieDomain) {
    try {
      const url = new URL(origin);
      const cleanDomain = cookieDomain.startsWith('.') ? cookieDomain.slice(1) : cookieDomain;
      if (url.hostname === cleanDomain || url.hostname.endsWith(`.${cleanDomain}`)) {
        return true;
      }
    } catch {}
  }

  return false;
};

const corsOptions = {
  origin: (origin, callback) => {
    if (isAllowedOrigin(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Blocked by CORS policy: Origin not allowed'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Table-Sig', 'X-Requested-With']
};

// Setup Socket.io with auth & room segregation
const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Blocked by Socket.io CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH']
  }
});
app.set('io', io);
setupRedisAdapter(io);

// Security & Parsing Middlewares with updated Helmet CSP for Cloudinary, Razorpay & Sibling Subdomains
const cspConnectSrc = [
  "'self'",
  "ws:",
  "wss:",
  "https://api.razorpay.com",
  "https://lumberjack.razorpay.com",
  "https://*.razorpay.com",
  "https://res.cloudinary.com",
  process.env.CLIENT_URL || "http://localhost:5173"
];

if (process.env.COOKIE_DOMAIN) {
  const cleanDomain = process.env.COOKIE_DOMAIN.startsWith('.') ? process.env.COOKIE_DOMAIN.slice(1) : process.env.COOKIE_DOMAIN;
  cspConnectSrc.push(`https://*.${cleanDomain}`);
  cspConnectSrc.push(`wss://*.${cleanDomain}`);
}

app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://checkout.razorpay.com"],
      frameSrc: ["'self'", "https://api.razorpay.com", "https://checkout.razorpay.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "https://images.unsplash.com", "https://res.cloudinary.com"],
      connectSrc: cspConnectSrc
    }
  }
}));

app.use(cors(corsOptions));
app.use(cookieParser());
app.use(express.json({
  limit: '10mb',
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Data sanitization against NoSQL query injection
app.use(mongoSanitize({
  replaceWith: '_'
}));

// Apply global rate limiting to all /api routes
app.use('/api', apiLimiter);

// Structured Pino HTTP logging
app.use(httpLogger);

// Serve static uploads
const uploadsDir = path.join(__dirname, 'public/uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
app.use('/uploads', express.static(uploadsDir));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/items', itemRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/tables', tableRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/payments', paymentRoutes);

// Health check (Liveness probe)
app.get('/health', (req, res) => res.json({
  status: 'healthy',
  env: process.env.NODE_ENV || 'development',
  timestamp: new Date().toISOString()
}));

// Build telemetry and version metadata
const BUILD_TIME = process.env.BUILD_TIME || new Date().toISOString();
let GIT_SHA = process.env.GIT_SHA || process.env.RENDER_GIT_COMMIT || process.env.VERCEL_GIT_COMMIT_SHA || 'unknown';
try {
  if (GIT_SHA === 'unknown') {
    const { execSync } = require('child_process');
    GIT_SHA = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  }
} catch {}

app.get('/api/version', (req, res) => {
  res.json({
    success: true,
    name: 'cafe-emerald-api',
    version: '1.0.0',
    gitSha: GIT_SHA,
    buildTime: BUILD_TIME,
    nodeEnv: process.env.NODE_ENV || 'development',
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

// Readiness check (Readiness probe: checks MongoDB and Redis when configured)
app.get('/ready', async (req, res) => {
  const isDbReady = getStatus();
  let redisStatus = 'not_configured';
  const redisClient = getSharedRedisClient();
  if (redisClient) {
    try {
      const pong = await redisClient.ping();
      redisStatus = pong === 'PONG' ? 'connected' : 'degraded';
    } catch {
      redisStatus = 'disconnected';
    }
  }

  if (process.env.NODE_ENV === 'production' && (!isDbReady || redisStatus === 'disconnected')) {
    return res.status(503).json({
      status: 'unready',
      database: isDbReady ? 'connected' : 'disconnected',
      redis: redisStatus,
      timestamp: new Date().toISOString()
    });
  }
  res.json({
    status: 'ready',
    database: isDbReady ? 'connected' : 'local_store',
    redis: redisStatus,
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

// Production client serving (if built)
const clientDist = path.join(__dirname, '../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// Error handling middleware
app.use(errorHandler);

// Socket.io authenticated rooms:
// 1. Staff / Admin room ('admin_kds') requires valid JWT from handshake.auth.token ONLY (no ?token= query param)
// 2. Customer tracking room ('order_<orderToken>') requires a valid existing orderToken
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (token) {
      try {
        const decoded = jwt.verify(token, getJwtSecret());
        socket.user = decoded;
      } catch (err) {
        // Token invalid or expired, continue as guest
      }
    }
    next();
  } catch (err) {
    next();
  }
});

const KDS_ALLOWED_ROLES = [...STAFF_ROLES, 'admin'];

io.on('connection', (socket) => {
  if (socket.user && KDS_ALLOWED_ROLES.includes(socket.user.role)) {
    socket.join('admin_kds');
  }

  // Allow customer to join only their specific order tracking room with a valid orderToken
  socket.on('join:order', async (data) => {
    const orderToken = typeof data === 'string' ? data : data?.orderToken;
    if (orderToken && typeof orderToken === 'string' && orderToken.length >= 16) {
      const order = await Order.findByToken(orderToken).catch(() => null);
      if (!order) {
        socket.emit('joined:order', { success: false, message: 'Invalid order token' });
        return;
      }
      const room = `order_${orderToken}`;
      socket.join(room);
      socket.emit('joined:order', { room, success: true });
    }
  });

  // Allow admin client to explicitly join admin_kds if authenticated after connection
  socket.on('auth:staff', (token) => {
    try {
      const decoded = jwt.verify(token, getJwtSecret());
      if (KDS_ALLOWED_ROLES.includes(decoded.role)) {
        socket.user = decoded;
        socket.join('admin_kds');
        socket.emit('auth:success', { role: decoded.role });
      }
    } catch (err) {
      socket.emit('auth:error', { message: 'Invalid or expired staff token' });
    }
  });

  socket.on('disconnect', () => {
    // Clean disconnection
  });
});

const PORT = process.env.PORT || 5000;
let reconcileTimer = null;
if (require.main === module) {
  reconcileTimer = startReconciliationJob(io, 5 * 60 * 1000);
  server.listen(PORT, () => {
    console.log(`\n=================================================`);
    console.log(`  ☕ Café Emerald MERN Server (Production Ready)`);
    console.log(`  🌐 Server running on: http://localhost:${PORT}`);
    console.log(`  📡 WebSocket Socket.io with Room Auth enabled`);
    console.log(`  🛡️ Rate Limiting, Mongo Sanitize, Helmet active`);
    console.log(`=================================================\n`);
  });
}

// Graceful Shutdown Handler: stop accepting connections, finish in-flight requests, close Socket.IO, MongoDB, and Redis
const handleGracefulShutdown = (signal) => {
  logger.info(`Received ${signal}. Starting graceful shutdown...`);
  if (reconcileTimer) clearInterval(reconcileTimer);

  const forceTimer = setTimeout(() => {
    logger.error('Forced process termination due to timeout.');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  server.close(async () => {
    logger.info('HTTP server closed.');
    try {
      await new Promise((resolve) => io.close(() => resolve()));
      logger.info('Socket.IO server closed.');
    } catch {}
    try {
      if (mongoose.connection && mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
        logger.info('MongoDB disconnected.');
      }
    } catch {}
    try {
      const redisClient = getSharedRedisClient();
      if (redisClient && typeof redisClient.quit === 'function') {
        await redisClient.quit();
        logger.info('Redis client closed.');
      }
    } catch {}
    clearTimeout(forceTimer);
    process.exit(0);
  });
};

process.on('SIGTERM', () => handleGracefulShutdown('SIGTERM'));
process.on('SIGINT', () => handleGracefulShutdown('SIGINT'));

module.exports = { app, server };
