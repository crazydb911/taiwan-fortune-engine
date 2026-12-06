'use strict';
/**
 * 12 Traditional Chinese Shichen (雙時辰) auspiciousness & Yi/Ji analyzer
 * using 6tail/lunar-javascript with Traditional Chinese normalization.
 */
const { Solar } = require('lunar-javascript');
const { toTrad, normList } = require('./trad.cjs');
const { parseDate } = require('./holidays.cjs');

const SHICHEN_SLOTS = [
  { index: 0, branch: '子', label: '早子時', range: '00:00–00:59', sampleHour: 0 },
  { index: 1, branch: '丑', label: '丑時', range: '01:00–02:59', sampleHour: 2 },
  { index: 2, branch: '寅', label: '寅時', range: '03:00–04:59', sampleHour: 4 },
  { index: 3, branch: '卯', label: '卯時', range: '05:00–06:59', sampleHour: 6 },
  { index: 4, branch: '辰', label: '辰時', range: '07:00–08:59', sampleHour: 8 },
  { index: 5, branch: '巳', label: '巳時', range: '09:00–10:59', sampleHour: 10 },
  { index: 6, branch: '午', label: '午時', range: '11:00–12:59', sampleHour: 12 },
  { index: 7, branch: '未', label: '未時', range: '13:00–14:59', sampleHour: 14 },
  { index: 8, branch: '申', label: '申時', range: '15:00–16:59', sampleHour: 16 },
  { index: 9, branch: '酉', label: '酉時', range: '17:00–18:59', sampleHour: 18 },
  { index: 10, branch: '戌', label: '戌時', range: '19:00–20:59', sampleHour: 20 },
  { index: 11, branch: '亥', label: '亥時', range: '21:00–22:59', sampleHour: 22 },
  { index: 12, branch: '子', label: '晚子時', range: '23:00–23:59', sampleHour: 23 },
];

const GANZHI_OPPOSITE = {
  子: '午', 丑: '未', 寅: '申', 卯: '酉', 辰: '戌', 巳: '亥',
  午: '子', 未: '丑', 申: '寅', 酉: '卯', 戌: '辰', 亥: '巳',
};

function getDayHours(date, { event = null, natalBranches = [] } = {}) {
  parseDate(date);
  const [y, m, d] = date.split('-').map(Number);
  const eventTerm =
    event === 'wedding' || event === 'registration'
      ? '嫁娶'
      : event === 'engagement'
        ? '納采'
        : event === 'bed'
          ? '安床'
          : event === 'moving'
            ? '入宅'
            : event === 'opening'
              ? '開市'
              : null;

  const natalSet = new Set((natalBranches || []).filter((b) => Object.hasOwn(GANZHI_OPPOSITE, b)));

  const hours = SHICHEN_SLOTS.map((slot) => {
    const lunar = Solar.fromYmdHms(y, m, d, slot.sampleHour, 0, 0).getLunar();
    const ganZhi = lunar.getTimeInGanZhi();
    const tianShen = toTrad(lunar.getTimeTianShen());
    const tianShenType = toTrad(lunar.getTimeTianShenType());
    const luck = toTrad(lunar.getTimeTianShenLuck());
    const clashZodiac = toTrad(lunar.getTimeChongShengXiao());
    const clashDesc = toTrad(lunar.getTimeChongDesc());
    const sha = toTrad(lunar.getTimeSha());
    const yi = normList(lunar.getTimeYi());
    const ji = normList(lunar.getTimeJi());
    const clashesWithNatal = [...natalSet].filter((b) => GANZHI_OPPOSITE[b] === slot.branch);
    const eventMatch = eventTerm
      ? yi.includes(eventTerm) && !ji.includes(eventTerm)
        ? 'yi'
        : ji.includes(eventTerm)
          ? 'ji'
          : 'neutral'
      : null;

    return {
      index: slot.index,
      branch: slot.branch,
      label: slot.label,
      range: slot.range,
      ganZhi,
      tianShen,
      tianShenType,
      luck,
      isAuspicious: luck === '吉',
      clashZodiac,
      clashDesc,
      sha,
      yi,
      ji,
      eventMatch,
      clashesWithNatal,
    };
  });

  const auspiciousHours = hours
    .filter((h) => h.isAuspicious && h.clashesWithNatal.length === 0 && h.eventMatch !== 'ji')
    .map((h) => `${h.label}(${h.range}·${h.ganZhi})`);

  return {
    date,
    engine: '6tail/lunar-javascript',
    event: event || null,
    auspiciousSummary: auspiciousHours,
    hours,
    note: '十二時辰以太陽民用時間區間呈現；若用於台灣傳統婚嫁進房／安床吉時，實務常會配合出生地真太陽時微調並避開沖煞生肖。',
  };
}

module.exports = { getDayHours, SHICHEN_SLOTS };
