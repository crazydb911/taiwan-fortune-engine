'use strict';
/**
 * Taiwan Traditional Almanac & Multi-Engine Date Selection Core (v2.0.0)
 * Deterministic cultural research model:
 * - Primary lunar/almanac: 6tail/lunar-javascript
 * - Independent folk almanac (optional, recommended): OPN48/cnlunar
 * - Independent astronomy (optional, recommended): yuangu/sxtwl
 * Never silently hides source conflicts or fakes cross-verification when optional engines are absent.
 */
const { Solar } = require('lunar-javascript');
const { getRuntimeCapabilities, runPythonScript, getPackageVersion } = require('./config.cjs');
const { toTrad, normList, normSet } = require('./trad.cjs');
const { parseDate, getHoliday, consecutiveRestDays, nearestAdvanceWorkingDates, FIXED_HOLIDAYS } = require('./holidays.cjs');
const { getDayHours } = require('./hours.cjs');
const { LruCache } = require('./cache.cjs');

// Shared in-memory cache for deterministic calendar day records (saves NAS CPU under LINE traffic)
const CNLUNAR_DAY_CACHE = new LruCache({ maxEntries: 1500, ttlMs: 24 * 3600 * 1000 });
const SXTWL_DAY_CACHE = new LruCache({ maxEntries: 1500, ttlMs: 24 * 3600 * 1000 });
const TERMS_CACHE = new LruCache({ maxEntries: 30, ttlMs: 7 * 24 * 3600 * 1000 });

const GANZHI_OPPOSITE = {
  子: '午', 丑: '未', 寅: '申', 卯: '酉', 辰: '戌', 巳: '亥',
  午: '子', 未: '丑', 申: '寅', 酉: '卯', 戌: '辰', 亥: '巳',
};

const ZODIAC_TO_BRANCH = {
  鼠: '子', 牛: '丑', 虎: '寅', 兔: '卯', 龍: '辰', 蛇: '巳',
  馬: '午', 羊: '未', 猴: '申', 雞: '酉', 狗: '戌', 豬: '亥',
};

const BRANCH_TO_ZODIAC = Object.fromEntries(
  Object.entries(ZODIAC_TO_BRANCH).map(([z, b]) => [b, z])
);

const MONTH_TRADITIONAL = {
  子: [6, 12], 午: [6, 12],
  丑: [5, 11], 未: [5, 11],
  寅: [2, 8], 申: [2, 8],
  卯: [1, 7], 酉: [1, 7],
  辰: [4, 10], 戌: [4, 10],
  巳: [3, 9], 亥: [3, 9],
};

const XIEJI_YI = new Set([
  '天德', '月德', '天德合', '月德合', '天赦', '天願', '三合', '天喜', '六合', '不將',
  '玉堂', '金匱', '明堂', '青龍', '司命', '民日', '時德', '聖心', '益後', '續世',
]);

const XIEJI_WARN = new Set([
  '月破', '歲破', '月刑', '月害', '月厭', '厭對', '劫煞', '災煞', '四廢', '四離',
  '四絕', '五墓', '五離', '八專', '往亡', '白虎', '玄武', '天刑', '朱雀', '勾陳', '天牢',
]);

const DOC = {
  xieji: 'https://zh.wikisource.org/zh-hant/欽定協紀辨方書_(四庫全書本)/卷11',
  nmth: 'https://collections.nmth.gov.tw/CollectionContent.aspx?a=132&rno=2001.013.0098',
  ritual: 'https://tcmb.culture.tw/zh-tw/detail?id=11000153220&indexCode=MOCCOLLECTIONS',
  dgpa: 'https://www.dgpa.gov.tw/information?pid=12983&uid=82',
  reg: 'https://www.ris.gov.tw/documents/html/8/7/1/150_Q04.html',
};

const SUPPORTED_EVENTS = ['wedding', 'registration', 'engagement', 'bed', 'moving', 'opening'];

