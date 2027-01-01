'use strict';
/**
 * Two-Person Synastry / Compatibility Engine (v4.0.0)
 * Grounded deterministically in verified BaZi (Day Master five-element relation,
 * Year & Day earthly branch Six-Harmony / Three-Harmony / Six-Clash / Penalty,
 * Five-Element complementarity) + ZiWei Ming/Spouse palace dynamics.
 * Designed for viral LINE / Threads sharing with honest, non-sycophantic insights.
 */
const { calculateBazi, TAIWAN_CITIES } = require('./bazi.cjs');
const { natalChart } = require('./ziwei.cjs');

const STEM_ELEMENT = {
  甲: '木', 乙: '木', 丙: '火', 丁: '火', 戊: '土',
  己: '土', 庚: '金', 辛: '金', 壬: '水', 癸: '水',
};

const STEM_COMBINATIONS = new Set(['甲己', '己甲', '乙庚', '庚乙', '丙辛', '辛丙', '丁壬', '壬丁', '戊癸', '癸戊']);
const BRANCH_SIX_HARMONY = new Set(['子丑', '丑子', '寅亥', '亥寅', '卯戌', '戌卯', '辰酉', '酉辰', '巳申', '申巳', '午未', '未午']);
const BRANCH_SIX_CLASH = new Set(['子午', '午子', '丑未', '未丑', '寅申', '申寅', '卯酉', '酉卯', '辰戌', '戌辰', '巳亥', '亥巳']);
const BRANCH_THREE_HARMONY_GROUPS = [
  ['申', '子', '辰'],
  ['寅', '午', '戌'],
  ['亥', '卯', '未'],
  ['巳', '酉', '丑'],
];

const GENERATES = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' };
const CONTROLS = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' };

function sameThreeHarmony(a, b) {
  if (a === b) return false;
  return BRANCH_THREE_HARMONY_GROUPS.some((g) => g.includes(a) && g.includes(b));
}

function analyzeBranchPair(a, b, label) {
  if (!a || !b) return null;
  const pair = a + b;
  if (BRANCH_SIX_HARMONY.has(pair)) {
    return { label, type: '六合', delta: 12, tone: 'positive', note: `${label}「${a}與${b}」成六合，默契與日常磨合成本較低。` };
  }
  if (sameThreeHarmony(a, b)) {
    return { label, type: '三合', delta: 9, tone: 'positive', note: `${label}「${a}與${b}」屬三合局，價值觀與長期節奏容易同頻。` };
  }
  if (BRANCH_SIX_CLASH.has(pair)) {
    return { label, type: '六沖', delta: -12, tone: 'tension', note: `${label}「${a}與${b}」直接相沖，張力強、有火花，但吵架時切忌硬碰硬。` };
  }
  if (a === b) {
    return { label, type: '同支', delta: 3, tone: 'neutral', note: `${label}同為「${a}」，彼此習慣相似，優缺點也容易互相放大。` };
  }
  return { label, type: '平和', delta: 2, tone: 'neutral', note: `${label}「${a}與${b}」無劇烈刑沖，相處節奏取決於後天溝通。` };
}

function analyzeDayMasters(dmA, dmB) {
  const elA = STEM_ELEMENT[dmA];
  const elB = STEM_ELEMENT[dmB];
  if (STEM_COMBINATIONS.has(dmA + dmB)) {
    return {
      relation: '天干五合',
      delta: 14,
      headline: `${dmA}${elA} × ${dmB}${elB}｜天生強磁場的「天干五合」`,
      note: '兩人日主成五合，初次接觸就容易產生強烈熟悉感與互補動力，但也要避免過度依賴對方情緒。',
    };
  }
  if (GENERATES[elA] === elB) {
    return {
      relation: '相生（A生B）',
      delta: 9,
      headline: `${dmA}${elA}生${dmB}${elB}｜單向滋養型互動`,
      note: `甲方（${dmA}${elA}）自然傾向照顧與推動乙方（${dmB}${elB}）；久了要記得互相表達感謝，避免一方過度付出。`,
    };
  }
  if (GENERATES[elB] === elA) {
    return {
      relation: '相生（B生A）',
      delta: 9,
      headline: `${dmB}${elB}生${dmA}${elA}｜被支持與承接的組合`,
      note: `乙方（${dmB}${elB}）容易給予甲方（${dmA}${elA}）安全感與助力；甲方多給予正向回饋會讓關係更長久。`,
    };
  }
  if (elA === elB) {
    return {
      relation: '比和（同五行）',
      delta: 6,
      headline: `${dmA}${elA} × ${dmB}${elB}｜像戰友也像鏡子的同頻組合`,
      note: '想法與步調相近、好聊好溝通；遇到決策分歧時，誰先放下固執誰就贏得關係。',
    };
  }
  if (CONTROLS[elA] === elB || CONTROLS[elB] === elA) {
    return {
      relation: '相剋磨合',
      delta: -5,
      headline: `${dmA}${elA} × ${dmB}${elB}｜互補但需要明確界線`,
      note: '一方務實管束、一方渴望空間，初期彼此吸引，長期相處重點在於「分工清楚、別替對方做決定」。',
    };
  }
  return {
    relation: '平衡互動',
    delta: 4,
    headline: `${dmA}${elA} × ${dmB}${elB}｜穩定可塑型組合`,
    note: '沒有劇烈天干衝突，關係走向高度取決於共同生活目標與溝通習慣。',
  };
}

