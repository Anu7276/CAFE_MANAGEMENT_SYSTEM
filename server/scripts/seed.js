/**
 * Production Database Seeder
 * Creates the initial owner account from ADMIN_EMAIL & ADMIN_PASSWORD environment variables.
 * Fails fast in EVERY environment if credentials are missing, shorter than 12 chars, or weak.
 * Never prints the password.
 */

require('dotenv').config();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { readStore, writeStore } = require('../models/storeAdapter');

const COMMON_PASSWORDS = new Set([
  'password1234',
  'admin1234567',
  '123456789012',
  'qwerty123456',
  'letmein12345',
  'welcome12345',
  'cafeemerald1',
  'devadmin@emerald2026',
  'adminpassword123',
  'password@123',
  'changeme1234'
]);

function validateAdminCredentials(email, password) {
  if (!email || !password) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD environment variables are strictly required.');
  }
  if (typeof password !== 'string' || password.length < 12) {
    throw new Error('ADMIN_PASSWORD must be at least 12 characters long.');
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    throw new Error('ADMIN_PASSWORD is in the common-password blocklist. Choose a stronger password.');
  }
}

async function seed() {
  console.log('\n===============================================');
  console.log('  🌱 CAFÉ EMERALD - DATABASE SEED SCRIPT');
  console.log('===============================================\n');

  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;

  try {
    validateAdminCredentials(adminEmail, adminPassword);
  } catch (err) {
    console.error(`🛑 FATAL: ${err.message}`);
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(adminPassword, 12);

  const mongoUri = process.env.MONGO_URI;
  if (mongoUri && mongoUri.startsWith('mongodb')) {
    try {
      console.log(`📡 Connecting to MongoDB at ${mongoUri.replace(/:([^:@]{1,})@/, ':****@')}...`);
      await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
      console.log('✓ Connected to MongoDB');

      const UserSchema = new mongoose.Schema({
        _id: String,
        name: String,
        email: { type: String, unique: true },
        passwordHash: String,
        role: String,
        failedLoginAttempts: { type: Number, default: 0 },
        lockUntil: Date
      }, { timestamps: true, _id: false });

      const SettingsSchema = new mongoose.Schema({
        acceptingOrders: { type: Boolean, default: true },
        cafeName: { type: String, default: 'Café Emerald' },
        tagline: { type: String, default: 'Artisanal Coffee & Gourmet Bakery' },
        gstin: { type: String, default: '' },
        fssai: { type: String, default: '' },
        address: { type: String, default: '' },
        phone: { type: String, default: '' },
        cgstRate: { type: Number, default: 2.5 },
        sgstRate: { type: Number, default: 2.5 },
        totalTables: { type: Number, default: 20 },
        updatedBy: String
      }, { timestamps: true });

      const UserModel = mongoose.models.User || mongoose.model('User', UserSchema);
      const SettingsModel = mongoose.models.Settings || mongoose.model('Settings', SettingsSchema);

      const existingOwner = await UserModel.findOne({ email: adminEmail.toLowerCase() });
      if (existingOwner) {
        existingOwner.passwordHash = passwordHash;
        existingOwner.role = 'owner';
        existingOwner.failedLoginAttempts = 0;
        existingOwner.lockUntil = null;
        await existingOwner.save();
        console.log(`✓ Updated owner account: ${adminEmail} (role: owner)`);
      } else {
        await UserModel.create({
          _id: 'usr_owner_' + Date.now(),
          name: 'Primary Owner',
          email: adminEmail.toLowerCase(),
          passwordHash,
          role: 'owner',
          failedLoginAttempts: 0
        });
        console.log(`✓ Provisioned initial owner account: ${adminEmail} (role: owner)`);
      }

      const existingSettings = await SettingsModel.findOne();
      if (!existingSettings) {
        await SettingsModel.create({
          acceptingOrders: true,
          cafeName: process.env.CAFE_NAME || 'Café Emerald',
          tagline: process.env.CAFE_TAGLINE || 'Artisanal Coffee & Gourmet Bakery',
          gstin: process.env.CAFE_GSTIN || '',
          fssai: process.env.CAFE_FSSAI || '',
          address: process.env.CAFE_ADDRESS || 'Ground Floor, Emerald Heights, MG Road, Pune, MH 411001',
          phone: process.env.CAFE_PHONE || '+91 98765 43210',
          cgstRate: 2.5,
          sgstRate: 2.5,
          totalTables: 20,
          updatedBy: adminEmail
        });
        console.log('✓ Initialized default business Settings document');
      }

      await mongoose.disconnect();
      console.log('✓ MongoDB connection closed');
    } catch (err) {
      console.warn(`⚠️ MongoDB seed failed or unavailable (${err.message}).`);
      if (process.env.NODE_ENV === 'production') {
        process.exit(1);
      }
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    try {
      const store = readStore();
      if (!store.users) store.users = [];

      const ownerIdx = store.users.findIndex((u) => u.email.toLowerCase() === adminEmail.toLowerCase());
      if (ownerIdx >= 0) {
        store.users[ownerIdx].passwordHash = passwordHash;
        store.users[ownerIdx].role = 'owner';
        store.users[ownerIdx].failedLoginAttempts = 0;
        store.users[ownerIdx].lockUntil = null;
      } else {
        store.users.unshift({
          _id: 'usr_owner_' + Date.now(),
          name: 'Primary Owner',
          email: adminEmail.toLowerCase(),
          passwordHash,
          role: 'owner',
          failedLoginAttempts: 0,
          lockUntil: null
        });
      }

      if (!store.settings) {
        store.settings = {
          acceptingOrders: true,
          cafeName: process.env.CAFE_NAME || 'Café Emerald',
          tagline: process.env.CAFE_TAGLINE || 'Artisanal Coffee & Gourmet Bakery',
          gstin: process.env.CAFE_GSTIN || '',
          fssai: process.env.CAFE_FSSAI || '',
          address: process.env.CAFE_ADDRESS || 'Ground Floor, Emerald Heights, MG Road, Pune, MH 411001',
          phone: process.env.CAFE_PHONE || '+91 98765 43210',
          cgstRate: 2.5,
          sgstRate: 2.5,
          totalTables: 20,
          updatedAt: new Date().toISOString(),
          updatedBy: adminEmail
        };
      }

      writeStore(store);
      console.log(`✓ Local store updated with owner: ${adminEmail}`);
    } catch (err) {
      console.error('❌ Failed to update local store:', err.message);
    }
  }

  console.log('\n✅ Seed completed successfully.\n');
  process.exit(0);
}

if (require.main === module) {
  seed();
}

module.exports = { seed, validateAdminCredentials, COMMON_PASSWORDS };