const EVENT_META = {
  wedding: { label: '嫁娶／迎娶儀式', primaryTerm: '嫁娶', independentTerm: '嫁娶', proxy: false },
  registration: { label: '台灣戶政結婚登記', primaryTerm: '嫁娶', independentTerm: '結婚姻', proxy: true },
  engagement: { label: '納采／訂盟', primaryTerm: '納采', independentTerm: '納采', proxy: false },
  bed: { label: '安床', primaryTerm: '安床', independentTerm: '安床', proxy: false },
  moving: { label: '入宅／搬移', primaryTerm: '入宅', independentTerm: '搬移', proxy: true },
  opening: { label: '開市／開張', primaryTerm: '開市', independentTerm: '開市', proxy: false },
};

function dateList(from, to) {
  const f = parseDate(from);
  const t = parseDate(to);
  const days = Math.round((t - f) / 86400000) + 1;
  if (days < 1 || days > 366) throw new Error('Date window must be between 1 and 366 days');
  return Array.from({ length: days }, (_, i) => new Date(f.getTime() + i * 86400000).toISOString().slice(0, 10));
}

function normalizeBranchToken(token) {
  const clean = toTrad(token);
  if (Object.hasOwn(GANZHI_OPPOSITE, clean)) return clean;
  if (Object.hasOwn(ZODIAC_TO_BRANCH, clean)) return ZODIAC_TO_BRANCH[clean];
  throw new Error(`Invalid earthly branch or zodiac: ${token}`);
}

function normalizeNatal(natal = {}) {
  const normalizeArr = (arr) => [...new Set((arr || []).filter(Boolean).map(normalizeBranchToken))];
  const year = normalizeArr(natal.year);
  const day = normalizeArr(natal.day);
  const possibleHour = normalizeArr(natal.possibleHour);
  const parentsYear = normalizeArr(natal.parentsYear);
  const femaleYear = natal.femaleYear ? normalizeBranchToken(natal.femaleYear) : null;
  return { year, day, possibleHour, parentsYear, femaleYear };
}

function matchClashes(branch, branches) {
  return [...new Set(branches || [])].filter((b) => GANZHI_OPPOSITE[b] === branch);
}

function branchRelations(a, b) {
  const pair = a + b;
  const result = [];
  if (pair === '子卯' || pair === '卯子') result.push('子卯刑');
  if (['丑戌', '戌丑', '丑未', '未丑', '未戌', '戌未'].includes(pair)) result.push('丑戌未三刑（部分相刑）');
  if (['寅巳', '巳寅', '寅申', '申寅', '巳申', '申巳'].includes(pair)) result.push('寅巳申三刑（部分相刑）');
  if (['子未', '未子', '丑午', '午丑', '寅巳', '巳寅', '卯辰', '辰卯', '申亥', '亥申', '酉戌', '戌酉'].includes(pair)) result.push('六害');
  return result;
}

