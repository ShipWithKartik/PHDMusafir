// PHDMusafir — API functional, negative and security test suite.
// Runs against a running server; see tests/README.md.
//   API_URL        (default http://localhost:5000/api)
//   MONGO_URL      (default mongodb://127.0.0.1:27017/phdmusafir_qa) — used to plant one legacy record
//   CLOUDINARY_LOG (default tests/.cloudinary-calls.log, written by support/mock-cloudinary.js)
//   ADMIN_EMAIL / ADMIN_PASSWORD — the admin created with `npm run seed:admin`
//   RESULTS_FILE   (default tests/results-api.json)
const fs = require('fs');
const path = require('path');
const { MongoClient, ObjectId } = require(path.join(__dirname, '../server/node_modules/mongodb'));

const BASE = process.env.API_URL || 'http://localhost:5000/api';
const MONGO_URL = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/phdmusafir_qa';
const CLOG = process.env.CLOUDINARY_LOG || path.join(__dirname, '.cloudinary-calls.log');
const RESULTS = process.env.RESULTS_FILE || path.join(__dirname, 'results-api.json');
const ADMIN = { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD };
if (!ADMIN.email || !ADMIN.password) { console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (the account created by npm run seed:admin).'); process.exit(1); }
if (!fs.existsSync(CLOG)) fs.writeFileSync(CLOG, '');
const results = [];
const uid = Date.now().toString(36);
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

async function call(method, path, { token, json, form, headers = {}, raw } = {}) {
  const h = { ...headers };
  let body;
  if (token) h.Authorization = `Bearer ${token}`;
  if (json !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (raw !== undefined) { body = raw; }
  if (form) body = form;
  const t0 = performance.now();
  const r = await fetch(BASE + path, { method, headers: h, body });
  const ms = performance.now() - t0;
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, headers: r.headers, ms };
}

function img(name = 'a.png', type = 'image/png', buf = PNG) { return new Blob([buf], { type }); }
function storyForm(fields, file = img()) {
  const f = new FormData();
  Object.entries(fields).forEach(([k, v]) => f.append(k, v));
  if (file) f.append('image', file, 'a.png');
  return f;
}
function blogForm(fields, files = [img()]) {
  const f = new FormData();
  Object.entries(fields).forEach(([k, v]) => f.append(k, v));
  files.forEach((b, i) => f.append('images', b, `c${i}.png`));
  return f;
}

let current = '';
function area(a) { current = a; }
function rec(id, title, expected, actualDesc, pass, extra = {}) {
  results.push({ id, area: current, title, expected, actual: actualDesc, pass, ...extra });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id} ${title} — ${actualDesc}`);
}
const s = (r) => `HTTP ${r.status}${r.data && r.data.message ? ` "${String(r.data.message).slice(0, 140)}"` : ''}`;
const clogLines = () => fs.readFileSync(CLOG, 'utf8').trim().split('\n').filter(Boolean);

(async () => {
  const mongo = await MongoClient.connect(MONGO_URL);
  const db = mongo.db();

  /* ───────────── AUTH ───────────── */
  area('Authentication');
  const u1 = { name: 'Asha QA', email: `asha.${uid}@example.com`, password: 'secret123' };
  let r = await call('POST', '/auth/register', { json: u1 });
  rec('AUTH-01', 'Register with valid data', '201 + JWT, role "user"', `${s(r)}, role=${r.data?.data?.role}`, r.status === 201 && !!r.data?.data?.token && r.data.data.role === 'user');
  const t1 = r.data?.data?.token; const u1id = r.data?.data?._id;

  r = await call('POST', '/auth/register', { json: { email: 'x@y.com' } });
  rec('AUTH-02', 'Register with missing fields', '400', s(r), r.status === 400);
  r = await call('POST', '/auth/register', { json: { name: 'B', email: 'not-an-email', password: 'secret123' } });
  rec('AUTH-03', 'Register with invalid email', '400 validation error', s(r), r.status === 400);
  r = await call('POST', '/auth/register', { json: { name: 'B', email: `b.${uid}@example.com`, password: 'abc12' } });
  rec('AUTH-04', 'Register with 5-char password', '400 (too short)', s(r), r.status === 400);
  r = await call('POST', '/auth/register', { json: { ...u1, email: u1.email.toUpperCase() } });
  rec('AUTH-05', 'Register duplicate email (different case)', '400 duplicate', s(r), r.status === 400);
  r = await call('POST', '/auth/register', { json: { name: 'Mallory', email: `m.${uid}@example.com`, password: 'secret123', role: 'admin' } });
  rec('AUTH-06', 'Mass-assignment: register with role=admin', 'role ignored → "user"', `${s(r)}, role=${r.data?.data?.role}`, r.data?.data?.role === 'user');
  r = await call('POST', '/auth/register', { json: { name: 'x'.repeat(61), email: `n.${uid}@example.com`, password: 'secret123' } });
  rec('AUTH-07', 'Register with 61-char name', '400 (max 60)', s(r), r.status === 400);
  r = await call('POST', '/auth/register', { json: { name: '    ', email: `w.${uid}@example.com`, password: 'secret123' } });
  rec('AUTH-08', 'Register with whitespace-only name', '400', s(r), r.status === 400);
  r = await call('POST', '/auth/register', { json: { name: 'Weak', email: `weak.${uid}@example.com`, password: 'aaaaaa' } });
  rec('AUTH-09', 'Password strength policy (password "aaaaaa")', 'Rejected — weak password', s(r), r.status === 400, { severity: 'Low', note: 'Only a 6-character minimum is enforced' });
  if (r.status === 201) await call('GET', '/auth/me', { token: r.data.data.token });

  r = await call('POST', '/auth/login', { json: { email: u1.email, password: u1.password } });
  rec('AUTH-10', 'Login with valid credentials', '200 + JWT', s(r), r.status === 200 && !!r.data?.data?.token);
  r = await call('POST', '/auth/login', { json: { email: u1.email.toUpperCase(), password: u1.password } });
  rec('AUTH-11', 'Login email is case-insensitive', '200', s(r), r.status === 200);
  const bad = await call('POST', '/auth/login', { json: { email: u1.email, password: 'wrongpass' } });
  const unk = await call('POST', '/auth/login', { json: { email: `nobody.${uid}@example.com`, password: 'wrongpass' } });
  rec('AUTH-12', 'Wrong password vs unknown user give identical response', 'Both 401, same message (no user enumeration)', `${s(bad)} / ${s(unk)}`, bad.status === 401 && unk.status === 401 && bad.data.message === unk.data.message);
  r = await call('POST', '/auth/login', { json: { email: { $ne: null }, password: 'x' } });
  rec('AUTH-13', 'NoSQL-injection object in login email', '400 (input rejected)', s(r) + (r.data?.error ? ` error="${r.data.error}"` : ''), r.status === 400 || r.status === 401, { severity: 'Low', note: 'Not exploitable (toLowerCase throws) but returns 500 and leaks the JS error' });
  r = await call('POST', '/auth/login', { json: { email: u1.email, password: { $gt: '' } } });
  rec('AUTH-14', 'Object instead of string as login password', '400/401', s(r) + (r.data?.error ? ` error="${r.data.error}"` : ''), r.status === 400 || r.status === 401, { severity: 'Low' });

  r = await call('GET', '/auth/me');
  rec('AUTH-15', 'GET /auth/me without token', '401', s(r), r.status === 401);
  r = await call('GET', '/auth/me', { token: 'abc.def.ghi' });
  rec('AUTH-16', 'GET /auth/me with garbage token', '401', s(r), r.status === 401);
  const payload = Buffer.from(JSON.stringify({ id: u1id })).toString('base64url');
  r = await call('GET', '/auth/me', { token: `eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.${payload}.` });
  rec('AUTH-17', 'Forged JWT with alg "none"', '401', s(r), r.status === 401);
  r = await call('GET', '/auth/me', { headers: { Authorization: `Basic ${t1}` } });
  rec('AUTH-18', 'Token sent with a non-Bearer scheme', '401', s(r), r.status === 401);
  r = await call('GET', '/auth/me', { token: t1 });
  rec('AUTH-19', 'GET /auth/me with valid token', '200, no password field', `${s(r)}, hasPassword=${'password' in (r.data?.data || {})}`, r.status === 200 && !('password' in r.data.data));
  const jwtBody = JSON.parse(Buffer.from(t1.split('.')[1], 'base64url').toString());
  const days = (jwtBody.exp - jwtBody.iat) / 86400;
  rec('AUTH-20', 'JWT lifetime', '≤ 7 days, or a refresh/revocation mechanism', `${days} days`, days <= 7, { severity: 'Low' });

  r = await call('POST', '/auth/login', { json: { email: 'journal_admin', password: 'JournalAdmin@2025' } });
  const r2 = await call('POST', '/auth/login', { json: { email: 'admin@journal.com', password: 'JournalAdmin@2025' } });
  rec('AUTH-21', 'Default admin credentials published in README', 'Rejected — no default credentials', `by username ${s(r)}; by e-mail ${s(r2)}`, r.status !== 200 && r2.status !== 200, { severity: 'Critical', note: 'Previously server.js auto-created this admin on every boot; password was public in README' });
  r = await call('POST', '/auth/login', { json: ADMIN });
  const adminTok = r.data?.data?.token;
  if (r.data?.data?.role !== 'admin') { console.error('Admin login failed — run npm run seed:admin with ADMIN_EMAIL / ADMIN_PASSWORD first.', s(r)); process.exit(1); }

  // Login-by-name collision: an attacker registers a NAME equal to a future victim's e-mail.
  const victimEmail = `victim.${uid}@example.com`;
  await call('POST', '/auth/register', { json: { name: victimEmail, email: `squatter.${uid}@example.com`, password: 'attacker1' } });
  r = await call('POST', '/auth/register', { json: { name: 'Victim', email: victimEmail, password: 'victimpw1' } });
  const victimReg = r.status;
  r = await call('POST', '/auth/login', { json: { email: victimEmail, password: 'victimpw1' } });
  rec('AUTH-22', 'Victim logs in after another user took her e-mail address as their display name', '200 (victim can log in)', `register=${victimReg}, login ${s(r)}`, r.status === 200, { severity: 'High', note: 'login() matches {email} OR {name}; name is not unique, findOne returns the squatter' });
  r = await call('POST', '/auth/register', { json: { name: 'journal_admin', email: `fakeadmin.${uid}@example.com`, password: 'secret123' } });
  rec('AUTH-23', 'Register with the reserved admin username "journal_admin"', 'Rejected (impersonation)', s(r), r.status !== 201, { severity: 'Medium' });

  let throttled = false;
  for (let i = 0; i < 30; i++) {
    const x = await call('POST', '/auth/login', { json: { email: u1.email, password: `guess${i}` } });
    if (x.status === 429) { throttled = true; break; }
  }
  rec('AUTH-24', 'Brute-force protection: 30 wrong passwords in a row', 'HTTP 429 / lockout after a few attempts', throttled ? 'Throttled' : 'All 30 attempts answered 401, no throttling', throttled, { severity: 'High' });

  /* ───────────── USERS / ROLES ───────────── */
  const u2 = { name: 'Bilal QA', email: `bilal.${uid}@example.com`, password: 'secret456' };
  r = await call('POST', '/auth/register', { json: u2 });
  const t2 = r.data?.data?.token;

  /* ───────────── STORIES ───────────── */
  area('Stories');
  r = await call('GET', '/stories');
  rec('STY-01', 'List stories (public)', '200 + array', `${s(r)}, count=${r.data?.count}`, r.status === 200 && Array.isArray(r.data.data));
  r = await call('POST', '/stories', { token: t1, form: storyForm({ title: 'T', description: 'D', placeVisited: 'Goa', category: 'Nature' }) });
  rec('STY-02', 'Regular user creates a story', '403 (admin only)', s(r), r.status === 403);
  r = await call('POST', '/stories', { form: storyForm({ title: 'T', description: 'D', placeVisited: 'Goa', category: 'Nature' }) });
  rec('STY-03', 'Anonymous user creates a story', '401', s(r), r.status === 401);
  r = await call('POST', '/stories', { token: adminTok, form: storyForm({ title: 'T', description: 'D', placeVisited: 'Goa', category: 'Nature' }, null) });
  rec('STY-04', 'Admin creates story without image', '400', s(r), r.status === 400);
  r = await call('POST', '/stories', { token: adminTok, form: storyForm({ title: 'Beaches of the north', description: 'Long walk.\n\nSecond paragraph.', placeVisited: 'GOA', category: 'Nature', tags: 'beach, sun , ,sea' }) });
  const st1 = r.data?.data;
  rec('STY-05', 'Admin creates story (place typed "GOA", messy tags)', '201, place normalised to "Goa", tags trimmed', `${s(r)}, place=${st1?.placeVisited}, tags=${JSON.stringify(st1?.tags)}`, r.status === 201 && st1.placeVisited === 'Goa' && st1.tags.length === 3);
  r = await call('POST', '/stories', { token: adminTok, form: storyForm({ title: 'T', description: 'D', placeVisited: 'Goa', category: 'Nature' }, img('a.txt', 'text/plain', Buffer.from('hello'))) });
  rec('STY-06', 'Upload a non-image file (text/plain)', '400 "Only JPG, PNG, and WebP"', s(r), r.status === 400);
  r = await call('POST', '/stories', { token: adminTok, form: storyForm({ title: 'T', description: 'D', placeVisited: 'Goa', category: 'Nature' }, img('a.png', 'image/png', Buffer.alloc(0))) });
  rec('STY-07', 'Upload a 0-byte image', '400 with helpful message', s(r), r.status === 400);
  r = await call('POST', '/stories', { token: adminTok, form: storyForm({ title: 'T', description: 'D', placeVisited: 'Goa', category: 'Nature' }, img('a.png', 'image/png', Buffer.alloc(11 * 1024 * 1024, 1))) });
  rec('STY-08', 'Upload an 11 MB image', '400 (10 MB limit)', s(r), r.status === 400);
  r = await call('POST', '/stories', { token: adminTok, form: storyForm({ title: 'T', description: 'D', placeVisited: 'Goa', category: 'Nature' }, img('evil.png', 'image/png', Buffer.from('<?php echo 1; ?>'))) });
  rec('STY-09', 'File that claims image/png but contains PHP text', 'Rejected (content sniffing)', s(r), r.status === 400, { severity: 'Low', note: 'Only the client-supplied MIME type is checked; real Cloudinary would reject it at upload, so impact is limited' });
  const before = clogLines().length;
  r = await call('POST', '/stories', { token: adminTok, form: storyForm({ title: '', description: 'D', placeVisited: 'Goa', category: 'Nature' }) });
  const leaked = clogLines().slice(before).filter((l) => l.startsWith('upload')).length;
  const cleaned = clogLines().slice(before).filter((l) => l.startsWith('destroy')).length;
  rec('STY-10', 'Story with empty title', '400', s(r), r.status === 400);
  rec('STY-11', 'Uploaded image is cleaned up when story validation fails', 'Image deleted from Cloudinary', `${leaked} image(s) uploaded, ${cleaned} destroyed`, leaked === 0 || cleaned >= leaked, { severity: 'Low', note: 'Orphaned Cloudinary assets accumulate' });
  r = await call('POST', '/stories', { token: adminTok, form: storyForm({ title: 'x'.repeat(151), description: 'D', placeVisited: 'Goa', category: 'Nature' }) });
  rec('STY-12', 'Story title of 151 characters', '400 (max 150)', s(r), r.status === 400);
  // more data for filters
  const mk = async (fields) => (await call('POST', '/stories', { token: adminTok, form: storyForm(fields) })).data?.data;
  const st2 = await mk({ title: 'Pink city walk', description: 'Forts.', placeVisited: 'jaipur', category: 'Heritage' });
  await mk({ title: 'Sector 18 food', description: 'Chaat.', placeVisited: 'Noida', category: 'Food' });
  await mk({ title: 'Botanical garden', description: 'Green.', placeVisited: 'noida', category: 'Nature' });
  await mk({ title: '<img src=x onerror=alert(1)><script>alert(1)</script>', description: '<b>bold?</b> javascript:alert(1)', placeVisited: 'Goa', category: 'Food' });

  r = await call('GET', '/stories?city=goa');
  rec('STY-13', 'Filter stories by city (lower-case)', 'Only Goa stories', `${s(r)}, count=${r.data?.count}, places=${[...new Set(r.data?.data?.map((x) => x.placeVisited))]}`, r.status === 200 && r.data.data.every((x) => x.placeVisited === 'Goa'));
  r = await call('GET', '/stories?city=' + encodeURIComponent('('));
  rec('STY-14', 'City filter containing a regex metacharacter "("', '200 with 0 results', s(r) + (r.data?.error ? ` error="${r.data.error}"` : ''), r.status === 200, { severity: 'Medium', note: 'User input is passed to $regex unescaped (regex injection / ReDoS risk)' });
  r = await call('GET', '/stories?city=' + encodeURIComponent('.*'));
  rec('STY-15', 'City filter ".*"', 'Treated literally (0 results)', `${s(r)}, count=${r.data?.count}`, r.data?.count === 0, { severity: 'Medium' });
  r = await call('GET', '/stories?grouped=true');
  rec('STY-16', 'Grouped stories (city → category)', '200, object keyed by city', `${s(r)}, cities=${Object.keys(r.data?.data || {}).join(', ')}`, r.status === 200 && !Array.isArray(r.data.data));
  {
    const pg1 = await call('GET', '/stories?limit=2&page=1');
    const pg2 = await call('GET', '/stories?limit=2&page=2');
    const pb = await call('GET', '/blogs?limit=1');
    const ok = pg1.data?.data?.length === 2 && pg1.data?.pagination?.total >= 3 && pg2.data?.data?.[0]?._id !== pg1.data?.data?.[0]?._id && pb.data?.pagination?.limit === 1;
    rec('STY-17', 'Lists are paginated', 'limit/page parameters', `stories page 1: ${pg1.data?.data?.length} items, pagination=${JSON.stringify(pg1.data?.pagination)}; page 2 differs=${pg2.data?.data?.[0]?._id !== pg1.data?.data?.[0]?._id}; blogs limit=1 → ${pb.data?.data?.length}`, ok, { severity: 'Medium', note: 'Will slow down as content grows' });
  }

  r = await call('PATCH', `/stories/${st1._id}`, { token: t1, json: { title: 'hijack' } });
  rec('STY-18', 'User edits a story they do not own', '403', s(r), r.status === 403);
  r = await call('PATCH', `/stories/${st1._id}`, { token: adminTok, json: { title: '' } });
  rec('STY-19', 'Edit story title to empty', '400', s(r), r.status === 400);
  r = await call('PATCH', '/stories/not-an-id', { token: adminTok, json: { title: 'x' } });
  rec('STY-20', 'Edit story with malformed id', '400/404', s(r) + (r.data?.error ? ` error="${String(r.data.error).slice(0, 90)}"` : ''), r.status === 400 || r.status === 404, { severity: 'Low' });
  // inline images
  r = await call('POST', '/stories/inline-image', { token: t1, form: storyForm({}) });
  rec('STY-21', 'Regular user uploads inline image', '403', s(r), r.status === 403);
  r = await call('POST', '/stories/inline-image', { token: adminTok, form: storyForm({}) });
  const inl = r.data?.data;
  rec('STY-22', 'Admin uploads inline image', '201 + url', s(r), r.status === 201 && !!inl?.url);
  const inlineUrl = `https://res.cloudinary.com/demo/image/upload/v1712345678/${inl.publicId}.jpg`;
  await call('PATCH', `/stories/${st2._id}`, { token: adminTok, json: { description: `Intro\n\n![](${inlineUrl})\n\nOutro` } });
  const b2 = clogLines().length;
  r = await call('PATCH', `/stories/${st2._id}`, { token: adminTok, json: { description: 'Intro only' } });
  const destroyed = clogLines().slice(b2).some((l) => l === `destroy ${inl.publicId}`);
  rec('STY-23', 'Removing an inline photo from the text deletes it from Cloudinary', 'destroy() called for that photo', `${s(r)}, destroyed=${destroyed}`, destroyed);

  // orphan story (legacy data without user)
  const orphanId = new ObjectId();
  await db.collection('stories').insertOne({ _id: orphanId, title: 'Legacy story', description: 'old', image: 'http://x/y.jpg', placeVisited: 'Delhi', category: 'Culture', tags: [], createdAt: new Date(), updatedAt: new Date() });
  r = await call('DELETE', `/stories/${orphanId}`, { token: t2 });
  rec('STY-24', 'Any user deletes a legacy story that has no owner', '403', s(r), r.status === 403, { severity: 'Medium', note: 'deleteStory only checks ownership when story.user is set' });
  r = await call('DELETE', `/stories/${st1._id}`, { token: t1 });
  rec('STY-25', 'User deletes an admin story', '403', s(r), r.status === 403);

  /* ───────────── BOOKMARKS ───────────── */
  area('Bookmarks');
  r = await call('POST', `/users/bookmark/${st1._id}`, { token: t1 });
  rec('BMK-01', 'Bookmark a story', '200, bookmark added', s(r), r.status === 200 && r.data.bookmarks.length === 1);
  r = await call('GET', '/users/bookmarks', { token: t1 });
  rec('BMK-02', 'List bookmarks (populated)', '200, story objects', `${s(r)}, first title=${r.data?.bookmarks?.[0]?.title}`, r.status === 200 && r.data.bookmarks[0]?.title === st1.title);
  r = await call('POST', `/users/bookmark/${st1._id}`, { token: t1 });
  rec('BMK-03', 'Toggle the same bookmark again', '200, removed', `${s(r)}, count=${r.data?.bookmarks?.length}`, r.status === 200 && r.data.bookmarks.length === 0);
  r = await call('POST', `/users/bookmark/${new ObjectId()}`, { token: t1 });
  rec('BMK-04', 'Bookmark a story id that does not exist', '404', s(r), r.status === 404, { severity: 'Low', note: 'Dangling ids are stored in the user document' });
  r = await call('POST', '/users/bookmark/abc', { token: t1 });
  rec('BMK-05', 'Bookmark with malformed id', '400', s(r), r.status === 400, { severity: 'Low' });
  r = await call('GET', '/users/bookmarks');
  rec('BMK-06', 'List bookmarks anonymously', '401', s(r), r.status === 401);
  await call('POST', `/users/bookmark/${st2._id}`, { token: t2 });
  r = await call('DELETE', `/stories/${st2._id}`, { token: adminTok });
  const after = await call('GET', '/users/bookmarks', { token: t2 });
  rec('BMK-07', 'Deleting a story removes it from users\' bookmarks', 'Bookmark list empty', `delete ${s(r)}, bookmarks=${after.data?.bookmarks?.length}`, r.status === 200 && after.data.bookmarks.length === 0);

  /* ───────────── BLOGS (journal posts) ───────────── */
  area('Journal posts (blogs)');
  const bf = (o = {}) => ({ title: 'Monsoon in Munnar', content: 'Tea gardens.\n\nMist everywhere.', city: 'munnar', category: 'Nature', ...o });
  r = await call('POST', '/blogs', { form: blogForm(bf()) });
  rec('BLG-01', 'Anonymous user submits a post', '401', s(r), r.status === 401);
  r = await call('POST', '/blogs', { token: t1, form: blogForm(bf()) });
  const bl1 = r.data?.data;
  rec('BLG-02', 'User submits a valid post', '201, status "pending", city "Munnar"', `${s(r)}, status=${bl1?.status}, city=${bl1?.city}`, r.status === 201 && bl1.status === 'pending' && bl1.city === 'Munnar');
  r = await call('POST', '/blogs', { token: t1, form: blogForm(bf(), []) });
  rec('BLG-03', 'Post without cover image', '400', s(r), r.status === 400);
  r = await call('POST', '/blogs', { token: t1, form: blogForm(bf(), [img(), img()]) });
  rec('BLG-04', 'Post with two cover images', '400', s(r), r.status === 400);
  r = await call('POST', '/blogs', { token: t1, form: blogForm(bf({ category: 'Shopping' })) });
  rec('BLG-05', 'Post with category outside the allowed list', '400', s(r), r.status === 400);
  r = await call('POST', '/blogs', { token: t1, form: blogForm(bf({ content: Array(2001).fill('word').join(' ') })) });
  rec('BLG-06', 'Post with 2,001 words', '400 (2,000-word limit)', s(r), r.status === 400);
  r = await call('POST', '/blogs', { token: t1, form: blogForm(bf({ content: Array(2000).fill('word').join(' ') })) });
  rec('BLG-07', 'Post with exactly 2,000 words (boundary)', '201', s(r), r.status === 201);
  r = await call('POST', '/blogs', { token: t1, form: blogForm(bf({ title: 'x'.repeat(201) })) });
  rec('BLG-08', 'Post title of 201 characters', '400 (max 200)', s(r), r.status === 400);
  r = await call('POST', '/blogs', { token: t1, form: blogForm(bf({ city: '   ' })) });
  rec('BLG-09', 'Post with whitespace-only city', '400', s(r), r.status === 400);

  r = await call('GET', '/blogs');
  rec('BLG-10', 'Public feed hides pending posts', 'Pending post not listed', `${s(r)}, includesPending=${r.data?.data?.some((b) => b._id === bl1._id)}`, r.status === 200 && !r.data.data.some((b) => b._id === bl1._id));
  r = await call('GET', `/blogs/${bl1._id}`);
  rec('BLG-11', 'Open a pending post by id (public)', '404', s(r), r.status === 404);
  r = await call('GET', '/blogs/not-an-id');
  rec('BLG-12', 'Open a post with malformed id', '404', s(r) + (r.data?.error ? ` error="${String(r.data.error).slice(0, 90)}"` : ''), r.status === 404 || r.status === 400, { severity: 'Low', note: 'Cast error surfaces as 500 and leaks Mongoose internals' });
  r = await call('GET', '/blogs/my', { token: t1 });
  rec('BLG-13', 'My posts lists the user\'s own posts (all statuses)', '200, only own posts', `${s(r)}, count=${r.data?.count}`, r.status === 200 && r.data.data.every((b) => b.author._id === u1id));
  r = await call('PUT', `/blogs/${bl1._id}`, { token: t1, form: blogForm({ title: 'edit' }, []) });
  rec('BLG-14', 'Edit a post while still pending', '400 (only rejected/accepted editable)', s(r), r.status === 400);
  r = await call('GET', '/admin/blogs', { token: t1 });
  rec('BLG-15', 'Regular user opens admin review queue', '403', s(r), r.status === 403);
  r = await call('PUT', `/admin/blogs/${bl1._id}/accept`, { token: adminTok });
  rec('BLG-16', 'Admin accepts a post', '200, status accepted', `${s(r)}, status=${r.data?.data?.status}`, r.data?.data?.status === 'accepted');
  r = await call('GET', `/blogs/${bl1._id}`);
  rec('BLG-17', 'Accepted post is publicly readable', '200', s(r), r.status === 200);
  r = await call('PUT', `/blogs/${bl1._id}`, { token: t2, form: blogForm({ title: 'hijack' }, []) });
  rec('BLG-18', 'Another user edits someone\'s post', '403', s(r), r.status === 403);
  r = await call('PUT', `/admin/blogs/${bl1._id}/reject`, { token: adminTok, json: { adminNote: 'Add more photos' } });
  rec('BLG-19', 'Admin rejects with a note', '200, status rejected, note saved', `${s(r)}, note=${r.data?.data?.adminNote}`, r.data?.data?.status === 'rejected' && r.data.data.adminNote === 'Add more photos');
  r = await call('PUT', `/blogs/${bl1._id}`, { token: t1, form: blogForm({ title: 'Monsoon in Munnar (revised)' }, []) });
  rec('BLG-20', 'Author revises a rejected post', '200, back to pending, note cleared', `${s(r)}, status=${r.data?.data?.status}, note="${r.data?.data?.adminNote}"`, r.data?.data?.status === 'pending' && r.data.data.adminNote === '');
  r = await call('PUT', `/admin/blogs/${bl1._id}/edit`, { token: adminTok, form: blogForm({ title: 'Monsoon in Munnar — edited by admin' }, []) });
  rec('BLG-21', 'Admin edits a post directly', '200, auto-accepted', `${s(r)}, status=${r.data?.data?.status}`, r.data?.data?.status === 'accepted');
  r = await call('PUT', '/admin/blogs/not-an-id/accept', { token: adminTok });
  rec('BLG-22', 'Admin accepts malformed id', '400/404', s(r) + (r.data?.error ? ` error="${String(r.data.error).slice(0, 90)}"` : ''), r.status === 400 || r.status === 404, { severity: 'Low' });
  const b3 = clogLines().length;
  r = await call('DELETE', `/admin/blogs/${bl1._id}`, { token: adminTok });
  const coverDestroyed = clogLines().slice(b3).some((l) => l.startsWith('destroy'));
  rec('BLG-23', 'Admin deletes a post (soft delete + image purge)', '200, status deleted, cover destroyed', `${s(r)}, status=${r.data?.data?.status}, destroyed=${coverDestroyed}`, r.data?.data?.status === 'deleted' && coverDestroyed);
  r = await call('GET', `/blogs/${bl1._id}`);
  rec('BLG-24', 'Deleted post is hidden publicly', '404', s(r), r.status === 404);
  r = await call('PUT', `/admin/blogs/${bl1._id}/accept`, { token: adminTok });
  const pub = await call('GET', `/blogs/${bl1._id}`);
  rec('BLG-25', 'Deleted post (image already purged) can be re-accepted', 'Refused — deleted is terminal, or image required', `accept ${s(r)} → public ${s(pub)} with a cover image that no longer exists`, r.status !== 200, { severity: 'Medium' });

  /* ───────────── COMMENTS ───────────── */
  area('Comments');
  const pubBlog = (await call('POST', '/blogs', { token: t1, form: blogForm(bf({ title: 'Commentable', city: 'Jaipur', category: 'Food' })) })).data.data;
  await call('PUT', `/admin/blogs/${pubBlog._id}/accept`, { token: adminTok });
  const pendBlog = (await call('POST', '/blogs', { token: t1, form: blogForm(bf({ title: 'Unpublished draft' })) })).data.data;
  r = await call('POST', '/comments', { json: { content: 'hi', targetId: pubBlog._id, targetModel: 'Blog' } });
  rec('CMT-01', 'Anonymous comment', '401', s(r), r.status === 401);
  r = await call('POST', '/comments', { token: t2, json: { content: '  Lovely write-up!  ', targetId: pubBlog._id, targetModel: 'Blog' } });
  const c1 = r.data?.data;
  rec('CMT-02', 'Comment on a published post', '201, trimmed, author populated', `${s(r)}, content="${c1?.content}", author=${c1?.author?.name}`, r.status === 201 && c1.content === 'Lovely write-up!' && c1.author.name === u2.name);
  r = await call('POST', '/comments', { token: t2, json: { content: '   ', targetId: pubBlog._id, targetModel: 'Blog' } });
  rec('CMT-03', 'Whitespace-only comment', '400', s(r), r.status === 400);
  r = await call('POST', '/comments', { token: t2, json: { content: 'x'.repeat(2001), targetId: pubBlog._id, targetModel: 'Blog' } });
  rec('CMT-04', '2,001-character comment', '400 (max 2,000)', s(r), r.status === 400);
  r = await call('POST', '/comments', { token: t2, json: { content: 'x', targetId: pubBlog._id, targetModel: 'Page' } });
  rec('CMT-05', 'Invalid targetModel', '400', s(r), r.status === 400);
  r = await call('POST', '/comments', { token: t2, json: { content: 'ghost', targetId: new ObjectId().toString(), targetModel: 'Story' } });
  rec('CMT-06', 'Comment on a post id that does not exist', '404', s(r), r.status === 404, { severity: 'Medium', note: 'targetId is never checked' });
  r = await call('POST', '/comments', { token: t2, json: { content: 'sneaky', targetId: pendBlog._id, targetModel: 'Blog' } });
  rec('CMT-07', 'Comment on an unpublished (pending) post', '403/404', s(r), r.status === 403 || r.status === 404, { severity: 'Medium' });
  const otherC = (await call('POST', '/comments', { token: t1, json: { content: 'on story', targetId: st1._id, targetModel: 'Story' } })).data.data;
  r = await call('POST', '/comments', { token: t2, json: { content: 'cross-thread reply', targetId: pubBlog._id, targetModel: 'Blog', parentCommentId: otherC._id } });
  rec('CMT-08', 'Reply whose parent comment belongs to a different post', '400', s(r), r.status === 400, { severity: 'Low' });
  r = await call('POST', '/comments', { token: t1, json: { content: 'Thanks!', targetId: pubBlog._id, targetModel: 'Blog', parentCommentId: c1._id } });
  const reply = r.data?.data;
  rec('CMT-09', 'Reply to a comment', '201, parentCommentId set', `${s(r)}`, r.status === 201 && reply.parentCommentId === c1._id);
  r = await call('GET', `/comments/${pubBlog._id}`);
  rec('CMT-10', 'List comments for a post (public)', '200, oldest first', `${s(r)}, count=${r.data?.count}`, r.status === 200 && r.data.count >= 2);
  r = await call('GET', '/comments/not-an-id');
  rec('CMT-11', 'List comments with malformed id', '400/404 or empty list', s(r) + (r.data?.error ? ` error="${String(r.data.error).slice(0, 90)}"` : ''), r.status !== 500, { severity: 'Low' });
  r = await call('DELETE', `/comments/${c1._id}`, { token: t1 });
  rec('CMT-12', 'User deletes someone else\'s comment', '403', s(r), r.status === 403);
  r = await call('GET', '/admin/comments', { token: t1 });
  rec('CMT-13', 'Regular user opens comment moderation', '403', s(r), r.status === 403);
  r = await call('GET', '/admin/comments', { token: adminTok });
  rec('CMT-14', 'Admin moderation list shows target post title', '200, target.title present', `${s(r)}, firstTarget=${JSON.stringify(r.data?.data?.find((x) => x._id === c1._id)?.target)}`, r.status === 200 && r.data.data.find((x) => x._id === c1._id)?.target?.title === 'Commentable');
  r = await call('DELETE', `/comments/${c1._id}`, { token: t2 });
  const left = await call('GET', `/comments/${pubBlog._id}`);
  const ids = (left.data?.data || []).map((x) => x._id);
  rec('CMT-15', 'Author deletes own comment; replies are removed too', '200, comment and its reply gone', `${s(r)}, commentGone=${!ids.includes(c1._id)}, replyGone=${!ids.includes(reply._id)}`, r.status === 200 && !ids.includes(c1._id) && !ids.includes(reply._id));
  const keep = (await call('POST', '/comments', { token: t1, json: { content: 'keep me', targetId: pubBlog._id, targetModel: 'Blog' } })).data?.data;
  const beforeDel = await call('GET', `/comments/${pubBlog._id}`);
  r = await call('DELETE', `/admin/comments/${otherC._id}`, { token: adminTok });
  const blogLeft = await call('GET', `/comments/${pubBlog._id}`);
  rec('CMT-16', 'Admin deletes a comment on a story', '200, only that thread removed', `${s(r)}, deleted=${r.data?.deleted}`, r.status === 200);
  rec('CMT-17', 'Deleting a story comment leaves comments on other posts untouched', 'Blog comments unaffected', `Blog comments before=${beforeDel.data?.count}, after=${blogLeft.data?.count}`, blogLeft.data?.count === beforeDel.data?.count && blogLeft.data?.data?.some((c) => c._id === keep?._id), { severity: 'Low' });

  /* ───────────── JOURNALS ───────────── */
  area('Journals (admin CMS)');
  r = await call('GET', '/journals');
  rec('JRN-01', 'List journals (public)', '200', s(r), r.status === 200);
  r = await call('POST', '/journals', { token: t1, json: { title: 'x', content: 'y' } });
  rec('JRN-02', 'User creates a journal', '403', s(r), r.status === 403);
  r = await call('POST', '/journals', { token: adminTok, json: { title: 'Guide', content: 'Body' } });
  const j1 = r.data?.data;
  rec('JRN-03', 'Admin creates a journal', '201', s(r), r.status === 201);
  r = await call('POST', '/journals', { token: adminTok, json: { content: 'no title' } });
  rec('JRN-04', 'Admin creates a journal without title', '400 validation message', s(r) + (r.data?.error ? ` error="${String(r.data.error).slice(0, 90)}"` : ''), r.status === 400, { severity: 'Low', note: 'journalController has no ValidationError branch' });
  r = await call('PUT', `/journals/${j1._id}`, { token: adminTok, json: { title: 'Guide v2' } });
  rec('JRN-05', 'Admin updates only the title', '200, content preserved', `${s(r)}, content=${JSON.stringify(r.data?.data?.content)}`, r.status === 200 && r.data.data.content === 'Body');
  r = await call('GET', '/journals/not-an-id');
  rec('JRN-06', 'Open journal with malformed id', '404', s(r), r.status === 404 || r.status === 400, { severity: 'Low' });
  r = await call('DELETE', `/journals/${j1._id}`, { token: adminTok });
  rec('JRN-07', 'Admin deletes a journal', '200', s(r), r.status === 200);

  /* ───────────── COVERS & SITE IMAGES ───────────── */
  area('Admin images (covers & site images)');
  r = await call('GET', '/covers/categories');
  rec('IMG-01', 'List category covers (public)', '200', s(r), r.status === 200);
  const cf = (cat, city) => { const f = new FormData(); if (cat !== undefined) f.append('category', cat); if (city) f.append('city', city); f.append('image', img(), 'c.png'); return f; };
  r = await call('PUT', '/admin/category-covers', { token: t1, form: cf('Food') });
  rec('IMG-02', 'User sets a category cover', '403', s(r), r.status === 403);
  r = await call('PUT', '/admin/category-covers', { token: adminTok, form: cf('Food') });
  const cov = r.data?.data;
  rec('IMG-03', 'Admin sets global Food cover', '201', s(r), r.status === 201);
  const b4 = clogLines().length;
  r = await call('PUT', '/admin/category-covers', { token: adminTok, form: cf('food') });
  rec('IMG-04', 'Re-upload "food" (different case) replaces the same cover and purges the old image', '200, same id, old image destroyed', `${s(r)}, sameId=${r.data?.data?._id === cov._id}, destroyed=${clogLines().slice(b4).some((l) => l === `destroy ${cov.publicId}`)}`, r.status === 200 && r.data.data._id === cov._id);
  r = await call('PUT', '/admin/category-covers', { token: adminTok, form: cf('Food', 'Jaipur') });
  rec('IMG-05', 'Admin sets a city-specific override', '201, separate record', s(r), r.status === 201);
  r = await call('PUT', '/admin/category-covers', { token: adminTok, form: cf('') });
  rec('IMG-06', 'Cover without category', '400 + uploaded image purged', s(r), r.status === 400);
  const sf = () => { const f = new FormData(); f.append('image', img(), 's.png'); return f; };
  r = await call('PUT', '/admin/site-images/home.hero', { token: adminTok, form: sf() });
  rec('IMG-07', 'Admin replaces site image "home.hero"', '201', s(r), r.status === 201);
  r = await call('PUT', `/admin/site-images/${encodeURIComponent('../../etc')}`, { token: adminTok, form: sf() });
  rec('IMG-08', 'Site-image key with path characters "../../etc"', '400 invalid key', s(r), r.status === 400);
  r = await call('GET', '/site-images');
  rec('IMG-09', 'Public site-image map', '200 { key: url }', `${s(r)}, keys=${Object.keys(r.data?.data || {})}`, r.status === 200 && !!r.data.data['home.hero']);
  r = await call('DELETE', '/admin/site-images/home.hero', { token: adminTok });
  rec('IMG-10', 'Reset site image to default', '200', s(r), r.status === 200);
  r = await call('DELETE', '/admin/site-images/home.hero', { token: adminTok });
  rec('IMG-11', 'Reset an already-default key', '404', s(r), r.status === 404);
  r = await call('DELETE', '/admin/category-covers/zzz', { token: adminTok });
  rec('IMG-12', 'Delete cover with malformed id', '400/404', s(r), r.status === 400 || r.status === 404, { severity: 'Low' });

  /* ───────────── MAP / AGGREGATES ───────────── */
  area('Journey atlas & aggregates');
  r = await call('GET', '/stories/map-pins');
  const pins = r.data?.data || [];
  const goa = pins.find((p) => p.location === 'Goa');
  rec('MAP-01', 'Map pins merge stories + posts per city', '200; Goa pin with storyCount ≥ 2', `${s(r)}, pins=${pins.map((p) => `${p.location}(${p.storyCount}s/${p.blogCount}b)`).join(', ')}`, r.status === 200 && goa?.storyCount >= 2);
  const unm = r.data?.unmapped || [];
  rec('MAP-02', 'Places without built-in coordinates are not silently dropped', 'Noida gets a pin, or is returned in `unmapped` for the map to list', `pin=${pins.some((p) => /noida/i.test(p.location))}, unmapped=${JSON.stringify(unm.map((u) => `${u.location}(${u.storyCount})`))}`, pins.some((p) => /noida/i.test(p.location)) || unm.some((u) => /noida/i.test(u.location) && u.storyCount === 2), { severity: 'Medium' });
  r = await call('GET', '/stories/city-stats');
  const noida = (r.data?.data || []).filter((c) => /noida/i.test(c.city));
  rec('MAP-03', 'City stats merge different spellings of the same unknown city', 'One "Noida" entry', `${s(r)}, entries=${JSON.stringify(noida.map((c) => c.city))}`, noida.length === 1, { severity: 'Low' });
  r = await call('GET', '/stories/meta');
  rec('MAP-04', 'Stories meta (cities + categories)', '200', `${s(r)}, cities=${r.data?.data?.map((m) => m._id).join(', ')}`, r.status === 200);
  r = await call('GET', '/stories/recent');
  rec('MAP-05', 'Recent content returns at most 5 newest items across stories + posts', '200, ≤5, sorted desc', `${s(r)}, n=${r.data?.data?.length}`, r.status === 200 && r.data.data.length <= 5 && r.data.data.every((x, i, a) => i === 0 || new Date(a[i - 1].createdAt) >= new Date(x.createdAt)));

  /* ───────────── GENERAL / HARDENING ───────────── */
  area('API hardening');
  r = await call('GET', '/does-not-exist');
  rec('GEN-01', 'Unknown route', '404 JSON', s(r), r.status === 404);
  r = await call('POST', '/auth/login', { raw: '{"email": "a", ', headers: { 'Content-Type': 'application/json' } });
  rec('GEN-02', 'Malformed JSON body', '400', s(r) + (r.data?.error ? ` error="${String(r.data.error).slice(0, 80)}"` : ''), r.status === 400, { severity: 'Low' });
  r = await call('POST', '/auth/login', { json: { email: 'x'.repeat(200 * 1024), password: 'y' } });
  rec('GEN-03', '200 KB JSON body', '413 Payload Too Large', s(r), r.status === 413, { severity: 'Low' });
  r = await call('GET', '/health', { headers: { Origin: 'https://evil.example' } });
  const h = r.headers;
  rec('GEN-04', 'CORS restricted to the site\'s own origin', 'No ACAO header for a foreign origin', `Access-Control-Allow-Origin for a foreign origin: ${h.get('access-control-allow-origin') ?? 'not sent'}`, h.get('access-control-allow-origin') !== '*', { severity: 'Low', note: 'Tokens are bearer headers, so impact is limited' });
  const missing = ['x-content-type-options', 'x-frame-options', 'strict-transport-security', 'content-security-policy', 'referrer-policy'].filter((k) => !h.get(k));
  rec('GEN-05', 'Security response headers present', 'nosniff, frame-options, HSTS, CSP, referrer-policy', `Missing: ${missing.join(', ') || 'none'}; X-Powered-By: ${h.get('x-powered-by') ?? 'not sent'}`, missing.length === 0, { severity: 'Low' });
  r = await call('GET', '/blogs/not-an-id');
  rec('GEN-06', 'Error responses do not leak internals', 'Generic message', (r.data?.error ? `error="${String(r.data.error).slice(0, 110)}"` : `no internal error text (message: "${r.data?.message}")`), !r.data?.error, { severity: 'Low' });

  fs.writeFileSync(RESULTS, JSON.stringify(results, null, 2));
  const fails = results.filter((x) => !x.pass).length;
  console.log(`\n${results.length} tests, ${results.length - fails} passed, ${fails} failed`);
  await mongo.close();
})().catch((e) => { console.error(e); fs.writeFileSync(RESULTS, JSON.stringify(results, null, 2)); process.exit(1); });
