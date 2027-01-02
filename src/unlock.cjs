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
  if (!fs.existsSync(fp)) return { schema: 2, codes: {}, orders: {}, shareClaims: {}, shareDaily: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    if (!parsed || typeof parsed.codes !== 'object') return { schema: 2, codes: {}, orders: {}, shareClaims: {}, shareDaily: {} };
    if (!parsed.orders || typeof parsed.orders !== 'object') parsed.orders = {};
    if (!parsed.shareClaims || typeof parsed.shareClaims !== 'object') parsed.shareClaims = {};
    if (!parsed.shareDaily || typeof parsed.shareDaily !== 'object') parsed.shareDaily = {};
    return parsed;
  } catch {
    return { schema: 2, codes: {}, orders: {}, shareClaims: {}, shareDaily: {} };
  }
}

function hashIdentifier(raw) {
  const norm = String(raw || '').trim().toLowerCase();
  if (!norm) return null;
  return crypto.createHash('sha256').update(norm).digest('hex').slice(0, 24);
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

const CLAIM_FAIL_BUCKETS = new Map();

function checkClaimRateLimit(userHash) {
  if (!userHash) return true;
  const now = Date.now();
  const entry = CLAIM_FAIL_BUCKETS.get(userHash);
  if (!entry || now > entry.resetAt) return true;
  return entry.fails < 8;
}

function recordClaimFailure(userHash) {
  if (!userHash) return;
  const now = Date.now();
  let entry = CLAIM_FAIL_BUCKETS.get(userHash);
  if (!entry || now > entry.resetAt) {
    entry = { fails: 0, resetAt: now + 10 * 60 * 1000 };
    CLAIM_FAIL_BUCKETS.set(userHash, entry);
  }
  entry.fails += 1;
  if (CLAIM_FAIL_BUCKETS.size > 2000) {
    for (const [k, v] of CLAIM_FAIL_BUCKETS) {
      if (now > v.resetAt) CLAIM_FAIL_BUCKETS.delete(k);
    }
  }
}

function refundCodeUse(rawCode) {
  const code = normalizeCode(rawCode);
  if (!code) return false;
  const ledger = readLedger();
  const entry = ledger.codes[code];
  if (!entry || entry.revokedAt) return false;
  if (entry.remainingUses < entry.maxUses) {
    entry.remainingUses += 1;
    writeLedger(ledger);
    return true;
  }
  return false;
}

function issueOrGetOrderCode({ orderId, email = '', productId = '', source = 'portaly', uses = 1, expiresDays = 60 } = {}) {
  const oid = String(orderId || '').trim();
  if (!oid || oid.length < 4 || oid.length > 80) {
    throw new Error('Invalid orderId');
  }
  const ledger = readLedger();
  const existing = ledger.orders[oid];
  if (existing && existing.code && ledger.codes[existing.code]) {
    return { created: false, order: existing, codeEntry: ledger.codes[existing.code] };
  }

  const maxUses = Math.max(1, Math.min(100, Number(uses) || 1));
  const days = Math.max(1, Math.min(3650, Number(expiresDays) || 60));
  const code = `STAR-${randomChunk(4)}-${randomChunk(4)}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + days * 86400 * 1000).toISOString();

  ledger.codes[code] = {
    code,
    tier: 'deep-report',
    label: `${source}:${oid}`.slice(0, 60),
    maxUses,
    remainingUses: maxUses,
    createdAt: now.toISOString(),
    expiresAt,
    usedAt: [],
  };
  ledger.orders[oid] = {
    orderId: oid,
    source,
    productId: String(productId || '').slice(0, 60),
    code,
    emailHash: hashIdentifier(email),
    claimedByHash: null,
    status: 'paid',
    createdAt: now.toISOString(),
    refundedAt: null,
  };
  writeLedger(ledger);
  return { created: true, order: ledger.orders[oid], codeEntry: ledger.codes[code] };
}

function revokeOrderCode(orderId) {
  const oid = String(orderId || '').trim();
  if (!oid) return { revoked: false, reason: 'missing orderId' };
  const ledger = readLedger();
  const order = ledger.orders[oid];
  if (!order) return { revoked: false, reason: 'order not found' };
  order.status = 'refunded';
  order.refundedAt = new Date().toISOString();
  const codeEntry = ledger.codes[order.code];
  if (codeEntry) {
    codeEntry.remainingUses = 0;
    codeEntry.revokedAt = order.refundedAt;
  }
  writeLedger(ledger);
  return { revoked: true, orderId: oid, code: order.code };
}

function claimOrderCode({ orderIdOrEmail, lineUserId = '' } = {}) {
  const raw = String(orderIdOrEmail || '').trim();
  if (!raw) return { found: false };
  const userHash = hashIdentifier(lineUserId);
  if (!checkClaimRateLimit(userHash)) {
    return { found: true, status: 'rate_limited' };
  }
  // Security hardening: only allow high-entropy Portaly order IDs (never bare email lookup)
  if (raw.includes('@') || !/^[A-Za-z0-9_-]{8,64}$/.test(raw)) {
    recordClaimFailure(userHash);
    return { found: false };
  }
  const ledger = readLedger();
  const order = ledger.orders[raw] || null;
  if (!order) {
    recordClaimFailure(userHash);
    return { found: false };
  }

  if (order.status === 'refunded') {
    return { found: true, status: 'refunded', orderId: order.orderId };
  }

  // Bind to first LINE user who claims this order so strangers cannot steal it
  if (userHash) {
    if (order.claimedByHash && order.claimedByHash !== userHash) {
      recordClaimFailure(userHash);
      return { found: true, status: 'claimed_by_other', orderId: order.orderId };
    }
    if (!order.claimedByHash) {
      order.claimedByHash = userHash;
      writeLedger(ledger);
    }
  }

  const codeEntry = ledger.codes[order.code];
  return {
    found: true,
    status: 'ok',
    orderId: order.orderId,
    code: order.code,
    remainingUses: codeEntry ? codeEntry.remainingUses : 0,
    expiresAt: codeEntry ? codeEntry.expiresAt : null,
  };
}

function issueShareUnlockCode({ clientIp = '', deviceId = '', channel = 'share', dailyCap = 30 } = {}) {
  const cleanDev = String(deviceId || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  const ipHash = hashIdentifier(clientIp || 'unknown');
  // Prefer per-device identity so people on the same office/home Wi-Fi do not collide on the same code,
  // while also capping per-IP issuance (max 3 distinct devices per IP per 30 days) against multi-browser abuse.
  const identityKey = cleanDev.length >= 8 ? `dev:${hashIdentifier(cleanDev)}` : `ip:${ipHash}`;
  const ledger = readLedger();
  const now = Date.now();
  const cooldownMs = 30 * 86400 * 1000;

  // Prune expired shareClaims older than 30 days
  for (const [k, v] of Object.entries(ledger.shareClaims || {})) {
    if (!v || now - Date.parse(v.createdAt || 0) > cooldownMs) {
      delete ledger.shareClaims[k];
    }
  }

  const existing = ledger.shareClaims[identityKey];
  if (existing && existing.code && ledger.codes[existing.code]) {
    const entry = ledger.codes[existing.code];
    return {
      ok: true,
      alreadyClaimed: true,
      code: entry.code,
      remainingUses: entry.remainingUses,
      expiresAt: entry.expiresAt,
    };
  }

  // Secondary anti-abuse guard: at most 3 distinct devices from the exact same IP in 30 days
  const sameIpClaims = Object.values(ledger.shareClaims || {}).filter((v) => v && v.ipHash === ipHash).length;
  if (sameIpClaims >= 3) {
    return {
      ok: false,
      error: '此網路環境近 30 天免費分享體驗名額已達上限，請使用單次解鎖碼或改日再試',
    };
  }

  const todayKey = new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const cap = Math.max(1, Number(process.env.SHARE_UNLOCK_DAILY_CAP || dailyCap) || 30);
  const todayCount = Number(ledger.shareDaily[todayKey] || 0);
  if (todayCount >= cap) {
    return {
      ok: false,
      error: '今日免費分享體驗名額已全數領完，請明天再來或直接購買單次解鎖碼',
    };
  }

  const code = `STAR-${randomChunk(4)}-${randomChunk(4)}`;
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + 24 * 3600 * 1000).toISOString();

  ledger.codes[code] = {
    code,
    tier: 'deep-report',
    label: `share-free:${String(channel || 'share').slice(0, 20)}`,
    maxUses: 1,
    remainingUses: 1,
    createdAt,
    expiresAt,
    usedAt: [],
  };
  ledger.shareClaims[identityKey] = { code, ipHash, createdAt };
  ledger.shareDaily[todayKey] = todayCount + 1;

  // Keep only recent 14 days of daily counters
  const dayKeys = Object.keys(ledger.shareDaily).sort();
  if (dayKeys.length > 14) {
    for (const oldKey of dayKeys.slice(0, dayKeys.length - 14)) {
      delete ledger.shareDaily[oldKey];
    }
  }

  writeLedger(ledger);
  return {
    ok: true,
    alreadyClaimed: false,
    code,
    remainingUses: 1,
    expiresAt,
  };
}

module.exports = {
  issueCode,
  listCodes,
  validateAndConsumeCode,
  refundCodeUse,
  normalizeCode,
  issueOrGetOrderCode,
  revokeOrderCode,
  claimOrderCode,
  issueShareUnlockCode,
};