function ritualFlags(six, cn, event) {
  const meta = EVENT_META[event];
  const primaryYi = normSet(six.dayYi);
  const primaryJi = normSet(six.dayJi);
  const positive = primaryYi.has(meta.primaryTerm);
  const negative = primaryJi.has(meta.primaryTerm);

  const hasIndependent = Boolean(cn);
  const independentYi = hasIndependent ? normSet(cn.yi) : new Set();
  const independentJi = hasIndependent ? normSet(cn.ji) : new Set();
  const secondYes = hasIndependent ? independentYi.has(meta.independentTerm) : null;
  const secondNo = hasIndependent ? independentJi.has(meta.independentTerm) : null;

  return {
    classification: event === 'registration' ? 'proxy-historical-only' : 'traditional-ritual',
    primary: {
      id: `6tail-lunar-javascript-${getPackageVersion('lunar-javascript')}`,
      category: meta.primaryTerm,
      yi: positive,
      ji: negative,
    },
    independent: hasIndependent
      ? {
          id: 'cnlunar-0.2.5',
          available: true,
          category: meta.independentTerm,
          yi: secondYes,
          ji: secondNo,
        }
      : {
          id: 'cnlunar-0.2.5',
          available: false,
          category: meta.independentTerm,
          yi: null,
          ji: null,
        },
    marriageContract: hasIndependent
      ? {
          id: 'cnlunar-0.2.5',
          available: true,
          category: '結婚姻',
          yi: independentYi.has('結婚姻'),
          ji: independentJi.has('結婚姻'),
        }
      : {
          id: 'cnlunar-0.2.5',
          available: false,
          category: '結婚姻',
          yi: null,
          ji: null,
        },
    dualExplicit: hasIndependent ? Boolean(positive && secondYes && !negative && !secondNo) : false,
    directConflict: hasIndependent ? Boolean((positive && secondNo) || (negative && secondYes)) : false,
    mutualAvoid: hasIndependent ? Boolean(negative && secondNo) : false,
  };
}

function buildSolarRecord(date, cn, sxt) {
  const [y, m, d] = date.split('-').map(Number);
  const l = Solar.fromYmd(y, m, d).getLunar();
  const six = {
    year: l.getYearInGanZhiExact(),
    month: l.getMonthInGanZhiExact(),
    day: l.getDayInGanZhi(),
    yearBranch: l.getYearZhiExact(),
    dayBranch: l.getDayZhi(),
    lunarYear: l.getYear(),
    lunarMonth: Math.abs(l.getMonth()),
    lunarDay: l.getDay(),
    lunarLeap: l.getMonth() < 0,
    lunarMonthCn: toTrad(l.getMonthInChinese()).replace(/^閏/, ''),
    lunarDayCn: toTrad(l.getDayInChinese()),
    jieQi: toTrad(l.getJieQi() || ''),
    clashZodiac: toTrad(l.getDayChongShengXiao()),
    clashDesc: toTrad(l.getDayChongDesc()),
    sha: toTrad(l.getDaySha()),
    naYin: toTrad(l.getDayNaYin()),
    xiu: toTrad(`${l.getXiu()}${l.getAnimal()}(${l.getXiuLuck()})`),
    dayYi: normList(l.getDayYi(2)),
    dayJi: normList(l.getDayJi(2)),
    goodGods: normList(l.getDayJiShen()),
    badGods: normList(l.getDayXiongSha()),
    establish: toTrad(l.getZhiXing()),
    daySpirit: toTrad(l.getDayTianShen()),
    spiritLuck: toTrad(l.getDayTianShenLuck()),
  };

  let calendarCheck;
  if (sxt) {
    const calMismatches = ['year', 'month', 'day']
      .filter((k) => six[k] !== sxt[k])
      .map((k) => ({ field: k, primary: six[k], independent: sxt[k] }));
    calendarCheck = {
      available: true,
      status: calMismatches.length ? 'boundary-review' : 'match',
      mismatches: calMismatches,
      note: calMismatches.length
        ? sxt.termToday
          ? '節氣當日需依實際時刻而非 00:00 比較'
          : '跨引擎差異，需人工檢查'
        : null,
      independent: {
        year: sxt.year,
        month: sxt.month,
        day: sxt.day,
        lunarMonth: sxt.lunarMonth,
        lunarDay: sxt.lunarDay,
        termToday: sxt.termToday,
      },
    };
  } else {
    calendarCheck = {
      available: false,
      status: 'single-source',
      mismatches: [],
      note: '未偵測到獨立天文引擎 sxtwl，此欄僅採 6tail 單源曆法；安裝 Python sxtwl 可啟用獨立節氣驗證',
      independent: null,
    };
  }

  return { date, six, cn: cn || null, calendarCheck };
}

