'use strict';
/**
 * Zero-dependency Local-Only HTTP Web Server for Taiwan Fortune Engine (v2.1.0)
 * - Binds strictly to 127.0.0.1 by default (opt-in --host for LAN access)
 * - Stateless by default: birth data submitted via Web UI is computed in memory and NOT persisted to disk
 * - Supports hybrid interactive fortune chat:
 *   1) Zero-config deterministic offline vernacular interpreter
 *   2) User-configured OpenAI-compatible LLM endpoint (local oMLX / CLIProxyAPI / Ollama / cloud) with SSE streaming
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Solar } = require('lunar-javascript');
const { toTrad } = require('./trad.cjs');
const { WEB_DIR, DOCS_DIR, getRuntimeCapabilities, getPackageVersion } = require('./config.cjs');
const { rangeReport, compareSolarTerms, getCacheStats, SUPPORTED_EVENTS, EVENT_META } = require('./almanac.cjs');
const { getDayHours } = require('./hours.cjs');
const { calculateBazi, TAIWAN_CITIES } = require('./bazi.cjs');
const { natalChart, TIME_INDEX_LABELS } = require('./ziwei.cjs');
const { interpretOffline, buildLlmSystemPrompt } = require('./interpreter.cjs');
const { drawDailyLot } = require('./divination.cjs');
const { handleLineWebhook, getLineConfig } = require('./line.cjs');
const { calculateSynastry } = require('./synastry.cjs');
const { validateAndConsumeCode, refundCodeUse, issueOrGetOrderCode, revokeOrderCode, createOrGetShareInvite, getShareInviteStatus, recordShareInviteVisit } = require('./unlock.cjs');
const { generateDeepReport, generateSmartFollowup, interpretDivinationWithAi, getCachedDivinationAi, getPremiumLlmConfig, PREMIUM_AI_GATE } = require('./deep-report.cjs');
const { Semaphore } = require('./cache.cjs');

const HEAVY_WORK_GATE = new Semaphore(2, 24);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://ep2.adtrafficquality.google https://www.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; connect-src 'self' https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://ep1.adtrafficquality.google https://ep2.adtrafficquality.google https://www.google.com; frame-src https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://ep2.adtrafficquality.google https://www.google.com;",
};

function computeLiveEphemeris(longitude = 121.5654) {
  const nowUtc = new Date();
  const tpeMs = nowUtc.getTime() + 8 * 3600 * 1000;
  const tpe = new Date(tpeMs);
  const y = tpe.getUTCFullYear();
  const m = tpe.getUTCMonth() + 1;
  const d = tpe.getUTCDate();
  const hh = tpe.getUTCHours();
  const mm = tpe.getUTCMinutes();
  const ss = tpe.getUTCSeconds();

  const solar = Solar.fromYmdHms(y, m, d, hh, mm, ss);
  const lunar = solar.getLunar();
  const nextJieQi = lunar.getNextJieQi(true);
  let nextTermName = '';
  let nextTermCountdown = '';
  if (nextJieQi) {
    nextTermName = toTrad(nextJieQi.getName());
    const ns = nextJieQi.getSolar();
    const targetMs = Date.UTC(ns.getYear(), ns.getMonth() - 1, ns.getDay(), ns.getHour(), ns.getMinute(), ns.getSecond());
    const diffSec = Math.max(0, Math.floor((targetMs - tpeMs) / 1000));
    const days = Math.floor(diffSec / 86400);
    const hrs = Math.floor((diffSec % 86400) / 3600);
    nextTermCountdown = `${days}d ${hrs}h`;
  }

  // Spencer (1971) Equation of Time + longitude offset relative to 120°E (Asia/Taipei standard meridian)
  const startOfYear = Date.UTC(y, 0, 1);
  const dayOfYear = Math.floor((tpeMs - startOfYear) / 86400000) + 1;
  const bRad = (2 * Math.PI * (dayOfYear - 81)) / 365;
  const eotMin = 9.87 * Math.sin(2 * bRad) - 7.53 * Math.cos(bRad) - 1.5 * Math.sin(bRad);
  const lonOffsetMin = (longitude - 120) * 4;
  const totalDeltaSec = Math.round((eotMin + lonOffsetMin) * 60);
  const sign = totalDeltaSec >= 0 ? '+' : '-';
  const absSec = Math.abs(totalDeltaSec);
  const dm = String(Math.floor(absSec / 60)).padStart(2, '0');
  const ds = String(absSec % 60).padStart(2, '0');

  const monthCnClean = toTrad(lunar.getMonthInChinese()).replace(/^閏/, '');
  return {
    lunarDisplay: `${lunar.getMonth() < 0 ? '閏' : ''}${monthCnClean}月${toTrad(lunar.getDayInChinese())}`,
    pillars: {
      year: lunar.getYearInGanZhiExact(),
      month: lunar.getMonthInGanZhiExact(),
      day: lunar.getDayInGanZhiExact(),
      hour: lunar.getTimeInGanZhi(),
    },
    nextTerm: nextTermName ? { name: nextTermName, countdown: nextTermCountdown } : null,
    deltaT: `${sign}${dm}m${ds}s`,
    longitude,
  };
}

function sendJson(res, statusCode, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendText(res, statusCode, text, contentType = 'text/plain; charset=utf-8', cacheControl = 'public, max-age=600') {
  const body = Buffer.from(String(text || ''), 'utf8');
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': contentType,
    'Content-Length': body.length,
    'Cache-Control': cacheControl,
  });
  res.end(body);
}

function readRawBody(req, maxBytes = 512 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req, maxBytes = 512 * 1024) {
  const buf = await readRawBody(req, maxBytes);
  try {
    const raw = buf.toString('utf8').trim();
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw new Error('Invalid JSON body');
  }
}

function serveStatic(res, urlPath, headOnly = false) {
  const routeAlias = urlPath === '/' ? 'index.html' : urlPath === '/privacy' ? 'privacy.html' : urlPath === '/terms' ? 'terms.html' : urlPath.replace(/^\/+/, '');
  const resolved = path.resolve(WEB_DIR, routeAlias);
  if (!resolved.startsWith(WEB_DIR + path.sep) && resolved !== path.join(WEB_DIR, 'index.html')) {
    sendJson(res, 403, { ok: false, error: 'Forbidden path' });
    return;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    sendJson(res, 404, { ok: false, error: 'Not found' });
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  let data = fs.readFileSync(resolved);
  if (ext === '.html') {
    const adClient = String(process.env.ADSENSE_CLIENT_ID || '').trim();
    if (adClient && /^ca-pub-\d{10,20}$/.test(adClient)) {
      const inject =
        `\n  <meta name="google-adsense-account" content="${adClient}" />` +
        `\n  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adClient}" crossorigin="anonymous"></script>\n</head>`;
      data = Buffer.from(data.toString('utf8').replace('</head>', inject), 'utf8');
    }
  }
  const cacheControl = ext === '.html' ? 'no-store, must-revalidate' : 'public, max-age=300';
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Content-Length': data.length,
    'Cache-Control': cacheControl,
  });
  res.end(headOnly ? undefined : data);
}

function hourToZiweiTimeIndex(timeStr) {
  const m = /^(\d{2}):(\d{2})/.exec(String(timeStr || '12:00'));
  const h = m ? Number(m[1]) : 12;
  if (h === 0) return 0; // 早子時
  if (h >= 23) return 12; // 晚子時
  return Math.floor((h + 1) / 2);
}

function normalizeLlmUrl(rawUrl) {
  const url = String(rawUrl || process.env.TAIWAN_FORTUNE_LLM_URL || '').trim().replace(/\/+$/, '');
  if (!url) return '';
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('無效的 AI 端點網址，請輸入完整 http:// 或 https:// URL');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('AI 端點僅支援 http:// 或 https:// 協定');
  }
  return url;
}

async function handleListModels(req, res) {
  const body = await readJsonBody(req);
  const baseUrl = normalizeLlmUrl(body.baseUrl);
  if (!baseUrl) throw new Error('請先填寫 OpenAI 相容端點網址（例如 http://127.0.0.1:11434/v1）');
  const apiKey = String(body.apiKey || process.env.TAIWAN_FORTUNE_LLM_KEY || '').trim();
  const headers = { Accept: 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const resp = await fetch(`${baseUrl}/models`, { method: 'GET', headers, signal: controller.signal });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(`端點回應 HTTP ${resp.status}：${txt.slice(0, 160)}`);
    }
    const json = await resp.json();
    const list = Array.isArray(json.data)
      ? json.data.map((m) => m.id).filter(Boolean)
      : Array.isArray(json.models)
        ? json.models.map((m) => m.id || m.name).filter(Boolean)
        : [];
    sendJson(res, 200, { ok: true, baseUrl, models: list });
  } finally {
    clearTimeout(timer);
  }
}

async function handleChat(req, res) {
  const body = req._preReadBody || (await readJsonBody(req));
  const mode = body.mode === 'llm' ? 'llm' : 'offline';
  const context = body.context || {};
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const lastUserMsg =
    [...messages].reverse().find((m) => m && m.role === 'user')?.content || String(body.question || '');

  if (mode === 'offline') {
    const out = interpretOffline({
      question: lastUserMsg,
      bazi: context.bazi || null,
      ziwei: context.ziwei || null,
      almanac: context.almanac || null,
    });
    sendJson(res, 200, { ok: true, ...out });
    return;
  }

  // LLM mode (OpenAI-compatible chat/completions with SSE streaming)
  const llm = body.llm || {};
  const baseUrl = normalizeLlmUrl(llm.baseUrl);
  const model = String(llm.model || process.env.TAIWAN_FORTUNE_LLM_MODEL || '').trim();
  const apiKey = String(llm.apiKey || process.env.TAIWAN_FORTUNE_LLM_KEY || '').trim();
  if (!baseUrl) throw new Error('尚未設定 AI 端點網址，請先在「AI 模型設定」填入或切回離線白話引擎');
  if (!model) throw new Error('尚未選擇模型名稱，請先偵測模型或手動填入模型 ID');

  const systemPrompt = buildLlmSystemPrompt(context);
  const trimmedHistory = messages
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-16)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));

  const wantStream = body.stream !== false;
  const payload = {
    model,
    messages: [{ role: 'system', content: systemPrompt }, ...trimmedHistory],
    temperature: Number.isFinite(Number(llm.temperature)) ? Number(llm.temperature) : 0.7,
    stream: wantStream,
  };

  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const upstream = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!upstream.ok) {
    const errText = await upstream.text().catch(() => '');
    throw new Error(`AI 模型端點回應 HTTP ${upstream.status}：${errText.slice(0, 220)}`);
  }

  if (!wantStream || !upstream.body) {
    const data = await upstream.json();
    const reply = data.choices?.[0]?.message?.content || '';
    sendJson(res, 200, { ok: true, mode: 'llm', model, reply });
    return;
  }

  // Stream SSE chunks cleanly back to browser
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data:')) continue;
        const dataPart = trimmed.slice(5).trim();
        if (dataPart === '[DONE]') {
          res.write('data: {"done":true}\n\n');
          continue;
        }
        try {
          const parsed = JSON.parse(dataPart);
          const delta = parsed.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta.length > 0) {
            res.write(`data: ${JSON.stringify({ delta })}\n\n`);
          }
        } catch {
          // ignore keepalive / non-JSON comment frames
        }
      }
    }
    res.write('data: {"done":true}\n\n');
  } catch (err) {
    res.write(`data: ${JSON.stringify({ error: String(err.message || err) })}\n\n`);
  } finally {
    res.end();
  }
}

function timingSafeEqualStr(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function verifyPortalySignature(rawBodyBuffer, parsedPayload, signatureHeader, secret) {
  if (!secret || !signatureHeader) return false;
  const sig = String(signatureHeader).trim().toLowerCase();
  const candidates = [];
  if (parsedPayload && parsedPayload.data && typeof parsedPayload.data === 'object') {
    candidates.push(crypto.createHmac('sha256', secret).update(JSON.stringify(parsedPayload.data)).digest('hex'));
  }
  candidates.push(crypto.createHmac('sha256', secret).update(rawBodyBuffer).digest('hex'));
  return candidates.some((expected) => timingSafeEqualStr(expected, sig));
}

function getClientIp(req) {
  const remote = String(req.socket?.remoteAddress || 'unknown');
  const isLocalProxy = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  if (isLocalProxy) {
    const cf = String(req.headers['cf-connecting-ip'] || '').trim();
    if (cf) return cf;
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (xff) return xff;
  }
  return remote;
}

function createDailyQuotaTracker({ maxPerIp = 3, maxGlobal = 120 } = {}) {
  let dayKey = '';
  let globalCount = 0;
  const ipCounts = new Map();

  function ensureDay() {
    const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    if (today !== dayKey) {
      dayKey = today;
      globalCount = 0;
      ipCounts.clear();
    }
  }

  return function consume(ip) {
    ensureDay();
    const cur = ipCounts.get(ip) || 0;
    if (cur >= maxPerIp || globalCount >= maxGlobal) {
      return { allowed: false, remaining: 0 };
    }
    ipCounts.set(ip, cur + 1);
    globalCount += 1;
    return { allowed: true, remaining: maxPerIp - (cur + 1) };
  };
}

function createRateLimiter({ windowMs = 60000, maxHits = 60 } = {}) {
  const buckets = new Map();
  return function checkLimit(req) {
    const now = Date.now();
    const ip = getClientIp(req);
    let entry = buckets.get(ip);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(ip, entry);
    }
    entry.count += 1;
    if (buckets.size > 2000) {
      for (const [k, v] of buckets) {
        if (now > v.resetAt) buckets.delete(k);
      }
    }
    return entry.count <= maxHits;
  };
}

function createAppServer({ publicMode = false } = {}) {
  const isPublic = Boolean(publicMode) || process.env.TAIWAN_FORTUNE_PUBLIC === '1';
  const checkApiLimit = createRateLimiter({ windowMs: 60000, maxHits: isPublic ? 50 : 300 });
  const freeDailyMax = Number(process.env.SMART_FOLLOWUP_PER_IP || 1);
  const consumeFreeAiQuota = createDailyQuotaTracker({
    maxPerIp: freeDailyMax,
    maxGlobal: Number(process.env.SMART_FOLLOWUP_DAILY_CAP || 150),
  });

  return http.createServer(async (req, res) => {
    try {
      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = parsed.pathname;

      if (pathname.startsWith('/api/') && !checkApiLimit(req)) {
        sendJson(res, 429, { ok: false, error: '請求頻率過高，請稍候一分鐘再試' });
        return;
      }

      if (req.method === 'GET' && pathname === '/ads.txt') {
        const clientId = String(process.env.ADSENSE_CLIENT_ID || '').trim();
        const pubId = clientId.replace(/^ca-/, '');
        const text = pubId
          ? `google.com, ${pubId}, DIRECT, f08c47fec0942fa0\n`
          : '# AdSense publisher ID not yet configured (set ADSENSE_CLIENT_ID in .env.fortune)\n';
        sendText(res, 200, text, 'text/plain; charset=utf-8');
        return;
      }

      if (req.method === 'GET' && pathname === '/robots.txt') {
        const base = String(process.env.TAIWAN_FORTUNE_PUBLIC_URL || 'https://fortune.sunchiang.eu.cc').replace(/\/+$/, '');
        sendText(res, 200, `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${base}/sitemap.xml\n`, 'text/plain; charset=utf-8');
        return;
      }

      if (req.method === 'GET' && pathname === '/sitemap.xml') {
        const base = String(process.env.TAIWAN_FORTUNE_PUBLIC_URL || 'https://fortune.sunchiang.eu.cc').replace(/\/+$/, '');
        const today = new Date().toISOString().slice(0, 10);
        const xml = [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          `  <url><loc>${base}/</loc><lastmod>${today}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>`,
          `  <url><loc>${base}/privacy</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>0.4</priority></url>`,
          `  <url><loc>${base}/terms</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>0.4</priority></url>`,
          '</urlset>',
          '',
        ].join('\n');
        sendText(res, 200, xml, 'application/xml; charset=utf-8');
        return;
      }

      if (req.method === 'GET' && pathname === '/api/status') {
        const caps = getRuntimeCapabilities();
        const lineCfg = getLineConfig();
        const premiumCfg = getPremiumLlmConfig();
        sendJson(res, 200, {
          ok: true,
          name: 'taiwan-fortune-engine',
          version: '5.0.0',
          publicMode: isPublic,
          platform: caps.platform,
          nodeVersion: caps.nodeVersion,
          engines: {
            sixTail: getPackageVersion('lunar-javascript'),
            mingora: getPackageVersion('@mingora/bazi'),
            ziwei: getPackageVersion('iztro'),
            cnlunar: caps.cnlunar.available ? caps.cnlunar.version : null,
            sxtwl: caps.sxtwl.available ? caps.sxtwl.version : null,
          },
          verificationMode:
            caps.cnlunar.available && caps.sxtwl.available
              ? 'full-multi-engine'
              : caps.cnlunar.available
                ? 'dual-almanac-no-sxtwl'
                : 'single-engine-fallback',
          cache: getCacheStats(),
          concurrency: HEAVY_WORK_GATE.stats(),
          liveEphemeris: computeLiveEphemeris(121.5654),
          line: {
            webhookConfigured: Boolean(lineCfg.channelSecret),
            liffId: String(process.env.LINE_LIFF_ID || '').trim() || null,
            liffUrl: lineCfg.liffUrl,
          },
          adsense: {
            clientId: String(process.env.ADSENSE_CLIENT_ID || '').trim() || null,
            slotId: String(process.env.ADSENSE_SLOT_ID || '').trim() || null,
          },
          monetization: {
            paymentCheckoutUrl: String(process.env.PAYMENT_CHECKOUT_URL || '').trim() || null,
            paymentPriceLabel: String(process.env.PAYMENT_PRICE_LABEL || 'NT$99 單次解鎖 · 免訂閱').trim(),
            shareFreeEnabled: true,
            portalyWebhookConfigured: Boolean(String(process.env.PORTALY_WEBHOOK_SECRET || '').trim()),
            premiumAiConfigured: premiumCfg.configured,
            premiumAiQueue: PREMIUM_AI_GATE.stats(),
          },
          llmEnvConfigured: isPublic ? false : Boolean(process.env.TAIWAN_FORTUNE_LLM_URL),
          llmEnvModel: isPublic ? null : process.env.TAIWAN_FORTUNE_LLM_MODEL || null,
          events: EVENT_META,
          cities: TAIWAN_CITIES,
          timeIndexLabels: TIME_INDEX_LABELS,
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/synastry') {
        const body = await readJsonBody(req);
        const release = await HEAVY_WORK_GATE.acquire();
        try {
          const data = await calculateSynastry({
            personA: body.personA,
            personB: body.personB,
            relationType: body.relationType || 'love',
          });
          sendJson(res, 200, { ok: true, data });
        } finally {
          release();
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/api/share/invite') {
        const body = await readJsonBody(req, 16 * 1024);
        const result = createOrGetShareInvite({
          clientIp: getClientIp(req),
          deviceId: String(body.deviceId || req.headers['x-device-id'] || '').slice(0, 64),
          kind: body.kind === 'synastry' ? 'synastry' : 'reading',
        });
        if (!result.ok) {
          sendJson(res, 429, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/share/status') {
        const body = await readJsonBody(req, 16 * 1024);
        const result = getShareInviteStatus({
          inviteId: String(body.inviteId || '').slice(0, 24),
          clientIp: getClientIp(req),
          deviceId: String(body.deviceId || req.headers['x-device-id'] || '').slice(0, 64),
        });
        if (!result.ok) {
          sendJson(res, 403, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/share/visit') {
        const body = await readJsonBody(req, 16 * 1024);
        const result = recordShareInviteVisit({
          inviteId: String(body.inviteId || '').slice(0, 24),
          visitorIp: getClientIp(req),
          visitorDeviceId: String(body.deviceId || req.headers['x-device-id'] || '').slice(0, 64),
          userAgent: String(req.headers['user-agent'] || ''),
        });
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/share/unlock') {
        sendJson(res, 410, { ok: false, error: '已升級為真實好友造訪驗證機制，請使用專屬邀請連結分享給好友。' });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/report/deep') {
        const body = await readJsonBody(req, 96 * 1024);
        if (!body.synastry && !body.bazi && !body.ziwei) {
          sendJson(res, 400, { ok: false, error: '請先完成星盤排盤或雙人合盤，再使用解鎖碼生成深度詳批' });
          return;
        }
        // In public mode, refuse to charge/consume paid unlock codes if the dedicated AI engine is unavailable!
        if (isPublic && !getPremiumLlmConfig().configured) {
          sendJson(res, 503, { ok: false, error: '深度詳批服務目前維護中，本次未扣除您的解鎖碼次數，請稍後再試' });
          return;
        }
        // Atomic reserve/consume BEFORE expensive LLM generation to prevent concurrent double-spend
        const reserved = validateAndConsumeCode(body.unlockCode, { consume: true });
        if (!reserved.valid) {
          sendJson(res, 403, { ok: false, error: reserved.error });
          return;
        }
        try {
          const generated = await generateDeepReport({
            bazi: body.bazi || null,
            ziwei: body.ziwei || null,
            synastry: body.synastry || null,
            topic: String(body.topic || 'overview').slice(0, 40),
            userQuestion: String(body.userQuestion || '').slice(0, 300),
            requireAi: isPublic,
          });
          sendJson(res, 200, {
            ok: true,
            ...generated,
            remainingUses: reserved.remainingUses,
          });
        } catch (genErr) {
          if (reserved.source === 'ledger') {
            refundCodeUse(body.unlockCode);
          }
          const code = genErr?.statusCode || 503;
          sendJson(res, code, { ok: false, error: String(genErr.message || genErr) });
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/api/line/webhook') {
        const rawBody = await readRawBody(req);
        const out = await handleLineWebhook(rawBody, req.headers['x-line-signature']);
        sendJson(res, out.statusCode, out.body);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/webhook/portaly') {
        const secret = String(process.env.PORTALY_WEBHOOK_SECRET || '').trim();
        if (!secret) {
          sendJson(res, 503, { ok: false, error: 'PORTALY_WEBHOOK_SECRET is not configured on this server' });
          return;
        }
        const rawBody = await readRawBody(req);
        let payload;
        try {
          payload = JSON.parse(rawBody.toString('utf8').trim() || '{}');
        } catch {
          sendJson(res, 400, { ok: false, error: 'Invalid JSON payload' });
          return;
        }
        const sigHeader = req.headers['x-portaly-signature'];
        if (!verifyPortalySignature(rawBody, payload, sigHeader, secret)) {
          sendJson(res, 401, { ok: false, error: 'Invalid X-Portaly-Signature' });
          return;
        }
        const event = String(payload.event || '').toLowerCase();
        const orderData = payload.data || {};
        const orderId = String(orderData.id || '').trim();
        const productId = String(orderData.productId || '').trim();
        const expectedProductId = String(process.env.PORTALY_PRODUCT_ID || '').trim();
        if (expectedProductId && productId !== expectedProductId) {
          sendJson(res, 200, { ok: true, ignored: true, reason: 'productId missing or mismatch' });
          return;
        }
        if (event === 'paid' && orderId) {
          const email = String(orderData.customerData?.email || '').trim();
          const out = issueOrGetOrderCode({ orderId, email, productId, source: 'portaly', uses: 1, expiresDays: 60 });
          sendJson(res, 200, { ok: true, event: 'paid', orderId, created: out.created });
          return;
        }
        if (event === 'refund' && orderId) {
          const rev = revokeOrderCode(orderId);
          sendJson(res, 200, { ok: true, event: 'refund', orderId, revoked: rev.revoked });
          return;
        }
        sendJson(res, 200, { ok: true, event: event || 'unknown', ignored: true });
        return;
      }

      if ((req.method === 'POST' || req.method === 'GET') && pathname === '/api/divination/draw') {
        const body = req.method === 'POST' ? await readJsonBody(req) : {};
        const topic = body.topic || parsed.searchParams.get('topic') || 'overview';
        const question = String(body.question || parsed.searchParams.get('question') || '').trim();
        const seed = body.seed || parsed.searchParams.get('seed') || null;
        const deviceId = String(body.deviceId || req.headers['x-device-id'] || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
        const ip = getClientIp(req);
        const clientKey = deviceId.length >= 8
          ? `dev-${crypto.createHash('sha256').update(deviceId).digest('hex').slice(0, 16)}`
          : `ip-${crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16)}`;
        const data = drawDailyLot({ topic, question, seed, clientKey });

        // Share the unified daily free-AI quota across follow-ups & AI divination (cached hits cost ZERO quota!)
        if (question && !seed && getPremiumLlmConfig().configured) {
          const cachedReply = getCachedDivinationAi({
            hexagram: data.hexagram,
            movingYao: data.movingYao,
            question,
            lockedDate: data.lockedDate,
          });
          if (cachedReply) {
            data.directAnswer = cachedReply;
            data.aiInterpreted = true;
            data.cached = true;
          } else {
            const quotaKey = deviceId.length >= 8 ? `dev:${deviceId}` : `ip:${ip}`;
            const quota = consumeFreeAiQuota(quotaKey);
            if (quota.allowed) {
              const aiRes = await interpretDivinationWithAi({
                hexagram: data.hexagram,
                transformedHexagram: data.transformedHexagram,
                movingYao: data.movingYao,
                topic: data.topic,
                question,
                lockedDate: data.lockedDate,
              });
              if (aiRes && aiRes.reply) {
                data.directAnswer = aiRes.reply;
                data.aiInterpreted = true;
                data.remainingFreeAi = quota.remaining;
              }
            } else {
              data.quotaNote = '今日免費解卦直答次數已用完，以下提供正統本卦、動爻與變卦象義參考。';
            }
          }
        }
        sendJson(res, 200, { ok: true, data });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/references') {
        const catalog = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'reference-catalog.json'), 'utf8'));
        sendJson(res, 200, { ok: true, catalog });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/profile/sync') {
        const body = await readJsonBody(req);
        const cityKey = body.city ? String(body.city).toLowerCase() : null;
        const longitude =
          body.longitude !== undefined && body.longitude !== ''
            ? Number(body.longitude)
            : cityKey && TAIWAN_CITIES[cityKey]
              ? TAIWAN_CITIES[cityKey].longitude
              : 121.5654;
        const gender = body.gender === 'male' ? 'male' : 'female';
        const targetYear = Number(body.targetYear || new Date().getFullYear());
        const targetDate = body.targetDate || `${targetYear}-06-15`;
        const timeIndex =
          body.timeIndex !== undefined && body.timeIndex !== ''
            ? Number(body.timeIndex)
            : hourToZiweiTimeIndex(body.time || '12:00');

        const bazi = await calculateBazi({
          date: body.date,
          time: body.time || '12:00',
          timeZone: body.timeZone || 'Asia/Taipei',
          longitude,
          solarTime: body.solarTime || 'true',
          dayBoundary: body.dayBoundary || 'midnight',
          gender,
          certainty: body.certainty || 'exact',
          uncertaintyMinutes: Number(body.uncertaintyMinutes || 0),
          targetYear,
        });

        const ziwei = natalChart({
          date: body.date,
          timeIndex,
          gender,
          targetDate,
        });

        sendJson(res, 200, { ok: true, bazi, ziwei, resolvedTimeIndex: timeIndex });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/chat/models') {
        if (isPublic) {
          sendJson(res, 403, { ok: false, error: '公開外網模式已停用伺服器端模型代理（防 SSRF 安全防護），請使用內建離線白話引擎' });
          return;
        }
        await handleListModels(req, res);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/chat') {
        const body = await readJsonBody(req);
        if (isPublic && body.mode === 'llm') {
          sendJson(res, 403, { ok: false, error: '公開外網模式已停用自訂模型端點代理（防 SSRF 安全防護）' });
          return;
        }
        const context = body.context || {};
        const messages = Array.isArray(body.messages) ? body.messages : [];
        const lastUserMsg =
          [...messages].reverse().find((m) => m && m.role === 'user')?.content || String(body.question || '');

        // Direct smart AI Q&A for specific user follow-up questions (server-controlled M5 Max endpoint, 3 free/IP/day)
        let smartQuotaExhausted = false;
        if (body.smartFollowup && (context.bazi || context.ziwei) && getPremiumLlmConfig().configured) {
          const dev = String(body.deviceId || req.headers['x-device-id'] || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
          const quotaKey = dev.length >= 8 ? `dev:${dev}` : `ip:${getClientIp(req)}`;
          const quota = consumeFreeAiQuota(quotaKey);
          if (!quota.allowed) {
            smartQuotaExhausted = true;
          } else {
            const smart = await generateSmartFollowup({
              question: lastUserMsg,
              bazi: context.bazi || null,
              ziwei: context.ziwei || null,
              almanac: context.almanac || null,
            });
            if (smart) {
              const fallbackHints = interpretOffline({
                question: lastUserMsg,
                bazi: context.bazi || null,
                ziwei: context.ziwei || null,
                almanac: context.almanac || null,
              });
              const remainNote = quota.remaining > 0
                ? `今日尚餘 ${quota.remaining} 次免費細問；如需 1,500 字五章逐季詳批，可邀請好友造訪免費獲贈。`
                : '今日免費細問次數已用畢；如需深入追問，可於下方邀請 1 位好友造訪免費獲贈詳批，或直接開啟完整命書。';
              sendJson(res, 200, {
                ok: true,
                mode: 'smart-ai',
                reply: `${smart.reply}\n\n---\n*本回覆依你的精準命盤針對提問即時解析（${remainNote}）*`,
                remainingFreeAi: quota.remaining,
                suggestions: fallbackHints.suggestions || [],
              });
              return;
            }
          }
        }

        if (isPublic || body.mode !== 'llm') {
          const out = interpretOffline({
            question: lastUserMsg,
            bazi: context.bazi || null,
            ziwei: context.ziwei || null,
            almanac: context.almanac || null,
          });
          if (smartQuotaExhausted) {
            out.reply = `> 今日 ${freeDailyMax} 次免費命盤細問已使用完畢，以下先列出相關宮位摘要；若想針對此題獲得 1,500 字深度解答，請於下方邀請 1 位好友造訪獲贈詳批，或使用單次解鎖碼。\n\n${out.reply}`;
          }
          sendJson(res, 200, { ok: true, ...out });
          return;
        }
        // Local private mode custom LLM stream
        req._preReadBody = body;
        await handleChat(req, res);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/almanac/search') {
        const body = await readJsonBody(req);
        const event = body.event || 'wedding';
        if (!SUPPORTED_EVENTS.includes(event)) throw new Error('不支援的擇日事由：' + event);
        const release = await HEAVY_WORK_GATE.acquire();
        try {
          const report = rangeReport({
            from: body.from,
            to: body.to,
            event,
            natal: body.natal || {},
            max: Number(body.max || 30),
            includeHours: Boolean(body.includeHours),
          });
          sendJson(res, 200, { ok: true, report });
        } finally {
          release();
        }
        return;
      }

      if (req.method === 'GET' && pathname === '/api/almanac/hours') {
        const date = parsed.searchParams.get('date');
        const event = parsed.searchParams.get('event') || null;
        const natalRaw = parsed.searchParams.get('natal') || '';
        const natalBranches = natalRaw ? natalRaw.split(',').map((s) => s.trim()).filter(Boolean) : [];
        const data = getDayHours(date, { event, natalBranches });
        sendJson(res, 200, { ok: true, data });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/almanac/terms') {
        const year = Number(parsed.searchParams.get('year') || new Date().getFullYear());
        const release = await HEAVY_WORK_GATE.acquire();
        try {
          const data = compareSolarTerms(year);
          sendJson(res, 200, { ok: true, data });
        } finally {
          release();
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/api/bazi') {
        const body = await readJsonBody(req);
        const cityKey = body.city ? String(body.city).toLowerCase() : null;
        const longitude =
          body.longitude !== undefined && body.longitude !== ''
            ? Number(body.longitude)
            : cityKey && TAIWAN_CITIES[cityKey]
              ? TAIWAN_CITIES[cityKey].longitude
              : 121.5654;
        const data = await calculateBazi({
          date: body.date,
          time: body.time || '12:00',
          timeZone: body.timeZone || 'Asia/Taipei',
          longitude,
          solarTime: body.solarTime || 'true',
          dayBoundary: body.dayBoundary || 'midnight',
          gender: body.gender || null,
          certainty: body.certainty || 'exact',
          uncertaintyMinutes: Number(body.uncertaintyMinutes || 0),
          targetYear: Number(body.targetYear || new Date().getFullYear()),
        });
        sendJson(res, 200, { ok: true, data });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ziwei') {
        const body = await readJsonBody(req);
        const data = natalChart({
          date: body.date,
          timeIndex: Number(body.timeIndex),
          gender: body.gender || 'female',
          targetDate: body.targetDate || null,
        });
        sendJson(res, 200, { ok: true, data });
        return;
      }

      if (req.method === 'GET' || req.method === 'HEAD') {
        serveStatic(res, pathname, req.method === 'HEAD');
        return;
      }

      sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 400, { ok: false, error: String(err.message || err) });
      }
    }
  });
}

function startServer({ host = '127.0.0.1', port = 3888, publicMode = false } = {}) {
  return new Promise((resolve, reject) => {
    const isPublic = Boolean(publicMode) || process.env.TAIWAN_FORTUNE_PUBLIC === '1';
    const server = createAppServer({ publicMode: isPublic });
    server.on('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      const url = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${actualPort}`;
      console.log(`Taiwan Fortune Engine Web UI v5.0.0 running at ${url} (bind: ${host}, publicMode: ${isPublic})`);
      console.log(
        isPublic
          ? 'Security mode: PUBLIC hardened (server-side LLM proxy disabled against SSRF, rate limiting active, stateless memory-only).'
          : 'Privacy mode: stateless in-memory calculation (no cloud uploads unless AI endpoint is explicitly configured).'
      );
      resolve({ server, host, port: actualPort, url, publicMode: isPublic });
    });
  });
}

module.exports = { createAppServer, startServer, hourToZiweiTimeIndex };
