'use strict';
/**
 * Taiwan official holiday calendar (2026–2028) based on Taiwan's Memorial Days
 * and Holidays Implementation Act (2025 amendment) & DGPA official calendars.
 * Clearly distinguishes DGPA-confirmed dates from statutory fixed-date projections.
 */

const DOC_HOLIDAY = {
  dgpa2026: 'https://www.dgpa.gov.tw/information?pid=12983&uid=82',
  dgpa2027: 'https://www.dgpa.gov.tw/information?pid=12983&uid=82',
  ris: 'https://www.ris.gov.tw/documents/html/8/7/1/150_Q04.html',
};

const CHINESE_DAY = ['日', '一', '二', '三', '四', '五', '六'];

// Format: 'YYYY-MM-DD': [Name, certainty ('official-dgpa' | 'official-fixed' | 'statutory-projected')]
const FIXED_HOLIDAYS = {
  // === 2026 (DGPA & Statutory) ===
  '2026-01-01': ['中華民國開國紀念日', 'official-dgpa'],
  '2026-02-14': ['農曆春節連假', 'official-dgpa'],
  '2026-02-15': ['小年夜（春節連假）', 'official-dgpa'],
  '2026-02-16': ['農曆除夕', 'official-dgpa'],
  '2026-02-17': ['春節初一', 'official-dgpa'],
  '2026-02-18': ['春節初二', 'official-dgpa'],
  '2026-02-19': ['春節初三', 'official-dgpa'],
  '2026-02-20': ['春節補假', 'official-dgpa'],
  '2026-02-27': ['和平紀念日補假', 'official-dgpa'],
  '2026-02-28': ['和平紀念日', 'official-dgpa'],
  '2026-04-03': ['兒童節補假', 'official-dgpa'],
  '2026-04-04': ['兒童節', 'official-dgpa'],
  '2026-04-05': ['民族掃墓節（清明節）', 'official-dgpa'],
  '2026-04-06': ['清明節補假', 'official-dgpa'],
  '2026-05-01': ['勞動節', 'official-fixed'],
  '2026-06-19': ['端午節', 'official-dgpa'],
  '2026-09-25': ['中秋節', 'official-dgpa'],
  '2026-09-28': ['孔子誕辰紀念日（教師節）', 'official-fixed'],
  '2026-10-09': ['國慶日補假', 'official-dgpa'],
  '2026-10-10': ['國慶日', 'official-dgpa'],
  '2026-10-25': ['臺灣光復暨金門古寧頭大捷紀念日', 'official-fixed'],
  '2026-10-26': ['臺灣光復節補假', 'official-dgpa'],
  '2026-12-25': ['行憲紀念日', 'official-fixed'],

  // === 2027 (DGPA confirmed + statutory fixed holidays) ===
  '2027-01-01': ['開國紀念日', 'official-fixed'],
  '2027-02-04': ['除夕春節連假', 'official-dgpa'],
  '2027-02-05': ['除夕春節連假', 'official-dgpa'],
  '2027-02-06': ['春節初一', 'official-dgpa'],
  '2027-02-07': ['春節初二', 'official-dgpa'],
  '2027-02-08': ['春節初三', 'official-dgpa'],
  '2027-02-09': ['春節連假', 'official-dgpa'],
  '2027-02-10': ['春節連假', 'official-dgpa'],
  '2027-02-28': ['和平紀念日', 'official-fixed'],
  '2027-03-01': ['和平紀念日補假', 'official-dgpa'],
  '2027-04-04': ['兒童節', 'official-fixed'],
  '2027-04-05': ['民族掃墓節（清明節）', 'official-fixed'],
  '2027-04-06': ['兒童節補假', 'official-dgpa'],
  '2027-05-01': ['勞動節', 'official-fixed'],
  '2027-06-09': ['端午節', 'official-fixed'],
  '2027-09-15': ['中秋節', 'official-fixed'],
  '2027-09-28': ['孔子誕辰紀念日（教師節）', 'official-fixed'],
  '2027-10-10': ['國慶日', 'official-fixed'],
  '2027-10-11': ['國慶日補假', 'official-dgpa'],
  '2027-10-25': ['臺灣光復暨金門古寧頭大捷紀念日', 'official-fixed'],
  '2027-12-25': ['行憲紀念日', 'official-fixed'],

  // === 2028 (Statutory fixed dates; makeup days subject to DGPA announcement) ===
  '2028-01-01': ['開國紀念日', 'statutory-projected'],
  '2028-01-25': ['農曆除夕', 'statutory-projected'],
  '2028-01-26': ['春節初一', 'statutory-projected'],
  '2028-01-27': ['春節初二', 'statutory-projected'],
  '2028-01-28': ['春節初三', 'statutory-projected'],
  '2028-02-28': ['和平紀念日', 'statutory-projected'],
  '2028-04-04': ['兒童節暨清明節', 'statutory-projected'],
  '2028-05-01': ['勞動節', 'statutory-projected'],
  '2028-05-28': ['端午節', 'statutory-projected'],
  '2028-09-28': ['孔子誕辰紀念日（教師節）', 'statutory-projected'],
  '2028-10-03': ['中秋節', 'statutory-projected'],
  '2028-10-10': ['國慶日', 'statutory-projected'],
  '2028-10-25': ['臺灣光復暨金門古寧頭大捷紀念日', 'statutory-projected'],
  '2028-12-25': ['行憲紀念日', 'statutory-projected'],
};

