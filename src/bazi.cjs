'use strict';
/**
 * BaZi Four Pillars & True Solar Time Engine (v2.0.0)
 * - Uses @mingora/bazi for True Solar Time correction, Four Pillars, Ten Gods, Five Elements & DaYun
 * - Fixes v0.1 bug where gender was omitted when calling Mingora DaYun from birth reports
 * - Augments with 6tail/lunar-javascript (NaYin, TaiYuan, MingGong, ShenGong, annual GanZhi)
 * - Optionally cross-verifies Four Pillars against independent sxtwl astronomical engine
 * - Preserves ±uncertaintyMinutes dual-boundary scenario comparison for approximate birth clocks
 */
const { Solar, LunarUtil } = require('lunar-javascript');
const { getRuntimeCapabilities, runPythonScript, getPackageVersion } = require('./config.cjs');
const { toTrad } = require('./trad.cjs');
const { parseDate } = require('./holidays.cjs');

const TAIWAN_CITIES = {
  taipei: { name: '臺北市', longitude: 121.5654, timeZone: 'Asia/Taipei' },
  newtaipei: { name: '新北市', longitude: 121.4628, timeZone: 'Asia/Taipei' },
  keelung: { name: '基隆市', longitude: 121.7419, timeZone: 'Asia/Taipei' },
  taoyuan: { name: '桃園市', longitude: 121.301, timeZone: 'Asia/Taipei' },
  hsinchu: { name: '新竹市', longitude: 120.9675, timeZone: 'Asia/Taipei' },
  hsinchucounty: { name: '新竹縣', longitude: 121.0129, timeZone: 'Asia/Taipei' },
  miaoli: { name: '苗栗縣', longitude: 120.8214, timeZone: 'Asia/Taipei' },
  taichung: { name: '臺中市', longitude: 120.6736, timeZone: 'Asia/Taipei' },
  changhua: { name: '彰化縣', longitude: 120.5161, timeZone: 'Asia/Taipei' },
  nantou: { name: '南投縣', longitude: 120.6869, timeZone: 'Asia/Taipei' },
  yunlin: { name: '雲林縣', longitude: 120.5313, timeZone: 'Asia/Taipei' },
  chiayi: { name: '嘉義市', longitude: 120.4491, timeZone: 'Asia/Taipei' },
  chiayicounty: { name: '嘉義縣', longitude: 120.2929, timeZone: 'Asia/Taipei' },
  tainan: { name: '臺南市', longitude: 120.227, timeZone: 'Asia/Taipei' },
  kaohsiung: { name: '高雄市', longitude: 120.3014, timeZone: 'Asia/Taipei' },
  pingtung: { name: '屏東縣', longitude: 120.4879, timeZone: 'Asia/Taipei' },
  yilan: { name: '宜蘭縣', longitude: 121.753, timeZone: 'Asia/Taipei' },
  hualien: { name: '花蓮縣', longitude: 121.6015, timeZone: 'Asia/Taipei' },
  taitung: { name: '臺東縣', longitude: 121.1438, timeZone: 'Asia/Taipei' },
  penghu: { name: '澎湖縣', longitude: 119.5793, timeZone: 'Asia/Taipei' },
  kinmen: { name: '金門縣', longitude: 118.3225, timeZone: 'Asia/Taipei' },
  lienchiang: { name: '連江縣（馬祖）', longitude: 119.9516, timeZone: 'Asia/Taipei' },
};

let _mingoraPromise = null;
function loadMingora() {
  if (!_mingoraPromise) {
    _mingoraPromise = import('@mingora/bazi');
  }
  return _mingoraPromise;
}

function parseTime(timeStr) {
  const tm = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(timeStr || ''));
  if (!tm) throw new Error('Invalid time format (expected HH:mm or HH:mm:ss): ' + timeStr);
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);
  const second = tm[3] ? Number(tm[3]) : 0;
  if (hour > 23 || minute > 59 || second > 59) throw new Error('Time out of range: ' + timeStr);
  return { hour, minute, second };
}

function ganZhiToNaYin(ganZhi) {
  if (!ganZhi) return '';
  const raw = LunarUtil?.NAYIN?.[ganZhi] || '';
  return raw ? toTrad(raw) : '';
}

