/**
 * One-time clean-up: rewrite story / post place names to their canonical
 * spelling ("GOA" → "Goa", "noida" → "Noida") so filters, stats and map pins
 * group them together. Safe to run repeatedly.
 *
 *   node scripts/normalizeCities.js          # dry run (prints changes)
 *   node scripts/normalizeCities.js --apply  # writes changes
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Story = require('../models/Story');
const Blog = require('../models/Blog');
const { canonicalCity } = require('../controllers/storyController');

const APPLY = process.argv.includes('--apply');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  let changed = 0;
  for (const [Model, field] of [[Story, 'placeVisited'], [Blog, 'city']]) {
    const docs = await Model.find({}).select(field).lean();
    for (const d of docs) {
      const fixed = canonicalCity(d[field] || '');
      if (fixed && fixed !== d[field]) {
        changed++;
        console.log(`${Model.modelName} ${d._id}: "${d[field]}" → "${fixed}"`);
        if (APPLY) await Model.updateOne({ _id: d._id }, { $set: { [field]: fixed } });
      }
    }
  }
  console.log(`${changed} record(s) ${APPLY ? 'updated' : 'would change (dry run — add --apply)'}.`);
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