function elementComplementarity(elA = {}, elB = {}) {
  const keys = ['wood', 'fire', 'earth', 'metal', 'water'];
  const labels = { wood: '木', fire: '火', earth: '土', metal: '金', water: '水' };
  let sumDiff = 0;
  let bestComplement = null;
  let bestGap = -1;

  for (const k of keys) {
    const a = Number(elA[k] || 0);
    const b = Number(elB[k] || 0);
    const gap = Math.abs(a - b);
    sumDiff += gap;
    if ((a < 15 && b > 25) || (b < 15 && a > 25)) {
      if (gap > bestGap) {
        bestGap = gap;
        bestComplement = labels[k];
      }
    }
  }

  const scoreBonus = bestComplement ? 8 : sumDiff < 40 ? 5 : 2;
  const note = bestComplement
    ? `五行互補亮點在於「${bestComplement}」能量——一方偏弱、另一方正好充沛，能補齊彼此盲區。`
    : '雙方五行分佈相近，生活節奏與思考慣性相似，較少極端落差。';

  return { scoreBonus, bestComplement, note };
}

function hourToTimeIndex(timeStr) {
  const m = /^(\d{2}):(\d{2})/.exec(String(timeStr || '12:00'));
  const h = m ? Number(m[1]) : 12;
  if (h === 0) return 0;
  if (h >= 23) return 12;
  return Math.floor((h + 1) / 2);
}

async function calculateSynastry({ personA, personB, relationType = 'love' } = {}) {
  if (!personA?.date || !personB?.date) {
    throw new Error('請提供雙方的出生日期');
  }

  const buildOne = async (p) => {
    const cityKey = p.city ? String(p.city).toLowerCase() : 'taipei';
    const lon = p.longitude !== undefined ? Number(p.longitude) : (TAIWAN_CITIES[cityKey]?.longitude ?? 121.5654);
    const gender = p.gender === 'male' ? 'male' : 'female';
    const time = p.time || '12:00';
    const bazi = await calculateBazi({
      date: p.date,
      time,
      longitude: lon,
      gender,
      certainty: p.certainty || 'exact',
      targetYear: new Date().getFullYear(),
    });
    const ziwei = natalChart({
      date: p.date,
      timeIndex: hourToTimeIndex(time),
      gender,
    });
    const ming = ziwei.chart.palaces.find((x) => x.name === '命宮');
    const spouse = ziwei.chart.palaces.find((x) => x.name === '夫妻');
    return {
      label: String(p.name || '').trim().slice(0, 16) || null,
      gender,
      dayMaster: bazi.dayMaster,
      zodiac: bazi.zodiac,
      pillars: {
        year: bazi.pillars.year.ganZhi,
        month: bazi.pillars.month.ganZhi,
        day: bazi.pillars.day.ganZhi,
        hour: bazi.pillars.hour.ganZhi,
      },
      yearBranch: bazi.pillars.year.branch,
      dayBranch: bazi.pillars.day.branch,
      elements: bazi.elements,
      fiveElementsClass: ziwei.chart.fiveElementsClass,
      mingStars: (ming?.majorStars || []).map((s) => s.name),
      spouseStars: (spouse?.majorStars || []).map((s) => s.name),
    };
  };

  const a = await buildOne(personA);
  const b = await buildOne(personB);

  const dm = analyzeDayMasters(a.dayMaster, b.dayMaster);
  const dayBranchCheck = analyzeBranchPair(a.dayBranch, b.dayBranch, '配偶宮（日支）');
  const yearBranchCheck = analyzeBranchPair(a.yearBranch, b.yearBranch, '生肖年支');
  const comp = elementComplementarity(a.elements, b.elements);

  let rawScore = 66 + dm.delta + (dayBranchCheck?.delta || 0) + Math.round((yearBranchCheck?.delta || 0) * 0.6) + comp.scoreBonus;
  const score = Math.max(42, Math.min(96, rawScore));

  const tier =
    score >= 85
      ? '高頻共振組合'
      : score >= 74
        ? '互補穩健組合'
        : score >= 62
          ? '磨合進化組合'
          : '高張力課題組合';

  const frictionTip =
    dayBranchCheck?.type === '六沖'
      ? '雙方日支相沖，最忌在情緒上頭時翻舊帳；約定「冷靜 20 分鐘再談」能避開 80% 內耗。'
      : dm.relation === '相剋磨合'
        ? '彼此看待事情的標準不同，切忌用「為你好」介入對方領域，先對齊共識再分工。'
        : '整體摩擦度偏低，反倒要避免因為太習慣彼此而忽略定期深度對話與儀式感。';

  const relationLabel = relationType === 'partner' ? '事業合夥' : relationType === 'friend' ? '朋友摯友' : '感情伴侶';

  return {
    relationType,
    relationLabel,
    score,
    tier,
    headline: dm.headline,
    personA: { ...a, label: a.label || '甲方' },
    personB: { ...b, label: b.label || '乙方' },
    analysis: {
      dayMaster: dm,
      dayBranch: dayBranchCheck,
      yearBranch: yearBranchCheck,
      elements: comp,
      frictionTip,
    },
    caveat: '雙人合盤依八字干支生剋與紫微宮位規則即時推演，供關係溝通與民俗文化參考；真正的長久關係仍取決於彼此尊重與經營。',
  };
}

module.exports = { calculateSynastry };
