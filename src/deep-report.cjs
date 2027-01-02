'use strict';
/**
 * Server-Side Controlled Deep AI Report Pipeline (v4.0.0)
 * - Uses ONLY server-configured TAIWAN_FORTUNE_PREMIUM_LLM_URL (e.g. local M5 Max oMLX LAN endpoint).
 *   Client can NEVER supply arbitrary URLs -> ZERO SSRF exposure in --public mode.
 * - Guarded by a strict Semaphore(1, 6) so heavy local models are never overloaded.
 * - Falls back gracefully to a comprehensive structured offline report when no LLM is configured.
 */
const { Semaphore } = require('./cache.cjs');
const { interpretOffline, buildLlmSystemPrompt } = require('./interpreter.cjs');
const { normalizeProseTrad } = require('./trad.cjs');

const GLOBAL_AI_GATE = new Semaphore(2, 16);
const PREMIUM_AI_GATE = new Semaphore(1, 6);
const DIVINATION_AI_CACHE = new Map();

const STRICT_ZH_TW_RULE = '一律使用自然道地的台灣繁體中文，嚴禁夾雜任何英文單字（例如 impulsively、overwork、strongest 等）或簡體字，禁止輸出思考過程。';

function getCachedDivinationAi({ hexagram, movingYao, question, lockedDate }) {
  const q = String(question || '').trim().slice(0, 120);
  if (!q) return null;
  const normQ = q.toLowerCase().replace(/[\s？?！!。，,、；;：「」『』（）()]+/g, '');
  const cacheKey = `${lockedDate}|${hexagram.code}|${movingYao?.index || 1}|${normQ}`;
  return DIVINATION_AI_CACHE.get(cacheKey) || null;
}

async function interpretDivinationWithAi({ hexagram, transformedHexagram, movingYao, topic, question, lockedDate }) {
  const q = String(question || '').trim().slice(0, 120);
  if (!q) return null;
  const normQ = q.toLowerCase().replace(/[\s？?！!。，,、；;：「」『』（）()]+/g, '');
  const cacheKey = `${lockedDate}|${hexagram.code}|${movingYao?.index || 1}|${normQ}`;
  if (DIVINATION_AI_CACHE.has(cacheKey)) {
    return { cached: true, reply: DIVINATION_AI_CACHE.get(cacheKey) };
  }
  const cfg = getPremiumLlmConfig();
  if (!cfg.configured) return null;

  const releaseGlobal = await GLOBAL_AI_GATE.acquire();
  try {
    if (DIVINATION_AI_CACHE.has(cacheKey)) {
      return { cached: true, reply: DIVINATION_AI_CACHE.get(cacheKey) };
    }
    const transText = transformedHexagram
      ? `變卦（未來走向）：${transformedHexagram.name}（${transformedHexagram.level}）— ${transformedHexagram.verdict}`
      : '';
    const systemPrompt = [
      `你是台灣講真話、精準俐落的易經解卦老師。${STRICT_ZH_TW_RULE}`,
      `本卦（現況）：${hexagram.name}（${hexagram.level}）— ${hexagram.verdict}（${hexagram.summary}）`,
      `動爻（關鍵轉折）：${movingYao?.label || '初爻動'}（${movingYao?.positionNote || ''}）`,
      transText,
      '規則：1) 第一句就直接正面回答使用者問的那件事（會不會／有機會嗎／該怎麼選），絕不可迴避問題。2) 精準結合本卦、動爻與變卦走向說明關鍵原因（絕不杜撰未提供的古文爻辭）。3) 全篇 150–210 字，結尾給 1 個具體可行的小行動。',
    ].join('\n');

    const headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    try {
      const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: cfg.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `/no_think\n我心中想問：${q}` },
          ],
          temperature: 0.42,
          max_tokens: 380,
          chat_template_kwargs: { enable_thinking: false },
          stream: false,
        }),
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      const msg = data.choices?.[0]?.message || {};
      let content = String(msg.content || '').trim().replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      if (!content) return null;
      const clean = normalizeProseTrad(content);
      DIVINATION_AI_CACHE.set(cacheKey, clean);
      if (DIVINATION_AI_CACHE.size > 300) {
        DIVINATION_AI_CACHE.delete(DIVINATION_AI_CACHE.keys().next().value);
      }
      return { cached: false, reply: clean };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  } finally {
    releaseGlobal();
  }
}

