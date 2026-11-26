// TEST ONLY. Minimal in-memory MongoDB wire-protocol server for local QA testing
// (used where a real MongoDB server cannot be installed). Data is lost on exit.
// Implements just enough of OP_MSG / OP_QUERY for the Node driver + Mongoose.
// Query / update / aggregation semantics are delegated to the `mingo` library.
const net = require('net');
const BSON = require(require('path').join(__dirname, '../../server/node_modules/bson'));
const mingo = require('mingo');
const { update: applyUpdate } = require('mingo/updater');

const PORT = Number(process.env.MM_PORT || 27017);
const dbs = {}; // db -> coll -> { docs: [], indexes: [] }
const clone = (d) => BSON.deserialize(BSON.serialize(d));
let connId = 0;
let reqId = 1;

function coll(db, name) {
  dbs[db] = dbs[db] || {};
  if (!dbs[db][name]) dbs[db][name] = { docs: [], indexes: [{ v: 2, key: { _id: 1 }, name: '_id_' }] };
  return dbs[db][name];
}

const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
const keyStr = (v) => (v === undefined ? 'null' : JSON.stringify(BSON.EJSON.serialize({ v })));

function uniqueViolation(c, doc, selfIdx) {
  for (const ix of c.indexes) {
    if (!(ix.unique || ix.name === '_id_')) continue;
    const fields = Object.keys(ix.key);
    const k = fields.map((f) => keyStr(getPath(doc, f))).join('|');
    for (let i = 0; i < c.docs.length; i++) {
      if (i === selfIdx) continue;
      const other = fields.map((f) => keyStr(getPath(c.docs[i], f))).join('|');
      if (other === k) {
        const keyValue = {};
        fields.forEach((f) => { keyValue[f] = getPath(doc, f); });
        return {
          code: 11000,
          errmsg: `E11000 duplicate key error collection: ${c.ns} index: ${ix.name} dup key: ${JSON.stringify(BSON.EJSON.serialize(keyValue))}`,
          keyPattern: ix.key,
          keyValue,
        };
      }
    }
  }
  return null;
}

function isOperatorUpdate(u) { return u && !Array.isArray(u) && Object.keys(u).some((k) => k.startsWith('$')); }

function doUpdate(doc, u, arrayFilters, isInsert) {
  if (Array.isArray(u)) {
    const out = mingo.aggregate([doc], u)[0];
    return out;
  }
  if (!isOperatorUpdate(u)) {
    return { _id: doc._id, ...u };
  }
  const mod = { ...u };
  const soi = mod.$setOnInsert;
  delete mod.$setOnInsert;
  if (Object.keys(mod).length) applyUpdate(doc, mod, arrayFilters, undefined, { cloneMode: 'deep' });
  if (isInsert && soi) applyUpdate(doc, { $set: soi }, undefined, undefined, { cloneMode: 'deep' });
  return doc;
}

function seedFromQuery(q) {
  const d = {};
  for (const [k, v] of Object.entries(q || {})) {
    if (k.startsWith('$')) continue;
    if (v && typeof v === 'object' && !(v instanceof BSON.ObjectId) && !(v instanceof Date) && Object.keys(v).some((x) => x.startsWith('$'))) {
      if ('$eq' in v) d[k] = v.$eq;
      continue;
    }
    d[k] = v;
  }
  return d;
}

function findIdx(c, q, sort) {
  let docs = c.docs.map((d, i) => ({ ...d, __i: i }));
  let cur = mingo.find(docs, q || {});
  if (sort && Object.keys(sort).length) cur = cur.sort(sort);
  return cur.all().map((d) => d.__i);
}

