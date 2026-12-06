'use strict';

const BRANCHES = [
  { b: '子', z: '鼠' }, { b: '丑', z: '牛' }, { b: '寅', z: '虎' }, { b: '卯', z: '兔' },
  { b: '辰', z: '龍' }, { b: '巳', z: '蛇' }, { b: '午', z: '馬' }, { b: '未', z: '羊' },
  { b: '申', z: '猴' }, { b: '酉', z: '雞' }, { b: '戌', z: '狗' }, { b: '亥', z: '豬' },
];

const SCOPE_META = {
  'candidate-dual-almanac': { text: '雙源共識吉日', cls: 'badge-jade', cal: 'dual-ok' },
  'candidate-proxy-only': { text: '雙源正向（間接參考）', cls: 'badge-jade', cal: 'dual-ok' },
  'candidate-single-source': { text: '單源宜（未交叉驗證）', cls: 'badge-ochre', cal: 'dual-ok' },
  'needs-review': { text: '需人工覆核', cls: 'badge-ochre', cal: '' },
  'disputed-source-conflict': { text: '雙源直接衝突', cls: 'badge-ochre', cal: 'conflict' },
  'rejected-both-avoid': { text: '雙源皆忌', cls: 'badge-terracotta', cal: 'excluded' },
  'rejected-single-avoid': { text: '單源忌', cls: 'badge-terracotta', cal: 'excluded' },
  'excluded-direct-clash': { text: '直接相沖排除', cls: 'badge-terracotta', cal: 'excluded' },
};

const EL_COLORS = {
  wood: { label: '木', color: 'var(--el-wood)' },
  fire: { label: '火', color: 'var(--el-fire)' },
  earth: { label: '土', color: 'var(--el-earth)' },
  metal: { label: '金', color: 'var(--el-metal)' },
  water: { label: '水', color: 'var(--el-water)' },
  木: { label: '木', color: 'var(--el-wood)' },
  火: { label: '火', color: 'var(--el-fire)' },
  土: { label: '土', color: 'var(--el-earth)' },
  金: { label: '金', color: 'var(--el-metal)' },
  水: { label: '水', color: 'var(--el-water)' },
};

const state = {
  event: 'wedding',
  natalYear: new Set(),
  natalDay: new Set(),
  parentsYear: new Set(),
  almanacReport: null,
  almanacFilter: 'all',
  almanacView: 'cards',
  cities: {},
  ziweiData: null,
  selectedPalaceIndex: null,
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json();
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function renderBranchSelector(containerId, targetSet) {
  const el = document.getElementById(containerId);
  el.innerHTML = BRANCHES.map(
    (item) => `<button type="button" class="branch-chip" data-branch="${item.b}">${item.b}<small>${item.z}</small></button>`
  ).join('');
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('.branch-chip');
    if (!btn) return;
    const b = btn.dataset.branch;
    if (targetSet.has(b)) {
      targetSet.delete(b);
      btn.classList.remove('active');
    } else {
      targetSet.add(b);
      btn.classList.add('active');
    }
  });
}

function initTabs() {
  document.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.nav-tab').forEach((t) => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      document.querySelectorAll('.workspace').forEach((w) => w.classList.remove('active'));
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });
}

