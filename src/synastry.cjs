'use strict';
/**
 * Multi-Dimensional Two-Person Synastry Engine (v5.0.0)
 * - Evaluates 4 independent dimensions (0-100 each) with relation-specific weights:
 *   1) Day Master stems (五合 / 相生 / 比和 / 相剋)
 *   2) Earthly Branches (六合 / 半三合 / 六沖 / 相刑 / 六害 — never mislabeling 2 branches as full 三合局)
 *   3) Five-Element energy complementarity
 *   4) ZiWei palace synergy (夫妻宮 for love, 官祿＋僕役 for business partner, 福德＋遷移 for friend)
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
const BRANCH_SIX_HARM = new Set(['子未', '未子', '丑午', '午丑', '寅巳', '巳寅', '卯辰', '辰卯', '申亥', '亥申', '酉戌', '戌酉']);
const BRANCH_PENALTY = new Set(['子卯', '卯子', '寅巳', '巳寅', '巳申', '申巳', '寅申', '申寅', '丑戌', '戌丑', '戌未', '未戌', '丑未', '未丑']);
const SELF_PENALTY = new Set(['辰', '午', '酉', '亥']);
const HALF_TRINE_GROUPS = [
  ['申', '子', '辰'],
  ['寅', '午', '戌'],
  ['亥', '卯', '未'],
  ['巳', '酉', '丑'],
];

const GENERATES = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' };
const CONTROLS = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' };

const STAR_ARCHETYPE = {
  紫微: 'lead', 天府: 'lead', 武曲: 'lead', 天相: 'lead',
  七殺: 'drive', 破軍: 'drive', 貪狼: 'drive', 廉貞: 'drive',
  天機: 'steady', 太陰: 'steady', 天同: 'steady', 天梁: 'steady',
  太陽: 'express', 巨門: 'express',
};

function isHalfTrine(a, b) {
  if (a === b) return false;
  return HALF_TRINE_GROUPS.some((g) => g.includes(a) && g.includes(b));
}

function analyzeBranchPair(a, b, label) {
  if (!a || !b) return { label, type: '平和', relations: ['平和'], score: 65, tone: 'neutral', note: `${label}互動平穩。` };
  const pair = a + b;
  const rels = [];
  let score = 70;

  if (BRANCH_SIX_HARMONY.has(pair)) { rels.push('六合'); score += 22; }
  if (isHalfTrine(a, b)) { rels.push('半三合'); score += 14; }
  if (BRANCH_SIX_CLASH.has(pair)) { rels.push('六沖'); score -= 26; }
  if (BRANCH_SIX_HARM.has(pair)) { rels.push('六害'); score -= 18; }
  if (BRANCH_PENALTY.has(pair) || (a === b && SELF_PENALTY.has(a))) { rels.push('相刑'); score -= 16; }
  if (a === b && !SELF_PENALTY.has(a)) { rels.push('同支'); score += 4; }

  score = Math.max(36, Math.min(94, score));
  if (!rels.length) {
    return { label, type: '平和', relations: ['平和'], score: 70, tone: 'neutral', note: `${label}「${a}與${b}」無顯著刑沖合害，相處溫度高度取決於後天溝通與共識。` };
  }

  const hasPos = rels.includes('六合') || rels.includes('半三合');
  const hasNeg = rels.includes('六沖') || rels.includes('六害') || rels.includes('相刑');
  const type = rels.length > 1 ? rels.join('帶') : rels[0];
  const tone = hasPos && hasNeg ? 'neutral' : hasNeg ? 'tension' : hasPos ? 'positive' : 'neutral';

  let note = '';
  if (hasPos && hasNeg) {
    note = `${label}「${a}與${b}」屬複合關係（${rels.join('＋')}），既有默契牽引也暗藏磨合壓力，屬於越親近越需要把界線講明白的組合。`;
  } else if (rels.includes('六合')) {
    note = `${label}「${a}與${b}」成六合，日常默契與生活磨合成本偏低。`;
  } else if (rels.includes('半三合')) {
    note = `${label}「${a}與${b}」成半三合（拱合之象），長期方向與價值觀較易對齊。`;
  } else if (rels.includes('六沖')) {
    note = `${label}「${a}與${b}」直接相沖${rels.includes('相刑') ? '且帶相刑' : ''}，張力與火花強，意見分歧時最忌情緒硬碰硬。`;
  } else if (rels.includes('六害')) {
    note = `${label}「${a}與${b}」見六害${rels.includes('相刑') ? '並帶相刑' : ''}，表面沒大吵但容易因小事累積委屈，需要即時把話說開。`;
  } else if (rels.includes('相刑')) {
    note = `${label}「${a}與${b}」見地支相刑，壓力來臨時容易互相較勁或陷入內耗，需提前講明界線。`;
  } else {
    note = `${label}同為「${a}」，生活步調與習慣相似，優點同步但也容易放大相同盲點。`;
  }
  return { label, type, relations: rels, score, tone, note };
}

function analyzeDayMasters(dmA, dmB, relationType) {
  const elA = STEM_ELEMENT[dmA];
  const elB = STEM_ELEMENT[dmB];
  if (STEM_COMBINATIONS.has(dmA + dmB)) {
    return {
      relation: '天干五合',
      score: relationType === 'love' ? 94 : 88,
      headline: `${dmA}${elA} × ${dmB}${elB}｜強磁場「天干五合」`,
      note: '兩人日主成五合，初識就容易有強烈熟悉感與互補牽引；長期要注意別把情緒完全綁在對方身上。',
    };
  }
  if (GENERATES[elA] === elB) {
    return {
      relation: '相生（你生對方）',
      score: relationType === 'partner' ? 84 : 82,
      headline: `${dmA}${elA}生${dmB}${elB}｜滋養推動型組合`,
      note: `你（${dmA}${elA}）自然傾向照顧與推動對方（${dmB}${elB}）；記得建立雙向回饋，避免長期單邊付出心累。`,
    };
  }
  if (GENERATES[elB] === elA) {
    return {
      relation: '相生（對方生你）',
      score: relationType === 'partner' ? 84 : 83,
      headline: `${dmB}${elB}生${dmA}${elA}｜被支持承接型組合`,
      note: `對方（${dmB}${elB}）容易成為你的穩定助力；適時表達感謝與肯定，會讓這份支持更長久。`,
    };
  }
  if (elA === elB) {
    return {
      relation: '比和（同五行）',
      score: relationType === 'friend' ? 86 : 75,
      headline: `${dmA}${elA} × ${dmB}${elB}｜像戰友也像鏡子`,
      note: '思維頻率接近、溝通直覺快；遇到核心決策僵持時，誰先放下固執誰就守住關係。',
    };
  }
  if (CONTROLS[elA] === elB || CONTROLS[elB] === elA) {
    return {
      relation: '相剋磨合',
      score: relationType === 'partner' ? 72 : 58,
      headline: `${dmA}${elA} × ${dmB}${elB}｜務實互制、需明確界線`,
      note: relationType === 'partner'
        ? '一攻一守、彼此能互相制衡盲點，非常吃「權責切割清楚」，切忌互相干涉對方專業。'
        : '一方習慣主導把關、一方渴望自由空間，初期容易互吸，長期相處成敗關鍵在於尊重界線。',
    };
  }
  return {
    relation: '平衡互動',
    score: 72,
    headline: `${dmA}${elA} × ${dmB}${elB}｜穩定可塑組合`,
    note: '天干無劇烈生剋拉扯，相處舒適度取決於共同目標與日常投入。',
  };
}

function elementComplementarity(elA = {}, elB = {}) {
  const keys = ['wood', 'fire', 'earth', 'metal', 'water'];
  const labels = { wood: '木', fire: '火', earth: '土', metal: '金', water: '水' };
  let bestComplement = null;
  let bestGap = -1;
  let overlapSum = 0;

  for (const k of keys) {
    const a = Number(elA[k] || 0);
    const b = Number(elB[k] || 0);
    overlapSum += Math.min(a, b);
    const gap = Math.abs(a - b);
    if ((a < 15 && b > 26) || (b < 15 && a > 26)) {
      if (gap > bestGap) {
        bestGap = gap;
        bestComplement = labels[k];
      }
    }
  }

  const score = bestComplement ? Math.min(92, 78 + Math.round(bestGap / 4)) : Math.min(82, Math.max(58, Math.round(overlapSum * 0.9)));
  const note = bestComplement
    ? `五行互補焦點落在「${bestComplement}」能量——一方偏弱、另一方正好充沛，能實質補齊彼此盲區。`
    : '雙方五行比例相近，節奏與偏好一致性高，但共同偏弱的面向需靠外界或制度補強。';

  return { score, bestComplement, note };
}

function analyzeZiweiSynergy(a, b, relationType) {
  const focusName = relationType === 'partner' ? '官祿宮' : relationType === 'friend' ? '福德宮' : '夫妻宮';
  const starsA = relationType === 'partner' ? a.careerStars : relationType === 'friend' ? a.fortuneStars : a.spouseStars;
  const starsB = relationType === 'partner' ? b.careerStars : relationType === 'friend' ? b.fortuneStars : b.spouseStars;

  const arch = (stars) => {
    const set = new Set(stars.map((s) => STAR_ARCHETYPE[s]).filter(Boolean));
    return [...set];
  };
  const aA = arch(starsA);
  const aB = arch(starsB);

  const hasBoth = (t1, t2) => (aA.includes(t1) && aB.includes(t2)) || (aA.includes(t2) && aB.includes(t1));
  let score = 72;
  let tag = '平衡協作';
  let note = `雙方紫微${focusName}主星組合平穩，相處講求日常共識與互信。`;

  if (hasBoth('drive', 'steady') || hasBoth('lead', 'steady')) {
    score = 88;
    tag = '動靜互補';
    note = `紫微${focusName}呈「一攻一守」互補配置（${starsA.join('、') || '借星'} × ${starsB.join('、') || '借星'}），一個擅長推進、一個擅長穩盤，長期互補性高。`;
  } else if (aA.includes('drive') && aB.includes('drive')) {
    score = relationType === 'partner' ? 76 : 62;
    tag = '雙強交鋒';
    note = `雙方${focusName}皆帶開創殺破狼星系，爆發力與吸引力極強，但都很吃主導權，切忌誰都不肯退讓。`;
  } else if (aA.includes('steady') && aB.includes('steady')) {
    score = relationType === 'love' ? 84 : 78;
    tag = '細水長流';
    note = `雙方${focusName}皆偏穩健溫和星系，摩擦成本低、重安全感，但記得主動製造新鮮感與推進決策。`;
  } else if (hasBoth('lead', 'drive')) {
    score = relationType === 'partner' ? 86 : 74;
    tag = '領航開創';
    note = `雙方${focusName}結合統籌與衝鋒特質，只要對齊分工，能共同完成高難度目標。`;
  }

  // Account for natal HuaJi falling directly into the focused palace
  const jiTarget = relationType === 'partner' ? '官祿' : relationType === 'friend' ? '福德' : '夫妻';
  const jiCount = (a.jiPalace === jiTarget ? 1 : 0) + (b.jiPalace === jiTarget ? 1 : 0);
  if (jiCount > 0) {
    score = Math.max(48, score - jiCount * 7);
    note += `（另留意生年化忌落入${focusName}，代表對此段關係特別在意執著，越想抓緊越要留呼吸空間。）`;
  }

  return { focusName, score, tag, note };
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
    const pickStars = (name) => (ziwei.chart.palaces.find((x) => x.name === name)?.majorStars || []).map((s) => s.name);
    const jiMut = (ziwei.chart.natalMutagens || []).find((m) => m.mutagen === '忌');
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
      mingStars: pickStars('命宮'),
      spouseStars: pickStars('夫妻'),
      careerStars: pickStars('官祿'),
      fortuneStars: pickStars('福德'),
      jiPalace: jiMut ? jiMut.palace : null,
    };
  };

  const a = await buildOne(personA);
  const b = await buildOne(personB);

  const dm = analyzeDayMasters(a.dayMaster, b.dayMaster, relationType);
  const dayBranchCheck = analyzeBranchPair(a.dayBranch, b.dayBranch, '配偶宮（日支）');
  const yearBranchCheck = analyzeBranchPair(a.yearBranch, b.yearBranch, '生肖年支');
  const comp = elementComplementarity(a.elements, b.elements);
  const zw = analyzeZiweiSynergy(a, b, relationType);

  const branchScore = Math.round(dayBranchCheck.score * 0.72 + yearBranchCheck.score * 0.28);

  // Relation-specific weights (love vs partner vs friend genuinely score differently!)
  const weights =
    relationType === 'partner'
      ? { dm: 0.22, branch: 0.18, elements: 0.30, ziwei: 0.30 }
      : relationType === 'friend'
        ? { dm: 0.30, branch: 0.22, elements: 0.20, ziwei: 0.28 }
        : { dm: 0.28, branch: 0.32, elements: 0.15, ziwei: 0.25 };

  const score = Math.round(
    dm.score * weights.dm +
      branchScore * weights.branch +
      comp.score * weights.elements +
      zw.score * weights.ziwei
  );

  const tier =
    score >= 84
      ? '高頻共振組合'
      : score >= 74
        ? '互補穩健組合'
        : score >= 63
          ? '磨合進化組合'
          : '高張力課題組合';

  const frictionTip =
    dayBranchCheck.tone === 'tension'
      ? `雙方日支見「${dayBranchCheck.type}」，最忌在情緒上頭時翻舊帳或冷戰；約定「先冷靜 20 分鐘再就事論事」能避開八成內耗。`
      : dm.relation === '相剋磨合'
        ? '彼此看待事情的標準不同，切忌用「為你好」介入對方領域，先對齊分工界線再推進。'
        : zw.tag === '雙強交鋒'
          ? `雙方紫微${zw.focusName}主導慾都偏強，關鍵決定前先講好「誰負責拍板、誰負責把關」會順很多。`
          : '整體基礎摩擦度偏低，反倒要留意別因過度熟悉而少了定期深度對話與儀式感。';

  const relationLabel = relationType === 'partner' ? '事業合夥' : relationType === 'friend' ? '朋友摯友' : '感情伴侶';

  return {
    relationType,
    relationLabel,
    score,
    tier,
    headline: dm.headline,
    dimensions: {
      magnetism: dm.score,
      dailyHarmony: branchScore,
      complementarity: comp.score,
      palaceSynergy: zw.score,
    },
    personA: { ...a, label: a.label || '甲方' },
    personB: { ...b, label: b.label || '乙方' },
    analysis: {
      dayMaster: dm,
      dayBranch: dayBranchCheck,
      yearBranch: yearBranchCheck,
      elements: comp,
      ziwei: zw,
      frictionTip,
    },
    caveat: '雙人合盤依八字干支刑沖合害、五行互補與紫微對應宮位依關係權重即時推演（八字採出生地真太陽時，紫微採標準時辰對照），供關係溝通參考。',
  };
}

module.exports = { calculateSynastry };