function sixTailSupplemental(date, timeObj) {
  const [year, month, day] = date.split('-').map(Number);
  const lunar = Solar.fromYmdHms(year, month, day, timeObj.hour, timeObj.minute, timeObj.second).getLunar();
  const ec = lunar.getEightChar();
  const monthCnClean = toTrad(lunar.getMonthInChinese()).replace(/^閏/, '');
  return {
    lunarDate: `${lunar.getMonth() < 0 ? '閏' : ''}${monthCnClean}月${toTrad(lunar.getDayInChinese())}`,
    zodiac: toTrad(lunar.getYearShengXiaoExact()),
    pillars: {
      year: lunar.getYearInGanZhiExact(),
      month: lunar.getMonthInGanZhiExact(),
      day: lunar.getDayInGanZhiExact(),
      hour: lunar.getTimeInGanZhi(),
    },
    naYin: {
      year: toTrad(ec.getYearNaYin()),
      month: toTrad(ec.getMonthNaYin()),
      day: toTrad(ec.getDayNaYin()),
      hour: toTrad(ec.getTimeNaYin()),
    },
    taiYuan: toTrad(`${ec.getTaiYuan()}（${ec.getTaiYuanNaYin()}）`),
    mingGong: toTrad(`${ec.getMingGong()}（${ec.getMingGongNaYin()}）`),
    shenGong: toTrad(`${ec.getShenGong()}（${ec.getShenGongNaYin()}）`),
  };
}

