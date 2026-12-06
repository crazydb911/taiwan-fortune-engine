'use strict';
/**
 * Zi Wei Dou Shu 12-Palace & Horoscope Engine (v2.0.0)
 * Powered by SylarLong/iztro (MIT), output in zh-TW.
 * Upgrades over v0.1:
 * - Full star brightness (廟旺得利平不陷) and natal SiHua (祿權科忌)
 * - Minor stars, adjective stars, Changsheng 12, Boshi 12, Body Palace flag
 * - Decadal ranges (大限) and optional Target-Date Horoscope (大限/流年/流月/流日四化與宮位)
 * - San Fang Si Zheng (三方四正) palace index mapping for interactive UI highlighting
 */
const iztro = require('iztro');
const { getPackageVersion } = require('./config.cjs');
const { parseDate } = require('./holidays.cjs');

const LANG = 'zh-TW';

const TIME_INDEX_LABELS = [
  '早子時 (00:00–00:59)',
  '丑時 (01:00–02:59)',
  '寅時 (03:00–04:59)',
  '卯時 (05:00–06:59)',
  '辰時 (07:00–08:59)',
  '巳時 (09:00–10:59)',
  '午時 (11:00–12:59)',
  '未時 (13:00–14:59)',
  '申時 (15:00–16:59)',
  '酉時 (17:00–18:59)',
  '戌時 (19:00–20:59)',
  '亥時 (21:00–22:59)',
  '晚子時 (23:00–23:59)',
];

// Standard traditional 4x4 grid coordinate (row 0..3, col 0..3) by earthly branch
const BRANCH_GRID_POS = {
  巳: { row: 0, col: 0 }, 午: { row: 0, col: 1 }, 未: { row: 0, col: 2 }, 申: { row: 0, col: 3 },
  辰: { row: 1, col: 0 }, 酉: { row: 1, col: 3 },
  卯: { row: 2, col: 0 }, 戌: { row: 2, col: 3 },
  寅: { row: 3, col: 0 }, 丑: { row: 3, col: 1 }, 子: { row: 3, col: 2 }, 亥: { row: 3, col: 3 },
};

function mapStar(s) {
  return {
    name: s.name,
    type: s.type || null,
    brightness: s.brightness || '',
    mutagen: s.mutagen || '',
  };
}

function natalChart({ date, timeIndex, gender = 'female', targetDate = null } = {}) {
  parseDate(date);
  const time = Number(timeIndex);
  if (!Number.isSafeInteger(time) || time < 0 || time > 12) {
    throw new Error('timeIndex must be 0..12 (0=早子, 1=丑, ..., 11=亥, 12=晚子)');
  }
  if (!['male', 'female'].includes(gender)) {
    throw new Error('Gender for iztro must be male or female');
  }
  const sex = gender === 'male' ? '男' : '女';
  const z = iztro.astro.bySolar(date, time, sex, true, LANG);

  const rawPalaces = z.palaces || [];
  if (rawPalaces.length !== 12) {
    throw new Error(`Unexpected iztro palace count: ${rawPalaces.length}`);
  }

  const palaces = rawPalaces.map((p, idx) => ({
    index: idx,
    name: p.name,
    isBodyPalace: Boolean(p.isBodyPalace),
    isOriginalPalace: Boolean(p.isOriginalPalace),
    branch: p.earthlyBranch,
    heavenlyStem: p.heavenlyStem,
    gridPos: BRANCH_GRID_POS[p.earthlyBranch] || null,
    sanFangSiZheng: {
      opposite: (idx + 6) % 12,
      trineA: (idx + 4) % 12,
      trineB: (idx + 8) % 12,
    },
    majorStars: (p.majorStars || []).map(mapStar),
    minorStars: (p.minorStars || []).map(mapStar),
    adjectiveStars: (p.adjectiveStars || []).map((v) => v.name).slice(0, 10),
    changsheng12: p.changsheng12 || '',
    boshi12: p.boshi12 || '',
    jiangqian12: p.jiangqian12 || '',
    suiqian12: p.suiqian12 || '',
    decadal: p.decadal
      ? {
          range: p.decadal.range,
          heavenlyStem: p.decadal.heavenlyStem,
          earthlyBranch: p.decadal.earthlyBranch,
        }
      : null,
    ages: (p.ages || []).slice(0, 10),
  }));

  // Extract natal SiHua summary across palaces
  const natalMutagens = [];
  for (const p of palaces) {
    for (const s of [...p.majorStars, ...p.minorStars]) {
      if (s.mutagen) {
        natalMutagens.push({ mutagen: s.mutagen, star: s.name, palace: p.name, branch: p.branch });
      }
    }
  }

  // Optional horoscope calculation for a specific date (defaults to today if requested)
  let horoscope = null;
  if (targetDate) {
    parseDate(targetDate);
    try {
      const h = z.horoscope(new Date(`${targetDate}T12:00:00`));
      const mapScope = (sc) =>
        sc
          ? {
              index: sc.index,
              name: sc.name,
              heavenlyStem: sc.heavenlyStem,
              earthlyBranch: sc.earthlyBranch,
              palaceNames: sc.palaceNames || [],
              mutagen: sc.mutagen || [],
              age: sc.age || null,
            }
          : null;
      horoscope = {
        targetDate,
        solarDate: h.solarDate,
        lunarDate: h.lunarDate,
        decadal: mapScope(h.decadal),
        yearly: mapScope(h.yearly),
        monthly: mapScope(h.monthly),
        daily: mapScope(h.daily),
        nominalAge: h.age?.nominalAge ?? null,
      };
    } catch (err) {
      horoscope = { targetDate, error: String(err.message || err) };
    }
  }

  return {
    engine: `iztro ${getPackageVersion('iztro')}`,
    school: 'iztro defaults (configurable school; not certified Taiwan single school)',
    date,
    timeIndex: time,
    timeLabel: TIME_INDEX_LABELS[time],
    gender,
    language: LANG,
    chart: {
      solarDate: z.solarDate,
      lunarDate: z.lunarDate,
      chineseDate: z.chineseDate,
      time: z.time,
      timeRange: z.timeRange,
      earthlyBranchOfSoulPalace: z.earthlyBranchOfSoulPalace,
      heavenlyStemOfSoulPalace: z.heavenlyStemOfSoulPalace,
      earthlyBranchOfBodyPalace: z.earthlyBranchOfBodyPalace,
      sign: z.sign,
      zodiac: z.zodiac,
      fiveElementsClass: z.fiveElementsClass,
      soul: z.soul,
      body: z.body,
      natalMutagens,
      palaces,
    },
    horoscope,
    caveats: [
      '紫微斗數流派有不同四化（如中州、北派飛星、南派三合）、安星與閏月處理',
      '只供傳統命理與民俗文化研究，不用來替代嫁娶通書或科學決策',
    ],
  };
}

module.exports = { natalChart, TIME_INDEX_LABELS, BRANCH_GRID_POS };
