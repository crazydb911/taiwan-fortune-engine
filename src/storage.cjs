'use strict';
/**
 * Cross-platform private local storage for birth charts & almanac reports.
 * - On POSIX (Linux/macOS/NAS): enforces 0700 directory & 0600 atomic file permissions.
 * - On Windows: creates local private-results directory (excluded via .gitignore).
 * - Never sends or syncs private records over the network.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { resolvePrivateStore } = require('./config.cjs');

const IS_POSIX = process.platform !== 'win32';
const RECORD_ID_RE = /^\d{8}T\d{9}Z-[a-f\d]{10}$/;

function ensurePrivateStore() {
  const store = resolvePrivateStore();
  if (!fs.existsSync(store)) {
    fs.mkdirSync(store, { recursive: true, mode: 0o700 });
  }
  const stat = fs.lstatSync(store);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error('Unsafe private storage path (must be a real directory, not a symlink)');
  }
  if (IS_POSIX) {
    fs.chmodSync(store, 0o700);
  }
  return store;
}

function saveRecord(recordType, inputs, outputs, analysis = {}) {
  const store = ensurePrivateStore();
  const stamp = new Date().toISOString().replace(/[-:.]/g, '');
  const id = `${stamp}-${crypto.randomBytes(5).toString('hex')}`;
  const payload = {
    schema: 2,
    id,
    createdAt: new Date().toISOString(),
    recordType,
    visibility: 'private local owner-only',
    method: 'taiwan-fortune-engine v2.0 multi-engine; cultural folk-study only',
    inputs,
    outputs,
    assessment: analysis,
  };
  const bytes = Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
  const tmp = path.join(store, `.${id}.tmp`);
  const dst = path.join(store, `${id}.json`);
  let fd;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600);
    fs.writeSync(fd, bytes, 0, bytes.length, 0);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmp, dst);
    if (IS_POSIX) fs.chmodSync(dst, 0o600);
  } catch (err) {
    if (fd !== null && fd !== undefined) fs.closeSync(fd);
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
  return {
    saved: true,
    id,
    bytes: bytes.length,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    path: dst,
  };
}

function readRecord(id) {
  if (!RECORD_ID_RE.test(id)) throw new Error('Invalid record ID format');
  const store = ensurePrivateStore();
  const filePath = path.join(store, `${id}.json`);
  const record = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (record.id !== id) throw new Error('Record ID mismatch');
  return record;
}

function listRecords(limit = 20) {
  const n = Number(limit) || 20;
  if (!Number.isSafeInteger(n) || n < 1 || n > 100) throw new Error('Limit must be 1..100');
  const store = ensurePrivateStore();
  const names = fs
    .readdirSync(store)
    .filter((x) => /^\d{8}T\d{9}Z-[a-f\d]{10}\.json$/.test(x))
    .sort()
    .reverse()
    .slice(0, n);
  return {
    count: names.length,
    store,
    items: names.map((name) => {
      const r = JSON.parse(fs.readFileSync(path.join(store, name), 'utf8'));
      return {
        id: r.id,
        type: r.recordType,
        createdAt: r.createdAt,
        inputSummary: r.inputs?.parameters?.event || r.inputs?.event || r.inputs?.date || null,
      };
    }),
  };
}

function readPrivateInputFile(filePath) {
  const store = ensurePrivateStore();
  const resolved = fs.realpathSync(filePath);
  const privateRoot = fs.realpathSync(store);
  if (!resolved.startsWith(privateRoot + path.sep)) {
    throw new Error(`Input file must be inside private-results (${privateRoot})`);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) throw new Error('Input path is not a regular file');
  if (IS_POSIX && (stat.mode & 0o077) !== 0) {
    throw new Error('Private input file must have 0600 permissions on POSIX systems');
  }
  return JSON.parse(fs.readFileSync(resolved, 'utf8'));
}

module.exports = {
  ensurePrivateStore,
  saveRecord,
  readRecord,
  listRecords,
  readPrivateInputFile,
};