function buildCompactChartBrief({ bazi = null, ziwei = null }) {
  const parts = [];
  if (bazi) {
    const p = bazi.pillars || {};
    const curDaYun = bazi.daYun?.cycles?.find((c) => c.isCurrent);
    const els = Object.entries(bazi.elements || {})
      .map(([k, v]) => `${k}:${Math.round(Number(v) || 0)}%`)
      .join(' ');
    parts.push(
      `【八字】日主:${bazi.dayMaster} 四柱:${p.year?.ganZhi}/${p.month?.ganZhi}/${p.day?.ganZhi}/${p.hour?.ganZhi} 五行(${els}) ` +
        `當前大運:${curDaYun ? `${curDaYun.ganZhi}(${curDaYun.startAge}-${curDaYun.endAge}歲)` : '無'} ` +
        `流年:${bazi.annual?.year || ''} ${bazi.annual?.ganZhi || ''}`
    );
  }
  if (ziwei?.chart) {
    const keep = new Set(['命宮', '夫妻', '官祿', '財帛', '遷移', '疾厄', '福德']);
    const palSummary = (ziwei.chart.palaces || [])
      .filter((x) => keep.has(x.name))
      .map((x) => {
        const stars = (x.majorStars || []).map((s) => `${s.name}${s.brightness ? `(${s.brightness})` : ''}${s.mutagen ? `[化${s.mutagen}]` : ''}`).join('、') || '空宮';
        return `${x.name}${x.isBodyPalace ? '(身)' : ''}:${stars}`;
      })
      .join(' | ');
    const muts = (ziwei.chart.natalMutagens || []).map((m) => `${m.star}化${m.mutagen}@${m.palace}`).join('、');
    const yr = ziwei.horoscope?.yearly;
    const yrTxt = yr ? ` 流年(${yr.heavenlyStem || ''}${yr.earthlyBranch || ''})四化:${(yr.mutagen || []).join('、')}` : '';
    parts.push(`【紫微】${ziwei.chart.fiveElementsClass} | ${palSummary} | 生年四化:${muts}${yrTxt}`);
  }
  return parts.join('\n');
}

async function generateSmartFollowup({ question, bazi = null, ziwei = null }) {
  const cfg = getPremiumLlmConfig();
  if (!cfg.configured) return null;
  const q = String(question || '').trim().slice(0, 300);
  if (!q) return null;

  const releaseGlobal = await GLOBAL_AI_GATE.acquire();
  try {
    const brief = buildCompactChartBrief({ bazi, ziwei });
    const systemPrompt = [
      `你是台灣講真話、精準俐落的資深命理顧問。${STRICT_ZH_TW_RULE}`,
      brief,
      '規則：1) 第一句就直球正面回答使用者的具體問題（有機會／偏保守／適不適合），嚴禁背星曜字典。2) 只抓盤面最相關的 1-2 個真實宮位或流年作根據，絕不杜撰。3) 200-280字內收尾，附 1-2 句具體建議。',
    ].join('\n');

    const headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: cfg.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `/no_think\n問題：${q}` },
          ],
          temperature: 0.65,
          max_tokens: 460,
          chat_template_kwargs: { enable_thinking: false },
          stream: false,
        }),
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      const msg = data.choices?.[0]?.message || {};
      let content = String(msg.content || '').trim();
      content = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      if (!content) return null;
      return {
        mode: 'smart-ai',
        model: cfg.model,
        reply: normalizeProseTrad(content),
      };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  } finally {
    releaseGlobal();
  }
}

function getPremiumLlmConfig() {
  const baseUrl = String(process.env.TAIWAN_FORTUNE_PREMIUM_LLM_URL || '').trim().replace(/\/+$/, '');
  const apiKey = String(process.env.TAIWAN_FORTUNE_PREMIUM_LLM_KEY || '').trim();
  const model = String(process.env.TAIWAN_FORTUNE_PREMIUM_LLM_MODEL || '').trim();
  return {
    configured: Boolean(baseUrl && model),
    baseUrl,
    apiKey,
    model,
  };
}

function buildOfflineExpandedReport({ bazi, ziwei, synastry, topic }) {
  if (synastry) {
    const a = synastry.personA;
    const b = synastry.personB;
    return [
      `## 雙人深度契合詳批報告（${synastry.relationLabel}）`,
      `### 一、核心磁場總評（契合指數 ${synastry.score} / 100 · ${synastry.tier}）`,
      `${synastry.headline}。${synastry.analysis.dayMaster.note}`,
      '',
      '### 二、日常相處與配偶宮互動',
      `- **${synastry.analysis.dayBranch.label}（${synastry.analysis.dayBranch.type}）**：${synastry.analysis.dayBranch.note}`,
      `- **${synastry.analysis.yearBranch.label}（${synastry.analysis.yearBranch.type}）**：${synastry.analysis.yearBranch.note}`,
      `- **五行互補**：${synastry.analysis.elements.note}`,
      '',
      '### 三、雙方紫微格局對照',
      `- **${a.label}**（${a.fiveElementsClass}）：命宮【${a.mingStars.join('、') || '空宮'}】、夫妻宮【${a.spouseStars.join('、') || '空宮'}】。`,
      `- **${b.label}**（${b.fiveElementsClass}）：命宮【${b.mingStars.join('、') || '空宮'}】、夫妻宮【${b.spouseStars.join('、') || '空宮'}】。`,
      '',
      '### 四、避雷與長久經營建議',
      synastry.analysis.frictionTip,
    ].join('\n');
  }

  const topics = ['overview', 'love', 'career', 'wealth', 'elements', 'timing'];
  const prompts = {
    overview: '整體命格',
    love: '感情與夫妻宮',
    career: '事業與官祿宮',
    wealth: '財運與田宅',
    elements: '五行與健康作息',
    timing: '大運與今年流年',
  };
  const blocks = topics.map((t) => {
    const r = interpretOffline({ question: prompts[t], bazi, ziwei });
    return r.reply.split('\n---\n')[0];
  });
  return [`## 完整八字＋紫微綜合詳批報告（焦點：${topic || '全盤'}）`, ...blocks].join('\n\n');
}

