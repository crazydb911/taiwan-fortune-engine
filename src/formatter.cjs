'use strict';
/**
 * Human-readable Traditional Chinese CLI text formatters (--format text).
 */

const SCOPE_LABELS = {
  'candidate-dual-almanac': '★ 雙源一致候選',
  'candidate-proxy-only': '◎ 雙源正向（間接參考）',
  'candidate-single-source': '○ 單源宜（未交叉驗證）',
  'needs-review': '△ 需人工覆核',
  'disputed-source-conflict': '⚡ 雙源直接衝突',
  'rejected-both-avoid': '✕ 雙源皆忌',
  'rejected-single-avoid': '✕ 單源忌',
  'excluded-direct-clash': '⛔ 直接相沖排除',
};

function formatSearchText(result) {
  const lines = [];
  lines.push('══════════════════════════════════════════════════════════════');
  lines.push(` 台灣民俗擇日多引擎比對報表  [${result.parameters.eventLabel}]`);
  lines.push(` 區間：${result.parameters.from} ～ ${result.parameters.to}（共檢查 ${result.checkedDays} 天）`);
  lines.push(` 模式：${result.verificationMode}`);
  lines.push('══════════════════════════════════════════════════════════════');
  for (const item of result.ranked) {
    const hol = item.holiday.items.length ? ` | ${item.holiday.items.join('、')}` : '';
    const scopeText = SCOPE_LABELS[item.scope] || item.scope;
    lines.push(`\n▶ ${item.date}（週${item.weekday}） 農曆 ${item.lunar.display || `${item.lunar.month}/${item.lunar.day}`} | 分數 ${item.score} | ${scopeText}${hol}`);
    const p = item.sources.sixTail;
    const i = item.sources.cnlunar;
    const pTag = p.yi ? '宜' : p.ji ? '忌' : '無標示';
    const iTag = i.available ? (i.yi ? '宜' : i.ji ? '忌' : '無標示') : '未啟用';
    lines.push(`  黃曆對照：6tail(${p.category}=${pTag}) vs cnlunar(${i.category}=${iTag}) | 曆法狀態：${item.calendarStatus}`);
    if (item.classical.goodGods.length || item.classical.badGods.length) {
      lines.push(`  神煞參考：吉[${item.classical.goodGods.join('、') || '無'}] / 忌[${item.classical.badGods.join('、') || '無'}]`);
    }
    if (item.auspiciousHours && item.auspiciousHours.length) {
      lines.push(`  參考吉時：${item.auspiciousHours.join('、')}`);
    }
    if (item.warnings.length) {
      lines.push(`  提醒事項：${item.warnings.join('；')}`);
    }
  }
  lines.push('\n──────────────────────────────────────────────────────────────');
  lines.push('說明：僅供台灣傳統民俗文化研究與多源對照，不代表科學預測或授權重製付費年度通書。');
  return lines.join('\n') + '\n';
}

function formatBaziText(b) {
  const p = b.pillars;
  const lines = [];
  lines.push('══════════════════════════════════════════════════════════════');
  lines.push(` 八字真太陽時四柱排盤  (${b.input.date} ${b.input.time} | 經度 ${b.input.longitude}°)`);
  lines.push(` 農曆：${b.lunarDate} | 生肖：${b.zodiac} | 日主：${b.dayMaster}`);
  lines.push('══════════════════════════════════════════════════════════════');
  lines.push(`   柱位   │   年柱     │   月柱     │   日柱     │   時柱`);
  lines.push(`  ────────┼────────────┼────────────┼────────────┼────────────`);
  lines.push(`   干支   │   ${p.year.ganZhi}     │   ${p.month.ganZhi}     │   ${p.day.ganZhi}     │   ${p.hour.ganZhi}`);
  lines.push(`   十神   │  ${(p.year.tenGod || '').padEnd(6, '　')} │  ${(p.month.tenGod || '').padEnd(6, '　')} │  ${(p.day.tenGod || '').padEnd(6, '　')} │  ${(p.hour.tenGod || '').padEnd(6, '　')}`);
  lines.push(`   納音   │  ${(p.year.naYin || '').padEnd(6, '　')} │  ${(p.month.naYin || '').padEnd(6, '　')} │  ${(p.day.naYin || '').padEnd(6, '　')} │  ${(p.hour.naYin || '').padEnd(6, '　')}`);
  lines.push(`   藏干   │  ${p.year.hiddenStems.join(' ')}  |  ${p.month.hiddenStems.join(' ')}  |  ${p.day.hiddenStems.join(' ')}  |  ${p.hour.hiddenStems.join(' ')}`);
  lines.push(`\n五行佔比：${Object.entries(b.elements).map(([k, v]) => `${k} ${v}%`).join(' ｜ ')}`);
  lines.push(`胎元：${b.auxiliary.taiYuan} ｜ 命宮：${b.auxiliary.mingGong} ｜ 身宮：${b.auxiliary.shenGong}`);
  if (b.daYun) {
    lines.push(`\n大運（${b.daYun.direction}）：`);
    lines.push(
      '  ' +
        b.daYun.cycles
          .map((c) => `${c.isCurrent ? '★' : ''}${c.ganZhi}(${c.startAge}歲/${c.startYear})`)
          .join(' → ')
    );
  }
  lines.push(`\n${b.annual.year} 流年：${b.annual.ganZhi}（${b.annual.zodiac}，${b.annual.naYin}）`);
  lines.push(`可信度原則：${b.confidencePolicy}`);
  return lines.join('\n') + '\n';
}