function evaluate(raw, event, natalInput = {}, options = {}) {
  const natal = normalizeNatal(natalInput);
  const { date, six, cn, calendarCheck } = raw;
  const branch = six.dayBranch;
  const flags = ritualFlags(six, cn, event);
  const hasIndependent = Boolean(cn);

  const dayYearClashes = matchClashes(branch, natal.year);
  const dayDayClashes = matchClashes(branch, natal.day);
  const parentsClashes = matchClashes(branch, natal.parentsYear);
  const hourClashes = matchClashes(branch, natal.possibleHour);

  const allNatalBranches = [...new Set([...natal.year, ...natal.day, ...natal.possibleHour])];
  const relationsWith = allNatalBranches.flatMap((v) =>
    branchRelations(branch, v).map((type) => ({ branch: v, zodiac: BRANCH_TO_ZODIAC[v], type }))
  );

  const combinedGood = [...six.goodGods, ...(cn ? normList(cn.gods) : [])];
  const combinedBad = [...six.badGods, ...(cn ? normList(cn.sha) : [])];
  const good = [...new Set(combinedGood)].filter((x) => XIEJI_YI.has(x));
  const bad = [...new Set(combinedBad)].filter((x) => XIEJI_WARN.has(x));

  const era = getHoliday(date);
  era.consecutiveRestDaysIfCandidateDayOff = consecutiveRestDays(date);

  const warnings = [];
  if (dayYearClashes.length || dayDayClashes.length) warnings.push('與一方年支或日支直接相沖（保守排除）');
  if (parentsClashes.length) warnings.push('與雙方父母年支相沖（台灣傳統婚課常另避或儀式迴避）');
  if (hourClashes.length) warnings.push('可能沖出生時支（時辰不確定或需校正）');
  if (relationsWith.length) warnings.push('存在刑害關係，屬流派判讀，不自動一票否決');
  if (calendarCheck.status === 'boundary-review') warnings.push('節氣邊界或曆法差異，精確時刻待驗');
  if (flags.directConflict) warnings.push('兩套黃曆的宜忌直接衝突');
  if (!hasIndependent) warnings.push('僅啟用單一黃曆引擎（6tail），未經 cnlunar 獨立交叉驗證');
  if (event === 'registration') warnings.push('現代戶政登記不是古籍「嫁娶」，本評估僅以古典項目作文化參考');
  if (bad.includes('月破') || bad.includes('歲破') || bad.includes('月刑')) {
    warnings.push('協紀辨方書列有相關忌神；須依流派會合、解神規則複核');
  }

  const lunarDay = six.lunarDay;
  const traditionalSoft = [];
  if ([5, 14, 23].includes(lunarDay)) traditionalSoft.push('民間月忌（非一致採用）');
  if ([3, 7, 13, 18, 22, 27].includes(lunarDay)) traditionalSoft.push('民間三娘煞（非一致採用）');

  const femaleDali = natal.femaleYear ? MONTH_TRADITIONAL[natal.femaleYear].includes(six.lunarMonth) : null;
  if (femaleDali === false) warnings.push('未落入按女方年支推算的民俗大利月；來源規則尚待通書實頁覆核');
  if (traditionalSoft.length) warnings.push('有民間附加禁忌；非所有通書一致');

  const hard = dayYearClashes.length > 0 || dayDayClashes.length > 0;
  const proxy = EVENT_META[event].proxy;

  let support;
  let scope;
  if (hasIndependent) {
    support = flags.dualExplicit
      ? proxy ? 'proxy-both-positive' : 'both-yi'
      : flags.directConflict
        ? 'contradiction'
        : flags.mutualAvoid
          ? 'both-avoid'
          : flags.primary.yi || flags.independent.yi
            ? 'one-yi'
            : 'not-explicit';

    scope = hard
      ? 'excluded-direct-clash'
      : flags.directConflict
        ? 'disputed-source-conflict'
        : flags.mutualAvoid
          ? 'rejected-both-avoid'
          : flags.dualExplicit
            ? proxy ? 'candidate-proxy-only' : 'candidate-dual-almanac'
            : 'needs-review';
  } else {
    support = flags.primary.yi && !flags.primary.ji
      ? 'single-source-yi'
      : flags.primary.ji
        ? 'single-source-ji'
        : 'not-explicit';
    scope = hard
      ? 'excluded-direct-clash'
      : flags.primary.ji
        ? 'rejected-single-avoid'
        : flags.primary.yi
          ? 'candidate-single-source'
          : 'needs-review';
  }

  // Deterministic preference heuristic (NOT scientific prediction)
  let score = 0;
  if (hasIndependent) {
    score = flags.dualExplicit ? 30 : flags.directConflict ? -30 : flags.mutualAvoid ? -25 : flags.primary.yi || flags.independent.yi ? 8 : 0;
  } else {
    score = flags.primary.yi && !flags.primary.ji ? 18 : flags.primary.ji ? -20 : 0;
  }
  if (hard) score -= 100;
  if (parentsClashes.length) score -= 8;
  if (era.fixedHoliday) score += 6;
  else if (era.weekend) score += 3;
  if (era.consecutiveRestDaysIfCandidateDayOff >= 3) score += Math.min(5, era.consecutiveRestDaysIfCandidateDayOff);
  if (good.length) score += Math.min(good.length, 4);
  if (femaleDali === true) score += 2;
  if (traditionalSoft.length) score -= 2;
  if (hourClashes.length) score -= 4;
  if (relationsWith.length) score -= Math.min(3, relationsWith.length);
  if (calendarCheck.status === 'boundary-review') score -= 8;

  const entry = {
    date,
    weekday: era.dayOfWeek,
    lunar: {
      year: six.lunarYear,
      month: six.lunarMonth,
      day: six.lunarDay,
      leap: six.lunarLeap,
      monthCn: six.lunarMonthCn,
      dayCn: six.lunarDayCn,
      display: `${six.lunarLeap ? '閏' : ''}${six.lunarMonthCn}月${six.lunarDayCn}`,
      jieQi: six.jieQi || null,
    },
    pillars: { year: six.year, month: six.month, day: six.day },
    almanacDetail: {
      yi: six.dayYi,
      ji: six.dayJi,
      clashZodiac: six.clashZodiac,
      clashDesc: six.clashDesc,
      sha: six.sha,
      naYin: six.naYin,
      xiu: six.xiu,
      independentYi: cn ? normList(cn.yi) : null,
      independentJi: cn ? normList(cn.ji) : null,
      independentGrade: cn ? toTrad(cn.grade) : null,
    },
    scope,
    support,
    score,
    evidence: flags,
    traditional: {
      xieji: {
        goodGods: good,
        badGods: bad,
        establish: six.establish,
        daySpirit: six.daySpirit,
        daySpiritLuck: six.spiritLuck,
        note: '《欽定協紀辨方書》卷11提及用事吉神凶神；此處僅為表面匹配，須依會合例外複核',
        source: DOC.xieji,
      },
      taiwanDaliMonth: {
        applicable: natal.femaleYear !== null,
        monthMatches: femaleDali,
        sourceClass: 'research-convention-awaiting-page-proof',
      },
      customFlags: traditionalSoft,
      natal: {
        directYearClashes: dayYearClashes,
        directDayClashes: dayDayClashes,
        parentsYearClashes: parentsClashes,
        possibleHourClashes: hourClashes,
        possibleRelations: relationsWith,
      },
    },
    holiday: era,
    advanceRegistryDates: event === 'registration' ? nearestAdvanceWorkingDates(date) : [],
    calendarCheck,
    warnings,
    limitations: [
      '黃曆一致不代表科學證明',
      '洪潮和／蔡炳圳年度通書未經授權逐頁輸入',
      '台灣專業婚課需另核六禮、父母禁忌與吉時',
    ],
  };

  if (options.includeHours) {
    entry.hours = getDayHours(date, {
      event,
      natalBranches: [...natal.year, ...natal.day],
    });
  }

  return entry;
}

