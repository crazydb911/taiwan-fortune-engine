'use strict';
/**
 * Local Private Unlock-Code Manager for One-Time Premium Reports (v4.0.0)
 * - No external database required; atomic 0600 JSON ledger inside private-results/
 * - Supports one-time codes (for Portaly / Ko-fi / ECPay / LINE Pay orders)
 *   and multi-use campaign codes.
 * - Never committed to Git (.gitignore excludes private-results/).
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { ensurePrivateStore } = require('./storage.cjs');

const IS_POSIX = process.platform !== 'win32';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function ledgerPath() {
  return path.join(ensurePrivateStore(), 'unlock-codes.json');
}

function readLedger() {
  const fp = ledgerPath();
  if (!fs.existsSync(fp)) return { schema: 1, codes: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    if (!parsed || typeof parsed.codes !== 'object') return { schema: 1, codes: {} };
    return parsed;
  } catch {
    return { schema: 1, codes: {} };
  }
}

function writeLedger(data) {
  const fp = ledgerPath();
  const tmp = fp + '.tmp.' + crypto.randomBytes(4).toString('hex');
  const bytes = Buffer.from(JSON.stringify(data, null, 2), 'utf8');
  let fd;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600);
    fs.writeSync(fd, bytes, 0, bytes.length, 0);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmp, fp);
    if (IS_POSIX) fs.chmodSync(fp, 0o600);
  } catch (err) {
    if (fd !== null && fd !== undefined) fs.closeSync(fd);
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw err;
  }
}

function randomChunk(len) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

function normalizeCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
}

function issueCode({ tier = 'deep-report', uses = 1, label = '', expiresDays = 30 } = {}) {
  const maxUses = Math.max(1, Math.min(1000, Number(uses) || 1));
  const days = Math.max(1, Math.min(3650, Number(expiresDays) || 30));
  const code = `STAR-${randomChunk(4)}-${randomChunk(4)}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + days * 86400 * 1000).toISOString();

  const ledger = readLedger();
  ledger.codes[code] = {
    code,
    tier,
    label: String(label || '').slice(0, 60),
    maxUses,
    remainingUses: maxUses,
    createdAt: now.toISOString(),
    expiresAt,
    usedAt: [],
  };
  writeLedger(ledger);
  return ledger.codes[code];
}

function listCodes({ includeExhausted = false } = {}) {
  const ledger = readLedger();
  const all = Object.values(ledger.codes || {});
  const items = includeExhausted ? all : all.filter((c) => c.remainingUses > 0);
  return items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function validateAndConsumeCode(rawCode, { consume = true } = {}) {
  const code = normalizeCode(rawCode);
  if (!code) return { valid: false, error: '請輸入解鎖碼' };

  // Optional environment-configured promo/demo code (non-consuming or limited by rate limiter)
  const promoCode = normalizeCode(process.env.TAIWAN_FORTUNE_PROMO_CODE || '');
  if (promoCode && code === promoCode) {
    return { valid: true, tier: 'deep-report', source: 'promo', remainingUses: 999 };
  }

  const ledger = readLedger();
  const entry = ledger.codes[code];
  if (!entry) {
    return { valid: false, error: '解鎖碼無效，請確認大小寫或聯繫客服' };
  }
  if (entry.expiresAt && Date.now() > Date.parse(entry.expiresAt)) {
    return { valid: false, error: '此解鎖碼已過期' };
  }
  if (entry.remainingUses <= 0) {
    return { valid: false, error: '此解鎖碼次數已使用完畢' };
  }

  if (consume) {
    entry.remainingUses -= 1;
    entry.usedAt = [...(entry.usedAt || []), new Date().toISOString()].slice(-20);
    writeLedger(ledger);
  }
  return {
    valid: true,
    tier: entry.tier,
    source: 'ledger',
    remainingUses: entry.remainingUses,
  };
}

module.exports = {
  issueCode,
  listCodes,
  validateAndConsumeCode,
  normalizeCode,
};