function run(db, cmd) {
  const name = Object.keys(cmd)[0];
  const lname = name.toLowerCase();
  switch (lname) {
    case 'hello': case 'ismaster':
      return { ismaster: true, isWritablePrimary: true, helloOk: true, maxBsonObjectSize: 16777216, maxMessageSizeBytes: 48000000, maxWriteBatchSize: 100000, localTime: new Date(), connectionId: ++connId, minWireVersion: 0, maxWireVersion: 21, readOnly: false, ok: 1 };
    case 'ping': case 'endsessions': case 'killcursors': case 'abortransaction':
      return { ok: 1, cursorsKilled: cmd.cursors || [] };
    case 'buildinfo':
      return { version: '7.0.0', versionArray: [7, 0, 0, 0], ok: 1 };
    case 'getparameter': case 'serverstatus': case 'getcmdlineopts':
      return { ok: 1 };
    case 'create': coll(db, cmd.create).ns = `${db}.${cmd.create}`; return { ok: 1 };
    case 'drop': if (dbs[db]) delete dbs[db][cmd.drop]; return { ok: 1, nIndexesWas: 1, ns: `${db}.${cmd.drop}` };
    case 'dropdatabase': delete dbs[db]; return { ok: 1 };
    case 'listcollections': {
      const names = Object.keys(dbs[db] || {});
      const firstBatch = names.map((n) => ({ name: n, type: 'collection', options: {}, info: { readOnly: false } }));
      return { cursor: { id: BSON.Long.fromNumber(0), ns: `${db}.$cmd.listCollections`, firstBatch: mingo.find(firstBatch, cmd.filter || {}).all() }, ok: 1 };
    }
    case 'createindexes': {
      const c = coll(db, cmd.createIndexes); c.ns = `${db}.${cmd.createIndexes}`;
      for (const ix of cmd.indexes) if (!c.indexes.find((x) => x.name === ix.name)) c.indexes.push({ v: 2, ...ix });
      return { ok: 1, createdCollectionAutomatically: false, numIndexesBefore: 1, numIndexesAfter: c.indexes.length };
    }
    case 'listindexes': {
      const c = coll(db, cmd.listIndexes);
      return { cursor: { id: BSON.Long.fromNumber(0), ns: `${db}.${cmd.listIndexes}`, firstBatch: c.indexes }, ok: 1 };
    }
    case 'dropindexes': return { ok: 1 };
    case 'insert': {
      const c = coll(db, cmd.insert); c.ns = `${db}.${cmd.insert}`;
      const writeErrors = []; let n = 0;
      (cmd.documents || []).forEach((d, index) => {
        if (d._id === undefined) d._id = new BSON.ObjectId();
        const v = uniqueViolation(c, d, -1);
        if (v) { writeErrors.push({ index, ...v }); return; }
        c.docs.push(clone(d)); n++;
      });
      return writeErrors.length ? { n, writeErrors, ok: 1 } : { n, ok: 1 };
    }
    case 'find': {
      const c = coll(db, cmd.find);
      let cur = mingo.find(c.docs, cmd.filter || {}, cmd.projection && Object.keys(cmd.projection).length ? cmd.projection : undefined);
      if (cmd.sort && Object.keys(cmd.sort).length) cur = cur.sort(cmd.sort);
      if (cmd.skip) cur = cur.skip(Number(cmd.skip));
      const lim = Math.abs(Number(cmd.limit || 0));
      if (lim) cur = cur.limit(lim);
      let out = cur.all().map(clone);
      if (cmd.singleBatch && !lim) out = out.slice(0, 1);
      return { cursor: { id: BSON.Long.fromNumber(0), ns: `${db}.${cmd.find}`, firstBatch: out }, ok: 1 };
    }
    case 'getmore':
      return { cursor: { id: BSON.Long.fromNumber(0), ns: `${db}.${cmd.collection}`, nextBatch: [] }, ok: 1 };
    case 'count': {
      const c = coll(db, cmd.count);
      return { n: mingo.find(c.docs, cmd.query || {}).all().length, ok: 1 };
    }
    case 'distinct': {
      const c = coll(db, cmd.distinct);
      const vals = new Map();
      mingo.find(c.docs, cmd.query || {}).all().forEach((d) => { const v = getPath(d, cmd.key); [].concat(v).forEach((x) => vals.set(keyStr(x), x)); });
      return { values: [...vals.values()], ok: 1 };
    }
    case 'aggregate': {
      const c = coll(db, cmd.aggregate);
      const out = mingo.aggregate(c.docs.map(clone), cmd.pipeline || [], {
        collectionResolver: (n) => coll(db, n).docs.map(clone),
      });
      return { cursor: { id: BSON.Long.fromNumber(0), ns: `${db}.${cmd.aggregate}`, firstBatch: out }, ok: 1 };
    }
    case 'update': {
      const c = coll(db, cmd.update); c.ns = `${db}.${cmd.update}`;
      let n = 0, nModified = 0; const upserted = []; const writeErrors = [];
      (cmd.updates || []).forEach((op, index) => {
        const idxs = findIdx(c, op.q, op.sort);
        const targets = op.multi ? idxs : idxs.slice(0, 1);
        if (!targets.length && op.upsert) {
          let d = seedFromQuery(op.q);
          d = doUpdate(d, op.u, op.arrayFilters, true);
          if (d._id === undefined) d._id = new BSON.ObjectId();
          const v = uniqueViolation(c, d, -1);
          if (v) { writeErrors.push({ index, ...v }); return; }
          c.docs.push(clone(d)); n++; upserted.push({ index, _id: d._id });
          return;
        }
        for (const i of targets) {
          const before = BSON.serialize(c.docs[i]);
          const d = doUpdate(clone(c.docs[i]), op.u, op.arrayFilters, false);
          const v = uniqueViolation(c, d, i);
          if (v) { writeErrors.push({ index, ...v }); return; }
          c.docs[i] = d; n++;
          if (!Buffer.from(before).equals(Buffer.from(BSON.serialize(d)))) nModified++;
        }
      });
      const r = { n, nModified, ok: 1 };
      if (upserted.length) r.upserted = upserted;
      if (writeErrors.length) r.writeErrors = writeErrors;
      return r;
    }
    case 'delete': {
      const c = coll(db, cmd.delete);
      let n = 0;
      for (const op of cmd.deletes || []) {
        let idxs = findIdx(c, op.q);
        if (op.limit === 1) idxs = idxs.slice(0, 1);
        const set = new Set(idxs); n += set.size;
        c.docs = c.docs.filter((_, i) => !set.has(i));
      }
      return { n, ok: 1 };
    }
    case 'findandmodify': {
      const c = coll(db, cmd.findAndModify); c.ns = `${db}.${cmd.findAndModify}`;
      const idx = findIdx(c, cmd.query, cmd.sort)[0];
      const project = (d) => (d && cmd.fields && Object.keys(cmd.fields).length ? mingo.find([d], {}, cmd.fields).all()[0] : d);
      if (cmd.remove) {
        if (idx === undefined) return { lastErrorObject: { n: 0 }, value: null, ok: 1 };
        const old = c.docs[idx]; c.docs.splice(idx, 1);
        return { lastErrorObject: { n: 1 }, value: project(clone(old)), ok: 1 };
      }
      if (idx === undefined) {
        if (!cmd.upsert) return { lastErrorObject: { n: 0, updatedExisting: false }, value: null, ok: 1 };
        let d = doUpdate(seedFromQuery(cmd.query), cmd.update, cmd.arrayFilters, true);
        if (d._id === undefined) d._id = new BSON.ObjectId();
        const v = uniqueViolation(c, d, -1);
        if (v) return { ok: 0, ...v };
        c.docs.push(clone(d));
        return { lastErrorObject: { n: 1, updatedExisting: false, upserted: d._id }, value: cmd.new ? project(clone(d)) : null, ok: 1 };
      }
      const old = clone(c.docs[idx]);
      const d = doUpdate(clone(c.docs[idx]), cmd.update, cmd.arrayFilters, false);
      const v = uniqueViolation(c, d, idx);
      if (v) return { ok: 0, ...v };
      c.docs[idx] = d;
      return { lastErrorObject: { n: 1, updatedExisting: true }, value: project(clone(cmd.new ? d : old)), ok: 1 };
    }
    default:
      console.error('[minimongo] unsupported command:', name);
      return { ok: 0, errmsg: `no such command: '${name}'`, code: 59, codeName: 'CommandNotFound' };
  }
}

