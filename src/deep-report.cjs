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

const PREMIUM_AI_GATE = new Semaphore(1, 6);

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

async function generateDeepReport({ bazi = null, ziwei = null, synastry = null, topic = 'overview', userQuestion = '' }) {
  const cfg = getPremiumLlmConfig();
  if (!cfg.configured) {
    return {
      engine: 'offline-comprehensive',
      model: null,
      report: buildOfflineExpandedReport({ bazi, ziwei, synastry, topic }),
    };
  }

  const release = await PREMIUM_AI_GATE.acquire();
  try {
    let systemPrompt;
    let userPrompt;

    if (synastry) {
      systemPrompt = [
        '你是一位講真話、細膩且具現代心理洞察力的台灣資深命理顧問（精通八字合盤與紫微斗數）。',
        '一律使用道地繁體中文（台灣用語），嚴格依據下方已驗證的雙人合盤數據撰寫深度報告，絕不編造不存在的干支或星曜，也絕不講空洞討好話。',
        '',
        '【雙人合盤已驗證數據】',
        JSON.stringify(synastry, null, 2),
      ].join('\n');
      userPrompt = `請針對這組「${synastry.relationLabel}」雙人命盤撰寫一份結構清晰、約 1000–1400 字的深度契合詳批報告，包含：1. 兩人真實磁場與核心盲點 2. 感情／合作分工建議 3. 最容易爆發爭執的雷區與化解法 4. 給兩人的三個具體相處行動。${userQuestion ? `（使用者補充提問：${userQuestion}）` : ''}`;
    } else {
      systemPrompt = buildLlmSystemPrompt({ bazi, ziwei });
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
        throw new Error(`深度詳批引擎暫時無法連線（HTTP ${resp.status}：${errText.slice(0, 120)}）`);
      }
      const data = await resp.json();
      const msg = data.choices?.[0]?.message || {};
      let content = String(msg.content || '').trim();
      // Strip optional reasoning/think blocks if a reasoning model emits them
      content = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      if (!content && typeof msg.reasoning_content === 'string') {
        content = msg.reasoning_content.trim();
      }
      if (!content) throw new Error('深度詳批模型未回傳內容');
      return {
        engine: 'premium-ai',
        model: cfg.model,
        report: content,
      };
    } finally {
      clearTimeout(timer);
    }
  } finally {
    release();
  }
}

module.exports = { generateDeepReport, getPremiumLlmConfig, PREMIUM_AI_GATE };
