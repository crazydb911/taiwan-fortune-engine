'use strict';
/**
 * Zero-dependency Local-Only HTTP Web Server for Taiwan Fortune Engine (v2.0.0)
 * - Binds strictly to 127.0.0.1 by default (opt-in --host for LAN access)
 * - Stateless by default: birth data submitted via Web UI is computed in memory and NOT persisted to disk
 * - Zero external CDN dependencies required for core calculations
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { WEB_DIR, DOCS_DIR, getRuntimeCapabilities, getPackageVersion } = require('./config.cjs');
const { rangeReport, compareSolarTerms, SUPPORTED_EVENTS, EVENT_META } = require('./almanac.cjs');
const { getDayHours } = require('./hours.cjs');
const { calculateBazi, TAIWAN_CITIES } = require('./bazi.cjs');
const { natalChart, TIME_INDEX_LABELS } = require('./ziwei.cjs');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 65536) {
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
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(res, urlPath) {
  const safePath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const resolved = path.resolve(WEB_DIR, safePath);
  if (!resolved.startsWith(WEB_DIR + path.sep) && resolved !== path.join(WEB_DIR, 'index.html')) {
    sendJson(res, 403, { ok: false, error: 'Forbidden path' });
    return;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    sendJson(res, 404, { ok: false, error: 'Not found' });
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  const data = fs.readFileSync(resolved);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Content-Length': data.length,
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data);
}

function createAppServer() {
  return http.createServer(async (req, res) => {
    try {
      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = parsed.pathname;

      if (req.method === 'GET' && pathname === '/api/status') {
        const caps = getRuntimeCapabilities();
        sendJson(res, 200, {
          ok: true,
          name: 'taiwan-fortune-engine',
          version: '2.0.0',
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
          events: EVENT_META,
          cities: TAIWAN_CITIES,
          timeIndexLabels: TIME_INDEX_LABELS,
        });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/references') {
        const catalog = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'reference-catalog.json'), 'utf8'));
        sendJson(res, 200, { ok: true, catalog });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/almanac/search') {
        const body = await readJsonBody(req);
        const event = body.event || 'wedding';
        if (!SUPPORTED_EVENTS.includes(event)) throw new Error('Unsupported event: ' + event);
        const report = rangeReport({
          from: body.from,
          to: body.to,
          event,
          natal: body.natal || {},
          max: Number(body.max || 30),
          includeHours: Boolean(body.includeHours),
        });
        sendJson(res, 200, { ok: true, report });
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
        const data = compareSolarTerms(year);
        sendJson(res, 200, { ok: true, data });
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

      if (req.method === 'GET') {
        serveStatic(res, pathname);
        return;
      }

      sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: String(err.message || err) });
    }
  });
}

function startServer({ host = '127.0.0.1', port = 3888 } = {}) {
  return new Promise((resolve, reject) => {
    const server = createAppServer();
    server.on('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      const url = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${actualPort}`;
      console.log(`Taiwan Fortune Engine Web UI running at ${url} (bind: ${host})`);
      console.log('Privacy mode: stateless in-memory calculation (no cloud uploads, no automatic disk writes).');
      resolve({ server, host, port: actualPort, url });
    });
  });
}

module.exports = { createAppServer, startServer };
