'use strict';
/**
 * Unified cross-platform CLI for Taiwan Fortune Engine (v2.0.0)
 * 100% backward-compatible with v0.1.0 NAS commands while adding:
 * - bazi (true solar time + DaYun + annual pillar)
 * - hours (12 Shichen auspiciousness & Yi/Ji)
 * - terms (independent 24 solar terms astronomical verification)
 * - web (local-only private Web UI)
 * - --format text|json, --no-save, --include-hours, --parents-year, --target-date
 */
const fs = require('node:fs');
const path = require('node:path');
const { DOCS_DIR, getRuntimeCapabilities, getPackageVersion } = require('./config.cjs');
const { rangeReport, compareSolarTerms, SUPPORTED_EVENTS } = require('./almanac.cjs');
const { getDayHours } = require('./hours.cjs');
const { calculateBazi, TAIWAN_CITIES } = require('./bazi.cjs');
const { natalChart } = require('./ziwei.cjs');
const { saveRecord, readRecord, listRecords, readPrivateInputFile } = require('./storage.cjs');
const { formatSearchText, formatBaziText, formatZiweiText, formatHoursText } = require('./formatter.cjs');
const { startServer } = require('./server.cjs');
const { issueCode, listCodes } = require('./unlock.cjs');

const COMMANDS = [
  'status',
  'references',
  'search',
  'day',
  'hours',
  'bazi',
  'ziwei',
  'birth',
  'terms',
  'book-check',
  'web',
  'codegen',
  'codelist',
  'list',
  'read',
];

const BOOL_FLAGS = new Set(['no-save', 'include-hours', 'help', 'public']);

function parseArgs(raw) {
  const flags = {};
  const tail = [];
  for (let i = 0; i < raw.length; i++) {
    const x = raw[i];
    if (x.startsWith('--')) {
      const k = x.slice(2);
      if (!/^[a-z][a-z-]*$/.test(k)) throw new Error('Bad flag: ' + x);
      if (BOOL_FLAGS.has(k)) {
        flags[k] = true;
      } else {
        if (i + 1 >= raw.length || raw[i + 1].startsWith('--')) throw new Error('Missing value for ' + x);
        flags[k] = raw[++i];
      }
    } else {
      tail.push(x);
    }
  }
  return { flags, tail };
}

function normBranchList(value) {
  return value ? String(value).split(',').map((x) => x.trim()).filter(Boolean) : [];
}

function extractNatalFlags(f) {
  return {
    year: normBranchList(f['natal-year']),
    day: normBranchList(f['natal-day']),
    possibleHour: normBranchList(f['possible-hour']),
    parentsYear: normBranchList(f['parents-year']),
    femaleYear: f['female-year'] || null,
  };
}

function getHelp() {
  return {
    name: 'taiwan-fortune-engine',
    version: '2.0.0',
    usage: [
      'taiwan-fortune status',
      'taiwan-fortune references',
      'taiwan-fortune search --from 2026-12-17 --to 2027-02-05 --event wedding --natal-year 子,戌 --natal-day 午,戌 --possible-hour 丑,寅,巳 --parents-year 寅 --female-year 子 --top 15 [--include-hours] [--format text|json] [--no-save]',
      'taiwan-fortune day --date 2027-01-12 --event registration [--include-hours] [--format text|json]',
      'taiwan-fortune hours --date 2027-01-12 [--event wedding] [--natal-year 子,戌] [--format text|json]',
      'taiwan-fortune bazi --date 2000-08-16 --time 04:30 [--city taipei | --longitude 121.56] [--gender female|male] [--certainty exact|approximate] [--uncertainty-minutes 60] [--target-year 2026] [--format text|json]',
      'taiwan-fortune ziwei --date 2000-08-16 --time-index 2 --gender female [--target-date 2026-12-06] [--format text|json]',
      'taiwan-fortune birth --file PRIVATE-RESULTS-FILE.json',
      'taiwan-fortune terms --year 2027',
      'taiwan-fortune book-check --file MANUAL-DATE-NOTES.json',
      'taiwan-fortune web [--host 127.0.0.1] [--port 3888]',
      'taiwan-fortune list --limit 20',
      'taiwan-fortune read --id RECORD-ID',
    ],
    scope: 'Taiwan traditional almanac, BaZi & Zi Wei Dou Shu multi-engine research tool; not a licensed Hong Chaohe / Cai Bingzhen page-reproduction.',
  };
}

