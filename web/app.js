'use strict';

const BRANCHES = [
  { b: '子', z: '鼠' }, { b: '丑', z: '牛' }, { b: '寅', z: '虎' }, { b: '卯', z: '兔' },
  { b: '辰', z: '龍' }, { b: '巳', z: '蛇' }, { b: '午', z: '馬' }, { b: '未', z: '羊' },
  { b: '申', z: '猴' }, { b: '酉', z: '雞' }, { b: '戌', z: '狗' }, { b: '亥', z: '豬' },
];

const TOPIC_PROMPTS = {
  love: { title: '感情與關係', question: '請解析我的感情互動模式與夫妻宮重點' },
  career: { title: '事業與轉折', question: '請分析我的事業發展方向與官祿宮特質' },
  wealth: { title: '財運與守成', question: '請看我的財運特質、理財風格與田宅庫位' },
  timing: { title: '流年與大運', question: '請解讀我目前的大運與選定流年運勢重點' },
  overview: { title: '命格總覽', question: '請給我整體命格總覽與核心性格優勢' },
};

const SCOPE_LABELS = {
  'candidate-dual-almanac': { text: '雙黃曆共識吉日', cls: 'status-ok' },
  'candidate-proxy-only': { text: '雙源正向（間接參考）', cls: 'status-ok' },
  'candidate-single-source': { text: '單源宜', cls: 'status-warn' },
  'needs-review': { text: '需人工覆核', cls: 'status-warn' },
  'disputed-source-conflict': { text: '兩套黃曆分歧', cls: 'status-warn' },
  'rejected-both-avoid': { text: '雙黃曆皆忌', cls: 'status-clash' },
  'rejected-single-avoid': { text: '單源忌', cls: 'status-clash' },
  'excluded-direct-clash': { text: '與生辰正沖排除', cls: 'status-clash' },
};

const EL_META = {
  wood: { label: '木', color: 'var(--el-wood)' },
  fire: { label: '火', color: 'var(--el-fire)' },
  earth: { label: '土', color: 'var(--el-earth)' },
  metal: { label: '金', color: 'var(--el-metal)' },
  water: { label: '水', color: 'var(--el-water)' },
};

const LLM_KEY = 'taiwan_fortune_llm_v3';