function parseDate(date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw new Error('Invalid ISO date: ' + date);
  const d = new Date(date + 'T00:00:00Z');
  if (Number.isNaN(d.valueOf()) || d.toISOString().slice(0, 10) !== date) {
    throw new Error('Invalid calendar date: ' + date);
  }
  return d;
}

function getHoliday(date) {
  const day = parseDate(date).getUTCDay();
  const names = [];
  const fixed = FIXED_HOLIDAYS[date];
  if (fixed) {
    names.push({
      name: fixed[0],
      certainty: fixed[1],
      officialSource: DOC_HOLIDAY.dgpa2027,
      scope: fixed[1] === 'statutory-projected'
        ? '依法定節日推算，實際補假仍須依行政院人事行政總處公告為準'
        : '政府行政機關；民間請依實際排班',
    });
  }
  if (day === 0 || day === 6) {
    names.push({
      name: '週休二日（假設）',
      certainty: 'weekly-schedule',
      scope: '僅週休二日者',
    });
  }
  return {
    weekend: day === 0 || day === 6,
    dayOfWeek: CHINESE_DAY[day],
    fixedHoliday: Boolean(fixed),
    certainty: fixed ? fixed[1] : day === 0 || day === 6 ? 'weekly-schedule' : 'workday',
    items: names,
  };
}

function consecutiveRestDays(iso) {
  const dt = parseDate(iso).valueOf();
  let count = 1;
  for (const direction of [-1, 1]) {
    for (let n = 1; n <= 10; n++) {
      const d = new Date(dt + direction * n * 86400000).toISOString().slice(0, 10);
      const h = getHoliday(d);
      if (!h.weekend && !h.fixedHoliday) break;
      count++;
    }
  }
  return count;
}

function nearestAdvanceWorkingDates(iso, count = 3) {
  const target = parseDate(iso);
  const out = [];
  for (let i = 1; i < 20 && out.length < count; i++) {
    const d = new Date(target.getTime() - 86400000 * i).toISOString().slice(0, 10);
    const h = getHoliday(d);
    if (!h.weekend && !h.fixedHoliday) out.push(d);
  }
  return out.sort();
}

module.exports = {
  FIXED_HOLIDAYS,
  CHINESE_DAY,
  parseDate,
  getHoliday,
  consecutiveRestDays,
  nearestAdvanceWorkingDates,
};