async function runBirthReport(filePath) {
  const x = readPrivateInputFile(filePath);
  const date = x.date;
  const time = x.time || '12:00';
  const cityKey = x.city ? String(x.city).toLowerCase() : null;
  const longitude =
    x.longitude !== undefined
      ? Number(x.longitude)
      : cityKey && TAIWAN_CITIES[cityKey]
        ? TAIWAN_CITIES[cityKey].longitude
        : 121.5654;

  const bazi = await calculateBazi({
    date,
    time,
    timeZone: x.timeZone || 'Asia/Taipei',
    longitude,
    solarTime: x.solarTime || 'true',
    dayBoundary: x.dayBoundary || 'midnight',
    gender: x.gender || null,
    certainty: x.certainty || 'unknown',
    uncertaintyMinutes: x.uncertaintyMinutes ?? 60,
    targetYear: x.targetYear || new Date().getFullYear(),
  });

  const out = {
    engine: bazi.engine,
    birth: bazi.input,
    bazi,
    crosscheck: bazi.crosscheck,
    scenarios: bazi.scenarios,
    confidencePolicy: bazi.confidencePolicy,
    hourUncertainty:
      bazi.input.certainty === 'exact'
        ? '已標註為精確鐘錶時刻；若臨近時辰交界仍建議複核出生證明分鐘數'
        : '出生時間具不確定性，請對照相鄰時辰情境（scenarios）',
  };

  if (x.gender && ['male', 'female'].includes(x.gender) && x.ziweiTimeIndex !== undefined) {
    out.ziwei = natalChart({
      date,
      timeIndex: Number(x.ziweiTimeIndex),
      gender: x.gender,
      targetDate: x.targetDate || null,
    });
  }
  return out;
}