function safeRun(db, cmd) {
  try { return run(db, cmd); } catch (e) {
    console.error('[minimongo] error in', Object.keys(cmd)[0], e.stack);
    return { ok: 0, errmsg: String(e.message), code: 1, codeName: 'InternalError' };
  }
}

function header(len, responseTo, op) {
  const h = Buffer.alloc(16);
  h.writeInt32LE(len, 0); h.writeInt32LE(reqId++, 4); h.writeInt32LE(responseTo, 8); h.writeInt32LE(op, 12);
  return h;
}

function handle(sock, msg) {
  const requestID = msg.readInt32LE(4);
  const op = msg.readInt32LE(12);
  if (op === 2013) { // OP_MSG
    const flags = msg.readUInt32LE(16);
    const end = flags & 1 ? msg.length - 4 : msg.length;
    let p = 20; let body = null; const seqs = {};
    while (p < end) {
      const kind = msg[p]; p++;
      if (kind === 0) { const sz = msg.readInt32LE(p); body = BSON.deserialize(msg.subarray(p, p + sz)); p += sz; }
      else { const sz = msg.readInt32LE(p); const s = p + 4; const z = msg.indexOf(0, s); const id = msg.toString('utf8', s, z); let q = z + 1; const docs = []; while (q < p + sz) { const dsz = msg.readInt32LE(q); docs.push(BSON.deserialize(msg.subarray(q, q + dsz))); q += dsz; } seqs[id] = docs; p += sz; }
    }
    Object.assign(body, seqs);
    const db = body.$db || 'admin';
    const res = BSON.serialize(safeRun(db, body));
    const payload = Buffer.concat([Buffer.from([0, 0, 0, 0]), Buffer.from([0]), Buffer.from(res)]);
    if (flags & 2) return; // moreToCome: no reply
    sock.write(Buffer.concat([header(16 + payload.length, requestID, 2013), payload]));
  } else if (op === 2004) { // legacy OP_QUERY handshake
    let p = 20; const z = msg.indexOf(0, p); const ns = msg.toString('utf8', p, z); p = z + 1 + 8;
    const sz = msg.readInt32LE(p); let q = BSON.deserialize(msg.subarray(p, p + sz));
    if (q.$query) q = q.$query;
    const res = Buffer.from(BSON.serialize(safeRun(ns.split('.')[0], q)));
    const rep = Buffer.alloc(20); rep.writeInt32LE(0, 0); rep.writeBigInt64LE(0n, 4); rep.writeInt32LE(0, 12); rep.writeInt32LE(1, 16);
    sock.write(Buffer.concat([header(16 + 20 + res.length, requestID, 1), rep, res]));
  } else {
    console.error('[minimongo] unsupported opcode', op);
  }
}

net.createServer((sock) => {
  let buf = Buffer.alloc(0);
  sock.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 4) {
      const len = buf.readInt32LE(0);
      if (buf.length < len) break;
      const msg = buf.subarray(0, len); buf = buf.subarray(len);
      handle(sock, msg);
    }
  });
  sock.on('error', () => {});
}).listen(PORT, '127.0.0.1', () => console.log(`[minimongo] listening on ${PORT}`));
