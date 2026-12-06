'use strict';
/**
 * Cross-platform runtime configuration & capability probing.
 * Automatically detects Node, Python, cnlunar, sxtwl, and private storage paths
 * without hardcoding NAS-specific directories.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const PYTHON_DIR = path.join(ROOT, 'python');
const DOCS_DIR = path.join(ROOT, 'docs');
const WEB_DIR = path.join(ROOT, 'web');

function resolvePrivateStore() {
  if (process.env.TAIWAN_FORTUNE_STORE) {
    return path.resolve(process.env.TAIWAN_FORTUNE_STORE);
  }
  return path.join(ROOT, 'private-results');
}

function detectPythonCandidates() {
  const list = [];
  if (process.env.TAIWAN_FORTUNE_PYTHON) list.push(process.env.TAIWAN_FORTUNE_PYTHON);
  if (process.env.PYTHON) list.push(process.env.PYTHON);
  if (process.platform === 'win32') {
    list.push('python', 'python3', 'py');
  } else {
    list.push('/usr/local/bin/python3.9', '/usr/local/bin/python3', 'python3', 'python');
  }
  return [...new Set(list)];
}

let _cachedEnv = null;

function probeScript(pyBin, scriptName) {
  const scriptPath = path.join(PYTHON_DIR, scriptName);
  if (!fs.existsSync(scriptPath)) return { available: false, error: 'script missing' };
  try {
    const out = execFileSync(pyBin, [scriptPath, 'version'], {
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const parsed = JSON.parse(out.trim());
    return { available: true, python: pyBin, version: parsed.version || 'unknown' };
  } catch (err) {
    return { available: false, error: String(err.message || err).slice(0, 160) };
  }
}

function getRuntimeCapabilities(forceRefresh = false) {
  if (_cachedEnv && !forceRefresh) return _cachedEnv;
  const candidates = detectPythonCandidates();
  let cnlunar = { available: false, python: null, version: null };
  let sxtwl = { available: false, python: null, version: null };

  for (const bin of candidates) {
    if (!cnlunar.available) {
      const r = probeScript(bin, 'cnlunar_read.py');
      if (r.available) cnlunar = r;
    }
    if (!sxtwl.available) {
      const r = probeScript(bin, 'sxtwl_read.py');
      if (r.available) sxtwl = r;
    }
    if (cnlunar.available && sxtwl.available) break;
  }

  _cachedEnv = {
    platform: process.platform,
    nodeVersion: process.version,
    root: ROOT,
    pythonDir: PYTHON_DIR,
    docsDir: DOCS_DIR,
    webDir: WEB_DIR,
    privateStore: resolvePrivateStore(),
    cnlunar,
    sxtwl,
  };
  return _cachedEnv;
}

function runPythonScript(scriptName, args, pythonBin) {
  const caps = getRuntimeCapabilities();
  const bin = pythonBin || (scriptName.includes('cnlunar') ? caps.cnlunar.python : caps.sxtwl.python);
  if (!bin) {
    throw new Error(`Independent Python engine (${scriptName}) is not installed on this machine.`);
  }
  const fullPath = path.join(PYTHON_DIR, scriptName);
  const out = execFileSync(bin, [fullPath, ...args], {
    encoding: 'utf8',
    timeout: 45000,
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(out);
}

function getPackageVersion(pkgName) {
  try {
    const directPkg = path.join(ROOT, 'node_modules', ...pkgName.split('/'), 'package.json');
    if (fs.existsSync(directPkg)) {
      return JSON.parse(fs.readFileSync(directPkg, 'utf8')).version;
    }
    const pkgPath = require.resolve(`${pkgName}/package.json`, { paths: [ROOT] });
    return JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;
  } catch {
    return 'unknown';
  }
}

module.exports = {
  ROOT,
  PYTHON_DIR,
  DOCS_DIR,
  WEB_DIR,
  resolvePrivateStore,
  getRuntimeCapabilities,
  runPythonScript,
  getPackageVersion,
};