async function initApp() {
  initTabs();
  renderBranchSelector('natalYearChips', state.natalYear);
  renderBranchSelector('natalDayChips', state.natalDay);
  renderBranchSelector('parentsYearChips', state.parentsYear);

  // Event pills
  document.getElementById('eventPills').addEventListener('click', (e) => {
    const btn = e.target.closest('.pill-btn');
    if (!btn) return;
    document.querySelectorAll('#eventPills .pill-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.event = btn.dataset.event;
  });

  // Scope filter
  document.getElementById('almScopeFilter').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-filter]');
    if (!btn) return;
    document.querySelectorAll('#almScopeFilter button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.almanacFilter = btn.dataset.filter;
    renderAlmanacResults();
  });

  document.getElementById('viewCardsBtn').addEventListener('click', () => {
    state.almanacView = 'cards';
    document.getElementById('viewCardsBtn').classList.add('active');
    document.getElementById('viewCalendarBtn').classList.remove('active');
    renderAlmanacResults();
  });

  document.getElementById('viewCalendarBtn').addEventListener('click', () => {
    state.almanacView = 'calendar';
    document.getElementById('viewCalendarBtn').classList.add('active');
    document.getElementById('viewCardsBtn').classList.remove('active');
    renderAlmanacResults();
  });

  // Load status & metadata
  try {
    const status = await api('/api/status');
    state.cities = status.cities || {};

    const modeMap = {
      'full-multi-engine': '本機離線 · 全五引擎交叉驗證',
      'dual-almanac-no-sxtwl': '本機離線 · 雙黃曆比對 (6tail+cnlunar)',
      'single-engine-fallback': '本機離線 · 單源模式 (未裝 Python 驗證引擎)',
    };
    document.getElementById('engineStatusText').textContent = modeMap[status.verificationMode] || status.verificationMode;
    if (status.verificationMode === 'single-engine-fallback') {
      document.getElementById('engineStatusDot').classList.add('warn');
    }

    // Populate cities
    const citySel = document.getElementById('baziCity');
    citySel.innerHTML = Object.entries(state.cities)
      .map(([k, v]) => `<option value="${esc(k)}">${esc(v.name)} (${v.longitude}°E)</option>`)
      .join('');
    citySel.addEventListener('change', () => {
      const c = state.cities[citySel.value];
      if (c) document.getElementById('baziLongitude').value = c.longitude;
    });

    // Populate ZiWei time indexes
    const zwSel = document.getElementById('zwTimeIndex');
    zwSel.innerHTML = (status.timeIndexLabels || [])
      .map((lbl, idx) => `<option value="${idx}" ${idx === 2 ? 'selected' : ''}>${esc(lbl)}</option>`)
      .join('');
  } catch (err) {
    document.getElementById('engineStatusText').textContent = '無法連線本機伺服器';
    document.getElementById('engineStatusDot').classList.add('warn');
  }

  // Bind forms
  document.getElementById('almanacForm').addEventListener('submit', runAlmanacSearch);
  document.getElementById('baziForm').addEventListener('submit', runBazi);
  document.getElementById('ziweiForm').addEventListener('submit', runZiwei);
  document.getElementById('hoursForm').addEventListener('submit', runStandaloneHours);
  document.getElementById('checkTermsBtn').addEventListener('click', runTermsCheck);

  // Initial background loads
  loadReferences();
  runAlmanacSearch();
  runBazi();
  runZiwei();
  runStandaloneHours();
}

/* ==================== 1. ALMANAC ==================== */