function formatZiweiText(z) {
  const c = z.chart;
  const lines = [];
  lines.push('══════════════════════════════════════════════════════════════');
  lines.push(` 紫微斗數十二宮命盤  (${z.date} ${z.timeLabel} | ${z.gender === 'male' ? '男' : '女'})`);
  lines.push(` 農曆：${c.lunarDate} | 五行局：${c.fiveElementsClass} | 命主：${c.soul} | 身主：${c.body}`);
  if (c.natalMutagens.length) {
    lines.push(` 生年四化：${c.natalMutagens.map((m) => `${m.star}化${m.mutagen}(${m.palace})`).join('、')}`);
  }
  lines.push('══════════════════════════════════════════════════════════════');
  for (const p of c.palaces) {
    const bodyTag = p.isBodyPalace ? '【身宮】' : '';
    const majors = p.majorStars.map((s) => `${s.name}${s.brightness ? `(${s.brightness})` : ''}${s.mutagen ? `[化${s.mutagen}]` : ''}`).join('、') || '無主星';
    const minors = p.minorStars.map((s) => `${s.name}${s.mutagen ? `[化${s.mutagen}]` : ''}`).join('、');
    const dec = p.decadal ? `${p.decadal.range[0]}–${p.decadal.range[1]}歲` : '';
    lines.push(` [${p.heavenlyStem}${p.branch}] ${p.name}${bodyTag} (${dec})`);
    lines.push(`    主星：${majors}`);
    if (minors) lines.push(`    輔星：${minors}`);
  }
  if (z.horoscope && !z.horoscope.error) {
    lines.push('\n──────────────────────────────────────────────────────────────');
    lines.push(` 運限查詢 (${z.horoscope.targetDate} | 虛歲 ${z.horoscope.nominalAge})：`);
    if (z.horoscope.decadal) lines.push(`   大限：${z.horoscope.decadal.heavenlyStem}${z.horoscope.decadal.earthlyBranch} 四化[${z.horoscope.decadal.mutagen.join('、')}]`);
    if (z.horoscope.yearly) lines.push(`   流年：${z.horoscope.yearly.heavenlyStem}${z.horoscope.yearly.earthlyBranch} 四化[${z.horoscope.yearly.mutagen.join('、')}]`);
  }
  return lines.join('\n') + '\n';
}

function formatHoursText(h) {
  const lines = [];
  lines.push('══════════════════════════════════════════════════════════════');
  lines.push(` 十二時辰吉凶與宜忌  (${h.date}${h.event ? ` | 用事：${h.event}` : ''})`);
  lines.push(` 參考吉時：${h.auspiciousSummary.join('、') || '無'}`);
  lines.push('══════════════════════════════════════════════════════════════');
  for (const slot of h.hours) {
    const mark = slot.isAuspicious ? '【吉】' : '【凶】';
    const clash = slot.clashesWithNatal.length ? ` ⛔沖命主[${slot.clashesWithNatal.join(',')}]` : '';
    lines.push(` ${mark} ${slot.label} ${slot.range} (${slot.ganZhi}) | ${slot.tianShen}(${slot.tianShenType}) | 沖${slot.clashZodiac} 煞${slot.sha}${clash}`);
    lines.push(`      宜：${slot.yi.slice(0, 8).join('、') || '無'}`);
    lines.push(`      忌：${slot.ji.slice(0, 8).join('、') || '無'}`);
  }
  return lines.join('\n') + '\n';
}

module.exports = { formatSearchText, formatBaziText, formatZiweiText, formatHoursText };