async function main(argvInput = process.argv.slice(2)) {
  const [cmd, ...rest] = argvInput;
  const { flags: f } = parseArgs(rest);

  if (!cmd || !COMMANDS.includes(cmd) || f.help) {
    process.stdout.write(JSON.stringify(getHelp(), null, 2) + '\n');
    return;
  }

  const format = f.format === 'text' ? 'text' : 'json';
  const shouldSave = !f['no-save'];

  if (cmd === 'web') {
    const host = f.host || process.env.TAIWAN_FORTUNE_HOST || '127.0.0.1';
    const port = Number(f.port || process.env.TAIWAN_FORTUNE_PORT || 3888);
    const publicMode = Boolean(f.public) || process.env.TAIWAN_FORTUNE_PUBLIC === '1';
    await startServer({ host, port, publicMode });
    return;
  }

  let result;

  if (cmd === 'status') {
    const caps = getRuntimeCapabilities(true);
    result = {
      name: 'taiwan-fortune-engine',
      version: '2.0.0',
      platform: caps.platform,
      nodeVersion: caps.nodeVersion,
      timeZone: 'Asia/Taipei',
      engines: {
        sixTail: getPackageVersion('lunar-javascript'),
        mingora: getPackageVersion('@mingora/bazi'),
        ziwei: getPackageVersion('iztro'),
        cnlunar: caps.cnlunar.available ? caps.cnlunar.version : 'not-installed (optional)',
        sxtwl: caps.sxtwl.available ? caps.sxtwl.version : 'not-installed (optional)',
      },
      verificationMode:
        caps.cnlunar.available && caps.sxtwl.available
          ? 'full-multi-engine'
          : caps.cnlunar.available
            ? 'dual-almanac-no-sxtwl'
            : 'single-engine-fallback',
      eventClasses: SUPPORTED_EVENTS,
      privateStore: caps.privateStore,
      portOpened: false,
      apiKeyUsed: false,
      sourceClaims: 'Taiwan traditional research implementation; not a licensed proprietary annual book clone',
    };
  } else if (cmd === 'references') {
    result = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'reference-catalog.json'), 'utf8'));
  } else if (cmd === 'search' || cmd === 'day') {
    const from = cmd === 'day' ? f.date : f.from;
    const to = cmd === 'day' ? f.date : f.to;
    if (!from || !to) throw new Error('Required: --date or --from and --to');
    const event = f.event || 'wedding';
    const natal = extractNatalFlags(f);
    const top = Number(f.top || (cmd === 'day' ? 1 : 10));
    if (!Number.isSafeInteger(top) || top < 1 || top > 366) throw new Error('top must be 1..366');
    const includeHours = Boolean(f['include-hours']) || cmd === 'day';

    const report = rangeReport({ from, to, event, natal, max: top, includeHours });
    const stored = shouldSave
      ? saveRecord(`taiwan-${event}-${cmd}`, { parameters: report.parameters }, { report }, { sources: report.sources, limitations: report.confidence })
      : { saved: false, reason: '--no-save' };

    const selected = report.ranked.slice(0, top).map((x) => ({
      date: x.date,
      weekday: x.weekday,
      lunar: x.lunar,
      pillars: x.pillars,
      score: x.score,
      scope: x.scope,
      support: x.support,
      holiday: {
        fixed: x.holiday.fixedHoliday,
        weekend: x.holiday.weekend,
        consecutiveRestDaysIfCandidateDayOff: x.holiday.consecutiveRestDaysIfCandidateDayOff,
        items: x.holiday.items.map((t) => t.name),
      },
      sources: {
        sixTail: x.evidence.primary,
        cnlunar: x.evidence.independent,
        contract: x.evidence.marriageContract,
      },
      classical: {
        goodGods: x.traditional.xieji.goodGods,
        badGods: x.traditional.xieji.badGods,
        establish: x.traditional.xieji.establish,
        daySpirit: x.traditional.xieji.daySpirit,
        daySpiritLuck: x.traditional.xieji.daySpiritLuck,
        femaleDaliMonth: x.traditional.taiwanDaliMonth.monthMatches,
        customFlags: x.traditional.customFlags,
        natal: x.traditional.natal,
      },
      advanceRegistryDates: x.advanceRegistryDates,
      auspiciousHours: x.hours ? x.hours.auspiciousSummary : undefined,
      hours: cmd === 'day' && x.hours ? x.hours.hours : undefined,
      calendarStatus: x.calendarCheck.status,
      warnings: x.warnings,
    }));

    result = {
      saved: stored,
      verificationMode: report.verificationMode,
      scope: report.scope,
      parameters: report.parameters,
      checkedDays: report.checkedDays,
      counts: report.counts,
      ranked: selected,
      caveats: [report.confidence, report.sourcePolicy],
      notes: ['Private full dataset stored locally when saving is enabled', 'Taiwan specialized annual books are catalogued, NOT copied'],
    };

    if (format === 'text') {
      process.stdout.write(formatSearchText(result));
      return;
    }
  } else if (cmd === 'hours') {
    if (!f.date) throw new Error('Required: --date YYYY-MM-DD');
    const natalBranches = [...normBranchList(f['natal-year']), ...normBranchList(f['natal-day'])];
    result = getDayHours(f.date, { event: f.event || null, natalBranches });
    if (format === 'text') {
      process.stdout.write(formatHoursText(result));
      return;
    }
  } else if (cmd === 'bazi') {
    if (!f.date) throw new Error('Required: --date YYYY-MM-DD');
    const cityKey = f.city ? String(f.city).toLowerCase() : null;
    const longitude =
      f.longitude !== undefined
        ? Number(f.longitude)
        : cityKey && TAIWAN_CITIES[cityKey]
          ? TAIWAN_CITIES[cityKey].longitude
          : 121.5654;

    const bazi = await calculateBazi({
      date: f.date,
      time: f.time || '12:00',
      timeZone: f.timezone || 'Asia/Taipei',
      longitude,
      solarTime: f['solar-time'] || 'true',
      dayBoundary: f['day-boundary'] || 'midnight',
      gender: f.gender || null,
      certainty: f.certainty || 'exact',
      uncertaintyMinutes: f['uncertainty-minutes'] ? Number(f['uncertainty-minutes']) : 0,
      targetYear: f['target-year'] ? Number(f['target-year']) : new Date().getFullYear(),
    });
    const stored = shouldSave ? saveRecord('taiwan-bazi', bazi.input, bazi) : { saved: false, reason: '--no-save' };
    result = { saved: stored, ...bazi };
    if (format === 'text') {
      process.stdout.write(formatBaziText(bazi));
      return;
    }
  } else if (cmd === 'ziwei') {
    if (!f.date || f['time-index'] === undefined) throw new Error('Required: --date YYYY-MM-DD --time-index 0..12');
    const out = natalChart({
      date: f.date,
      timeIndex: Number(f['time-index']),
      gender: f.gender || 'female',
      targetDate: f['target-date'] || null,
    });
    const stored = shouldSave
      ? saveRecord('taiwan-ziwei', { date: f.date, timeIndex: Number(f['time-index']), gender: f.gender || 'female', targetDate: f['target-date'] || null }, out)
      : { saved: false, reason: '--no-save' };
    result = { saved: stored, engine: out.engine, date: out.date, timeLabel: out.timeLabel, gender: out.gender, chart: out.chart, horoscope: out.horoscope, caveats: out.caveats };
    if (format === 'text') {
      process.stdout.write(formatZiweiText(out));
      return;
    }
  } else if (cmd === 'birth') {
    if (!f.file) throw new Error('Required: --file pointing to a private JSON birth file inside private-results');
    const out = await runBirthReport(f.file);
    const stored = shouldSave
      ? saveRecord('taiwan-birth', { source: 'private_file', certainty: out.birth.certainty, date: out.birth.date }, out)
      : { saved: false, reason: '--no-save' };
    result = {
      saved: stored,
      engines: out.engine,
      bazi: out.bazi,
      crosscheck: out.crosscheck,
      possibleHour: out.hourUncertainty,
      confidencePolicy: out.confidencePolicy,
      scenarios: out.scenarios,
      ziwei: out.ziwei || undefined,
    };
  } else if (cmd === 'terms') {
    const year = Number(f.year || new Date().getFullYear());
    result = compareSolarTerms(year);
  } else if (cmd === 'book-check') {
    if (!f.file) throw new Error('Requires --file for a small private authorized-date-note JSON');
    const x = readPrivateInputFile(f.file);
    if (!Array.isArray(x.entries) || x.entries.length < 1 || x.entries.length > 40) {
      throw new Error('1..40 manually verified dates only');
    }
    if (typeof x.sourceId !== 'string' || !x.sourceId.trim()) throw new Error('sourceId required');
    const reviews = x.entries.map((e) => {
      if (!SUPPORTED_EVENTS.includes(e.event) || !['宜', '忌', '未標示'].includes(e.label)) {
        throw new Error('Invalid small manual comparison observation');
      }
      const report = rangeReport({ from: e.date, to: e.date, event: e.event, max: 1 }).all[0];
      const p = report.evidence.primary;
      const ind = report.evidence.independent;
      const normalize = (v) => (v && v.yi && !v.ji ? '宜' : v && v.ji && !v.yi ? '忌' : '未標示');
      return {
        date: e.date,
        event: e.event,
        manualLabel: e.label,
        pageRef: String(e.pageRef || '').slice(0, 80),
        sixTail: normalize(p),
        cnlunar: ind.available ? normalize(ind) : '未啟用',
        matchedSixTail: e.label === normalize(p),
        matchedCnlunar: ind.available ? e.label === normalize(ind) : null,
        note: 'Manual per-date observation only, NOT a digitized yearly book or a source-authorized algorithm reproduction',
      };
    });
    const stored = shouldSave
      ? saveRecord(
          'taiwan-book-check',
          { sourceId: x.sourceId, edition: x.edition || 'unknown', recordCount: reviews.length, permission: x.permission || 'personal-reference-only' },
          { comparisons: reviews },
          { caveat: 'This compares a few owner-entered observations against open-source rules; it does not substantiate rule equivalence or convey copyright rights.' }
        )
      : { saved: false, reason: '--no-save' };
    result = { saved: stored, sourceId: x.sourceId, recordCount: reviews.length, comparisons: reviews };
  } else if (cmd === 'codegen') {
    result = issueCode({
      tier: f.tier || 'deep-report',
      uses: Number(f.uses || 1),
      label: f.label || '',
      expiresDays: Number(f['expires-days'] || 30),
    });
  } else if (cmd === 'codelist') {
    result = { count: listCodes({ includeExhausted: true }).length, codes: listCodes({ includeExhausted: true }) };
  } else if (cmd === 'list') {
    result = listRecords(f.limit);
  } else if (cmd === 'read') {
    if (!f.id) throw new Error('Required: --id');
    result = readRecord(f.id);
  }

  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

function run() {
  main().catch((e) => {
    console.error(JSON.stringify({ ok: false, error: String(e.message || e) }));
    process.exit(1);
  });
}

module.exports = { main, run };