async function runAlmanacSearch(e) {
  if (e) e.preventDefault();
  const btn = document.getElementById('almSubmitBtn');
  btn.disabled = true;
  btn.textContent = '多引擎比對運算中…';
  try {
    const payload = {
      from: document.getElementById('almFrom').value,
      to: document.getElementById('almTo').value,
      event: state.event,
      max: Number(document.getElementById('almMax').value || 30),
      natal: {
        year: [...state.natalYear],
        day: [...state.natalDay],
        parentsYear: [...state.parentsYear],
        femaleYear: document.getElementById('femaleYear').value || null,
      },
    };
    const res = await api('/api/almanac/search', { method: 'POST', body: JSON.stringify(payload) });
    state.almanacReport = res.report;
    updateAlmanacKpis(res.report);
    renderAlmanacResults();
  } catch (err) {
    document.getElementById('almResultsContainer').innerHTML = `<div class="caveat-box">運算失敗：${esc(err.message)}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = '執行多引擎擇日比對';
  }
}

function updateAlmanacKpis(r) {
  const c = r.counts || {};
  const agreed = (c['candidate-dual-almanac'] || 0) + (c['candidate-proxy-only'] || 0) + (c['candidate-single-source'] || 0);
  document.getElementById('kpiTotal').textContent = `${r.checkedDays} 日`;
  document.getElementById('kpiAgreed').textContent = `${agreed} 日`;
  document.getElementById('kpiConflict').textContent = `${c['disputed-source-conflict'] || 0} 日`;
  document.getElementById('kpiExcluded').textContent = `${c['excluded-direct-clash'] || 0} 日`;
}

function filterEntries(report) {
  const list = state.almanacView === 'calendar' ? report.all : report.ranked;
  if (state.almanacFilter === 'agreed') {
    return list.filter((x) => ['candidate-dual-almanac', 'candidate-proxy-only', 'candidate-single-source'].includes(x.scope));
  }
  if (state.almanacFilter === 'conflict') {
    return list.filter((x) => x.scope === 'disputed-source-conflict');
  }
  if (state.almanacFilter === 'excluded') {
    return list.filter((x) => x.scope === 'excluded-direct-clash');
  }
  return list;
}

function renderEngineFlag(obj, name) {
  if (!obj || obj.available === false) {
    return `<div class="engine-box"><span>${esc(name)}</span><span class="badge">未啟用（選用）</span></div>`;
  }
  const tag = obj.yi && !obj.ji
    ? `<span class="badge badge-jade">宜「${esc(obj.category)}」</span>`
    : obj.ji
      ? `<span class="badge badge-terracotta">忌「${esc(obj.category)}」</span>`
      : `<span class="badge">未標示「${esc(obj.category)}」</span>`;
  return `<div class="engine-box"><span>${esc(name)}</span>${tag}</div>`;
}

function renderAlmanacResults() {
  const container = document.getElementById('almResultsContainer');
  const report = state.almanacReport;
  if (!report) return;

  if (state.almanacView === 'calendar') {
    renderCalendarView(container, report);
    return;
  }

  const items = filterEntries(report);
  if (!items.length) {
    container.innerHTML = `<div class="empty-state">目前篩選條件下無符合日期，可放寬條件或切換檢視全部排序結果。</div>`;
    return;
  }

  container.innerHTML = `<div class="candidate-list">${items.map(renderDateCard).join('')}</div>`;
  container.querySelectorAll('.toggle-hours-btn').forEach((btn) => {
    btn.addEventListener('click', () => loadCardHours(btn));
  });
}

function renderDateCard(x) {
  const sm = SCOPE_META[x.scope] || { text: x.scope, cls: '' };
  const holidays = (x.holiday.items || [])
    .map((h) => `<span class="badge badge-vermilion">${esc(h.name)}</span>`)
    .join('');
  const restBadge =
    x.holiday.consecutiveRestDaysIfCandidateDayOff >= 3
      ? `<span class="badge badge-jade">可連休 ${x.holiday.consecutiveRestDaysIfCandidateDayOff} 日</span>`
      : '';
  const goodGods = (x.traditional.xieji.goodGods || []).map((g) => `<span class="badge badge-jade">${esc(g)}</span>`).join('');
  const badGods = (x.traditional.xieji.badGods || []).map((g) => `<span class="badge badge-terracotta">${esc(g)}</span>`).join('');
  const advReg =
    x.advanceRegistryDates && x.advanceRegistryDates.length
      ? `<div class="date-subtitle" style="margin-top:6px;">戶政提前 3 個辦公日參考：<strong>${esc(x.advanceRegistryDates.join('、'))}</strong></div>`
      : '';

  return `
    <article class="date-card">
      <div class="date-card-head">
        <div class="date-main">
          <div class="seal-day">
            <strong>${esc(x.pillars.day)}</strong>
            <span>${esc(x.traditional.xieji.establish)}日</span>
          </div>
          <div>
            <h3 class="date-title tabular">${esc(x.date)}（週${esc(x.weekday)}）· 農曆 ${esc(x.lunar.display)}</h3>
            <div class="date-subtitle">
              ${esc(x.pillars.year)}年 ${esc(x.pillars.month)}月 ${esc(x.pillars.day)}日
              ｜ 沖${esc(x.almanacDetail.clashZodiac)}煞${esc(x.almanacDetail.sha)}
              ｜ 十二神：${esc(x.traditional.xieji.daySpirit)}(${esc(x.traditional.xieji.daySpiritLuck)})
              ｜ 二十八宿：${esc(x.almanacDetail.xiu)}
            </div>
            <div class="spirits-row" style="margin-top:6px;">
              <span class="badge ${sm.cls}">${esc(sm.text)}</span>
              ${holidays}
              ${restBadge}
              ${x.lunar.jieQi ? `<span class="badge badge-ochre">節氣：${esc(x.lunar.jieQi)}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="score-box tabular">
          <div class="score-num">${x.score}</div>
          <div class="date-subtitle">民俗參考分</div>
          <button type="button" class="btn-secondary toggle-hours-btn" data-date="${esc(x.date)}" style="margin-top:6px;">展開十二時辰</button>
        </div>
      </div>

      <div class="dual-compare">
        ${renderEngineFlag(x.evidence.primary, '6tail 主黃曆引擎')}
        ${renderEngineFlag(x.evidence.independent, 'cnlunar 獨立古典黃曆')}
      </div>

      <div class="spirits-row">
        <span style="font-size:12px;color:var(--ink-secondary);">協紀吉神：</span>
        ${goodGods || '<span class="badge">無表列重點吉神</span>'}
        <span style="font-size:12px;color:var(--ink-secondary);margin-left:8px;">忌神凶煞：</span>
        ${badGods || '<span class="badge">無表列重點凶煞</span>'}
      </div>

      ${advReg}
      ${x.warnings.length ? `<div class="caveat-box"><strong>透明提醒：</strong>${esc(x.warnings.join('；'))}</div>` : ''}
      <div class="hours-drawer" id="hours-${esc(x.date)}" style="display:none;"></div>
    </article>
  `;
}

function renderCalendarView(container, report) {
  const days = report.all || [];
  if (!days.length) return;
  const firstDow = new Date(`${days[0].date}T00:00:00Z`).getUTCDay();
  const dows = ['日', '一', '二', '三', '四', '五', '六'];
  let html = '<div class="calendar-grid">';
  html += dows.map((d) => `<div class="cal-dow">週${d}</div>`).join('');
  for (let i = 0; i < firstDow; i++) html += '<div class="cal-cell empty"></div>';
  for (const x of days) {
    const sm = SCOPE_META[x.scope] || { text: x.scope, cls: '', cal: '' };
    html += `
      <div class="cal-cell ${sm.cal}" data-cal-date="${esc(x.date)}">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong class="tabular">${esc(x.date.slice(5))}</strong>
          <span class="serif" style="font-size:12px;color:var(--vermilion-dark);">${esc(x.pillars.day)}</span>
        </div>
        <div style="font-size:11px;color:var(--ink-secondary);">農曆 ${esc(x.lunar.display)}</div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;">
          <span class="badge ${sm.cls}" style="font-size:10px;padding:1px 5px;">${esc(sm.text.slice(0, 4))}</span>
          <span class="tabular" style="font-size:11px;color:var(--ink-muted);">${x.score}</span>
        </div>
      </div>
    `;
  }
  html += '</div><div id="calSelectedDetail" style="margin-top:16px;"></div>';
  container.innerHTML = html;

  container.querySelectorAll('.cal-cell[data-cal-date]').forEach((cell) => {
    cell.addEventListener('click', () => {
      const target = days.find((d) => d.date === cell.dataset.calDate);
      if (!target) return;
      const detail = document.getElementById('calSelectedDetail');
      detail.innerHTML = renderDateCard(target);
      detail.querySelector('.toggle-hours-btn')?.addEventListener('click', (ev) => loadCardHours(ev.currentTarget));
      detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });
}

async function loadCardHours(btn) {
  const date = btn.dataset.date;
  const drawer = document.getElementById(`hours-${date}`);
  if (!drawer) return;
  if (drawer.style.display === 'block') {
    drawer.style.display = 'none';
    btn.textContent = '展開十二時辰';
    return;
  }
  drawer.style.display = 'block';
  btn.textContent = '收合十二時辰';
  if (drawer.dataset.loaded === '1') return;

  drawer.innerHTML = '<div style="font-size:12px;color:var(--ink-secondary);">載入十二時辰吉凶中…</div>';
  try {
    const natal = [...state.natalYear, ...state.natalDay].join(',');
    const res = await api(`/api/almanac/hours?date=${encodeURIComponent(date)}&event=${encodeURIComponent(state.event)}&natal=${encodeURIComponent(natal)}`);
    drawer.innerHTML = renderHoursGridHtml(res.data);
    drawer.dataset.loaded = '1';
  } catch (err) {
    drawer.innerHTML = `<div class="caveat-box">${esc(err.message)}</div>`;
  }
}

function renderHoursGridHtml(data) {
  return `
    <div style="margin-bottom:8px;font-size:12px;color:var(--ink-secondary);">
      <strong>建議參考吉時：</strong>${esc((data.auspiciousSummary || []).join('、') || '無無沖吉時')}
    </div>
    <div class="hours-grid">
      ${data.hours
        .map(
          (h) => `
        <div class="hour-card ${h.isAuspicious ? 'good' : 'bad'}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <strong class="serif">${esc(h.label)} (${esc(h.ganZhi)})</strong>
            <span class="badge ${h.isAuspicious ? 'badge-jade' : 'badge-terracotta'}">${esc(h.luck)} · ${esc(h.tianShen)}</span>
          </div>
          <div class="tabular" style="font-size:11px;color:var(--ink-secondary);">${esc(h.range)} ｜ 沖${esc(h.clashZodiac)} 煞${esc(h.sha)}</div>
          ${h.clashesWithNatal.length ? `<div style="color:var(--terracotta);font-size:11px;font-weight:600;">⛔ 沖命主地支：${esc(h.clashesWithNatal.join('、'))}</div>` : ''}
          <div style="font-size:11px;margin-top:4px;color:var(--jade);">宜：${esc(h.yi.slice(0, 5).join('、') || '無')}</div>
          <div style="font-size:11px;color:var(--terracotta);">忌：${esc(h.ji.slice(0, 4).join('、') || '無')}</div>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

/* ==================== 2. BAZI ==================== */

async function runBazi(e) {
  if (e) e.preventDefault();
  const stage = document.getElementById('baziResultStage');
  stage.innerHTML = '<div class="empty-state">排盤運算中…</div>';
  try {
    const payload = {
      date: document.getElementById('baziDate').value,
      time: document.getElementById('baziTime').value,
      longitude: Number(document.getElementById('baziLongitude').value),
      gender: document.getElementById('baziGender').value || null,
      solarTime: document.getElementById('baziSolarTime').value,
      dayBoundary: document.getElementById('baziBoundary').value,
      certainty: document.getElementById('baziCertainty').value,
      uncertaintyMinutes: Number(document.getElementById('baziUncertainty').value || 0),
      targetYear: Number(document.getElementById('baziTargetYear').value || 2026),
    };
    const res = await api('/api/bazi', { method: 'POST', body: JSON.stringify(payload) });
    renderBazi(stage, res.data);
  } catch (err) {
    stage.innerHTML = `<div class="caveat-box">排盤錯誤：${esc(err.message)}</div>`;
  }
}

function renderBazi(stage, b) {
  const order = [
    { key: 'year', label: '年柱' },
    { key: 'month', label: '月柱' },
    { key: 'day', label: '日柱（元神）' },
    { key: 'hour', label: '時柱' },
  ];

  const pillarsHtml = order
    .map(({ key, label }) => {
      const p = b.pillars[key];
      return `
        <div class="pillar-card ${key === 'day' ? 'day-master' : ''}">
          <div class="pillar-label">${label}</div>
          <div class="pillar-tengod">${esc(p.tenGod || '日主')}</div>
          <div class="pillar-gz">${esc(p.ganZhi)}</div>
          <div class="pillar-meta">納音：${esc(p.naYin)}</div>
          <div class="pillar-meta">藏干：${esc((p.hiddenStems || []).join(' · '))}</div>
        </div>
      `;
    })
    .join('');

  const elementsHtml = Object.entries(b.elements || {})
    .map(([k, val]) => {
      const meta = EL_COLORS[k] || { label: k, color: 'var(--ink-secondary)' };
      const pct = Math.max(0, Math.min(100, Number(val) || 0));
      return `
        <div class="el-row tabular">
          <strong>${esc(meta.label)}</strong>
          <div class="el-track"><div class="el-fill" style="width:${pct}%;background:${meta.color};"></div></div>
          <span style="text-align:right;">${pct.toFixed(1)}%</span>
        </div>
      `;
    })
    .join('');

  const dayunHtml = b.daYun
    ? `
      <div class="panel-card" style="margin-top:16px;">
        <div class="section-header">
          <h3 class="section-title">十步大運與流年對照</h3>
          <span class="section-meta">${esc(b.daYun.direction)} ｜ ${b.annual.year} 流年：${esc(b.annual.ganZhi)}（${esc(b.annual.zodiac)}）</span>
        </div>
        <div class="dayun-strip tabular">
          ${b.daYun.cycles
            .map(
              (c) => `
            <div class="dayun-item ${c.isCurrent ? 'current' : ''}">
              <div style="font-size:11px;color:var(--ink-secondary);">${c.startAge}–${c.endAge} 歲</div>
              <div class="serif" style="font-size:20px;font-weight:600;margin:2px 0;">${esc(c.ganZhi)}</div>
              <div style="font-size:11px;color:var(--ink-muted);">${c.startYear}–${c.endYear}</div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `
    : '';

  const scenariosHtml =
    b.scenarios && b.scenarios.length
      ? `
      <div class="panel-card" style="margin-top:16px;">
        <div class="section-header">
          <h3 class="section-title">生辰時刻不確定性對照（±${b.input.uncertaintyMinutes} 分鐘）</h3>
          <span class="section-meta">避免盲信單一時辰</span>
        </div>
        <div class="dual-compare">
          ${b.scenarios
            .map(
              (s) => `
            <div class="engine-box" style="flex-direction:column;align-items:flex-start;">
              <strong>偏移 ${s.offsetMinutes > 0 ? '+' : ''}${s.offsetMinutes} 分（${esc(s.date)} ${esc(s.time)}）</strong>
              <div class="serif" style="font-size:16px;margin:4px 0;">${esc(s.pillars.year)} ${esc(s.pillars.month)} ${esc(s.pillars.day)} ${esc(s.pillars.hour)}</div>
              <div>${s.hourChanged || s.dayChanged ? '<span class="badge badge-ochre">跨時辰／換日，四柱已變動</span>' : '<span class="badge badge-jade">四柱一致</span>'}</div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `
      : '';

  stage.innerHTML = `
    <div class="panel-card">
      <div class="section-header">
        <h3 class="section-title">八字四柱命盤</h3>
        <span class="section-meta tabular">農曆 ${esc(b.lunarDate)} ｜ 生肖屬${esc(b.zodiac)} ｜ 日主：${esc(b.dayMaster)}</span>
      </div>
      <div class="pillars-grid">${pillarsHtml}</div>
      <div class="dual-compare">
        <div class="engine-box" style="flex-direction:column;align-items:stretch;">
          <strong style="margin-bottom:8px;">五行分佈比例</strong>
          <div class="elements-bars">${elementsHtml}</div>
        </div>
        <div class="engine-box" style="flex-direction:column;align-items:flex-start;justify-content:center;gap:6px;">
          <div><strong>胎元：</strong>${esc(b.auxiliary.taiYuan)}</div>
          <div><strong>命宮：</strong>${esc(b.auxiliary.mingGong)}</div>
          <div><strong>身宮：</strong>${esc(b.auxiliary.shenGong)}</div>
          <div><strong>真太陽時修正：</strong><span class="tabular">${esc(b.correction?.solarTime ? `${b.correction.solarTime.hour}:${String(b.correction.solarTime.minute).padStart(2, '0')}` : '依設定')}</span></div>
          <div><strong>sxtwl 獨立天文驗證：</strong><span class="badge ${b.crosscheck.status === 'match' ? 'badge-jade' : 'badge-ochre'}">${esc(b.crosscheck.status === 'match' ? '天文四柱一致' : b.crosscheck.status === 'review' ? '跨引擎邊界待覆核' : '單源模式（未裝 sxtwl）')}</span></div>
        </div>
      </div>
      <div class="caveat-box">${esc(b.confidencePolicy)}</div>
    </div>
    ${dayunHtml}
    ${scenariosHtml}
  `;
}

/* ==================== 3. ZIWEI ==================== */

async function runZiwei(e) {
  if (e) e.preventDefault();
  const stage = document.getElementById('ziweiResultStage');
  stage.innerHTML = '<div class="empty-state">紫微十二宮排盤中…</div>';
  try {
    const payload = {
      date: document.getElementById('zwDate').value,
      timeIndex: Number(document.getElementById('zwTimeIndex').value),
      gender: document.getElementById('zwGender').value,
      targetDate: document.getElementById('zwTargetDate').value || null,
    };
    const res = await api('/api/ziwei', { method: 'POST', body: JSON.stringify(payload) });
    state.ziweiData = res.data;
    const soulIdx = res.data.chart.palaces.findIndex((p) => p.name === '命宮');
    state.selectedPalaceIndex = soulIdx >= 0 ? soulIdx : 0;
    renderZiwei(stage);
  } catch (err) {
    stage.innerHTML = `<div class="caveat-box">紫微排盤失敗：${esc(err.message)}</div>`;
  }
}

function renderZiwei(stage) {
  const z = state.ziweiData;
  if (!z) return;
  const c = z.chart;
  const sel = c.palaces[state.selectedPalaceIndex] || c.palaces[0];
  const sfSet = new Set([sel.sanFangSiZheng.opposite, sel.sanFangSiZheng.trineA, sel.sanFangSiZheng.trineB]);

  const cellsHtml = c.palaces
    .map((p) => {
      const pos = p.gridPos || { row: 0, col: 0 };
      const isSelected = p.index === sel.index;
      const isSanfang = sfSet.has(p.index);
      const cls = isSelected ? 'selected' : isSanfang ? 'sanfang' : '';
      const majors = p.majorStars
        .map(
          (s) =>
            `<span class="star-major">${esc(s.name)}<span class="star-bright">${esc(s.brightness)}</span>${s.mutagen ? `<span class="star-mutagen mut-${esc(s.mutagen)}">${esc(s.mutagen)}</span>` : ''}</span>`
        )
        .join('');
      const minors = p.minorStars
        .slice(0, 6)
        .map((s) => `<span class="star-minor">${esc(s.name)}${s.mutagen ? `<span class="star-mutagen mut-${esc(s.mutagen)}">${esc(s.mutagen)}</span>` : ''}</span>`)
        .join(' ');
      const dec = p.decadal ? `${p.decadal.range[0]}–${p.decadal.range[1]}` : '';

      return `
        <div class="palace-cell ${cls}" data-palace-idx="${p.index}" style="grid-row:${pos.row + 1};grid-column:${pos.col + 1};">
          <div>
            <div class="palace-stars">${majors || '<span class="star-minor">（空宮借對宮）</span>'}</div>
            <div class="palace-stars">${minors}</div>
          </div>
          <div class="palace-bottom">
            <div>
              <span class="palace-name">${esc(p.name)}</span>
              ${p.isBodyPalace ? '<span class="badge badge-vermilion" style="padding:0 4px;">身</span>' : ''}
            </div>
            <div style="text-align:right;" class="tabular">
              <div style="color:var(--ink-muted);">${esc(dec)}</div>
              <strong class="serif">${esc(p.heavenlyStem)}${esc(p.branch)}</strong>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  const mutagensHtml = (c.natalMutagens || [])
    .map((m) => `<span class="badge"><span class="star-mutagen mut-${esc(m.mutagen)}" style="margin-left:0;">${esc(m.mutagen)}</span> ${esc(m.star)}（${esc(m.palace)}）</span>`)
    .join('');

  const horoHtml =
    z.horoscope && !z.horoscope.error
      ? `
      <div style="border-top:1px solid var(--border-stone);padding-top:8px;font-size:12px;">
        <strong>運限（${esc(z.horoscope.targetDate)} · 虛歲 ${esc(z.horoscope.nominalAge)}）</strong>
        <div>大限：${esc(z.horoscope.decadal?.heavenlyStem || '')}${esc(z.horoscope.decadal?.earthlyBranch || '')} 四化 [${esc((z.horoscope.decadal?.mutagen || []).join('、'))}]</div>
        <div>流年：${esc(z.horoscope.yearly?.heavenlyStem || '')}${esc(z.horoscope.yearly?.earthlyBranch || '')} 四化 [${esc((z.horoscope.yearly?.mutagen || []).join('、'))}]</div>
      </div>
    `
      : '';

  stage.innerHTML = `
    <div class="ziwei-board">
      ${cellsHtml}
      <div class="ziwei-center">
        <div>
          <span class="badge badge-vermilion">${esc(c.fiveElementsClass)}</span>
          <span class="badge">${esc(z.gender === 'male' ? '男命' : '女命')} · ${esc(c.zodiac)}</span>
        </div>
        <div class="serif" style="font-size:18px;font-weight:600;">紫微斗數十二宮命盤</div>
        <div class="tabular" style="font-size:12px;color:var(--ink-secondary);">
          <div>陽曆：${esc(c.solarDate)} ${esc(z.timeLabel)}</div>
          <div>農曆：${esc(c.lunarDate)} ｜ 四柱：${esc(c.chineseDate)}</div>
          <div>命主：<strong>${esc(c.soul)}</strong> ｜ 身主：<strong>${esc(c.body)}</strong></div>
        </div>
        <div class="spirits-row" style="margin-top:2px;">${mutagensHtml}</div>
        ${horoHtml}
      </div>
    </div>

    <div class="panel-card" style="margin-top:16px;">
      <div class="section-header">
        <h3 class="section-title">焦點宮位明細：${esc(sel.name)}（${esc(sel.heavenlyStem)}${esc(sel.branch)}）${sel.isBodyPalace ? ' · 身宮' : ''}</h3>
        <span class="section-meta">大限 ${sel.decadal ? `${sel.decadal.range[0]}–${sel.decadal.range[1]} 歲` : '—'}</span>
      </div>
      <div style="font-size:13px;display:grid;gap:6px;">
        <div><strong>主星：</strong>${sel.majorStars.map((s) => `${esc(s.name)}${s.brightness ? `(${esc(s.brightness)})` : ''}${s.mutagen ? `[化${esc(s.mutagen)}]` : ''}`).join('、') || '無主星（實務常參考對宮借星）'}</div>
        <div><strong>輔星：</strong>${sel.minorStars.map((s) => `${esc(s.name)}${s.brightness ? `(${esc(s.brightness)})` : ''}${s.mutagen ? `[化${esc(s.mutagen)}]` : ''}`).join('、') || '無'}</div>
        <div><strong>雜曜：</strong>${esc((sel.adjectiveStars || []).join('、') || '無')}</div>
        <div><strong>神煞與長生：</strong>長生十二神【${esc(sel.changsheng12)}】｜ 博士【${esc(sel.boshi12)}】｜ 歲前【${esc(sel.suiqian12)}】｜ 將前【${esc(sel.jiangqian12)}】</div>
        <div class="tabular"><strong>小限歲數：</strong>${esc((sel.ages || []).join('、'))}</div>
      </div>
    </div>
  `;

  stage.querySelectorAll('.palace-cell').forEach((cell) => {
    cell.addEventListener('click', () => {
      state.selectedPalaceIndex = Number(cell.dataset.palaceIdx);
      renderZiwei(stage);
    });
  });
}

/* ==================== 4. HOURS & REFERENCES ==================== */

async function runStandaloneHours(e) {
  if (e) e.preventDefault();
  const stage = document.getElementById('hoursStandaloneStage');
  stage.innerHTML = '<div class="empty-state">載入十二時辰中…</div>';
  try {
    const date = document.getElementById('hrsDate').value;
    const event = document.getElementById('hrsEvent').value;
    const res = await api(`/api/almanac/hours?date=${encodeURIComponent(date)}&event=${encodeURIComponent(event)}`);
    document.getElementById('hrsSummaryMeta').textContent = `${date} · 共 ${res.data.auspiciousSummary.length} 個參考吉時`;
    stage.innerHTML = renderHoursGridHtml(res.data) + `<div class="caveat-box">${esc(res.data.note)}</div>`;
  } catch (err) {
    stage.innerHTML = `<div class="caveat-box">${esc(err.message)}</div>`;
  }
}

async function runTermsCheck() {
  const year = document.getElementById('termsYear').value;
  const box = document.getElementById('termsResultBox');
  box.textContent = '比對 24 節氣時刻中…';
  try {
    const res = await api(`/api/almanac/terms?year=${encodeURIComponent(year)}`);
    const d = res.data;
    if (!d.available) {
      box.innerHTML = `<div class="caveat-box">${esc(d.note)}</div>`;
    } else {
      box.innerHTML = `<div class="badge badge-jade">✓ ${d.year} 年 24 節氣比對通過：已比對 ${d.compared}/24，最大秒差 ${d.maxAbsSeconds} 秒（${esc(d.maxDeltaTerm)}），無 >5 分鐘偏差</div>`;
    }
  } catch (err) {
    box.innerHTML = `<div class="caveat-box">${esc(err.message)}</div>`;
  }
}

async function loadReferences() {
  const stage = document.getElementById('referencesStage');
  try {
    const res = await api('/api/references');
    const books = res.catalog.books || [];
    const repos = res.catalog.github || [];
    stage.innerHTML = `
      <table class="ref-table">
        <thead><tr><th>典籍／官方來源</th><th>類別</th><th>授權與查證狀態</th></tr></thead>
        <tbody>
          ${books
            .map(
              (b) => `
            <tr>
              <td><a href="${esc(b.url)}" target="_blank" rel="noopener noreferrer"><strong>${esc(b.title)}</strong></a></td>
              <td><span class="badge">${esc(b.type)}</span></td>
              <td>${esc(b.status)}<div style="font-size:11px;color:var(--ink-muted);">${esc(b.rights || b.role || '')}</div></td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      <h4 class="serif" style="margin:18px 0 8px;">開源運算核心</h4>
      <table class="ref-table">
        <thead><tr><th>專案</th><th>授權</th><th>版本與定位</th></tr></thead>
        <tbody>
          ${repos
            .map(
              (r) => `
            <tr>
              <td><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer"><strong>${esc(r.repo)}</strong></a></td>
              <td><span class="badge badge-jade">${esc(r.license)}</span></td>
              <td>v${esc(r.version)} — ${esc(r.status)}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `;
  } catch (err) {
    stage.innerHTML = `<div class="caveat-box">無法載入文獻目錄：${esc(err.message)}</div>`;
  }
}

document.addEventListener('DOMContentLoaded', initApp);