async function generateDeepReport({ bazi = null, ziwei = null, synastry = null, topic = 'overview', userQuestion = '', requireAi = false }) {
  const cfg = getPremiumLlmConfig();
  if (!cfg.configured) {
    if (requireAi) {
      const err = new Error('深度詳批服務目前維護中，本次未扣除您的解鎖碼次數，請稍後再試');
      err.statusCode = 503;
      throw err;
    }
    return {
      engine: 'offline-comprehensive',
      model: null,
      report: buildOfflineExpandedReport({ bazi, ziwei, synastry, topic }),
    };
  }

  const releaseGlobal = await GLOBAL_AI_GATE.acquire();
  const releasePremium = await PREMIUM_AI_GATE.acquire();
  try {
    let systemPrompt;
    let userPrompt;

    if (synastry) {
      systemPrompt = [
        `你是一位講真話、細膩且具現代心理洞察力的台灣資深命理顧問（精通八字合盤與紫微斗數）。${STRICT_ZH_TW_RULE}`,
        '嚴格依據下方已驗證的雙人合盤數據撰寫深度報告，絕不編造不存在的干支或星曜，也絕不講空洞討好話。',
        '',
        '【雙人合盤已驗證數據】',
        JSON.stringify(synastry, null, 2),
      ].join('\n');
      userPrompt = `請針對這組「${synastry.relationLabel}」雙人命盤撰寫一份結構清晰、約 1000–1400 字的深度契合詳批報告，包含：1. 兩人真實磁場與核心盲點 2. 感情／合作分工建議 3. 最容易爆發爭執的雷區與化解法 4. 給兩人的三個具體相處行動。${userQuestion ? `（使用者補充提問：${userQuestion}）` : ''}`;
    } else {
      systemPrompt = `${buildLlmSystemPrompt({ bazi, ziwei })}\n\n${STRICT_ZH_TW_RULE}`;
      userPrompt = [
        `請依據我的真實八字四柱、大運與紫微十二宮數據，撰寫一份約 1200–1600 字的「專屬深度星曆詳批報告」，重點聚焦【${topic}】，並完整涵蓋以下五個章節：`,
        '### 一、本命核心格局與真實盲點（不討好、一針見血）',
        '### 二、感情互動與伴侶頻率攻略',
        '### 三、事業定位與財富累積槓桿',
        '### 四、五行平衡與身心作息覺察（附理性健康界線）',
        `### 五、${bazi?.annual?.year || 2027} 流年逐季關鍵節奏與具體行動清單`,
        userQuestion ? `\n使用者特別想問：${userQuestion}` : '',
      ].join('\n');
    }

    const headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90000);
    try {
      const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: cfg.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.72,
          max_tokens: 3200,
          chat_template_kwargs: { enable_thinking: false },
          stream: false,
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        const err = new Error(`深度詳批服務暫時忙碌（狀態碼 ${resp.status}），本次未扣除您的解鎖碼次數，請稍後再試`);
        err.statusCode = 503;
        throw err;
      }
      const data = await resp.json();
      const choice = data.choices?.[0] || {};
      const msg = choice.message || {};
      const finishReason = String(choice.finish_reason || '');
      let content = String(msg.content || '').trim();
      // Strip optional reasoning/think blocks — NEVER substitute reasoning_content as paid report body!
      content = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      if (!content) {
        const err = new Error('深度詳批報告生成中斷，本次未扣除您的解鎖碼次數，請稍後重試');
        err.statusCode = 503;
        throw err;
      }
      if (finishReason === 'length') {
        const err = new Error('深度詳批報告生成遭截斷，為保障品質本次未扣除您的解鎖碼次數，請重試');
        err.statusCode = 503;
        throw err;
      }
      if (content.length < 180) {
        const err = new Error('深度詳批內容過短未達標準，本次未扣除您的解鎖碼次數，請稍後重試');
        err.statusCode = 503;
        throw err;
      }
      return {
        engine: 'premium-ai',
        model: cfg.model,
        report: normalizeProseTrad(content),
      };
    } finally {
      clearTimeout(timer);
    }
  } finally {
    releasePremium();
    releaseGlobal();
  }
}

module.exports = { generateDeepReport, generateSmartFollowup, interpretDivinationWithAi, getCachedDivinationAi, getPremiumLlmConfig, GLOBAL_AI_GATE, PREMIUM_AI_GATE };
