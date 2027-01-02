'use strict';

const BRANCHES = [
  { b: '子', z: '鼠' }, { b: '丑', z: '牛' }, { b: '寅', z: '虎' }, { b: '卯', z: '兔' },
  { b: '辰', z: '龍' }, { b: '巳', z: '蛇' }, { b: '午', z: '馬' }, { b: '未', z: '羊' },
  { b: '申', z: '猴' }, { b: '酉', z: '雞' }, { b: '戌', z: '狗' }, { b: '亥', z: '豬' },
];

const SHICHEN_NAMES = ['子時', '丑時', '寅時', '卯時', '辰時', '巳時', '午時', '未時', '申時', '酉時', '戌時', '亥時'];
const HEXAGRAM_BITS = {
  '01': [1, 1, 1, 1, 1, 1],
  '02': [0, 0, 0, 0, 0, 0],
  '11': [1, 1, 1, 0, 0, 0],
  '14': [1, 1, 1, 1, 0, 1],
  '15': [0, 0, 1, 0, 0, 0],
  '24': [1, 0, 0, 0, 0, 0],
  '31': [0, 0, 1, 1, 1, 0],
  '39': [0, 0, 1, 0, 1, 0],
  '42': [1, 0, 0, 0, 1, 1],
  '49': [1, 0, 1, 1, 1, 0],
  '50': [0, 1, 1, 1, 0, 1],
  '63': [1, 0, 1, 0, 1, 0],
};

const TOPIC_PROMPTS = {
  love: { title: '感情與關係', question: '請解析我的感情互動模式與夫妻宮重點' },
  career: { title: '事業與轉折', question: '請分析我的事業發展方向與官祿宮特質' },
  wealth: { title: '財運與守成', question: '請看我的財運特質、理財風格與田宅庫位' },
  elements: { title: '健康與作息', question: '請從五行能量分佈與紫微疾厄宮分析我的體質、壓力來源與作息建議' },
  timing: { title: '流年與大運', question: '請解讀我目前的大運與選定流年運勢重點' },
  overview: { title: '命格總覽', question: '請給我整體命格總覽與核心性格優勢' },
};

const SCOPE_LABELS = {
  'candidate-dual-almanac': { text: '特選吉日', cls: 'status-ok' },
  'candidate-proxy-only': { text: '推薦吉日', cls: 'status-ok' },
  'candidate-single-source': { text: '可用吉日', cls: 'status-ok' },
  'needs-review': { text: '次選參考', cls: 'status-warn' },
  'disputed-source-conflict': { text: '派別分歧', cls: 'status-warn' },
  'rejected-both-avoid': { text: '不宜選用', cls: 'status-clash' },
  'rejected-single-avoid': { text: '不宜選用', cls: 'status-clash' },
  'excluded-direct-clash': { text: '沖煞避開', cls: 'status-clash' },
};

const EL_META = {
  wood: { label: '木', color: 'var(--el-wood)' },
  fire: { label: '火', color: 'var(--el-fire)' },
  earth: { label: '土', color: 'var(--el-earth)' },
  metal: { label: '金', color: 'var(--el-metal)' },
  water: { label: '水', color: 'var(--el-water)' },
};

const LLM_KEY = 'taiwan_fortune_llm_v35';
const DEVICE_ID_KEY = 'taiwan_fortune_device_v5';

function getOrCreateDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id || id.length < 12) {
      id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

const state = {
  deviceId: getOrCreateDeviceId(),
  publicMode: true,
  cities: {},
  selectedTopic: 'love',
  gender: 'female',
  targetYear: new Date().getFullYear(),
  bazi: null,
  ziwei: null,
  selectedPalaceIdx: 0,
  almanacEvent: 'wedding',
  almYearSet: new Set(),
  almDaySet: new Set(),
  almanacReport: null,
  lotTopic: 'overview',
  lastLot: null,
  chatHistory: [],
  chatMode: 'offline',
  chatBusy: false,
  llm: loadLlm(),
  adsense: null,
  monetization: null,
  synastryRelation: 'love',
  synGenderA: 'female',
  synGenderB: 'male',
  synastry: null,
  lastDeepReport: null,
  lastSynDeepReport: null,
  cosmosBoost: 0,
};

/* ==================== 60fps Interactive Astrolabe Canvas ==================== */

function initCosmosCanvas() {
  const canvas = document.getElementById('cosmosCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let w = 0;
  let h = 0;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let mx = 0;
  let my = 0;
  let tmx = 0;
  let tmy = 0;
  let angle = 0;

  const stars = Array.from({ length: 68 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: Math.random() * 1.3 + 0.35,
    a: Math.random() * 0.55 + 0.15,
    sp: Math.random() * 0.00018 + 0.00005,
    hue: Math.random() > 0.72 ? '87,193,255' : Math.random() > 0.8 ? '89,212,153' : '244,246,250',
  }));

  function resize() {
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  window.addEventListener(
    'pointermove',
    (e) => {
      tmx = (e.clientX / Math.max(1, w) - 0.5) * 26;
      tmy = (e.clientY / Math.max(1, h) - 0.5) * 26;
    },
    { passive: true }
  );

  function frame() {
    ctx.clearRect(0, 0, w, h);
    mx += (tmx - mx) * 0.06;
    my += (tmy - my) * 0.06;

    // Subtle deep space zenith vignette
    const grad = ctx.createRadialGradient(w * 0.5 + mx, h * 0.18 + my, 10, w * 0.5, h * 0.35, Math.max(w, h) * 0.85);
    grad.addColorStop(0, 'rgba(87, 193, 255, 0.065)');
    grad.addColorStop(0.45, 'rgba(14, 18, 28, 0.03)');
    grad.addColorStop(1, 'rgba(6, 7, 10, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle precision orbital rings in background
    const cx = w * 0.5 + mx * 0.6;
    const cy = Math.min(h * 0.24, 210) + my * 0.6;
    const baseR = Math.min(w * 0.65, 340);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, baseR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(87, 193, 255, 0.08)';
    ctx.setLineDash([2, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, baseR * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 12 earthly-branch degree ticks
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      const x1 = Math.cos(a) * (baseR - 5);
      const y1 = Math.sin(a) * (baseR - 5);
      const x2 = Math.cos(a) * (baseR + 5);
      const y2 = Math.sin(a) * (baseR + 5);
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(87, 193, 255, 0.22)' : 'rgba(255, 255, 255, 0.08)';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();

    // Star particles
    for (const s of stars) {
      if (!reduced) {
        s.y -= s.sp * (1 + state.cosmosBoost * 8);
        if (s.y < -0.02) {
          s.y = 1.02;
          s.x = Math.random();
        }
      }
      const px = s.x * w + mx * (s.r * 0.55);
      const py = s.y * h + my * (s.r * 0.55);
      ctx.fillStyle = `rgba(${s.hue}, ${s.a})`;
      ctx.beginPath();
      ctx.arc(px, py, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (!reduced) {
      angle += 0.0007 + state.cosmosBoost * 0.018;
      state.cosmosBoost *= 0.94;
      requestAnimationFrame(frame);
    }
  }

  frame();
}

function pulseCosmos(power = 1) {
  state.cosmosBoost = Math.min(2.5, state.cosmosBoost + power);
}

/* ==================== Live Taipei Solar Telemetry Clock ==================== */

function initSolarClock() {
  function tick() {
    const now = new Date();
    const tpe = new Date(now.getTime() + (now.getTimezoneOffset() + 480) * 60000);
    const hh = String(tpe.getHours()).padStart(2, '0');
    const mm = String(tpe.getMinutes()).padStart(2, '0');
    const shichenIdx = Math.floor(((tpe.getHours() + 1) % 24) / 2);
    const shichen = SHICHEN_NAMES[shichenIdx];

    const tc = document.getElementById('telemetryClock');
    if (tc) tc.textContent = `臺北 ${hh}:${mm} · ${shichen}`;
  }
  tick();
  setInterval(tick, 15000);
}

function formatHumanDelta(rawDelta) {
  const m = /^([+-])(\d{2})m(\d{2})s$/.exec(String(rawDelta || ''));
  if (!m) return '已校準台灣太陽時';
  const sign = m[1] === '+' ? '快' : '慢';
  const min = Number(m[2]);
  const sec = Number(m[3]);
  return `太陽時校正：比標準時間${sign} ${min} 分 ${sec} 秒`;
}

function renderLiveEphemeris(eph) {
  if (!eph) return;
  const lunarEl = document.getElementById('ephLunar');
  const deltaEl = document.getElementById('ephDelta');
  if (lunarEl) {
    const termPart = eph.nextTerm ? ` · 距${eph.nextTerm.name} ${eph.nextTerm.countdown.replace('d ', '天').replace('h', '小時')}` : '';
    lunarEl.textContent = `農曆 ${eph.lunarDisplay}${termPart}`;
  }
  if (deltaEl) {
    deltaEl.textContent = formatHumanDelta(eph.deltaT);
  }
  const map = [
    ['ephYear', eph.pillars?.year],
    ['ephMonth', eph.pillars?.month],
    ['ephDay', eph.pillars?.day],
    ['ephHour', eph.pillars?.hour],
  ];
  map.forEach(([id, val], idx) => {
    const el = document.getElementById(id);
    if (el && val) scrambleText(el, val, idx * 55);
  });
}

/* ==================== Utilities ==================== */

function loadLlm() {
  try {
    return JSON.parse(localStorage.getItem(LLM_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveLlm(cfg) {
  state.llm = cfg;
  try {
    localStorage.setItem(LLM_KEY, JSON.stringify(cfg));
  } catch { /* ignore */ }
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderMarkdown(md) {
  const safe = esc(md || '');
  const lines = safe.split(/\r?\n/);
  const out = [];
  let inList = false;
  const fmt = (t) =>
    t
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>');

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (inList) { out.push('</ul>'); inList = false; }
      continue;
    }
    if (line === '---') {
      if (inList) { out.push('</ul>'); inList = false; }
      out.push('<hr />');
      continue;
    }
    if (line.startsWith('### ') || line.startsWith('## ')) {
      if (inList) { out.push('</ul>'); inList = false; }
      out.push(`<h3>${fmt(line.replace(/^#+\s+/, ''))}</h3>`);
      continue;
    }
    if (line.startsWith('&gt; ')) {
      if (inList) { out.push('</ul>'); inList = false; }
      out.push(`<blockquote>${fmt(line.slice(5))}</blockquote>`);
      continue;
    }
    if (line.startsWith('- ') || line.startsWith('* ')) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${fmt(line.slice(2))}</li>`);
      continue;
    }
    if (inList) { out.push('</ul>'); inList = false; }
    out.push(`<p>${fmt(line)}</p>`);
  }
  if (inList) out.push('</ul>');
  return out.join('');
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json();
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function showView(viewId) {
  if (viewId !== 'divination') activeCast?.abort();
  pulseCosmos(0.9);
  document.querySelectorAll('.view').forEach((el) => {
    el.classList.toggle('active', el.id === `view-${viewId}`);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function bindTitaniumSpotlight() {
  document.querySelectorAll('.topic-row').forEach((row) => {
    row.addEventListener('pointermove', (e) => {
      const rect = row.getBoundingClientRect();
      row.style.setProperty('--mx', `${e.clientX - rect.left}px`);
      row.style.setProperty('--my', `${e.clientY - rect.top}px`);
    });
  });
}

function scrambleText(el, finalText, delayMs = 0) {
  const glyphs = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥';
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = finalText;
    return;
  }
  setTimeout(() => {
    let step = 0;
    const total = 8;
    const timer = setInterval(() => {
      step++;
      if (step >= total) {
        el.textContent = finalText;
        clearInterval(timer);
        return;
      }
      el.textContent = finalText
        .split('')
        .map((ch, idx) => (step > total - 3 && idx === 0 ? ch : glyphs[Math.floor(Math.random() * glyphs.length)]))
        .join('');
    }, 34);
  }, delayMs);
}

function initAdSense(cfg) {
  if (!cfg || !cfg.clientId || !cfg.slotId) return;
  const wrap = document.getElementById('adSlotReading');
  const body = document.getElementById('adSlotReadingBody');
  if (!wrap || !body) return;
  wrap.classList.remove('hidden');
  body.innerHTML = `<ins class="adsbygoogle" style="display:block" data-ad-client="${esc(cfg.clientId)}" data-ad-slot="${esc(cfg.slotId)}" data-ad-format="auto" data-full-width-responsive="true"></ins>`;
  if (document.querySelector('script[src*="adsbygoogle.js"]')) {
    try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { /* ignore */ }
    return;
  }
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(cfg.clientId)}`;
  script.crossOrigin = 'anonymous';
  document.head.appendChild(script);
  script.onload = () => {
    try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { /* ignore */ }
  };
}

function renderBranchButtons(containerId, targetSet) {
  const el = document.getElementById(containerId);
  el.innerHTML = BRANCHES.map(
    (item) => `<button type="button" class="branch-btn" data-b="${item.b}">${item.b}<small>${item.z}</small></button>`
  ).join('');
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('.branch-btn');
    if (!btn) return;
    const b = btn.dataset.b;
    if (targetSet.has(b)) { targetSet.delete(b); btn.classList.remove('active'); }
    else { targetSet.add(b); btn.classList.add('active'); }
  });
}

function syncBranchButtons(containerId, targetSet) {
  document.querySelectorAll(`#${containerId} .branch-btn`).forEach((b) => {
    b.classList.toggle('active', targetSet.has(b.dataset.b));
  });
}

/* ==================== Init ==================== */

async function init() {
  initCosmosCanvas();
  initSolarClock();
  bindTitaniumSpotlight();
  renderBranchButtons('almYearBranches', state.almYearSet);
  renderBranchButtons('almDayBranches', state.almDaySet);

  // Auto-set almanac search window to Today ~ +45 days (never stale hardcoded dates)
  {
    const nowTpe = new Date(Date.now() + (new Date().getTimezoneOffset() + 480) * 60000);
    const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const endTpe = new Date(nowTpe.getTime() + 45 * 86400 * 1000);
    const fromEl = document.getElementById('almFrom');
    const toEl = document.getElementById('almTo');
    if (fromEl) fromEl.value = fmt(nowTpe);
    if (toEl) toEl.value = fmt(endTpe);
  }

  document.getElementById('brandHomeBtn').addEventListener('click', () => showView('home'));
  document.getElementById('navSynastryBtn').addEventListener('click', () => openSynastryView());
  document.getElementById('navDivinationBtn').addEventListener('click', () => showView('divination'));
  document.getElementById('navAlmanacBtn').addEventListener('click', () => showView('almanac'));
  document.getElementById('navMyChartBtn').addEventListener('click', () => showView('reading'));
  document.getElementById('homeQuickLotBtn').addEventListener('click', () => showView('divination'));
  document.getElementById('editBirthBtn').addEventListener('click', () => showView('birth'));

  document.querySelectorAll('[data-back]').forEach((btn) => {
    btn.addEventListener('click', () => showView(btn.dataset.back));
  });

  document.getElementById('topicList').addEventListener('click', (e) => {
    const row = e.target.closest('.topic-row');
    if (!row) return;
    const topic = row.dataset.topic;
    if (topic === 'almanac') {
      showView('almanac');
      if (!state.almanacReport) runAlmanacSearch();
      return;
    }
    if (topic === 'synastry') {
      openSynastryView();
      return;
    }
    state.selectedTopic = topic;
    const meta = TOPIC_PROMPTS[topic] || TOPIC_PROMPTS.overview;
    document.getElementById('birthStepHeading').textContent = `輸入出生時間 · ${meta.title}`;
    if (state.bazi && state.ziwei) {
      openReadingForTopic(topic);
    } else {
      showView('birth');
    }
  });

  document.getElementById('genderSegment').addEventListener('click', (e) => {
    const btn = e.target.closest('.segment-btn');
    if (!btn) return;
    state.gender = btn.dataset.gender;
    document.querySelectorAll('#genderSegment .segment-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
  });

  document.getElementById('birthForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await computeProfileAndShowReading();
  });

  document.getElementById('downloadCardBtn').addEventListener('click', downloadChartShareCard);
  document.getElementById('copySummaryBtn').addEventListener('click', copyTextSummary);
  document.getElementById('carryToAlmanacBtn').addEventListener('click', () => {
    if (state.bazi) {
      state.almYearSet.clear();
      state.almDaySet.clear();
      state.almYearSet.add(state.bazi.pillars.year.branch);
      state.almDaySet.add(state.bazi.pillars.day.branch);
      syncBranchButtons('almYearBranches', state.almYearSet);
      syncBranchButtons('almDayBranches', state.almDaySet);
      if (state.gender === 'female') {
        document.getElementById('almFemaleYear').value = state.bazi.pillars.year.branch;
      }
    }
    showView('almanac');
    runAlmanacSearch();
  });

  document.getElementById('followupForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('followupInput');
    const q = input.value.trim();
    if (!q || state.chatBusy) return;
    input.value = '';
    askFollowup(q);
  });

  document.getElementById('eventStrip').addEventListener('click', (e) => {
    const chip = e.target.closest('.event-chip');
    if (!chip) return;
    state.almanacEvent = chip.dataset.event;
    document.querySelectorAll('#eventStrip .event-chip').forEach((c) => c.classList.toggle('active', c === chip));
  });
  document.getElementById('almanacForm').addEventListener('submit', (e) => {
    e.preventDefault();
    runAlmanacSearch();
  });

  document.getElementById('drawLotBtn').addEventListener('click', runDrawLot);

  initSynastryBindings();
  initDeepUnlockBindings();
  initLocalAiBindings();

  try {
    const st = await api('/api/status');
    state.publicMode = Boolean(st.publicMode);
    state.cities = st.cities || {};
    state.adsense = st.adsense || null;
    state.monetization = st.monetization || null;

    const cityOptionsHtml = Object.entries(state.cities)
      .map(([k, v]) => `<option value="${esc(k)}">${esc(v.name)} (${v.longitude}°E)</option>`)
      .join('');
    const citySel = document.getElementById('birthCity');
    citySel.innerHTML = cityOptionsHtml;
    const synCityA = document.getElementById('synCityA');
    const synCityB = document.getElementById('synCityB');
    if (synCityA) synCityA.innerHTML = cityOptionsHtml;
    if (synCityB) synCityB.innerHTML = cityOptionsHtml;
    citySel.addEventListener('change', () => {
      const c = state.cities[citySel.value];
      if (c) {
        document.getElementById('cityCoordLabel').textContent = `${c.name} · 已自動校正當地太陽時`;
        document.getElementById('cityCoordValue').textContent = `${c.longitude}°E`;
      }
    });

    const modeBadge =
      st.verificationMode === 'full-multi-engine'
        ? '台灣曆法即時同步'
        : '即時排盤就緒';
    document.getElementById('telemetryEngine').textContent = modeBadge;
    document.getElementById('engineModeNote').textContent = '免註冊 · 不存個資';
    renderLiveEphemeris(st.liveEphemeris);

    if (!state.publicMode) {
      document.getElementById('localAiWrap').classList.remove('hidden');
    }
    initAdSense(state.adsense);
    applyMonetizationConfig(state.monetization);

    // Default almanac search range to today .. +45 days (Taiwan local date)
    const almFromEl = document.getElementById('almFrom');
    const almToEl = document.getElementById('almTo');
    if (almFromEl && almToEl) {
      const fmtTwDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(d);
      const today = new Date();
      const plus45 = new Date(today.getTime() + 45 * 86400000);
      almFromEl.value = fmtTwDate(today);
      almToEl.value = fmtTwDate(plus45);
    }

    if (window.location.hash === '#almanac') {
      showView('almanac');
      runAlmanacSearch();
    } else if (window.location.hash === '#lot') {
      showView('divination');
    } else if (window.location.hash === '#synastry') {
      openSynastryView();
    }
  } catch {
    document.getElementById('telemetryEngine').textContent = '連線異常';
  }
}

/* ==================== Birth -> Sync Profile & Reading ==================== */

async function computeProfileAndShowReading() {
  const btn = document.getElementById('birthSubmitBtn');
  btn.disabled = true;
  btn.textContent = '正在校準太陽時並排盤…';
  pulseCosmos(1.8);
  try {
    const date = document.getElementById('birthDate').value;
    const time = document.getElementById('birthTime').value;
    const city = document.getElementById('birthCity').value || 'taipei';
    const certainty = document.getElementById('birthCertainty').value;
    const targetYear = state.targetYear || new Date().getFullYear();

    const res = await api('/api/profile/sync', {
      method: 'POST',
      body: JSON.stringify({
        date,
        time,
        city,
        gender: state.gender,
        certainty,
        uncertaintyMinutes: certainty === 'approximate' ? 60 : 0,
        targetYear,
        targetDate: `${targetYear}-06-15`,
      }),
    });

    state.bazi = res.bazi;
    state.ziwei = res.ziwei;
    const soulIdx = res.ziwei.chart.palaces.findIndex((p) => p.name === '命宮');
    state.selectedPalaceIdx = soulIdx >= 0 ? soulIdx : 0;
    document.getElementById('navMyChartBtn').classList.remove('hidden');

    await openReadingForTopic(state.selectedTopic);
  } catch (err) {
    alert(`排盤失敗：${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = '開始排盤解讀';
  }
}

async function openReadingForTopic(topic) {
  state.selectedTopic = topic;
  state.chatHistory = [];
  document.getElementById('chatThread').innerHTML = '';
  renderReadingShell();
  showView('reading');

  const meta = TOPIC_PROMPTS[topic] || TOPIC_PROMPTS.overview;
  document.getElementById('readingHeadline').textContent = `${state.bazi.dayMaster}日主 · ${meta.title}`;
  document.getElementById('primaryReading').innerHTML = '<p class="quiet-note">正在為你解讀命盤重點…</p>';

  try {
    const res = await api('/api/chat', {
      method: 'POST',
      body: JSON.stringify({
        mode: 'offline',
        messages: [{ role: 'user', content: meta.question }],
        context: { bazi: state.bazi, ziwei: state.ziwei, almanac: state.almanacReport },
      }),
    });
    document.getElementById('primaryReading').innerHTML = renderMarkdown(res.reply);
    renderFollowupSuggestions(res.suggestions || []);
    state.chatHistory = [
      { role: 'user', content: meta.question },
      { role: 'assistant', content: res.reply },
    ];
  } catch (err) {
    document.getElementById('primaryReading').innerHTML = `<p>載入解讀失敗：${esc(err.message)}</p>`;
  }
}

function renderReadingShell() {
  const b = state.bazi;
  const z = state.ziwei;
  if (!b || !z) return;

  const ming = z.chart.palaces.find((p) => p.name === '命宮');
  const mingStars = (ming?.majorStars || []).map((s) => `${s.name}${s.brightness ? `(${s.brightness})` : ''}`).join('、') || '空宮借對宮';

  document.getElementById('readingMeta').innerHTML = `
    <span>農曆 <strong>${esc(b.lunarDate)}</strong></span>
    <span>五行局 <strong>${esc(z.chart.fiveElementsClass)}</strong></span>
    <span>紫微命宮 <strong>${esc(mingStars)}</strong></span>
    <span>${b.annual.year} 流年 <strong>${esc(b.annual.ganZhi)}（${esc(b.annual.zodiac)}）</strong></span>
  `;

  const cols = [
    ['年柱', b.pillars.year, false],
    ['月柱', b.pillars.month, false],
    ['日主', b.pillars.day, true],
    ['時柱', b.pillars.hour, false],
  ];
  const strip = document.getElementById('pillarsStrip');
  strip.innerHTML = cols
    .map(
      ([lbl, p, isDay], idx) => `
      <div class="pillar-cell ${isDay ? 'is-day' : ''}">
        <div class="pillar-col-label">${lbl}</div>
        <div class="pillar-col-gz" id="gz-col-${idx}">${esc(p.ganZhi)}</div>
        <div class="pillar-col-sub">${esc(p.tenGod || '元神')}</div>
      </div>
    `
    )
    .join('');

  cols.forEach(([, p], idx) => {
    const el = document.getElementById(`gz-col-${idx}`);
    if (el) scrambleText(el, p.ganZhi, idx * 70);
  });

  const baseYears = [2026, 2027, 2028, 2029, 2030];
  const bar = document.getElementById('yearBar');
  bar.innerHTML = baseYears
    .map((yr) => `<button type="button" class="year-btn ${yr === state.targetYear ? 'active' : ''}" data-yr="${yr}">${yr}</button>`)
    .join('');
  bar.onclick = async (e) => {
    const btn = e.target.closest('.year-btn');
    if (!btn) return;
    state.targetYear = Number(btn.dataset.yr);
    await computeProfileAndShowReading();
  };

  renderZiweiDrawer();
  renderBaziDrawer();
  updateReadingLockedHook();
}

function updateReadingLockedHook() {
  const lead = document.getElementById('readingPreviewLead');
  const b = state.bazi;
  const z = state.ziwei;
  if (!lead || !b || !z) return;
  const ji = (z.chart.natalMutagens || []).find((m) => m.mutagen === '忌');
  const lu = (z.chart.natalMutagens || []).find((m) => m.mutagen === '祿');
  const elPairs = Object.entries(b.elements || {}).sort((a, c) => Number(a[1]) - Number(c[1]));
  const weakEl = elPairs[0] ? (EL_META[elPairs[0][0]]?.label || elPairs[0][0]) : '';
  const jiText = ji ? `【${ji.star}化忌落${ji.palace}】` : '本命核心盲點';
  const luText = lu ? `與【${lu.star}化祿在${lu.palace}】的突破口` : '與流年關鍵機會';
  lead.textContent = `已鎖定你的「${b.dayMaster}日主 × ${b.annual.year} ${b.annual.ganZhi}流年」真實盤面，偵測到${jiText}${luText}${weakEl ? `（五行偏弱：${weakEl}）` : ''}——輸入解鎖碼即可即時生成 1,500 字詳批：`;
}

function renderFollowupSuggestions(list) {
  const wrap = document.getElementById('followupPrompts');
  const defaults = ['看看今年流年與目前大運', '深入看事業與官祿宮', '深入看財運與田宅庫位', '白話解讀我的生年四化'];
  const items = list.length ? list : defaults;
  wrap.innerHTML = items
    .map(
      (q) => `
      <button type="button" class="prompt-item" data-q="${esc(q)}">
        <span>${esc(q)}</span>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
      </button>
    `
    )
    .join('');
  wrap.onclick = (e) => {
    const btn = e.target.closest('.prompt-item');
    if (!btn || state.chatBusy) return;
    askFollowup(btn.dataset.q);
  };
}

async function askFollowup(question) {
  state.chatBusy = true;
  pulseCosmos(0.7);
  document.getElementById('followupSendBtn').disabled = true;
  const thread = document.getElementById('chatThread');

  const userDiv = document.createElement('div');
  userDiv.className = 'turn-user';
  userDiv.textContent = question;
  thread.appendChild(userDiv);

  const botDiv = document.createElement('div');
  botDiv.className = 'turn-assistant reading-prose';
  botDiv.innerHTML = '<p class="quiet-note">正在結合你的命盤直球分析你的問題（約 3–6 秒）…</p>';
  thread.appendChild(botDiv);
  botDiv.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  state.chatHistory.push({ role: 'user', content: question });

  try {
    if (state.chatMode === 'llm' && !state.publicMode) {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'llm',
          stream: true,
          messages: state.chatHistory,
          context: { bazi: state.bazi, ziwei: state.ziwei, almanac: state.almanacReport },
          llm: state.llm,
        }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: `HTTP ${resp.status}` }));
        throw new Error(err.error || `HTTP ${resp.status}`);
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buf = '';
      let full = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() || '';
        for (const l of lines) {
          const t = l.trim();
          if (!t.startsWith('data:')) continue;
          try {
            const ev = JSON.parse(t.slice(5).trim());
            if (ev.delta) {
              full += ev.delta;
              botDiv.innerHTML = renderMarkdown(full);
            }
          } catch { /* ignore */ }
        }
      }
      state.chatHistory.push({ role: 'assistant', content: full });
    } else {
      const res = await api('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'offline',
          smartFollowup: true,
          deviceId: state.deviceId,
          messages: state.chatHistory,
          context: { bazi: state.bazi, ziwei: state.ziwei, almanac: state.almanacReport },
        }),
      });
      botDiv.innerHTML = renderMarkdown(res.reply);
      state.chatHistory.push({ role: 'assistant', content: res.reply });
      renderFollowupSuggestions(res.suggestions || []);
    }
  } catch (err) {
    botDiv.innerHTML = `<p>無法完成回應：${esc(err.message)}</p>`;
  } finally {
    state.chatBusy = false;
    document.getElementById('followupSendBtn').disabled = false;
  }
}

/* ==================== Deep Chart Drawers ==================== */

function renderZiweiDrawer() {
  const z = state.ziwei;
  const body = document.getElementById('ziweiDrawerBody');
  if (!z) return;
  const palaces = z.chart.palaces;
  const sel = palaces[state.selectedPalaceIdx] || palaces[0];
  const sf = new Set([sel.sanFangSiZheng.opposite, sel.sanFangSiZheng.trineA, sel.sanFangSiZheng.trineB]);

  body.innerHTML = `
    <p class="quiet-note" style="margin:0 0 12px;">點擊任一宮位：青色框為本宮，翡翠綠框自動鎖定三方四正。</p>
    <div class="ziwei-grid">
      ${palaces
        .map((p) => {
          const cls = p.index === sel.index ? 'selected' : sf.has(p.index) ? 'sanfang' : '';
          const stars = p.majorStars
            .map((s) => `<span class="palace-star">${esc(s.name)}${s.mutagen ? `<span class="palace-mut">${esc(s.mutagen)}</span>` : ''}</span>`)
            .join('');
          return `
            <button type="button" class="palace-tile ${cls}" data-pidx="${p.index}">
              <div>${stars || '<span class="quiet-note" style="margin:0;">空宮</span>'}</div>
              <div class="palace-foot">
                <strong>${esc(p.name)}${p.isBodyPalace ? '・身' : ''}</strong>
                <span class="mono">${esc(p.heavenlyStem)}${esc(p.branch)}</span>
              </div>
            </button>
          `;
        })
        .join('')}
    </div>
    <div class="palace-focus-box">
      <strong style="color:#ffffff;">${esc(sel.name)}（${esc(sel.heavenlyStem)}${esc(sel.branch)}）${sel.isBodyPalace ? '・身宮' : ''}</strong>
      <div class="quiet-note mono" style="margin-top:4px;">大限 ${sel.decadal ? `${sel.decadal.range[0]}–${sel.decadal.range[1]} 歲` : '—'}</div>
      <div style="margin-top:8px;">主星：${sel.majorStars.map((s) => `${esc(s.name)}${s.brightness ? `(${esc(s.brightness)})` : ''}${s.mutagen ? `[化${esc(s.mutagen)}]` : ''}`).join('、') || '無主星（參照對宮借星）'}</div>
      <div style="margin-top:4px;color:var(--ink-soft);">輔星：${sel.minorStars.map((s) => `${esc(s.name)}${s.mutagen ? `[化${esc(s.mutagen)}]` : ''}`).join('、') || '無'}</div>
    </div>
  `;

  body.querySelectorAll('.palace-tile').forEach((tile) => {
    tile.addEventListener('click', () => {
      pulseCosmos(0.5);
      state.selectedPalaceIdx = Number(tile.dataset.pidx);
      renderZiweiDrawer();
    });
  });
}

function renderBaziDrawer() {
  const b = state.bazi;
  const body = document.getElementById('baziDrawerBody');
  if (!b) return;

  const elHtml = Object.entries(b.elements || {})
    .map(([k, v]) => {
      const m = EL_META[k] || { label: k, color: '#ffffff' };
      const pct = Math.max(0, Math.min(100, Number(v) || 0));
      return `
        <div class="el-line mono">
          <strong>${m.label}</strong>
          <div class="el-track"><div class="el-fill" style="width:${pct}%;background:${m.color};"></div></div>
          <span style="text-align:right;color:var(--ink-soft);">${pct.toFixed(0)}%</span>
        </div>
      `;
    })
    .join('');

  const daYunHtml = b.daYun
    ? `<div class="dayun-row tabular">${b.daYun.cycles
        .map(
          (c) => `
          <div class="dayun-tile ${c.isCurrent ? 'current' : ''}">
            <div class="mono" style="font-size:11px;color:var(--ink-muted);">${c.startAge}–${c.endAge}歲</div>
            <div class="serif" style="font-size:18px;margin:2px 0;color:#ffffff;">${esc(c.ganZhi)}</div>
            <div class="mono" style="font-size:11px;color:var(--cyan);">${c.startYear}</div>
          </div>
        `
        )
        .join('')}</div>`
    : '';

  body.innerHTML = `
    <div class="elements-list">${elHtml}</div>
    <div class="meta-line" style="margin-bottom:14px;">
      <span>胎元 <strong>${esc(b.auxiliary.taiYuan)}</strong></span>
      <span>命宮 <strong>${esc(b.auxiliary.mingGong)}</strong></span>
      <span>身宮 <strong>${esc(b.auxiliary.shenGong)}</strong></span>
    </div>
    ${daYunHtml}
    <p class="quiet-note">${esc(b.confidencePolicy)}</p>
  `;
}

/* ==================== Dark Tech High-Res Share Card (No PII!) ==================== */

function downloadChartShareCard() {
  const b = state.bazi;
  const z = state.ziwei;
  if (!b || !z) return;

  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');

  // Deep obsidian canvas
  ctx.fillStyle = '#06070A';
  ctx.fillRect(0, 0, 1080, 1350);

  // Orbital rings watermark
  ctx.strokeStyle = 'rgba(87, 193, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(840, 260, 240, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(89, 212, 153, 0.14)';
  ctx.beginPath();
  ctx.arc(840, 260, 160, 0, Math.PI * 2);
  ctx.stroke();

  // Outer precision border
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(52, 52, 976, 1246);

  // Top bar
  ctx.fillStyle = '#57C1FF';
  ctx.beginPath();
  ctx.arc(110, 126, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 30px "Space Grotesk", "Noto Sans TC", sans-serif';
  ctx.fillText('歲時星曆 · 專屬命盤', 136, 136);
  ctx.fillStyle = '#57C1FF';
  ctx.font = '500 24px "IBM Plex Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`${b.annual.year} · ${b.annual.ganZhi}年`, 972, 136);
  ctx.textAlign = 'left';

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.beginPath();
  ctx.moveTo(100, 178);
  ctx.lineTo(980, 178);
  ctx.stroke();

  const ming = z.chart.palaces.find((p) => p.name === '命宮');
  const mingStar = (ming?.majorStars || []).map((s) => s.name).join('・') || '空宮借對宮';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 62px "Space Grotesk", "Noto Sans TC", sans-serif';
  ctx.fillText(`${b.dayMaster}日主 · ${z.chart.fiveElementsClass}`, 100, 290);

  ctx.fillStyle = '#AEB5C2';
  ctx.font = '400 28px "Noto Sans TC", sans-serif';
  ctx.fillText(`紫微命宮 ${mingStar} ｜ 命主 ${z.chart.soul} ・ 身主 ${z.chart.body}`, 100, 355);

  // Pillars matrix
  const pillars = [
    ['年柱', b.pillars.year],
    ['月柱', b.pillars.month],
    ['日主', b.pillars.day],
    ['時柱', b.pillars.hour],
  ];
  pillars.forEach(([lbl, p], idx) => {
    const x = 100 + idx * 224;
    ctx.fillStyle = idx === 2 ? 'rgba(87, 193, 255, 0.10)' : '#0E1014';
    ctx.fillRect(x, 420, 206, 236);
    ctx.strokeStyle = idx === 2 ? 'rgba(87, 193, 255, 0.55)' : 'rgba(255, 255, 255, 0.12)';
    ctx.strokeRect(x, 420, 206, 236);

    ctx.textAlign = 'center';
    const cx = x + 103;
    ctx.fillStyle = '#727987';
    ctx.font = '500 20px "Noto Sans TC", sans-serif';
    ctx.fillText(lbl, cx, 468);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 58px "Noto Serif TC", Georgia, serif';
    ctx.fillText(p.ganZhi, cx, 554);
    ctx.fillStyle = '#57C1FF';
    ctx.font = '500 22px "Noto Sans TC", sans-serif';
    ctx.fillText(p.tenGod || '元神', cx, 614);
  });
  ctx.textAlign = 'left';

  // Natal SiHua
  ctx.fillStyle = '#727987';
  ctx.font = '500 24px "Noto Sans TC", sans-serif';
  ctx.fillText('生年四化焦點', 100, 748);

  (z.chart.natalMutagens || []).slice(0, 4).forEach((m, i) => {
    const y = 812 + i * 64;
    ctx.fillStyle = '#FFC533';
    ctx.font = '600 30px "Noto Serif TC", Georgia, serif';
    ctx.fillText(`${m.star}化${m.mutagen}`, 100, y);
    ctx.fillStyle = '#DDE3EE';
    ctx.font = '400 26px "Noto Sans TC", sans-serif';
    ctx.fillText(`→ 【${m.palace}】`, 310, y - 2);
  });

  // Footer (no PII)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.beginPath();
  ctx.moveTo(100, 1130);
  ctx.lineTo(980, 1130);
  ctx.stroke();

  ctx.fillStyle = '#727987';
  ctx.font = '400 22px "Noto Sans TC", sans-serif';
  ctx.fillText('已自動隱去出生年月日時，保護個人隱私。', 100, 1188);
  ctx.fillStyle = '#57C1FF';
  ctx.font = '500 24px "IBM Plex Mono", monospace';
  ctx.fillText('fortune.sunchiang.eu.cc · 歲時星曆', 100, 1236);

  openShareCardModal(canvas, `astrolabe-chart-${b.annual.year}.png`, '專屬命盤分享圖卡');
}

let activeCardBlob = null;
let activeCardDataUrl = '';
let activeCardFilename = 'astrolabe-card.png';
let activeCardTitle = '歲時星曆分享圖卡';

function openShareCardModal(canvas, filename, title) {
  activeCardFilename = filename;
  activeCardTitle = title;
  activeCardDataUrl = canvas.toDataURL('image/png');

  const modal = document.getElementById('shareCardModal');
  const img = document.getElementById('shareCardPreviewImg');
  const heading = document.getElementById('shareCardTitle');
  const nativeBtn = document.getElementById('shareCardNativeBtn');

  if (!modal || !img) {
    const a = document.createElement('a');
    a.href = activeCardDataUrl;
    a.download = filename;
    a.click();
    return;
  }

  heading.textContent = title;
  img.src = activeCardDataUrl;
  modal.classList.remove('hidden');

  canvas.toBlob((blob) => {
    activeCardBlob = blob;
    const canFileShare =
      Boolean(blob) &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      (() => {
        try {
          return navigator.canShare({ files: [new File([blob], filename, { type: 'image/png' })] });
        } catch {
          return false;
        }
      })();
    nativeBtn.classList.toggle('hidden', !canFileShare);
  }, 'image/png');

  if (!modal.dataset.bound) {
    modal.dataset.bound = '1';
    const close = () => modal.classList.add('hidden');
    document.getElementById('shareCardCloseBtn').addEventListener('click', close);
    document.getElementById('shareCardBackdrop').addEventListener('click', close);
    document.getElementById('shareCardNativeBtn').addEventListener('click', async () => {
      if (!activeCardBlob) return;
      try {
        const file = new File([activeCardBlob], activeCardFilename, { type: 'image/png' });
        await navigator.share({
          files: [file],
          title: activeCardTitle,
          text: '歲時星曆｜https://fortune.sunchiang.eu.cc',
        });
      } catch (err) {
        if (err && err.name !== 'AbortError') {
          alert('請直接長按上方圖片，點「儲存到照片」即可存入相簿。');
        }
      }
    });
    document.getElementById('shareCardFileBtn').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = activeCardDataUrl;
      a.download = activeCardFilename;
      a.click();
    });
  }
}

async function copyTextSummary() {
  if (!state.bazi || !state.ziwei) return;
  const b = state.bazi;
  const z = state.ziwei;
  const ming = z.chart.palaces.find((p) => p.name === '命宮');
  const text = [
    `【歲時星曆｜${b.dayMaster}日主・${z.chart.fiveElementsClass}】`,
    `四柱：${b.pillars.year.ganZhi} / ${b.pillars.month.ganZhi} / ${b.pillars.day.ganZhi} / ${b.pillars.hour.ganZhi}`,
    `紫微命宮：${(ming?.majorStars || []).map((s) => s.name).join('、') || '空宮'}`,
    `生年四化：${(z.chart.natalMutagens || []).map((m) => `${m.star}化${m.mutagen}(${m.palace})`).join('、')}`,
    `${b.annual.year} 流年：${b.annual.ganZhi}（${b.annual.zodiac}）`,
    `— https://fortune.sunchiang.eu.cc`,
  ].join('\n');
  try {
    await navigator.clipboard.writeText(text);
    const btn = document.getElementById('copySummaryBtn');
    const old = btn.textContent;
    btn.textContent = '已複製摘要';
    setTimeout(() => { btn.textContent = old; }, 1600);
  } catch {
    alert(text);
  }
}

/* ==================== Almanac ==================== */

async function runAlmanacSearch() {
  const btn = document.getElementById('almSubmitBtn');
  const listEl = document.getElementById('almanacList');
  btn.disabled = true;
  btn.textContent = '正在比對傳統通書與假日…';
  pulseCosmos(1.2);
  try {
    const res = await api('/api/almanac/search', {
      method: 'POST',
      body: JSON.stringify({
        from: document.getElementById('almFrom').value,
        to: document.getElementById('almTo').value,
        event: state.almanacEvent,
        max: 20,
        natal: {
          year: [...state.almYearSet],
          day: [...state.almDaySet],
          femaleYear: document.getElementById('almFemaleYear').value || null,
        },
      }),
    });
    state.almanacReport = res.report;
    const c = res.report.counts || {};
    const topCount = (c['candidate-dual-almanac'] || 0) + (c['candidate-proxy-only'] || 0) + (c['candidate-single-source'] || 0);
    const reviewCount = c['needs-review'] || 0;
    document.getElementById('almanacSummary').textContent = `共檢視 ${res.report.checkedDays} 日 · 佳選吉日 ${topCount} 日 · 參考次選 ${reviewCount} 日`;

    listEl.innerHTML = res.report.ranked
      .map((x) => {
        const sm = SCOPE_LABELS[x.scope] || { text: x.scope, cls: 'status-warn' };
        const p = x.evidence.primary;
        const i = x.evidence.independent;
        const hols = (x.holiday.items || []).map((h) => h.name).join('、');
        const customFlags = (x.traditional?.customFlags || []).join('、');
        const yiList = (x.almanacDetail?.yi || []).slice(0, 7).join('、') || '諸事平平';
        const jiList = (x.almanacDetail?.ji || []).slice(0, 6).join('、') || '無重大禁忌';

        let verdictSummary = '';
        if (x.scope === 'excluded-direct-clash') {
          verdictSummary = '此日地支與所設生辰直接相沖，建議避開。';
        } else if (x.scope === 'candidate-dual-almanac') {
          verdictSummary = `通書與古籍皆列宜「${p.category}」，為本區間最穩妥之選。`;
        } else if (x.scope === 'candidate-proxy-only') {
          verdictSummary = '傳統通書與古籍皆呈正向，適合作為現代登記或搬遷參考。';
        } else if (x.scope === 'disputed-source-conflict') {
          verdictSummary = `不同派別看法相反（現代通書與古典協紀一宜一忌），講究傳統者建議換日。`;
        } else if (x.scope === 'rejected-both-avoid' || x.scope === 'rejected-single-avoid') {
          verdictSummary = `當日黃曆明列忌「${p.category}」，不建議安排。`;
        } else if (p.yi && !p.ji) {
          verdictSummary = `現代通書列宜「${p.category}」，古典協紀則視為平日無忌，可視行程彈性選用。`;
        } else if (i.available && i.yi && !i.ji) {
          verdictSummary = `古典協紀列宜「${i.category}」，現代通書視為平日無忌。`;
        } else {
          verdictSummary = '當日屬平常日，無特別加分亦無直接相沖。';
        }

        const extraNotes = [];
        if (customFlags) extraNotes.push(`民間備註：${customFlags}`);
        if (x.traditional?.natal?.parentsYearClashes?.length) extraNotes.push('沖父母年支');
        if (x.traditional?.taiwanDaliMonth?.monthMatches === false) extraNotes.push('非女命傳統大利月');
        if (x.advanceRegistryDates?.length) extraNotes.push(`戶政可提前於 ${x.advanceRegistryDates.join('、')} 預約`);

        return `
          <article class="day-card">
            <div class="day-head">
              <div>
                <div class="mono" style="font-size:17px;color:#ffffff;">${esc(x.date)}（週${esc(x.weekday)}）</div>
                <div class="quiet-note" style="margin-top:3px;">農曆 ${esc(x.lunar.display)} ｜ ${esc(x.pillars.day)}日（${esc(x.traditional.xieji.establish)}日・${esc(x.traditional.xieji.daySpirit)}）｜ 沖${esc(x.almanacDetail.clashZodiac)}</div>
              </div>
              <span class="day-status ${sm.cls}">${esc(sm.text)}</span>
            </div>
            <div class="almanac-yiji">
              <div class="yiji-row"><span class="yiji-tag yi">宜</span><span style="color:#dde3ee;">${esc(yiList)}</span></div>
              <div class="yiji-row"><span class="yiji-tag ji">忌</span><span style="color:var(--ink-soft);">${esc(jiList)}</span></div>
            </div>
            <div class="verdict-note">
              <div>${esc(verdictSummary)}</div>
              ${hols ? `<div style="color:var(--jade);margin-top:4px;">假日資訊：${esc(hols)}</div>` : ''}
              ${extraNotes.length ? `<div style="color:var(--amber);margin-top:4px;">${esc(extraNotes.join(' ｜ '))}</div>` : ''}
            </div>
            <div style="margin-top:12px;">
              <button type="button" class="text-link alm-hours-btn" data-date="${esc(x.date)}">查看當日十二時辰吉凶</button>
              <div class="hidden" id="alm-hrs-${esc(x.date)}"></div>
            </div>
          </article>
        `;
      })
      .join('');

    listEl.querySelectorAll('.alm-hours-btn').forEach((b) => {
      b.addEventListener('click', () => toggleAlmanacHours(b));
    });
  } catch (err) {
    listEl.innerHTML = `<div class="sheet">查詢失敗：${esc(err.message)}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = '查尋吉日';
  }
}

async function toggleAlmanacHours(btn) {
  const date = btn.dataset.date;
  const box = document.getElementById(`alm-hrs-${date}`);
  if (!box.classList.contains('hidden')) {
    box.classList.add('hidden');
    btn.textContent = '查看當日十二時辰吉凶';
    return;
  }
  box.classList.remove('hidden');
  btn.textContent = '收合十二時辰';
  if (box.dataset.loaded) return;
  box.innerHTML = '<p class="quiet-note">載入當日吉時中…</p>';
  try {
    const natal = [...state.almYearSet, ...state.almDaySet].join(',');
    const res = await api(`/api/almanac/hours?date=${encodeURIComponent(date)}&event=${encodeURIComponent(state.almanacEvent)}&natal=${encodeURIComponent(natal)}`);
    box.innerHTML = `<div class="hours-list">${res.data.hours
      .map(
        (h) => `
        <div class="hour-item ${h.isAuspicious ? 'good' : ''}">
          <strong style="color:#ffffff;">${esc(h.label)} · ${esc(h.ganZhi)}（${esc(h.luck)}）</strong>
          <div class="mono" style="color:var(--ink-soft);margin-top:2px;">${esc(h.range)} ｜ 沖${esc(h.clashZodiac)}</div>
          <div style="margin-top:4px;color:var(--jade);">宜：${esc(h.yi.slice(0, 4).join('、') || '無')}</div>
        </div>
      `
      )
      .join('')}</div>`;
    box.dataset.loaded = '1';
  } catch (err) {
    box.innerHTML = `<p class="quiet-note">${esc(err.message)}</p>`;
  }
}

/* ==================== Kinetic Hexagram Divination ==================== */

let activeCast;

function castLines(bits, moving) {
  if (!Array.isArray(bits) || bits.length !== 6 || bits.some(b => b !== 0 && b !== 1)
      || !Number.isInteger(moving) || moving < 1 || moving > 6) {
    throw new Error('卦象資料不完整，請重新起卦。');
  }
  return bits.map((bit, i) => {
    const changes = moving === i + 1;
    // Each coin contributes two points, plus one for the inscribed side.
    const points = changes ? (bit ? 9 : 6) : (bit ? 7 : 8);
    const faces = [0, 1, 2].map(j => Number((j + i) % 3 < points - 6));
    const name = (changes ? '老' : '少') + (bit ? '陽' : '陰');
    return { faces, bit, changes, name, points };
  });
}

function createCastPainter(canvas) {
  const ctx = canvas.getContext('2d');
  const tau = Math.PI * 2;
  const gold = '#e4c080';
  const circle = (c, r, color, width = 0, x = 0, y = 0) => {
    c.beginPath();
    c.arc(x, y, r, 0, tau);
    if (width) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
    } else {
      c.fillStyle = color;
      c.fill();
    }
  };
  // Cache engraving and light gradients at twice the design resolution.
  function layer(size, paint) {
    const image = document.createElement('canvas');
    image.width = image.height = size * 2;
    const c = image.getContext('2d');
    c.translate(size, size);
    c.scale(2, 2);
    paint(c);
    return () => ctx.drawImage(image, -size / 2, -size / 2, size, size);
  }
  const dial = layer(340, c => {
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, 161);
    ['#725b39', '#23262a', '#0b1019', '#19191b', '#080a0f'].forEach((v, i) => glow.addColorStop(i / 4, v));
    circle(c, 161, glow);
    [31, 40, 101, 105, 134, 137, 157, 160].forEach((r, i) =>
      circle(c, r, i % 2 ? '#a38654' : '#695538', i % 2 ? 0.9 : 0.6));
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '19px "Segoe UI Symbol", serif';
    c.shadowColor = '#f4b85399';
    c.shadowBlur = 12;
    for (const symbol of '☰☱☲☳☴☵☶☷') {
      c.fillStyle = gold;
      c.fillText(symbol, 0, -119);
      c.rotate(tau / 16);
      circle(c, 1.6, gold, 0, 0, -120);
      c.rotate(tau / 16);
    }
    circle(c, 24, '#12151b');
    c.beginPath();
    c.arc(0, 0, 24, -Math.PI / 2, Math.PI / 2);
    c.arc(0, 12, 12, Math.PI / 2, -Math.PI / 2);
    c.arc(0, -12, 12, Math.PI / 2, -Math.PI / 2, true);
    c.fillStyle = '#c8a66e';
    c.fill();
    circle(c, 3, '#12151b', 0, 0, -12);
    circle(c, 3, gold, 0, 0, 12);
  });
  const ring = layer(340, c => {
    for (let i = 0; i < 180; i++) {
      const major = i % 15 === 0;
      c.fillStyle = major ? '#ffe4ac' : '#c8a56899';
      c.fillRect(-0.5, -154, major ? 1.5 : 0.8, major ? 13 : i % 5 ? 4 : 8);
      if (major) circle(c, 1.7, gold, 0, 0, -160);
      c.rotate(tau / 180);
    }
  });
  const coins = [0, 1].map(face => layer(68, c => {
    const metal = c.createLinearGradient(-21, -26, 23, 28);
    const colors = face ? ['#fff1b5','#b47734','#ebba67','#815021','#ffd58b']
      : ['#b3ae80','#28514d','#486b61','#10292b','#94794a'];
    colors.forEach((v, i) => metal.addColorStop(i / 4, v));
    circle(c, 32, metal);
    c.save();
    c.clip();
    for (let i = -31; i < 32; i++) {
      c.fillStyle = i % 3 ? '#fff5ce17' : '#180d0726';
      c.fillRect(-32, i, 64, 0.4);
    }
    c.restore();
    const ink = face ? '#49280f' : '#e0bc7e';
    circle(c, 31, '#ffdb92', 1.4);
    circle(c, 28, '#402a17', 1.6);
    circle(c, 26.5, '#ffe0a4aa', 0.7);
    circle(c, 12, ink, 0.9);
    c.strokeStyle = ink;
    c.lineWidth = 1.5;
    c.strokeRect(-8, -8, 16, 16);
    c.clearRect(-7, -7, 14, 14);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'bold 12px "PMingLiU", serif';
    c.fillStyle = ink;
    if (face) {
      ['乾','坤','通','寶'].forEach((v, i) => c.fillText(v, [0,0,19,-19][i], [-19,19,0,0][i]));
    } else {
      for (let i = 0; i < 2; i++) {
        c.beginPath();
        c.moveTo(-22, -5);
        c.bezierCurveTo(-9, -28, 10, -26, 19, -10);
        c.bezierCurveTo(24, 2, 11, 5, 14, -5);
        c.moveTo(-16, -6);
        c.quadraticCurveTo(-4, -22, 10, -13);
        c.stroke();
        c.rotate(Math.PI);
      }
    }
  }));
  const shadow = layer(100, c => {
    const g = c.createRadialGradient(0, 0, 22, 0, 0, 49);
    g.addColorStop(0, '#000c');
    g.addColorStop(1, '#0000');
    circle(c, 49, g);
  });
  const halos = ['114,207,255', '255,209,107'].map(rgb => layer(126, c => {
    const glow = c.createRadialGradient(0, 0, 28, 0, 0, 62);
    glow.addColorStop(0, 'rgba(' + rgb + ',0.85)');
    glow.addColorStop(1, 'rgba(' + rgb + ',0)');
    circle(c, 62, glow);
  }));
  function impact(age, moving) {
    if (age < 0 || age >= 1) return;
    ctx.save();
    ctx.globalAlpha = (1 - age) * (moving ? 1 : 0.65);
    const color = moving ? '#ffd16b' : '#72cfff';
    halos[Number(moving)]();
    circle(ctx, 30 + 32 * age, color, 1.5);
    for (let k = 0; k < (moving ? 22 : 11); k++) {
      const a = k * 2.4;
      const r = 32 + (18 + k % 6 * 5) * age;
      circle(ctx, 1.1, gold, 0, Math.cos(a) * r, Math.sin(a) * r + 12 * age * age);
    }
    ctx.restore();
  }
  return (time, lines, index, elapsed, still) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (!w || !h) return;
    const scale = Math.min(w, h) / 340;
    ctx.setTransform(scale, 0, 0, scale, w / 2, h / 2);
    ctx.clearRect(-w / (2 * scale), -h / (2 * scale), w / scale, h / scale);
    dial();
    ctx.save();
    ctx.rotate(-time * 0.00016);
    ring();
    ctx.restore();
    const line = lines?.[index];
    const poses = [0, 1, 2].map(j => {
      const a = tau * j / 3 - Math.PI / 2;
      const start = lines?.[index - 1]?.faces[j] ?? (j === 1 ? 0 : 1);
      const end = line?.faces[j] ?? start;
      const flight = 268 + j * 10;
      const t = Math.min(1, elapsed / flight);
      const after = elapsed - flight;
      // Constant gravity. Restitution 0.26 scales airtime and squares into height.
      const bounce = Math.max(0, Math.min(1, after / (flight * 0.26)));
      const arc = 4 * t * (1 - t);
      const rebound = 4 * bounce * (1 - bounce);
      const hover = still ? 0 : 7 + 3 * Math.sin(time / 310 + j);
      const lift = index === 0 ? hover * (1 - t) : 0;
      const z = line ? lift + (j ? 63 : 34) * (arc + rebound * 0.26 ** 2) : hover;
      const angle = line ? Math.PI * (2 + (start !== end ? 1 : 0)) * t + rebound * 0.22 : hover * 0.035;
      const tilt = Math.cos(angle);
      const side = tilt < 0 ? 1 - start : start;
      return { j, a, after, arc, hover, z, angle, tilt, side };
    });
    for (const p of poses) {
      ctx.save();
      ctx.translate(65 * Math.cos(p.a), 65 * Math.sin(p.a));
      ctx.save();
      ctx.globalAlpha = 1 - p.z / 85;
      ctx.translate(2, 5 + p.z * 0.1);
      ctx.scale(1 + p.z / 125, 0.86 + p.z / 140);
      shadow();
      ctx.restore();
      if (line && !still) impact(p.after / 190, line.changes);
      ctx.restore();
    }
    for (const p of poses) {
      ctx.save();
      ctx.translate(65 * Math.cos(p.a), 65 * Math.sin(p.a));
      ctx.translate(p.arc * (p.j === 1 ? 14 : -12), -p.z);
      ctx.scale(1 + p.z / 225, 1 + p.z / 225);
      // Rotate the flip axis in the XY plane, then project the tilted disc.
      const axis = p.a + (line ? p.arc * 0.6 : time / 850);
      const spin = -axis + (line ? p.arc * (p.j - 1) : p.hover * 0.025);
      ctx.rotate(axis);
      const depth = 2 + 5 * Math.abs(Math.sin(p.angle));
      for (let k = depth; k > 0; k -= 1) {
        ctx.save();
        ctx.translate(0, k);
        ctx.scale(1, Math.max(0.025, Math.abs(p.tilt)));
        ctx.rotate(spin);
        ctx.beginPath();
        ctx.arc(0, 0, 32, 0, tau);
        ctx.rect(-7, -7, 14, 14);
        ctx.fillStyle = k < 2 ? '#ba8447' : '#643e22';
        ctx.fill('evenodd');
        ctx.restore();
      }
      ctx.scale(1, Math.abs(p.tilt));
      ctx.rotate(spin);
      coins[p.side]();
      ctx.restore();
    }
  };
}

async function runDrawLot() {
  const btn = document.getElementById('drawLotBtn');
  const qText = document.getElementById('lotQuestion').value.trim();
  const stage = document.getElementById('lotCastStage');
  const card = document.getElementById('lotResultCard');
  const badge = document.getElementById('castStepBadge');
  const sub = document.getElementById('castSubText');
  const liveLines = document.getElementById('castLiveLines');
  const count = document.getElementById('castCount');
  activeCast?.abort();
  const controller = new AbortController();
  activeCast = controller;
  const { signal } = controller;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame, timer, observer;
  const cancel = () => controller.abort();
  window.addEventListener('pagehide', cancel, { once: true });
  try {
    btn.disabled = true;
    btn.textContent = '擲錢定象中…';
    card.classList.add('hidden');
    stage.classList.remove('hidden');
    badge.textContent = '感應天象中…';
    count.textContent = '00 / 06';
    sub.textContent = '自初爻起，逐爻定象';
    const rows = [...'初二三四五上'].map(title => {
      const row = document.createElement('li');
      row.textContent = title;
      return row;
    });
    liveLines.replaceChildren(...rows);
    if (!reduced) pulseCosmos(2.2);
    stage.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth', block: 'nearest' });
    const paint = createCastPainter(document.getElementById('castCanvas'));
    const res = await new Promise((resolve, reject) => {
      let result, lines, started, settled = 0;
      const origin = performance.now();
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      function coinFormula(points) {
        if (points === 9) return { combo: '三字', math: '3+3+3=9', glyph: '━━ 動' };
        if (points === 7) return { combo: '一字二背', math: '3+2+2=7', glyph: '━━' };
        if (points === 8) return { combo: '二字一背', math: '3+3+2=8', glyph: '━ ━' };
        return { combo: '三背', math: '2+2+2=6', glyph: '━ ━ 動' };
      }
      function settle(i) {
        const { bit, changes, name, points } = lines[i];
        const label = rows[i].textContent + '爻';
        const f = coinFormula(points);
        rows[i].className = 'settled' + (changes ? ' moving' : '') + (bit ? '' : ' yin');
        rows[i].setAttribute('aria-label', label + name + (changes ? '動' : ''));
        badge.textContent = label + '定象 · ' + name + (changes ? '（動）' : '');
        count.textContent = '0' + (i + 1) + ' / 06';
        sub.textContent = i === 5
          ? `${f.combo}（${f.math}）→ ${name}${changes ? '動爻' : ''} · 六爻定象完成`
          : `${f.combo}（${f.math}）→ ${name}${changes ? '動爻（翻變）' : ''} ${f.glyph}`;
      }
      function tick(now) {
        if (signal.aborted) return;
        try {
          const ms = lines ? Math.max(0, now - started) : 0;
          const index = Math.min(5, Math.floor(ms / 450));
          const elapsed = ms - index * 450;
          paint(now - origin, lines, index, elapsed, false);
          if (lines) {
            while (settled < 6 && ms >= settled * 450 + 365) settle(settled++);
            if (settled === index) rows[index].classList.add('current');
            if (ms >= 3000) return resolve(result);
          }
          frame = requestAnimationFrame(tick);
        } catch (error) {
          reject(error);
        }
      }
      if (reduced) {
        observer = new ResizeObserver(() => paint(0, lines, 5, 450, true));
        observer.observe(stage);
        paint(0, null, 0, 0, true);
      } else {
        frame = requestAnimationFrame(tick);
      }
      api('/api/divination/draw', {
        method: 'POST', signal,
        body: JSON.stringify({ topic: 'overview', question: qText, deviceId: state.deviceId }),
      }).then(response => {
        if (signal.aborted) return;
        result = response;
        lines = castLines(result.data.hexagram?.bits, result.data.movingYao?.index);
        started = performance.now();
        if (reduced) {
          lines.forEach((_, i) => settle(i));
          paint(0, lines, 5, 450, true);
          timer = setTimeout(() => resolve(result), 280);
        }
      }).catch(reject);
    });
    if (signal.aborted) return;
    state.lastLot = res.data;
    const h = res.data.hexagram;
    const t = res.data.transformedHexagram || null;
    const movingIdx = res.data.movingYao?.index || 0;
    const movingLabel = res.data.movingYao?.label || '';

    const renderBits = (bits, highlightIdx = 0) =>
      (bits || [1, 0, 1, 0, 1, 1])
        .map((bit, i) => {
          const delay = `${i * 55}ms`;
          const cls = i + 1 === highlightIdx ? 'yao-bar moving' : 'yao-bar';
          return bit === 1
            ? `<div class="yao-row" style="animation-delay:${delay};"><span class="${cls}"></span></div>`
            : `<div class="yao-row" style="animation-delay:${delay};"><span class="${cls}"></span><span class="${cls}"></span></div>`;
        })
        .join('');

    const dualHexHtml = t
      ? `<div class="hex-dual-row">
           <div class="hex-dual-col">
             <div class="hexagram-lines" aria-label="本卦六爻">${renderBits(h.bits, movingIdx)}</div>
             <div class="quiet-note" style="margin:0;">本卦（現況）</div>
             <div class="serif" style="font-size:20px;font-weight:600;color:#ffffff;margin-top:2px;">${esc(h.name)}</div>
             <div style="font-size:11.5px;color:var(--cyan);">${esc(h.level)} · ${esc(movingLabel)}</div>
           </div>
           <div class="hex-dual-arrow" aria-hidden="true">→</div>
           <div class="hex-dual-col">
             <div class="hexagram-lines" aria-label="變卦六爻">${renderBits(t.bits, 0)}</div>
             <div class="quiet-note" style="margin:0;">變卦（走向）</div>
             <div class="serif" style="font-size:20px;font-weight:600;color:#ffffff;margin-top:2px;">${esc(t.name)}</div>
             <div style="font-size:11.5px;color:var(--amber);">${esc(t.level)}</div>
           </div>
         </div>`
      : `<div class="hexagram-lines" aria-label="六爻卦象">${renderBits(h.bits, movingIdx)}</div>`;

    const directBlock = res.data.directAnswer
      ? `<div class="lot-direct-box">
           <div class="lot-direct-q">針對你問的「${esc(res.data.question)}」</div>
           <div class="reading-prose">${renderMarkdown(res.data.directAnswer)}</div>
         </div>`
      : `<div class="reading-prose">
           ${res.data.quotaNote ? `<blockquote>${esc(res.data.quotaNote)}</blockquote>` : ''}
           <p>${esc(res.data.focusedAdvice)}</p>
           <p><strong>今日建議行動：</strong>${esc(h.action)}</p>
         </div>`;

    const castRecord = castLines(h.bits, movingIdx || 1);
    const yaoNames = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'];
    const castAuditHtml = castRecord.map((item, idx) => {
      const info = item.points === 9
        ? { combo: '三字', math: '3+3+3=9', glyph: '━━ 轉陰' }
        : item.points === 7
          ? { combo: '一字二背', math: '3+2+2=7', glyph: '━━' }
          : item.points === 8
            ? { combo: '二字一背', math: '3+3+2=8', glyph: '━ ━' }
            : { combo: '三背', math: '2+2+2=6', glyph: '━ ━ 轉陽' };
      return `<div class="cast-audit-row${item.changes ? ' is-moving' : ''}">
        <span>${yaoNames[idx]} · ${info.combo}</span>
        <span class="cast-audit-math">${info.math} → ${item.name} ${info.glyph}</span>
      </div>`;
    }).join('');

    const explainDrawerHtml = t
      ? `<details class="chart-drawer" style="margin-top:12px;">
           <summary style="font-size:13.5px;">六擲銅錢紀錄與卦象圖解</summary>
           <div class="drawer-body" style="font-size:13px;color:var(--ink-soft);line-height:1.7;">
             <div>古法「金錢卦」以三枚銅錢連擲六次（<strong>金字面 3 點、青銅背 2 點</strong>），由下往上決定本卦六爻與動爻：</div>
             <div class="cast-audit-list">${castAuditHtml}</div>
             <div><strong style="color:#57c1ff;">實線（━━）為陽爻</strong>：主動、開創、推進；<strong style="color:#57c1ff;">斷線（━ ━）為陰爻</strong>：承接、沉澱、守成。</div>
             <div style="margin-top:6px;"><strong style="color:#ffc533;">金色線為「${esc(movingLabel)}」</strong>：代表整件事的轉折核心——${esc(res.data.movingYao?.positionNote || '')}</div>
             <div style="margin-top:6px;"><strong style="color:#ffffff;">本卦「${esc(h.name)}」→ 變卦「${esc(t.name)}」</strong>：將金色動爻陰陽翻轉後即得變卦，代表這件事往後的演變走向（${esc(String(t.verdict || '').replace(/[。！？]+$/, ''))}）。</div>
           </div>
         </details>`
      : '';

    stage.classList.add('hidden');
    card.classList.remove('hidden');
    card.innerHTML = `
      ${dualHexHtml}
      <div class="lot-verdict">${esc(h.verdict)}</div>
      ${directBlock}
      ${explainDrawerHtml}
      <div class="verdict-note" style="margin-top:14px;">${esc(res.data.ruleNote || '')}</div>
      <p class="quiet-note" style="margin-top:10px;">${esc(res.data.caveat)}</p>
      <div class="action-row">
        <button type="button" class="btn-outline" id="lotToBirthBtn">改排完整八字與紫微</button>
        <button type="button" class="btn-outline" id="lotRedrawBtn">換一個新問題起卦</button>
      </div>
    `;
    card.querySelector('#lotToBirthBtn').addEventListener('click', () => {
      state.selectedTopic = res.data.topic === 'love' ? 'love' : res.data.topic === 'career' ? 'career' : 'overview';
      showView('birth');
    });
    card.querySelector('#lotRedrawBtn').addEventListener('click', () => {
      document.getElementById('lotQuestion').value = '';
      card.classList.add('hidden');
      document.getElementById('lotQuestion').focus();
    });
    card.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth', block: 'nearest' });
  } catch (err) {
    if (!signal.aborted) alert(err.message);
  } finally {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    observer?.disconnect();
    window.removeEventListener('pagehide', cancel);
    controller.abort();
    if (activeCast === controller) {
      activeCast = null;
      stage.classList.add('hidden');
      btn.disabled = false;
      btn.textContent = '靜心起卦';
    }
  }
}

/* ==================== Synastry (Two-Person Compatibility) ==================== */

function openSynastryView() {
  if (state.bazi) {
    document.getElementById('synDateA').value = document.getElementById('birthDate').value;
    document.getElementById('synTimeA').value = document.getElementById('birthTime').value;
    const bc = document.getElementById('birthCity').value;
    if (bc) document.getElementById('synCityA').value = bc;
    state.synGenderA = state.gender;
    document.querySelectorAll('#synGenderA .segment-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.g === state.synGenderA);
    });
  }
  showView('synastry');
}

function initSynastryBindings() {
  document.getElementById('synRelationStrip').addEventListener('click', (e) => {
    const chip = e.target.closest('.event-chip');
    if (!chip) return;
    state.synastryRelation = chip.dataset.rel;
    document.querySelectorAll('#synRelationStrip .event-chip').forEach((c) => c.classList.toggle('active', c === chip));
  });

  document.getElementById('synGenderA').addEventListener('click', (e) => {
    const btn = e.target.closest('.segment-btn');
    if (!btn) return;
    state.synGenderA = btn.dataset.g;
    document.querySelectorAll('#synGenderA .segment-btn').forEach((b) => b.classList.toggle('active', b === btn));
  });

  document.getElementById('synGenderB').addEventListener('click', (e) => {
    const btn = e.target.closest('.segment-btn');
    if (!btn) return;
    state.synGenderB = btn.dataset.g;
    document.querySelectorAll('#synGenderB .segment-btn').forEach((b) => b.classList.toggle('active', b === btn));
  });

  document.getElementById('synastryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await runSynastry();
  });
}

async function runSynastry() {
  const btn = document.getElementById('synSubmitBtn');
  btn.disabled = true;
  btn.textContent = '正在比對兩人本命盤…';
  pulseCosmos(1.8);
  try {
    const res = await api('/api/synastry', {
      method: 'POST',
      body: JSON.stringify({
        relationType: state.synastryRelation,
        personA: {
          name: document.getElementById('synNameA').value.trim(),
          date: document.getElementById('synDateA').value,
          time: document.getElementById('synTimeA').value,
          city: document.getElementById('synCityA').value || 'taipei',
          gender: state.synGenderA,
        },
        personB: {
          name: document.getElementById('synNameB').value.trim(),
          date: document.getElementById('synDateB').value,
          time: document.getElementById('synTimeB').value,
          city: document.getElementById('synCityB').value || 'taipei',
          gender: state.synGenderB,
        },
      }),
    });
    state.synastry = res.data;
    renderSynastryResult(res.data);
  } catch (err) {
    alert(`雙人合盤失敗：${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = '開啟雙人合盤';
  }
}

function renderSynastryResult(s) {
  const card = document.getElementById('synastryResultCard');
  const unlock = document.getElementById('deepUnlockCardSynastry');
  card.classList.remove('hidden');
  unlock.classList.remove('hidden');

  const toneBadge = (tone, label) => {
    const cls = tone === 'positive' ? 'status-ok' : tone === 'tension' ? 'status-clash' : 'status-warn';
    return `<span class="day-status ${cls}">${esc(label)}</span>`;
  };

  card.innerHTML = `
    <div class="score-hero">
      <div>
        <div style="font-size:12px;color:var(--cyan);margin-bottom:4px;">雙人合盤 · ${esc(s.relationLabel)}</div>
        <div style="font-size:19px;font-weight:600;color:#ffffff;">${esc(s.tier)}</div>
        <div class="quiet-note" style="margin-top:4px;">${esc(s.headline)}</div>
      </div>
      <div class="score-number tabular">${s.score}<span class="score-denom">/100</span></div>
    </div>

    <div class="synastry-pair-row">
      <div class="synastry-mini-card">
        <div style="color:var(--cyan);font-size:11.5px;font-weight:600;">你 · ${esc(s.personA.label)}</div>
        <div style="font-size:16px;font-weight:600;color:#ffffff;margin:4px 0;">${esc(s.personA.dayMaster)}日主（屬${esc(s.personA.zodiac)}）</div>
        <div class="mono" style="color:var(--ink-soft);font-size:12px;">${esc(s.personA.pillars.year)} ${esc(s.personA.pillars.month)} ${esc(s.personA.pillars.day)} ${esc(s.personA.pillars.hour)}</div>
        <div style="color:var(--ink-soft);margin-top:4px;">命宮：${esc(s.personA.mingStars.join('、') || '空宮')} ｜ 夫妻：${esc(s.personA.spouseStars.join('、') || '空宮')}</div>
      </div>
      <div class="synastry-mini-card">
        <div style="color:var(--jade);font-size:11.5px;font-weight:600;">對方 · ${esc(s.personB.label)}</div>
        <div style="font-size:16px;font-weight:600;color:#ffffff;margin:4px 0;">${esc(s.personB.dayMaster)}日主（屬${esc(s.personB.zodiac)}）</div>
        <div class="mono" style="color:var(--ink-soft);font-size:12px;">${esc(s.personB.pillars.year)} ${esc(s.personB.pillars.month)} ${esc(s.personB.pillars.day)} ${esc(s.personB.pillars.hour)}</div>
        <div style="color:var(--ink-soft);margin-top:4px;">命宮：${esc(s.personB.mingStars.join('、') || '空宮')} ｜ 夫妻：${esc(s.personB.spouseStars.join('、') || '空宮')}</div>
      </div>
    </div>

    <div class="synastry-breakdown">
      ${s.dimensions ? `
      <div class="dim-bars">
        <div class="dim-line"><span>核心磁場</span><div class="el-track"><div class="el-fill" style="width:${s.dimensions.magnetism}%;background:var(--cyan);"></div></div><span class="mono" style="text-align:right;color:#fff;">${s.dimensions.magnetism}</span></div>
        <div class="dim-line"><span>日常磨合</span><div class="el-track"><div class="el-fill" style="width:${s.dimensions.dailyHarmony}%;background:var(--jade);"></div></div><span class="mono" style="text-align:right;color:#fff;">${s.dimensions.dailyHarmony}</span></div>
        <div class="dim-line"><span>五行互補</span><div class="el-track"><div class="el-fill" style="width:${s.dimensions.complementarity}%;background:var(--amber);"></div></div><span class="mono" style="text-align:right;color:#fff;">${s.dimensions.complementarity}</span></div>
        <div class="dim-line"><span>${esc(s.analysis.ziwei?.focusName || '宮位')}協同</span><div class="el-track"><div class="el-fill" style="width:${s.dimensions.palaceSynergy}%;background:#c084fc;"></div></div><span class="mono" style="text-align:right;color:#fff;">${s.dimensions.palaceSynergy}</span></div>
      </div>` : ''}
      <div class="synastry-item">
        <div class="synastry-item-head">
          <strong style="color:#ffffff;">日主核心磁場</strong>
          ${toneBadge(s.analysis.dayMaster.score >= 80 ? 'positive' : s.analysis.dayMaster.score < 65 ? 'tension' : 'neutral', s.analysis.dayMaster.relation)}
        </div>
        <div>${esc(s.analysis.dayMaster.note)}</div>
      </div>
      ${s.analysis.ziwei ? `
      <div class="synastry-item">
        <div class="synastry-item-head">
          <strong style="color:#ffffff;">紫微${esc(s.analysis.ziwei.focusName)}互動</strong>
          ${toneBadge(s.analysis.ziwei.score >= 80 ? 'positive' : s.analysis.ziwei.score < 65 ? 'tension' : 'neutral', s.analysis.ziwei.tag)}
        </div>
        <div>${esc(s.analysis.ziwei.note)}</div>
      </div>` : ''}
      <div class="synastry-item">
        <div class="synastry-item-head">
          <strong style="color:#ffffff;">${esc(s.analysis.dayBranch.label)}</strong>
          ${toneBadge(s.analysis.dayBranch.tone, s.analysis.dayBranch.type)}
        </div>
        <div>${esc(s.analysis.dayBranch.note)}</div>
      </div>
      <div class="synastry-item">
        <div class="synastry-item-head">
          <strong style="color:#ffffff;">${esc(s.analysis.yearBranch.label)}</strong>
          ${toneBadge(s.analysis.yearBranch.tone, s.analysis.yearBranch.type)}
        </div>
        <div>${esc(s.analysis.yearBranch.note)}</div>
      </div>
      <div class="synastry-item">
        <div class="synastry-item-head">
          <strong style="color:#ffffff;">五行能量互補</strong>
          <span class="day-status status-ok">${esc(s.analysis.elements.bestComplement ? `補「${s.analysis.elements.bestComplement}」` : '同頻')}</span>
        </div>
        <div>${esc(s.analysis.elements.note)}</div>
      </div>
      <div class="verdict-note" style="border-color:rgba(255,197,51,0.3);color:#ffe399;">
        <strong>實話避雷提醒：</strong>${esc(s.analysis.frictionTip)}
      </div>
    </div>

    <div class="action-row">
      <button type="button" class="btn-outline" id="downloadSynCardBtn">產生雙人合盤圖卡（存相簿）</button>
      <button type="button" class="btn-outline" id="copySynSummaryBtn">複製合盤摘要</button>
    </div>
    <p class="quiet-note">${esc(s.caveat)}</p>
  `;

  card.querySelector('#downloadSynCardBtn').addEventListener('click', downloadSynastryShareCard);
  card.querySelector('#copySynSummaryBtn').addEventListener('click', copySynastrySummary);
  const synLead = document.getElementById('synPreviewLead');
  if (synLead) {
    synLead.textContent = `已鎖定「${s.personA.label}（${s.personA.dayMaster}日主）× ${s.personB.label}（${s.personB.dayMaster}日主）」${s.score} 分真實盤面，偵測到配偶宮【${s.analysis.dayBranch.type}】與【${s.analysis.dayMaster.relation}】的深層相處死穴——輸入解鎖碼即可即時生成雙人實話報告：`;
  }
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function downloadSynastryShareCard() {
  const s = state.synastry;
  if (!s) return;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#06070A';
  ctx.fillRect(0, 0, 1080, 1350);

  // Dual overlapping orbital rings
  ctx.strokeStyle = 'rgba(87, 193, 255, 0.22)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(430, 380, 190, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(89, 212, 153, 0.22)';
  ctx.beginPath();
  ctx.arc(650, 380, 190, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(52, 52, 976, 1246);

  ctx.fillStyle = '#57C1FF';
  ctx.beginPath();
  ctx.arc(110, 126, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 30px "Space Grotesk", "Noto Sans TC", sans-serif';
  ctx.fillText('歲時星曆 · 雙人合盤', 136, 136);
  ctx.fillStyle = '#59D499';
  ctx.font = '500 24px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(s.relationLabel, 972, 136);
  ctx.textAlign = 'left';

  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 132px "IBM Plex Mono", monospace';
  ctx.fillText(`${s.score}`, 540, 415);
  ctx.fillStyle = '#57C1FF';
  ctx.font = '600 38px "Noto Sans TC", sans-serif';
  ctx.fillText(s.tier, 540, 480);

  ctx.fillStyle = '#DDE3EE';
  ctx.font = '500 28px "Noto Sans TC", sans-serif';
  ctx.fillText(s.headline, 540, 560);
  ctx.textAlign = 'left';

  // Two person panels (NO birth dates!)
  const drawPerson = (x, label, p, accent) => {
    ctx.fillStyle = '#0E1014';
    ctx.fillRect(x, 630, 424, 240);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, 630, 424, 240);
    ctx.fillStyle = accent;
    ctx.font = '600 22px "Noto Sans TC", sans-serif';
    ctx.fillText(label, x + 28, 676);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 40px "Noto Serif TC", Georgia, serif';
    ctx.fillText(`${p.dayMaster}日主 · 屬${p.zodiac}`, x + 28, 738);
    ctx.fillStyle = '#AEB5C2';
    ctx.font = '400 24px "Noto Sans TC", sans-serif';
    ctx.fillText(`命宮：${p.mingStars.join('、') || '空宮'}`, x + 28, 792);
    ctx.fillText(`夫妻：${p.spouseStars.join('、') || '空宮'}`, x + 28, 834);
  };
  drawPerson(100, `你 · ${s.personA.label}`, s.personA, '#57C1FF');
  drawPerson(556, `對方 · ${s.personB.label}`, s.personB, '#59D499');

  // Key signals
  ctx.fillStyle = '#727987';
  ctx.font = '500 22px "Noto Sans TC", sans-serif';
  ctx.fillText('雙方契合重點', 100, 940);
  const bullets = [
    `日主互動：${s.analysis.dayMaster.relation}`,
    `配偶宮（日支）：${s.analysis.dayBranch.type} ｜ 生肖年支：${s.analysis.yearBranch.type}`,
    `五行互補：${s.analysis.elements.bestComplement ? `能量互補「${s.analysis.elements.bestComplement}」` : '步調同頻穩定'}`,
  ];
  ctx.fillStyle = '#DDE3EE';
  ctx.font = '400 26px "Noto Sans TC", sans-serif';
  bullets.forEach((line, idx) => {
    ctx.fillText(`• ${line}`, 100, 994 + idx * 46);
  });

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.beginPath();
  ctx.moveTo(100, 1146);
  ctx.lineTo(980, 1146);
  ctx.stroke();

  ctx.fillStyle = '#727987';
  ctx.font = '400 22px "Noto Sans TC", sans-serif';
  ctx.fillText('已自動隱去雙方出生年月日時，保護個人隱私。', 100, 1198);
  ctx.fillStyle = '#57C1FF';
  ctx.font = '500 24px "IBM Plex Mono", monospace';
  ctx.fillText('fortune.sunchiang.eu.cc/#synastry', 100, 1244);

  openShareCardModal(canvas, `astrolabe-synastry-${s.score}.png`, `雙人合盤圖卡（${s.score} 分）`);
}

async function copySynastrySummary() {
  const s = state.synastry;
  if (!s) return;
  const text = [
    `【歲時星曆雙人合盤｜${s.relationLabel}】`,
    `契合指數：${s.score} / 100（${s.tier}）`,
    `組合：${s.personA.label}（${s.personA.dayMaster}日主）× ${s.personB.label}（${s.personB.dayMaster}日主）`,
    `核心磁場：${s.analysis.dayMaster.relation}｜配偶宮 ${s.analysis.dayBranch.type}｜生肖 ${s.analysis.yearBranch.type}`,
    `— 來測測我們的星盤契合度：https://fortune.sunchiang.eu.cc/#synastry`,
  ].join('\n');
  try {
    await navigator.clipboard.writeText(text);
    const btn = document.getElementById('copySynSummaryBtn');
    const old = btn.textContent;
    btn.textContent = '已複製摘要';
    setTimeout(() => { btn.textContent = old; }, 1600);
  } catch {
    alert(text);
  }
}

/* ==================== One-Time Deep AI Report Unlock ==================== */

function applyMonetizationConfig(m) {
  if (!m) return;
  const priceText = m.paymentPriceLabel || 'NT$99 單次解鎖 · 免訂閱';
  const rp = document.getElementById('readingPriceLabel');
  const sp = document.getElementById('synPriceLabel');
  if (rp) rp.textContent = priceText;
  if (sp) sp.textContent = priceText;

  if (m.paymentCheckoutUrl) {
    ['readingCheckoutLink', 'synCheckoutLink'].forEach((id) => {
      const a = document.getElementById(id);
      if (a) {
        a.href = m.paymentCheckoutUrl;
        a.classList.remove('hidden');
      }
    });
  }
}

function downloadMarkdownFile(filename, content) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function initDeepUnlockBindings() {
  const INVITE_KEY = 'taiwan_fortune_invite_v1';

  // 1) If this visitor landed via a friend's ?ref=<inviteId> link, report genuine browser visit after 900ms
  const urlParams = new URLSearchParams(window.location.search);
  const incomingRef = String(urlParams.get('ref') || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (incomingRef && incomingRef.length >= 6 && incomingRef.length <= 16) {
    setTimeout(() => {
      api('/api/share/visit', {
        method: 'POST',
        body: JSON.stringify({ inviteId: incomingRef, deviceId: state.deviceId }),
      }).catch(() => {});
    }, 900);
    // Clean ?ref= from address bar so this visitor doesn't accidentally re-share the inviter's ref code
    try {
      const cleanUrl = window.location.pathname + (window.location.hash || '');
      window.history.replaceState(null, '', cleanUrl);
    } catch { /* ignore */ }
  }

  const syncInviteUi = (res, { codeId, statusId, checkBtnId, hintId }, silent = false) => {
    const codeInput = document.getElementById(codeId);
    const status = document.getElementById(statusId);
    const checkBtn = document.getElementById(checkBtnId);
    const hint = document.getElementById(hintId);
    if (!res || !res.ok) return;

    if (res.inviteId) {
      try { localStorage.setItem(INVITE_KEY, res.inviteId); } catch { /* ignore */ }
      if (checkBtn) checkBtn.classList.remove('hidden');
    }
    const clicks = Number(res.verifiedClicks || 0);
    const maxR = Number(res.maxRewards || 5);
    if (hint && res.inviteId) {
      hint.textContent = clicks > 0
        ? `已成功邀請 ${clicks} / ${maxR} 位新好友（專屬碼尚餘 ${res.remainingUses} 次可用；再邀新好友自動 +1）`
        : `專屬邀請連結已建立（目前 0 / ${maxR} 位造訪）· 須由不同網路與裝置的好友點開後自動發碼`;
    }
    if (res.code && codeInput) {
      if (!codeInput.value.trim() || codeInput.value.trim() === res.code) {
        codeInput.value = res.code;
      }
      if (!silent && status) {
        status.textContent = res.remainingUses > 0
          ? `已累計 ${clicks} 位好友造訪！已自動填入你的專屬解鎖碼（${res.code}，尚餘 ${res.remainingUses} 次），點「開啟詳批」即可開始。`
          : `你的免費邀請額度（${res.code}）目前已用完；再邀請 1 位新好友點開你的專屬連結，這組解鎖碼就會自動 +1 次（最多 ${maxR} 次）。`;
      }
    } else if (!silent && status && res.inviteId) {
      status.textContent = '專屬邀請連結已分享！待 1 位新好友點開連結後，回到此頁點「確認好友造訪進度」即自動帶入免費解鎖碼。';
    }
  };

  const targets = [
    { kind: 'reading', btnId: 'readingShareFreeBtn', checkBtnId: 'readingShareCheckBtn', hintId: 'readingShareHint', codeId: 'readingUnlockCode', statusId: 'readingUnlockStatus' },
    { kind: 'synastry', btnId: 'synShareFreeBtn', checkBtnId: 'synShareCheckBtn', hintId: 'synShareHint', codeId: 'synUnlockCode', statusId: 'synUnlockStatus' },
  ];

  const refreshAllInviteStatuses = async (silent = true) => {
    let savedId = '';
    try { savedId = localStorage.getItem(INVITE_KEY) || ''; } catch { /* ignore */ }
    try {
      const res = await api('/api/share/status', {
        method: 'POST',
        body: JSON.stringify({ inviteId: savedId, deviceId: state.deviceId }),
      });
      if (res.hasInvite) {
        targets.forEach((t) => syncInviteUi(res, t, silent));
      }
      return res;
    } catch {
      return null;
    }
  };

  // Auto-refresh invite progress on page load and whenever user returns from LINE/Messenger
  refreshAllInviteStatuses(true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      refreshAllInviteStatuses(true);
    }
  });

  const wireShareFree = (cfg) => {
    const btn = document.getElementById(cfg.btnId);
    const checkBtn = document.getElementById(cfg.checkBtnId);
    if (!btn) return;

    if (checkBtn) {
      checkBtn.addEventListener('click', async () => {
        const old = checkBtn.textContent;
        checkBtn.disabled = true;
        checkBtn.textContent = '查詢邀請進度中…';
        try {
          const res = await refreshAllInviteStatuses(false);
          if (res && (!res.hasInvite || !res.code)) {
            const st = document.getElementById(cfg.statusId);
            if (st) st.textContent = '尚未偵測到新好友點開連結（需由不同網路與裝置的好友造訪，自己開無痕不計次）；好友點開後再按此鈕即自動發碼。';
          }
        } finally {
          checkBtn.disabled = false;
          checkBtn.textContent = old;
        }
      });
    }

    btn.addEventListener('click', async () => {
      const status = document.getElementById(cfg.statusId);
      btn.disabled = true;
      const oldLabel = btn.textContent;

      try {
        btn.textContent = '產生專屬邀請連結中…';
        const inv = await api('/api/share/invite', {
          method: 'POST',
          body: JSON.stringify({ kind: cfg.kind, deviceId: state.deviceId }),
        });

        const shareUrl = inv.inviteUrl;
        const shareTitle = cfg.kind === 'synastry' ? '歲時星曆｜雙人合盤實測' : '歲時星曆｜台灣真太陽時八字紫微';
        const shareText =
          cfg.kind === 'synastry' && state.synastry
            ? `剛測完我們的八字與紫微雙人合盤（${state.synastry.score} 分・${state.synastry.tier}），免費又不存個資，你也來看看：`
            : '推薦「歲時星曆」，依台灣出生地校正真太陽時排八字與紫微，免費又不存個資：';

        if (navigator.share) {
          btn.textContent = '請選擇要分享的好友或社群…';
          await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
        } else {
          const fullText = `${shareText}\n${shareUrl}`;
          try { await navigator.clipboard.writeText(fullText); } catch { /* ignore */ }
          window.open(
            `https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`,
            '_blank',
            'noopener,noreferrer,width=560,height=640'
          );
        }

        targets.forEach((t) => syncInviteUi(inv, t, t.kind !== cfg.kind));
      } catch (err) {
        if (err && err.name === 'AbortError') {
          status.textContent = '已取消分享；將專屬連結傳給 1 位新好友點開，即可免費獲得 1 次深度詳批（多邀多得，最多 5 次）。';
        } else {
          status.textContent = `建立邀請失敗：${err.message || err}`;
        }
      } finally {
        btn.disabled = false;
        btn.textContent = oldLabel;
      }
    });
  };

  targets.forEach(wireShareFree);

  const wire = ({ kind, formId, codeId, qId, btnId, statusId, outId, copyId, dlId }) => {
    const form = document.getElementById(formId);
    if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = document.getElementById(codeId).value.trim();
      const userQuestion = document.getElementById(qId).value.trim();
      const btn = document.getElementById(btnId);
      const status = document.getElementById(statusId);
      const out = document.getElementById(outId);
      const copyBtn = document.getElementById(copyId);
      const dlBtn = document.getElementById(dlId);

      if (!code) {
        status.textContent = '請先輸入解鎖碼。';
        return;
      }

      btn.disabled = true;
      const oldText = btn.textContent;
      btn.textContent = '依盤撰寫詳批中…';
      status.textContent = '正在依你的本命盤逐章推演撰寫（約需 30 秒，請稍候片刻）…';
      pulseCosmos(1.6);

      try {
        const payload =
          kind === 'synastry'
            ? { unlockCode: code, synastry: state.synastry, userQuestion }
            : { unlockCode: code, bazi: state.bazi, ziwei: state.ziwei, topic: state.selectedTopic, userQuestion };

        const res = await api('/api/report/deep', {
          method: 'POST',
          body: JSON.stringify(payload),
        });

        out.innerHTML = renderMarkdown(res.report);
        out.classList.remove('hidden');
        if (copyBtn) copyBtn.classList.remove('hidden');
        if (dlBtn) dlBtn.classList.remove('hidden');
        if (kind === 'synastry') state.lastSynDeepReport = res.report;
        else state.lastDeepReport = res.report;

        status.textContent = `詳批已成篇（此碼尚餘 ${res.remainingUses} 次；可一鍵複製留存）。`;
        out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (err) {
        status.textContent = `無法解鎖：${err.message}`;
      } finally {
        btn.disabled = false;
        btn.textContent = oldText;
      }
    });

    const copyBtn = document.getElementById(copyId);
    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const md = kind === 'synastry' ? state.lastSynDeepReport : state.lastDeepReport;
        if (!md) return;
        try {
          await navigator.clipboard.writeText(md);
          const old = copyBtn.textContent;
          copyBtn.textContent = '已複製整份報告（可直接貼備忘錄）';
          setTimeout(() => { copyBtn.textContent = old; }, 2000);
        } catch {
          alert('瀏覽器未授權剪貼簿，請直接長按下方文字選取複製。');
        }
      });
    }

    const dlBtn = document.getElementById(dlId);
    if (dlBtn) {
      dlBtn.addEventListener('click', () => {
        const md = kind === 'synastry' ? state.lastSynDeepReport : state.lastDeepReport;
        if (!md) return;
        const name = kind === 'synastry' ? 'astrolabe-synastry-deep-report.txt' : `astrolabe-deep-report-${state.targetYear}.txt`;
        downloadMarkdownFile(name, md);
      });
    }
  };

  wire({
    kind: 'reading',
    formId: 'readingUnlockForm',
    codeId: 'readingUnlockCode',
    qId: 'readingUnlockQuestion',
    btnId: 'readingUnlockBtn',
    statusId: 'readingUnlockStatus',
    outId: 'readingDeepOutput',
    copyId: 'readingCopyDeepBtn',
    dlId: 'readingDownloadDeepBtn',
  });

  wire({
    kind: 'synastry',
    formId: 'synUnlockForm',
    codeId: 'synUnlockCode',
    qId: 'synUnlockQuestion',
    btnId: 'synUnlockBtn',
    statusId: 'synUnlockStatus',
    outId: 'synDeepOutput',
    copyId: 'synCopyDeepBtn',
    dlId: 'synDownloadDeepBtn',
  });
}

/* ==================== Optional Local AI Settings ==================== */

function initLocalAiBindings() {
  document.getElementById('llmBaseUrl').value = state.llm.baseUrl || '';
  document.getElementById('llmApiKey').value = state.llm.apiKey || '';
  document.getElementById('llmModel').value = state.llm.model || '';

  document.getElementById('toggleLocalAiBtn').addEventListener('click', () => {
    document.getElementById('localAiPanel').classList.toggle('hidden');
  });

  document.getElementById('detectModelsBtn').addEventListener('click', async () => {
    const note = document.getElementById('llmStatusNote');
    note.textContent = '偵測端點模型中…';
    try {
      const res = await api('/api/chat/models', {
        method: 'POST',
        body: JSON.stringify({
          baseUrl: document.getElementById('llmBaseUrl').value.trim(),
          apiKey: document.getElementById('llmApiKey').value.trim(),
        }),
      });
      document.getElementById('llmModelList').innerHTML = (res.models || []).map((m) => `<option value="${esc(m)}"></option>`).join('');
      if (res.models?.length && !document.getElementById('llmModel').value) {
        document.getElementById('llmModel').value = res.models[0];
      }
      note.textContent = `連線成功，找到 ${res.models?.length || 0} 個模型。`;
    } catch (err) {
      note.textContent = `偵測失敗：${err.message}`;
    }
  });

  document.getElementById('enableLlmBtn').addEventListener('click', () => {
    const cfg = {
      baseUrl: document.getElementById('llmBaseUrl').value.trim(),
      apiKey: document.getElementById('llmApiKey').value.trim(),
      model: document.getElementById('llmModel').value.trim(),
    };
    saveLlm(cfg);
    state.chatMode = 'llm';
    document.getElementById('toggleLocalAiBtn').textContent = `連接本機 AI 模型（目前：${cfg.model || 'AI 串流'}）`;
    document.getElementById('localAiPanel').classList.add('hidden');
  });

  document.getElementById('disableLlmBtn').addEventListener('click', () => {
    state.chatMode = 'offline';
    document.getElementById('toggleLocalAiBtn').textContent = '連接本機 AI 模型（目前：離線白話引擎）';
    document.getElementById('localAiPanel').classList.add('hidden');
  });
}

document.addEventListener('DOMContentLoaded', init);