async function calculateBazi({
  date,
  time = '12:00',
  timeZone = 'Asia/Taipei',
  longitude = 121.5654,
  solarTime = 'true',
  dayBoundary = 'midnight',
  gender = null,
  certainty = 'exact',
  uncertaintyMinutes = 0,
  targetYear = new Date().getFullYear(),
} = {}) {
  parseDate(date);
  const timeObj = parseTime(time);
  const lon = Number(longitude);
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) throw new Error('Longitude must be -180..180');
  if (!['true', 'civil'].includes(solarTime)) throw new Error('solarTime must be true or civil');
  if (!['midnight', 'zi-hour'].includes(dayBoundary)) throw new Error('dayBoundary must be midnight or zi-hour');
  if (gender !== null && gender !== '' && !['male', 'female'].includes(gender)) {
    throw new Error('gender must be male, female, or null');
  }
  const normalizedCertainty = ['exact', 'approximate', 'unknown'].includes(certainty) ? certainty : 'unknown';

  const { calculateBaziChart, calculateDaYun } = await loadMingora();
  const [year, month, day] = date.split('-').map(Number);

  const input = {
    date: { year, month, day },
    time: timeObj,
    location: { timeZone, longitude: lon },
    options: { solarTime, dayBoundary },
  };

  const chart = calculateBaziChart(input);
  const sixSup = sixTailSupplemental(date, timeObj);

  const pillars = Object.fromEntries(
    ['year', 'month', 'day', 'hour'].map((k) => {
      const p = chart.pillars[k];
      return [
        k,
        p
          ? {
              ganZhi: p.ganZhi,
              stem: p.ganZhi ? p.ganZhi[0] : '',
              branch: p.ganZhi ? p.ganZhi[1] : '',
              tenGod: toTrad(p.tenGod || (k === 'day' ? '日主' : '')),
              hiddenStems: (p.branch?.hiddenStems || []).map((v) => v.character),
              naYin: ganZhiToNaYin(p.ganZhi) || sixSup.naYin[k],
            }
          : null,
      ];
    })
  );

  let daYun = null;
  if (gender === 'male' || gender === 'female') {
    const yun = calculateDaYun({ birth: { date: input.date, time: input.time }, gender });
    daYun = {
      gender,
      direction: toTrad(yun.direction),
      startOffset: yun.startOffset,
      cycles: (yun.cycles || []).map((v) => ({
        ganZhi: v.ganZhi,
        startYear: v.startYear,
        endYear: v.endYear,
        startAge: v.startAge,
        endAge: v.endAge,
        isCurrent: targetYear >= v.startYear && targetYear <= v.endYear,
      })),
    };
  }

  // Annual pillar for targetYear (evaluated at mid-year after LiChun)
  const targetYr = Number(targetYear) || new Date().getFullYear();
  const annualLunar = Solar.fromYmd(targetYr, 6, 15).getLunar();
  const annual = {
    year: targetYr,
    ganZhi: annualLunar.getYearInGanZhiExact(),
    zodiac: toTrad(annualLunar.getYearShengXiaoExact()),
    naYin: toTrad(annualLunar.getYearNaYin()),
  };

  // Optional independent sxtwl cross-check
  const caps = getRuntimeCapabilities();
  let crosscheck = { available: false, status: 'single-source', note: 'sxtwl 未安裝，無獨立天文四柱驗證' };
  if (caps.sxtwl.available) {
    const sx = runPythonScript('sxtwl_read.py', ['birth', date, String(timeObj.hour)]);
    const primaryCivil = sixSup.pillars;
    const independent = { year: sx.year, month: sx.month, day: sx.day, hour: sx.hourGz };
    const disagreements = ['year', 'month', 'day', 'hour'].filter((k) => primaryCivil[k] !== independent[k]);
    crosscheck = {
      available: true,
      engine: `sxtwl ${caps.sxtwl.version}`,
      status: disagreements.length ? 'review' : 'match',
      primaryCivil,
      independent,
      disagreements,
    };
  }

  // Approximate birth clock boundary comparison
  const margin =
    normalizedCertainty === 'exact'
      ? 0
      : Math.min(180, Math.max(0, Number.isSafeInteger(Number(uncertaintyMinutes)) ? Number(uncertaintyMinutes) : 60));

  const scenarios = [];
  if (margin > 0) {
    const baseMs = Date.parse(`${date}T${String(timeObj.hour).padStart(2, '0')}:${String(timeObj.minute).padStart(2, '0')}:00Z`);
    for (const offset of [-margin, margin]) {
      const shiftedIso = new Date(baseMs + offset * 60000).toISOString();
      const altDate = shiftedIso.slice(0, 10);
      const altTime = shiftedIso.slice(11, 16);
      const [ay, am, ad] = altDate.split('-').map(Number);
      const [ah, amin] = altTime.split(':').map(Number);
      const altChart = calculateBaziChart({
        date: { year: ay, month: am, day: ad },
        time: { hour: ah, minute: amin, second: 0 },
        location: { timeZone, longitude: lon },
        options: { solarTime, dayBoundary },
      });
      scenarios.push({
        offsetMinutes: offset,
        date: altDate,
        time: altTime,
        pillars: Object.fromEntries(
          ['year', 'month', 'day', 'hour'].map((k) => [k, altChart.pillars[k]?.ganZhi || null])
        ),
        hourChanged: altChart.pillars.hour?.ganZhi !== chart.pillars.hour?.ganZhi,
        dayChanged: altChart.pillars.day?.ganZhi !== chart.pillars.day?.ganZhi,
        correction: altChart.calculationTime,
      });
    }
  }

  return {
    engine: `@mingora/bazi ${getPackageVersion('@mingora/bazi')} + 6tail/lunar-javascript ${getPackageVersion('lunar-javascript')}`,
    input: {
      date,
      time: `${String(timeObj.hour).padStart(2, '0')}:${String(timeObj.minute).padStart(2, '0')}`,
      timeZone,
      longitude: lon,
      solarTime,
      dayBoundary,
      gender: gender || null,
      certainty: normalizedCertainty,
      uncertaintyMinutes: margin,
    },
    lunarDate: sixSup.lunarDate,
    zodiac: sixSup.zodiac,
    pillars,
    auxiliary: {
      taiYuan: sixSup.taiYuan,
      mingGong: sixSup.mingGong,
      shenGong: sixSup.shenGong,
    },
    correction: chart.calculationTime,
    dayMaster: chart.dayMasterProfile?.character || pillars.day?.stem || null,
    elements: chart.elementProfile?.percentages || {},
    daYun,
    annual,
    crosscheck,
    scenarios,
    confidencePolicy:
      normalizedCertainty === 'exact'
        ? '出生時間標註為精確時刻；真太陽時採用均時差近似算法（非 Swiss Ephemeris 獨立星曆）'
        : '出生時間為估計或不確定值：已列出 ±不確定分鐘數相鄰時辰對照，請勿視為單一高信心命盤',
    warnings: chart.warnings || [],
  };
}

module.exports = { calculateBazi, TAIWAN_CITIES };