const state = {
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
};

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
  } catch {
    // ignore
  }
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
  document.querySelectorAll('.view').forEach((el) => {
    el.classList.toggle('active', el.id === `view-${viewId}`);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function initAdSense(cfg) {
  if (!cfg || !cfg.clientId || !cfg.slotId) return;
  const wrap = document.getElementById('adSlotReading');
  const body = document.getElementById('adSlotReadingBody');
  if (!wrap || !body) return;
  wrap.classList.remove('hidden');
  body.innerHTML = `<ins class="adsbygoogle" style="display:block" data-ad-client="${esc(cfg.clientId)}" data-ad-slot="${esc(cfg.slotId)}" data-ad-format="auto" data-full-width-responsive="true"></ins>`;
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
  renderBranchButtons('almYearBranches', state.almYearSet);
  renderBranchButtons('almDayBranches', state.almDaySet);

  // Navigation bindings
  document.getElementById('brandHomeBtn').addEventListener('click', () => showView('home'));
  document.getElementById('navDivinationBtn').addEventListener('click', () => showView('divination'));
  document.getElementById('navAlmanacBtn').addEventListener('click', () => showView('almanac'));
  document.getElementById('navMyChartBtn').addEventListener('click', () => showView('reading'));
  document.getElementById('homeQuickLotBtn').addEventListener('click', () => showView('divination'));
  document.getElementById('editBirthBtn').addEventListener('click', () => showView('birth'));

  document.querySelectorAll('[data-back]').forEach((btn) => {
    btn.addEventListener('click', () => showView(btn.dataset.back));
  });

  // Step 1 topic selection
  document.getElementById('topicList').addEventListener('click', (e) => {
    const row = e.target.closest('.topic-row');
    if (!row) return;
    const topic = row.dataset.topic;
    if (topic === 'almanac') {
      showView('almanac');
      if (!state.almanacReport) runAlmanacSearch();
      return;
    }
    state.selectedTopic = topic;
    const meta = TOPIC_PROMPTS[topic] || TOPIC_PROMPTS.overview;
    document.getElementById('birthStepHeading').textContent = `核對生辰，解讀${meta.title}`;
    if (state.bazi && state.ziwei) {
      openReadingForTopic(topic);
    } else {
      showView('birth');
    }
  });

  // Step 2 gender toggle & submit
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

  // Step 3 reading actions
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

  // Almanac form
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

  // Divination view
  document.getElementById('lotTopicStrip').addEventListener('click', (e) => {
    const chip = e.target.closest('.event-chip');
    if (!chip) return;
    state.lotTopic = chip.dataset.lotTopic;
    document.querySelectorAll('#lotTopicStrip .event-chip').forEach((c) => c.classList.toggle('active', c === chip));
  });
  document.getElementById('drawLotBtn').addEventListener('click', runDrawLot);

  // Local AI settings (only shown when !publicMode)
  initLocalAiBindings();

  // Fetch status & populate cities
  try {
    const st = await api('/api/status');
    state.publicMode = Boolean(st.publicMode);
    state.cities = st.cities || {};
    state.adsense = st.adsense || null;

    const citySel = document.getElementById('birthCity');
    citySel.innerHTML = Object.entries(state.cities)
      .map(([k, v]) => `<option value="${esc(k)}">${esc(v.name)} (${v.longitude}°E)</option>`)
      .join('');

    const modeNote =
      st.verificationMode === 'full-multi-engine'
        ? '五引擎交叉驗證就緒'
        : st.verificationMode === 'dual-almanac-no-sxtwl'
          ? '雙黃曆比對就緒'
          : '本機單源演算就緒';
    document.getElementById('engineModeNote').textContent = modeNote;

    if (!state.publicMode) {
      document.getElementById('localAiWrap').classList.remove('hidden');
    }
    initAdSense(state.adsense);

    if (window.location.hash === '#almanac') {
      showView('almanac');
      runAlmanacSearch();
    } else if (window.location.hash === '#lot') {
      showView('divination');
    }
  } catch {
    document.getElementById('engineModeNote').textContent = '伺服器連線異常';
  }
}

/* ==================== Birth -> Sync Profile & Reading ==================== */

async function computeProfileAndShowReading() {
  const btn = document.getElementById('birthSubmitBtn');
  btn.disabled = true;
  btn.textContent = '正在校正真太陽時並排盤…';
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
    btn.textContent = '展開我的命盤';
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
  document.getElementById('primaryReading').innerHTML = '<p class="quiet-note">整理排盤重點中…</p>';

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
    ['年柱', b.pillars.year],
    ['月柱', b.pillars.month],
    ['日主', b.pillars.day],
    ['時柱', b.pillars.hour],
  ];
  document.getElementById('pillarsStrip').innerHTML = cols
    .map(
      ([lbl, p]) => `
      <div>
        <div class="pillar-col-label">${lbl}</div>
        <div class="pillar-col-gz">${esc(p.ganZhi)}</div>
        <div class="pillar-col-sub">${esc(p.tenGod || '元神')}</div>
      </div>
    `
    )
    .join('');

  // Year switcher (2026 - 2030)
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
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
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
  document.getElementById('followupSendBtn').disabled = true;
  const thread = document.getElementById('chatThread');

  const userDiv = document.createElement('div');
  userDiv.className = 'turn-user';
  userDiv.textContent = question;
  thread.appendChild(userDiv);

  const botDiv = document.createElement('div');
  botDiv.className = 'turn-assistant reading-prose';
  botDiv.innerHTML = '<p class="quiet-note">推演回應中…</p>';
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
    <p class="quiet-note" style="margin:0 0 12px;">點擊任一宮位，將以深松綠標示其三方四正並檢視星曜明細。</p>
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
                <span class="tabular">${esc(p.heavenlyStem)}${esc(p.branch)}</span>
              </div>
            </button>
          `;
        })
        .join('')}
    </div>
    <div class="palace-focus-box">
      <strong>${esc(sel.name)}（${esc(sel.heavenlyStem)}${esc(sel.branch)}）${sel.isBodyPalace ? '・身宮' : ''}</strong>
      <div class="quiet-note" style="margin-top:4px;">大限 ${sel.decadal ? `${sel.decadal.range[0]}–${sel.decadal.range[1]} 歲` : '—'}</div>
      <div style="margin-top:8px;">主星：${sel.majorStars.map((s) => `${esc(s.name)}${s.brightness ? `(${esc(s.brightness)})` : ''}${s.mutagen ? `[化${esc(s.mutagen)}]` : ''}`).join('、') || '無主星（參照對宮借星）'}</div>
      <div style="margin-top:4px;">輔星：${sel.minorStars.map((s) => `${esc(s.name)}${s.mutagen ? `[化${esc(s.mutagen)}]` : ''}`).join('、') || '無'}</div>
    </div>
  `;

  body.querySelectorAll('.palace-tile').forEach((tile) => {
    tile.addEventListener('click', () => {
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
      const m = EL_META[k] || { label: k, color: 'var(--ink)' };
      const pct = Math.max(0, Math.min(100, Number(v) || 0));
      return `
        <div class="el-line tabular">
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
            <div style="font-size:11px;color:var(--ink-muted);">${c.startAge}–${c.endAge}歲</div>
            <div class="serif" style="font-size:18px;margin:2px 0;">${esc(c.ganZhi)}</div>
            <div style="font-size:11px;color:var(--ink-soft);">${c.startYear}</div>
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

/* ==================== Canvas Editorial Share Poster (No PII!) ==================== */

function downloadChartShareCard() {
  const b = state.bazi;
  const z = state.ziwei;
  if (!b || !z) return;

  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');

  // Warm linen paper ground
  ctx.fillStyle = '#F7F1E8';
  ctx.fillRect(0, 0, 1080, 1350);

  // Clean hairline frame
  ctx.strokeStyle = '#DDD5C7';
  ctx.lineWidth = 2;
  ctx.strokeRect(56, 56, 968, 1238);

  // Wordmark & Year
  ctx.fillStyle = '#1C1B1A';
  ctx.font = '600 32px "Noto Serif TC", Georgia, serif';
  ctx.fillText('歲時星曆', 108, 140);
  ctx.fillStyle = '#847D73';
  ctx.font = '400 24px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`${b.annual.year} ${b.annual.ganZhi}年`, 972, 138);
  ctx.textAlign = 'left';

  // Horizontal rule
  ctx.strokeStyle = '#E1DCD3';
  ctx.beginPath();
  ctx.moveTo(108, 178);
  ctx.lineTo(972, 178);
  ctx.stroke();

  // Editorial Headline
  const ming = z.chart.palaces.find((p) => p.name === '命宮');
  const mingStar = (ming?.majorStars || []).map((s) => s.name).join('・') || '空宮借對宮';
  ctx.fillStyle = '#1C1B1A';
  ctx.font = '300 64px "Noto Serif TC", Georgia, serif';
  ctx.fillText(`${b.dayMaster}日主 · ${z.chart.fiveElementsClass}`, 108, 290);

  ctx.fillStyle = '#5C5750';
  ctx.font = '400 30px "Noto Sans TC", sans-serif';
  ctx.fillText(`紫微命宮坐落 ${mingStar} ｜ 命主 ${z.chart.soul} ・ 身主 ${z.chart.body}`, 108, 355);

  // White matte card for Four Pillars
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(108, 420, 864, 240);
  ctx.strokeStyle = '#E1DCD3';
  ctx.strokeRect(108, 420, 864, 240);

  const pillars = [
    ['年柱', b.pillars.year],
    ['月柱', b.pillars.month],
    ['日主', b.pillars.day],
    ['時柱', b.pillars.hour],
  ];
  pillars.forEach(([lbl, p], idx) => {
    const cx = 108 + 108 + idx * 216;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#847D73';
    ctx.font = '400 22px "Noto Sans TC", sans-serif';
    ctx.fillText(lbl, cx, 476);
    ctx.fillStyle = '#1C1B1A';
    ctx.font = '400 58px "Noto Serif TC", Georgia, serif';
    ctx.fillText(p.ganZhi, cx, 558);
    ctx.fillStyle = '#224228';
    ctx.font = '500 22px "Noto Sans TC", sans-serif';
    ctx.fillText(p.tenGod || '元神', cx, 616);
  });
  ctx.textAlign = 'left';

  // Natal SiHua section
  ctx.fillStyle = '#5C5750';
  ctx.font = '500 24px "Noto Sans TC", sans-serif';
  ctx.fillText('生年四化焦點', 108, 748);

  const muts = z.chart.natalMutagens || [];
  muts.slice(0, 4).forEach((m, i) => {
    const y = 808 + i * 64;
    ctx.fillStyle = '#1C1B1A';
    ctx.font = '400 32px "Noto Serif TC", Georgia, serif';
    ctx.fillText(`${m.star}化${m.mutagen}`, 108, y);
    ctx.fillStyle = '#5C5750';
    ctx.font = '400 26px "Noto Sans TC", sans-serif';
    ctx.fillText(`落入【${m.palace}】`, 310, y - 2);
  });

  // Footer (No birth date included for privacy!)
  ctx.strokeStyle = '#E1DCD3';
  ctx.beginPath();
  ctx.moveTo(108, 1130);
  ctx.lineTo(972, 1130);
  ctx.stroke();

  ctx.fillStyle = '#847D73';
  ctx.font = '400 22px "Noto Sans TC", sans-serif';
  ctx.fillText('此分享卡已自動隱去出生年月日時，保護個人隱私。', 108, 1190);
  ctx.fillStyle = '#1C1B1A';
  ctx.font = '500 24px "Noto Sans TC", sans-serif';
  ctx.fillText('fortune.sunchiang.eu.cc · 台灣五引擎傳統星曆', 108, 1236);

  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = `suishi-chart-${b.annual.year}.png`;
  a.click();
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
    `— 僅供傳統文化參考 · https://fortune.sunchiang.eu.cc`,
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
  btn.textContent = '多引擎比對中…';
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
    const okCount = (c['candidate-dual-almanac'] || 0) + (c['candidate-proxy-only'] || 0) + (c['candidate-single-source'] || 0);
    document.getElementById('almanacSummary').textContent = `共掃描 ${res.report.checkedDays} 天：共識候選 ${okCount} 日、流派分歧 ${c['disputed-source-conflict'] || 0} 日、正沖排除 ${c['excluded-direct-clash'] || 0} 日。`;

    listEl.innerHTML = res.report.ranked
      .map((x) => {
        const sm = SCOPE_LABELS[x.scope] || { text: x.scope, cls: 'status-warn' };
        const p = x.evidence.primary;
        const i = x.evidence.independent;
        const pTxt = p.yi ? `宜${p.category}` : p.ji ? `忌${p.category}` : '未標示';
        const iTxt = i.available ? (i.yi ? `宜${i.category}` : i.ji ? `忌${i.category}` : '未標示') : '未啟用';
        const hols = (x.holiday.items || []).map((h) => h.name).join('、');
        return `
          <article class="day-card">
            <div class="day-head">
              <div>
                <div class="serif tabular" style="font-size:20px;">${esc(x.date)}（週${esc(x.weekday)}）</div>
                <div class="quiet-note" style="margin-top:2px;">農曆 ${esc(x.lunar.display)} ｜ ${esc(x.pillars.year)}年 ${esc(x.pillars.month)}月 ${esc(x.pillars.day)}日 ｜ 沖${esc(x.almanacDetail.clashZodiac)}</div>
              </div>
              <span class="day-status ${sm.cls}">${esc(sm.text)}</span>
            </div>
            <div class="engine-row">
              <div class="engine-cell"><span>6tail 主曆</span><strong>${esc(pTxt)}</strong></div>
              <div class="engine-cell"><span>cnlunar 獨立曆</span><strong>${esc(iTxt)}</strong></div>
            </div>
            ${hols ? `<div style="font-size:13px;color:var(--forest);margin-bottom:6px;">官方假日：${esc(hols)}</div>` : ''}
            ${x.warnings.length ? `<div class="quiet-note">${esc(x.warnings.join('；'))}</div>` : ''}
            <div style="margin-top:12px;">
              <button type="button" class="text-link alm-hours-btn" data-date="${esc(x.date)}">展開當日十二時辰吉凶</button>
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
    btn.textContent = '開始多引擎比對';
  }
}

async function toggleAlmanacHours(btn) {
  const date = btn.dataset.date;
  const box = document.getElementById(`alm-hrs-${date}`);
  if (!box.classList.contains('hidden')) {
    box.classList.add('hidden');
    btn.textContent = '展開當日十二時辰吉凶';
    return;
  }
  box.classList.remove('hidden');
  btn.textContent = '收合十二時辰';
  if (box.dataset.loaded) return;
  box.innerHTML = '<p class="quiet-note">載入十二時辰…</p>';
  try {
    const natal = [...state.almYearSet, ...state.almDaySet].join(',');
    const res = await api(`/api/almanac/hours?date=${encodeURIComponent(date)}&event=${encodeURIComponent(state.almanacEvent)}&natal=${encodeURIComponent(natal)}`);
    box.innerHTML = `<div class="hours-list">${res.data.hours
      .map(
        (h) => `
        <div class="hour-item ${h.isAuspicious ? 'good' : ''}">
          <strong>${esc(h.label)} · ${esc(h.ganZhi)}（${esc(h.luck)}）</strong>
          <div class="tabular" style="color:var(--ink-soft);margin-top:2px;">${esc(h.range)} ｜ 沖${esc(h.clashZodiac)}</div>
          <div style="margin-top:4px;color:var(--forest);">宜：${esc(h.yi.slice(0, 4).join('、') || '無')}</div>
        </div>
      `
      )
      .join('')}</div>`;
    box.dataset.loaded = '1';
  } catch (err) {
    box.innerHTML = `<p class="quiet-note">${esc(err.message)}</p>`;
  }
}

/* ==================== Quick Divination (Daily Lot) ==================== */

async function runDrawLot() {
  const btn = document.getElementById('drawLotBtn');
  btn.disabled = true;
  btn.textContent = '起卦中…';
  try {
    const res = await api('/api/divination/draw', {
      method: 'POST',
      body: JSON.stringify({
        topic: state.lotTopic,
        question: document.getElementById('lotQuestion').value.trim(),
      }),
    });
    state.lastLot = res.data;
    const h = res.data.hexagram;
    const card = document.getElementById('lotResultCard');
    card.classList.remove('hidden');
    card.innerHTML = `
      <div class="hexagram-mark" aria-hidden="true">${esc(h.gua)}</div>
      <div class="serif" style="font-size:28px;font-weight:400;">${esc(h.name)} <span style="font-size:15px;color:var(--ink-soft);">· ${esc(h.level)}</span></div>
      <div class="lot-verdict">${esc(h.verdict)}</div>
      <div class="reading-prose">
        <p>${esc(res.data.focusedAdvice)}</p>
        <p><strong>今日建議行動：</strong>${esc(h.action)}</p>
        <hr />
        <p><em>${esc(res.data.caveat)}</em></p>
      </div>
      <div class="action-row">
        <button type="button" class="btn-outline" id="lotToBirthBtn">改排完整命盤</button>
        <button type="button" class="btn-outline" id="lotRedrawBtn">換一題再抽</button>
      </div>
    `;
    card.querySelector('#lotToBirthBtn').addEventListener('click', () => {
      state.selectedTopic = state.lotTopic === 'love' ? 'love' : state.lotTopic === 'career' ? 'career' : 'overview';
      showView('birth');
    });
    card.querySelector('#lotRedrawBtn').addEventListener('click', () => {
      document.getElementById('lotQuestion').value = '';
      card.classList.add('hidden');
    });
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    alert(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '起卦看指引';
  }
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