function rangeReport({ from, to, event = 'wedding', natal = {}, max = 30, includeHours = false } = {}) {
  if (!SUPPORTED_EVENTS.includes(event)) {
    throw new Error(`Unsupported event "${event}". Supported: ${SUPPORTED_EVENTS.join(', ')}`);
  }
  const dates = dateList(from, to);
  const last = dates[dates.length - 1];
  const caps = getRuntimeCapabilities();

  let dateCN = new Map();
  let dateSX = new Map();
  let cnlunarUsed = false;
  let sxtwlUsed = false;

  if (caps.cnlunar.available) {
    const missingCn = dates.filter((d) => CNLUNAR_DAY_CACHE.get(d) === undefined);
    if (missingCn.length > 0) {
      const cn = runPythonScript('cnlunar_read.py', ['range', missingCn[0], missingCn[missingCn.length - 1]]).days;
      for (const item of cn) CNLUNAR_DAY_CACHE.set(item.date, item);
    }
    for (const d of dates) {
      const hit = CNLUNAR_DAY_CACHE.get(d);
      if (!hit) throw new Error('cnlunar cache miss for ' + d);
      dateCN.set(d, hit);
    }
    cnlunarUsed = true;
  }

  if (caps.sxtwl.available) {
    const missingSx = dates.filter((d) => SXTWL_DAY_CACHE.get(d) === undefined);
    if (missingSx.length > 0) {
      const sx = runPythonScript('sxtwl_read.py', ['range', missingSx[0], missingSx[missingSx.length - 1]]).data;
      for (const item of sx) SXTWL_DAY_CACHE.set(item.date, item);
    }
    for (const d of dates) {
      const hit = SXTWL_DAY_CACHE.get(d);
      if (!hit) throw new Error('sxtwl cache miss for ' + d);
      dateSX.set(d, hit);
    }
    sxtwlUsed = true;
  }

  const entries = dates.map((d) =>
    evaluate(
      buildSolarRecord(d, cnlunarUsed ? dateCN.get(d) : null, sxtwlUsed ? dateSX.get(d) : null),
      event,
      natal,
      { includeHours: includeHours && dates.length <= 15 }
    )
  );

  const sorted = entries.slice().sort((a, b) => b.score - a.score || a.date.localeCompare(b.date));
  const counts = {};
  for (const r of entries) counts[r.scope] = (counts[r.scope] || 0) + 1;
  const limit = Math.max(1, Math.min(366, Number(max) || 30));
  const truncated = sorted.slice(0, limit);

  if (includeHours && dates.length > 15) {
    for (const item of truncated) {
      if (!item.hours) {
        item.hours = getDayHours(item.date, {
          event,
          natalBranches: [...(natal.year || []), ...(natal.day || [])],
        });
      }
    }
  }

  const verificationMode =
    cnlunarUsed && sxtwlUsed
      ? 'full-multi-engine'
      : cnlunarUsed
        ? 'dual-almanac-no-sxtwl'
        : sxtwlUsed
          ? 'single-almanac-with-sxtwl'
          : 'single-engine-fallback';

  return {
    schema: 'taiwan-fortune-project/v2.0',
    scope: 'Taiwan traditional-almanac exploratory computer model',
    verificationMode,
    parameters: {
      from,
      to: last,
      event,
      eventLabel: EVENT_META[event].label,
      natalBranches: normalizeNatal(natal),
      max: limit,
    },
    engines: {
      calendar: `6tail/lunar-javascript ${getPackageVersion('lunar-javascript')}`,
      astronomy: sxtwlUsed ? `sxtwl ${caps.sxtwl.version}` : 'unavailable (optional)',
      folk: cnlunarUsed ? `cnlunar ${caps.cnlunar.version}` : 'unavailable (optional)',
      profile: 'Taiwan-traditional-research',
    },
    sources: [DOC.xieji, DOC.nmth, DOC.ritual, DOC.dgpa, DOC.reg],
    counts,
    checkedDays: entries.length,
    ranked: truncated,
    all: entries,
    sourcePolicy:
      'Do NOT claim this reproduces the proprietary Cai Bingzhen or Hong Chaohe book-by-book date tables; copyrighted modern book page data requires permission.',
    confidence:
      verificationMode === 'full-multi-engine'
        ? 'Astronomical fields independently compared; traditional custom classifications differ and are not scientifically validated.'
        : 'Running with partial optional independent engines; install requirements.txt (cnlunar & sxtwl) for full dual-almanac and independent astronomical verification.',
  };
}

