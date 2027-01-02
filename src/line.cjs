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
const { claimOrderCode } = require('./unlock.cjs');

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

function buildFlexCard({ title, subtitle, verdict, rows = [], ctaLabel = '開啟完整互動星曆', ctaUrl, accent = '#57C1FF' }) {
  return {
    type: 'flex',
    altText: `${title}｜${verdict}`,
    contents: {
      type: 'bubble',
      size: 'kilo',
      styles: {
        header: { backgroundColor: '#0B0E14' },
        body: { backgroundColor: '#11151E' },
        footer: { backgroundColor: '#0B0E14' },
      },
      header: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '18px',
        contents: [
          { type: 'text', text: title, weight: 'bold', size: 'lg', color: '#FFFFFF', wrap: true },
          { type: 'text', text: subtitle, size: 'xs', color: accent, margin: 'xs', wrap: true },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'md',
        paddingAll: '18px',
        contents: [
          { type: 'text', text: verdict, weight: 'bold', size: 'md', color: '#FFC533', wrap: true },
          { type: 'separator', color: '#262D3D' },
          ...rows.map(([label, val]) => ({
            type: 'box',
            layout: 'baseline',
            spacing: 'sm',
            contents: [
              { type: 'text', text: label, size: 'xs', color: '#8E99AD', flex: 2 },
              { type: 'text', text: String(val || '—'), size: 'sm', color: '#E8EDF5', flex: 5, wrap: true },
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
            color: '#1F6FEB',
            height: 'sm',
            action: { type: 'uri', label: ctaLabel, uri: ctaUrl },
          },
        ],
      },
    },
  };
}

function extractClaimCandidate(text) {
  const t = String(text || '').trim();
  const explicit = /^(?:領碼|領取|訂單|查詢|解鎖碼)\s*[:：]?\s*([A-Za-z0-9_-]{8,64})$/.exec(t);
  if (explicit) return { isExplicit: true, ref: explicit[1].trim() };
  // Bare Portaly order ID (high-entropy 12-40 alphanumeric chars)
  if (/^[A-Za-z0-9_-]{12,40}$/.test(t)) {
    return { isExplicit: false, ref: t };
  }
  return null;
}

function buildLineReplyMessages(userText, liffUrl, { lineUserId = '' } = {}) {
  const text = String(userText || '').trim();

  // Auto-claim paid Portaly unlock code by exact order ID (never bare email)
  const claimCand = extractClaimCandidate(text);
  if (claimCand) {
    const res = claimOrderCode({ orderIdOrEmail: claimCand.ref, lineUserId });
    if (res.found) {
      if (res.status === 'rate_limited') {
        return [
          buildFlexCard({
            title: '查詢次數過多，請稍候再試',
            subtitle: '安全限速保護中',
            verdict: '為保護買家訂單安全，請 10 分鐘後再輸入正確的 Portaly 訂單編號。',
            rows: [['提示', '請直接複製 Portaly 付款確認信中的訂單編號貼上。']],
            ctaLabel: '回到歲時星曆',
            ctaUrl: liffUrl,
            accent: '#FF6B6B',
          }),
        ];
      }
      if (res.status === 'refunded') {
        return [
          buildFlexCard({
            title: '此筆訂單已辦理退款',
            subtitle: `訂單編號：${res.orderId}`,
            verdict: '對應之單次深度詳批解鎖碼已自動失效。',
            rows: [['說明', '若為誤判或需協助，請直接留言告知。']],
            ctaLabel: '回到歲時星曆首頁',
            ctaUrl: liffUrl,
            accent: '#FF6B6B',
          }),
        ];
      }
      if (res.status === 'claimed_by_other') {
        return [
          buildFlexCard({
            title: '此訂單已被其他帳號領取',
            subtitle: '安全防冒領機制保護中',
            verdict: '每筆訂單僅綁定首次領碼之 LINE 帳號，無法重複轉領。',
            rows: [['協助', '如您為本人購買卻無法領取，請提供付款截圖聯繫客服。']],
            ctaLabel: '開啟歲時星曆',
            ctaUrl: liffUrl,
            accent: '#FF6B6B',
          }),
        ];
      }
      return [
        buildFlexCard({
          title: '專屬深度 AI 詳批解鎖碼',
          subtitle: `訂單 ${res.orderId} · 付款核對完成`,
          verdict: res.code,
          rows: [
            ['剩餘次數', `${res.remainingUses} 次（免訂閱）`],
            ['使用方式', '點擊下方開啟網站排盤或雙人合盤，於底部輸入上方 STAR 解鎖碼即可生成 1,500 字深度報告並下載。'],
          ],
          ctaLabel: '立即前往輸入解鎖碼',
          ctaUrl: liffUrl,
          accent: '#59D499',
        }),
        { type: 'text', text: res.code },
      ];
    }
    if (claimCand.isExplicit) {
      return [
        buildFlexCard({
          title: '尚未查到此筆付款紀錄',
          subtitle: '系統約需 10–30 秒同步 Portaly 付款通知',
          verdict: '請確認 Portaly 訂單編號是否輸入正確，稍候半分鐘再傳一次即可。',
          rows: [['範例', '直接貼上 Portaly 付款確認信中的訂單編號即可秒領 STAR 解鎖碼']],
          ctaLabel: '開啟歲時星曆',
          ctaUrl: liffUrl,
          accent: '#FFC533',
        }),
      ];
    }
  }

  if (/雙人|合盤|契合|配對|情侶|伴侶|合夥/.test(text)) {
    return [
      buildFlexCard({
        title: '雙人星曆契合合盤',
        subtitle: '八字日主五合・配偶宮刑沖・紫微夫妻宮',
        verdict: '一鍵實測兩人磁場分數，並生成無個資科技分享圖卡！',
        rows: [
          ['感情伴侶', '看出天生吸引力、日支磨合點與實話避雷建議'],
          ['事業合夥', '檢查五行互補與分工界線，少走冤枉路'],
        ],
        ctaLabel: '立即測雙人契合合盤',
        ctaUrl: `${liffUrl}#synastry`,
        accent: '#FFC533',
      }),
    ];
  }

  if (/抽|卦|籤|運勢|迷惘|煩/.test(text)) {
    const topic = /感情|愛|另一半|對象/.test(text) ? 'love' : /工作|事業|轉職|錢|財/.test(text) ? 'career' : 'overview';
    const lot = drawDailyLot({ topic, question: text, clientKey: lineUserId || 'line-anon' });
    const h = lot.hexagram;
    return [
      buildFlexCard({
        title: `${h.gua} ${h.name}（${h.level} · ${lot.movingYao.label}）`,
        subtitle: `今日定卦（${lot.lockedDate}）· 同日同題不變卦`,
        verdict: h.verdict,
        rows: [
          ['解讀', lot.focusedAdvice],
          ['行動', h.action],
        ],
        ctaLabel: '前往網站輸入具體問題 AI 解卦',
        ctaUrl: `${liffUrl}#lot`,
        accent: '#57C1FF',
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
        accent: '#59D499',
      }),
    ];
  }

  return [
    buildFlexCard({
      title: '歲時星曆 · 台灣精準八字與紫微',
      subtitle: '依台灣出生地校對命盤｜八字・紫微・雙人合盤・擇日',
      verdict: '點底部選單立即開始，或在聊天室直接輸入關鍵字互動：',
      rows: [
        ['即時起卦', '輸入「抽一卦」：免出生時辰 3 秒得六爻指引'],
        ['雙人合盤', '輸入「雙人合盤」：測情侶／合夥契合度與分享圖卡'],
        ['今日黃曆', '輸入「今日黃曆」：查今日農曆干支、宜忌與吉時'],
        ['自動領碼', '已購買深度詳批者，直接貼上 Portaly 訂單編號秒領解鎖碼'],
      ],
      ctaLabel: '立即開啟歲時星曆',
      ctaUrl: liffUrl,
      accent: '#57C1FF',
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
      const lineUserId = ev.source?.userId || '';
      const msgs = buildLineReplyMessages(userText, cfg.liffUrl, { lineUserId });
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
