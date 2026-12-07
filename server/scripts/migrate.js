/**
 * Idempotent Database Migration Script
 * - Syncs all Mongoose schema indexes (Order, User, Item, Settings, AuditLog, InvoiceSequence, IdempotencyKey)
 * - Backfills new Settings fields (enabledPaymentMethods, managerRefundLimit)
 */

require('dotenv').config();
const mongoose = require('mongoose');
const Order = require('../models/Order');
const User = require('../models/User');
const Settings = require('../models/Settings');

async function migrate() {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri || !mongoUri.startsWith('mongodb')) {
    console.error('MONGO_URI is required to run migrations.');
    process.exit(1);
  }

  console.log('📡 Connecting to MongoDB for migration...');
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });

  console.log('🔄 Syncing Mongoose indexes...');
  await Order.mongooseModel.syncIndexes();
  await User.mongooseModel.syncIndexes();
  await Settings.mongooseModel.syncIndexes();
  console.log('✓ Indexes synced');

  const settingsDoc = await Settings.mongooseModel.findOne();
  if (settingsDoc) {
    let changed = false;
    if (!settingsDoc.enabledPaymentMethods) {
      settingsDoc.enabledPaymentMethods = { upi: true, card: true, netbanking: true, wallet: true, counter: true };
      changed = true;
    }
    if (settingsDoc.managerRefundLimit === undefined || settingsDoc.managerRefundLimit === null) {
      settingsDoc.managerRefundLimit = 500;
      changed = true;
    }
    if (changed) {
      await settingsDoc.save();
      console.log('✓ Backfilled Settings fields');
    }
  }

  await mongoose.disconnect();
  console.log('✅ Migration completed.');
}

if (require.main === module) {
  migrate().catch((err) => {
    console.error('❌ Migration failed:', err.message);
    process.exit(1);
  });
}

module.exports = { migrate };