function compareSolarTerms(year) {
  const yr = Number(year);
  if (!Number.isSafeInteger(yr) || yr < 1900 || yr > 2100) throw new Error('Year must be 1900..2100');
  const cached = TERMS_CACHE.get(String(yr));
  if (cached) return cached;
  const caps = getRuntimeCapabilities();
  if (!caps.sxtwl.available) {
    return { available: false, year: yr, note: 'sxtwl not installed; cannot run independent astronomical solar-term comparison.' };
  }

  const primary = {};
  for (const y of [yr - 1, yr, yr + 1]) {
    const tbl = Solar.fromYmd(y, 7, 1).getLunar().getJieQiTable();
    for (const [name, solar] of Object.entries(tbl)) {
      const val = solar.toYmdHms().replace(' ', 'T');
      const tradName = toTrad(name);
      if (val.startsWith(`${yr}-`) && /^[\u4e00-\u9fff]+$/.test(tradName)) {
        primary[tradName] = val;
      }
    }
  }

  const refRaw = runPythonScript('sxtwl_read.py', ['terms', String(yr - 1)]).terms.concat(
    runPythonScript('sxtwl_read.py', ['terms', String(yr)]).terms
  );
  const ref = [...new Map(refRaw.map((t) => [`${t.index}:${t.local}`, t])).values()].filter((t) => t.year === yr);

  const over5min = [];
  let compared = 0;
  let maxAbsSeconds = 0;
  let maxDeltaTerm = null;

  for (const t of ref) {
    const name = toTrad(t.name);
    const expected = primary[name];
    if (!expected) {
      over5min.push({ term: name, problem: 'no matching primary term' });
      continue;
    }
    const diff = (Date.parse(expected + 'Z') - Date.parse(t.local + 'Z')) / 1000;
    compared++;
    if (Math.abs(diff) > maxAbsSeconds) {
      maxAbsSeconds = Math.abs(diff);
      maxDeltaTerm = name;
    }
    if (Math.abs(diff) > 300) {
      over5min.push({ term: name, primary: expected, independent: t.local, deltaSeconds: diff });
    }
  }

  return TERMS_CACHE.set(String(yr), {
    available: true,
    year: yr,
    expectedCount: 24,
    compared,
    maxAbsSeconds,
    maxDeltaTerm,
    over5min,
  });
}

function getCacheStats() {
  return {
    cnlunarDays: CNLUNAR_DAY_CACHE.stats(),
    sxtwlDays: SXTWL_DAY_CACHE.stats(),
    solarTerms: TERMS_CACHE.stats(),
  };
}

module.exports = {
  rangeReport,
  evaluate,
  compareSolarTerms,
  getCacheStats,
  holiday: getHoliday,
  nearestAdvanceWorkingDates,
  dateList,
  normalizeNatal,
  ritualFlags,
  SUPPORTED_EVENTS,
  EVENT_META,
  constants: { DOC, MONTH_TRADITIONAL, FIXED_HOLIDAYS, GANZHI_OPPOSITE, ZODIAC_TO_BRANCH, BRANCH_TO_ZODIAC },
};
