/**
 * Create (or promote) the admin account — run once per environment:
 *
 *   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-unique-password' npm run seed:admin
 *
 * (or put ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME in server/.env).
 * No default password exists: the script refuses to run without one.
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const User = require('../models/User');
const { passwordProblem } = require('../utils/validation');

const seed = async () => {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const name = (process.env.ADMIN_NAME || 'Journal Admin').trim();

  if (!email || !password) {
    console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (environment or server/.env) before running this script.');
    process.exit(1);
  }
  const weak = passwordProblem(password);
  if (weak || password.length < 12) {
    console.error(`Refusing a weak admin password: ${weak || 'use at least 12 characters'}`);
    process.exit(1);
  }

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    const existing = await User.findOne({ email }).select('+password');
    if (existing) {
      existing.role = 'admin';
      existing.password = password; // re-hashed by the pre-save hook
      await existing.save();
      console.log(`Updated existing account ${email}: role=admin, password reset.`);
    } else {
      await User.create({ name, email, password, role: 'admin' });
      console.log(`Admin account created for ${email}.`);
    }
    process.exit(0);
  } catch (error) {
    console.error('Error seeding admin:', error.message);
    process.exit(1);
  }
};
seed();
