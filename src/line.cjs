'use strict';
/**
 * LINE Messaging API Webhook + Flex Message Builder (v3.0.0)
 * - Uses free Reply API (never consumes monthly Push message quota)
 * - Strict HMAC-SHA256 x-line-signature verification when LINE_CHANNEL_SECRET is configured
 * - Deep-links seamlessly into LINE LIFF / Public Web URL
 */
const crypto = require('node:crypto');
const { rangeReport } = require('./almanac.cjs');
const { getDayHours } = require('./hours.cjs');
const { drawDailyLot } = require('./divination.cjs');

function getLineConfig() {
  return {
    channelSecret: String(process.env.LINE_CHANNEL_SECRET || '').trim(),
    channelAccessToken: String(process.env.LINE_CHANNEL_ACCESS_TOKEN || '').trim(),
    liffUrl: String(process.env.LINE_LIFF_URL || process.env.TAIWAN_FORTUNE_PUBLIC_URL || 'https://fortune.sunchiang.eu.cc').trim(),
  };
}

function verifyLineSignature(rawBodyBuffer, signatureHeader, channelSecret) {
  if (!channelSecret || !signatureHeader) return false;
  const expected = crypto
    .createHmac('sha256', channelSecret)
    .update(rawBodyBuffer)
    .digest('base64');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signatureHeader).trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function todayTaipeiIso() {
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  return now.toISOString().slice(0, 10);
}

function buildFlexCard({ title, subtitle, verdict, rows = [], ctaLabel = '開啟完整互動星曆', ctaUrl }) {
  return {
    type: 'flex',
    altText: `${title}｜${verdict}`,
    contents: {
      type: 'bubble',
      size: 'kilo',
      styles: {
        header: { backgroundColor: '#F7F1E8' },
        body: { backgroundColor: '#FFFFFF' },
        footer: { backgroundColor: '#F7F1E8' },
      },
      header: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '18px',
        contents: [
          { type: 'text', text: title, weight: 'bold', size: 'lg', color: '#1C1B1A', wrap: true },
          { type: 'text', text: subtitle, size: 'xs', color: '#6B655D', margin: 'xs', wrap: true },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'md',
        paddingAll: '18px',
        contents: [
          { type: 'text', text: verdict, weight: 'bold', size: 'md', color: '#224228', wrap: true },
          { type: 'separator', color: '#E1DCD3' },
          ...rows.map(([label, val]) => ({
            type: 'box',
            layout: 'baseline',
            spacing: 'sm',
            contents: [
              { type: 'text', text: label, size: 'xs', color: '#838280', flex: 2 },
              { type: 'text', text: String(val || '—'), size: 'sm', color: '#1C1B1A', flex: 5, wrap: true },
            ],
          })),
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '14px',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: '#1C1B1A',
            height: 'sm',
            action: { type: 'uri', label: ctaLabel, uri: ctaUrl },
          },
        ],
      },
    },
  };
}

function buildLineReplyMessages(userText, liffUrl) {
  const text = String(userText || '').trim();

  if (/抽|卦|籤|運勢|迷惘|煩/.test(text)) {
    const topic = /感情|愛|另一半|對象/.test(text) ? 'love' : /工作|事業|轉職|錢|財/.test(text) ? 'career' : 'overview';
    const lot = drawDailyLot({ topic, question: text });
    const h = lot.hexagram;
    return [
      buildFlexCard({
        title: `${h.gua} ${h.name}（${h.level}）`,
        subtitle: '今日一卦 · 免時辰即時指引',
        verdict: h.verdict,
        rows: [
          ['解讀', lot.focusedAdvice],
          ['行動', h.action],
        ],
        ctaLabel: '輸入生辰看完整八字與紫微',
        ctaUrl: liffUrl,
      }),
    ];
  }

  if (/黃曆|擇日|吉日|時辰|今天|今日|宜|忌/.test(text)) {
    const today = todayTaipeiIso();
    const day = rangeReport({ from: today, to: today, event: 'wedding', max: 1 }).all[0];
    const hrs = getDayHours(today, { event: 'wedding' });
    return [
      buildFlexCard({
        title: `${today}（週${day.weekday}）`,
        subtitle: `農曆 ${day.lunar.display} ｜ ${day.pillars.year}年 ${day.pillars.month}月 ${day.pillars.day}日`,
        verdict: `十二神：${day.traditional.xieji.daySpirit}（${day.traditional.xieji.daySpiritLuck}）｜ 沖${day.almanacDetail.clashZodiac}煞${day.almanacDetail.sha}`,
        rows: [
          ['今日宜', (day.almanacDetail.yi || []).slice(0, 8).join('、') || '無'],
          ['今日忌', (day.almanacDetail.ji || []).slice(0, 6).join('、') || '無'],
          ['參考吉時', (hrs.auspiciousSummary || []).slice(0, 3).join('、') || '請見完整時辰表'],
        ],
        ctaLabel: '開啟多引擎擇日與避沖篩選',
        ctaUrl: `${liffUrl}#almanac`,
      }),
    ];
  }

  return [
    buildFlexCard({
      title: '歲時星曆 · 台灣命理與擇日',
      subtitle: '五引擎精準排盤｜八字・紫微・雙源黃曆',
      verdict: '直接點下方開啟三步引導式排盤，或在聊天室輸入「抽一卦」「今日黃曆」。',
      rows: [
        ['指令一', '輸入「抽一卦」：忘記出生時辰也能即時占問'],
        ['指令二', '輸入「今日黃曆」：查看今日農曆干支、宜忌與吉時'],
        ['完整版', '點下方按鈕在 LINE 內開啟八字、紫微與擇日精靈'],
      ],
      ctaLabel: '立即開啟引導式星曆',
      ctaUrl: liffUrl,
    }),
  ];
}

async function replyToLine(replyToken, messages, accessToken) {
  if (!accessToken || !replyToken) return { sent: false, reason: 'missing token' };
  const resp = await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ replyToken, messages }),
  });
  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => '');
    throw new Error(`LINE Reply API HTTP ${resp.status}: ${errTxt.slice(0, 160)}`);
  }
  return { sent: true };
}

async function handleLineWebhook(rawBodyBuffer, signatureHeader) {
  const cfg = getLineConfig();
  if (!cfg.channelSecret) {
    return { statusCode: 503, body: { ok: false, error: 'LINE_CHANNEL_SECRET is not configured on this server' } };
  }
  if (!verifyLineSignature(rawBodyBuffer, signatureHeader, cfg.channelSecret)) {
    return { statusCode: 401, body: { ok: false, error: 'Invalid LINE webhook signature' } };
  }

  const payload = JSON.parse(rawBodyBuffer.toString('utf8') || '{}');
  const events = Array.isArray(payload.events) ? payload.events : [];
  let replied = 0;

  for (const ev of events) {
    if (!ev.replyToken) continue;
    if (ev.type === 'follow' || (ev.type === 'message' && ev.message?.type === 'text')) {
      const userText = ev.type === 'follow' ? '' : ev.message.text;
      const msgs = buildLineReplyMessages(userText, cfg.liffUrl);
      if (cfg.channelAccessToken) {
        await replyToLine(ev.replyToken, msgs, cfg.channelAccessToken);
        replied++;
      }
    }
  }

  return { statusCode: 200, body: { ok: true, received: events.length, replied } };
}

module.exports = {
  getLineConfig,
  verifyLineSignature,
  buildLineReplyMessages,
  handleLineWebhook,
};
