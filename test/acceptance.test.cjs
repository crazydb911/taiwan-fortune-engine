'use strict';
/**
 * Comprehensive Cross-Platform Acceptance Test Suite (v2.0.0)
 * Verifies Almanac, 12-Hour Shichen, BaZi + DaYun, ZiWei + Horoscope,
 * Traditional Chinese normalization, Taiwan holidays, CLI, and Local Web Server APIs.
 */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { getRuntimeCapabilities } = require('../src/config.cjs');
const { toTrad } = require('../src/trad.cjs');
const { rangeReport, holiday, compareSolarTerms } = require('../src/almanac.cjs');
const { getDayHours } = require('../src/hours.cjs');
const { calculateBazi } = require('../src/bazi.cjs');
const { natalChart } = require('../src/ziwei.cjs');
const { interpretOffline } = require('../src/interpreter.cjs');
const { calculateSynastry } = require('../src/synastry.cjs');
const { issueCode } = require('../src/unlock.cjs');
const { HEXAGRAMS, drawDailyLot } = require('../src/divination.cjs');
const { buildLineReplyMessages } = require('../src/line.cjs');
const { startServer } = require('../src/server.cjs');

const SYNTHETIC_NATAL = {
  year: ['子', '戌'],
  day: ['午', '戌'],
  possibleHour: ['丑', '寅', '巳'],
  parentsYear: ['寅'],
  femaleYear: '子',
};

const results = [];

async function test(name, fn) {
  try {
    await fn();
    results.push({ test: name, ok: true });
  } catch (err) {
    results.push({ test: name, ok: false, error: err.message });
  }
}

async function runAll() {
  const caps = getRuntimeCapabilities(true);
  const data = rangeReport({
    from: '2026-12-17',
    to: '2027-02-05',
    event: 'wedding',
    natal: SYNTHETIC_NATAL,
    max: 30,
  });
  const find = (d) => data.all.find((x) => x.date === d);

  await test('traditional chinese normalization dictionary', () => {
    assert.equal(toTrad('结婚姻'), '結婚姻');
    assert.equal(toTrad('纳采'), '納采');
    assert.equal(toTrad('动土'), '動土');
    assert.equal(toTrad('惊蛰'), '驚蟄');
    assert.equal(toTrad('青龙'), '青龍');
    assert.equal(toTrad('indirect_wealth'), '偏財');
    assert.equal(toTrad('reverse'), '逆行');
    assert.equal(toTrad('畢乌'), '畢烏');
  });

  await test('range report full 51-day window', () => {
    assert.equal(data.checkedDays, 51);
  });

  await test('2027-01-12 wedding candidate + Dali month + folk flags + Zi-Mao penalty', () => {
    const x = find('2027-01-12');
    assert.ok(x);
    assert.equal(x.evidence.primary.yi, true);
    if (caps.cnlunar.available) {
      assert.equal(x.support, 'both-yi');
      assert.equal(x.scope, 'candidate-dual-almanac');
    } else {
      assert.equal(x.scope, 'candidate-single-source');
    }
    assert.equal(x.traditional.taiwanDaliMonth.monthMatches, true);
    assert.ok(x.traditional.customFlags.some((s) => s.includes('月忌')));
    assert.ok(x.traditional.natal.possibleRelations.some((r) => r.type.includes('子卯刑')));
  });

  await test('2027-02-05 dual-source conflict surfaced when cnlunar is active', () => {
    const x = find('2027-02-05');
    assert.ok(x);
    if (caps.cnlunar.available) {
      assert.equal(x.support, 'contradiction');
      assert.equal(x.scope, 'disputed-source-conflict');
      assert.equal(x.evidence.primary.yi, true);
      assert.equal(x.evidence.independent.ji, true);
    } else {
      assert.equal(x.evidence.independent.available, false);
    }
  });

  await test('2027-01-01 direct natal clash excluded despite auspicious almanac', () => {
    const x = find('2027-01-01');
    assert.equal(x.scope, 'excluded-direct-clash');
  });

  await test('parents year branch clash warning surfaced', () => {
    // 2026-12-23 or any Shen day clashes with Yin (寅) parent branch
    const shenDay = data.all.find((x) => x.pillars.day.endsWith('申'));
    assert.ok(shenDay);
    assert.ok(shenDay.traditional.natal.parentsYearClashes.includes('寅'));
    assert.ok(shenDay.warnings.some((w) => w.includes('父母年支')));
  });

  await test('2026-2028 Taiwan holiday calendar coverage & certainty levels', () => {
    assert.equal(holiday('2026-12-25').fixedHoliday, true);
    assert.equal(holiday('2026-12-26').weekend, true);
    assert.equal(holiday('2027-02-04').fixedHoliday, true);
    assert.equal(holiday('2027-10-10').fixedHoliday, true);
    assert.equal(holiday('2028-01-26').fixedHoliday, true);
    assert.equal(holiday('2028-01-26').certainty, 'statutory-projected');
  });

  await test('registration separated from classical wedding + 3 advance working dates', () => {
    const x = rangeReport({ from: '2027-01-12', to: '2027-01-12', event: 'registration', natal: SYNTHETIC_NATAL, max: 1 }).all[0];
    assert.equal(x.evidence.classification, 'proxy-historical-only');
    assert.equal(x.evidence.independent.category, '結婚姻');
    assert.equal(x.evidence.primary.category, '嫁娶');
    assert.equal(x.advanceRegistryDates.length, 3);
  });

  await test('opening event class supported', () => {
    const r = rangeReport({ from: '2027-01-12', to: '2027-01-14', event: 'opening', max: 3 });
    assert.equal(r.checkedDays, 3);
    assert.equal(r.all[0].evidence.primary.category, '開市');
  });

  await test('12 Shichen auspicious hours engine returns 13 slots & clash check', () => {
    const h = getDayHours('2027-01-12', { event: 'wedding', natalBranches: ['子'] });
    assert.equal(h.hours.length, 13);
    const wuSlot = h.hours.find((s) => s.branch === '午');
    assert.ok(wuSlot.clashesWithNatal.includes('子'));
  });

  await test('BaZi true solar time + DaYun bug fix + ±uncertainty scenarios', async () => {
    const b = await calculateBazi({
      date: '2000-08-16',
      time: '04:30',
      longitude: 121.5654,
      gender: 'female',
      certainty: 'approximate',
      uncertaintyMinutes: 60,
      targetYear: 2026,
    });
    assert.ok(b.pillars.year.ganZhi);
    assert.ok(b.pillars.day.naYin);
    assert.ok(b.daYun, 'DaYun must be present when gender is provided');
    assert.ok(b.daYun.cycles.length >= 8);
    assert.equal(b.scenarios.length, 2);
    assert.equal(b.annual.year, 2026);

    // Regression: True Solar Time NaYin must match true-solar GanZhi (never civil-time mismatch)
    const b1 = await calculateBazi({ date: '2025-11-03', time: '02:55', longitude: 121.5654, gender: 'female' });
    const b2 = await calculateBazi({ date: '2025-11-03', time: '03:10', longitude: 121.5654, gender: 'female' });
    assert.equal(b1.pillars.hour.ganZhi, b2.pillars.hour.ganZhi);
    assert.equal(b1.pillars.hour.naYin, b2.pillars.hour.naYin);
  });

  await test('leap month display has zero duplicate 閏 character & full 64 hexagrams + true transformed hexagram', () => {
    const leapRep = rangeReport({ from: '2025-07-26', to: '2025-07-26', event: 'wedding', max: 1 });
    const disp = leapRep.all[0].lunar.display;
    assert.ok(disp.startsWith('閏六月'), `Expected 閏六月..., got ${disp}`);
    assert.ok(!disp.includes('閏閏'), `Duplicate 閏 found in ${disp}`);

    assert.equal(HEXAGRAMS.length, 64);
    const uniqueKeys = new Set(HEXAGRAMS.map((h) => h.key));
    assert.equal(uniqueKeys.size, 64);
    const sampleLot = drawDailyLot({ question: '測試變卦', seed: 'fixed-64-test' });
    assert.ok(sampleLot.transformedHexagram && sampleLot.transformedHexagram.name);
    // Flipping movingYao bit of hexagram must equal transformedHexagram bits
    const flipped = [...sampleLot.hexagram.bits];
    flipped[sampleLot.movingYao.index - 1] = flipped[sampleLot.movingYao.index - 1] === 1 ? 0 : 1;
    assert.deepEqual(flipped, sampleLot.transformedHexagram.bits);
  });

  await test('ZiWei 12 palaces with brightness, SiHua, SanFangSiZheng & horoscope', () => {
    const z = natalChart({ date: '2000-08-16', timeIndex: 2, gender: 'female', targetDate: '2026-12-06' });
    assert.equal(z.chart.palaces.length, 12);
    assert.ok(z.chart.palaces.some((p) => p.name === '命宮'));
    assert.ok(z.chart.palaces.some((p) => p.isBodyPalace));
    assert.ok(z.chart.natalMutagens.length >= 4);
    assert.ok(z.chart.palaces[0].sanFangSiZheng.opposite === 6);
    assert.ok(z.horoscope && z.horoscope.yearly && z.horoscope.decadal);
  });

  await test('solar terms independent verification or graceful fallback', () => {
    const t = compareSolarTerms(2027);
    if (caps.sxtwl.available) {
      assert.equal(t.available, true);
      assert.equal(t.compared, 24);
      assert.ok(t.maxAbsSeconds <= 25);
      assert.equal(t.over5min.length, 0);
    } else {
      assert.equal(t.available, false);
    }
  });

  await test('CLI text formatter executes cleanly with --no-save', () => {
    const bin = path.resolve(__dirname, '../bin/taiwan-fortune.cjs');
    const out = execFileSync(process.execPath, [bin, 'day', '--date', '2027-01-12', '--event', 'wedding', '--format', 'text', '--no-save'], {
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.ok(out.includes('台灣民俗擇日多引擎比對報表'));
    assert.ok(out.includes('2027-01-12'));
  });

  await test('local HTTP Web Server API, interactive chat & SSE streaming end-to-end', async () => {
    const { server, url } = await startServer({ host: '127.0.0.1', port: 0 });
    // Spin up an ephemeral mock OpenAI-compatible SSE server to verify /api/chat/models and streaming /api/chat
    const mockLlm = http.createServer((req, res) => {
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'mock-fortune-model' }] }));
        return;
      }
      if (req.url === '/v1/chat/completions') {
        let raw = '';
        req.on('data', (c) => { raw += c; });
        req.on('end', () => {
          let parsed = {};
          try { parsed = JSON.parse(raw || '{}'); } catch { /* ignore */ }
          if (parsed.stream === false) {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              choices: [{ message: { content: '<think>reasoning</think>### 一、本命核心格局\n這是一份由伺服器端受控大模型生成的深度詳批報告。' } }],
            }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
          res.write('data: {"choices":[{"delta":{"content":"你的命盤"}}]}\n\n');
          res.write('data: {"choices":[{"delta":{"content":"格局沉穩。"}}]}\n\n');
          res.write('data: [DONE]\n\n');
          res.end();
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise((r) => mockLlm.listen(0, '127.0.0.1', r));
    const mockPort = mockLlm.address().port;

    try {
      const statusRes = await fetch(`${url}/api/status`);
      assert.equal(statusRes.status, 200);
      const statusJson = await statusRes.json();
      assert.equal(statusJson.ok, true);
      assert.equal(statusJson.version, '5.0.0');
      assert.ok(statusJson.cache && statusJson.concurrency && statusJson.monetization);

      // AdSense / SEO crawler routes
      const adsRes = await fetch(`${url}/ads.txt`);
      assert.equal(adsRes.status, 200);
      const robotsRes = await fetch(`${url}/robots.txt`);
      assert.equal(robotsRes.status, 200);
      assert.ok((await robotsRes.text()).includes('Sitemap:'));
      const sitemapRes = await fetch(`${url}/sitemap.xml`);
      assert.equal(sitemapRes.status, 200);
      assert.ok((await sitemapRes.text()).includes('<urlset'));

      // Two-person Synastry API
      const synRes = await fetch(`${url}/api/synastry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          relationType: 'love',
          personA: { name: '小明', date: '2000-08-16', time: '04:30', city: 'taipei', gender: 'female' },
          personB: { name: '小華', date: '1999-11-22', time: '14:00', city: 'taichung', gender: 'male' },
        }),
      });
      assert.equal(synRes.status, 200);
      const synJson = await synRes.json();
      assert.equal(synJson.ok, true);
      assert.ok(synJson.data.score >= 30 && synJson.data.score <= 98);
      assert.ok(synJson.data.dimensions && synJson.data.analysis.ziwei);
      assert.ok(synJson.data.personA.dayMaster && synJson.data.personB.dayMaster);

      // Deterministic same-day same-question I Ching lot (never random gacha on repeated clicks!)
      const lot1 = await (await fetch(`${url}/api/divination/draw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
        body: JSON.stringify({ topic: 'overview', question: '今年會換工作嗎' }),
      })).json();
      const lot2 = await (await fetch(`${url}/api/divination/draw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
        body: JSON.stringify({ topic: 'overview', question: '今年會換工作嗎？' }),
      })).json();
      assert.equal(lot1.ok, true);
      assert.equal(lot1.data.hexagram.code, lot2.data.hexagram.code);
      assert.equal(lot1.data.movingYao.index, lot2.data.movingYao.index);
      assert.equal(lot1.data.topic, 'career');

      // LINE Webhook rejects unconfigured or bad signature safely
      const lineRes = await fetch(`${url}/api/line/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: [] }),
      });
      assert.ok([401, 503].includes(lineRes.status));

      // AdSense compliance legal pages
      const privRes = await fetch(`${url}/privacy`);
      assert.equal(privRes.status, 200);
      assert.ok((await privRes.text()).includes('隱私權政策'));
      const termsRes = await fetch(`${url}/terms`);
      assert.equal(termsRes.status, 200);
      assert.ok((await termsRes.text()).includes('服務條款'));

      const syncRes = await fetch(`${url}/api/profile/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: '2000-08-16', time: '04:30', city: 'taipei', gender: 'female', targetYear: 2026 }),
      });
      const syncJson = await syncRes.json();
      assert.equal(syncJson.ok, true);
      assert.equal(syncJson.resolvedTimeIndex, 2);
      assert.ok(syncJson.bazi.daYun.cycles.length >= 8);
      assert.equal(syncJson.ziwei.chart.palaces.length, 12);

      // Offline interactive interpreter check
      const offlineUnit = interpretOffline({
        question: '請解析我的感情互動模式與夫妻宮重點',
        bazi: syncJson.bazi,
        ziwei: syncJson.ziwei,
      });
      assert.equal(offlineUnit.intent, 'love');
      assert.ok(offlineUnit.reply.includes('夫妻'));
      assert.ok(offlineUnit.citations.length >= 2);

      const chatOfflineRes = await fetch(`${url}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'offline',
          messages: [{ role: 'user', content: '請看今年流年與大運' }],
          context: { bazi: syncJson.bazi, ziwei: syncJson.ziwei },
        }),
      });
      const chatOfflineJson = await chatOfflineRes.json();
      assert.equal(chatOfflineJson.ok, true);
      assert.equal(chatOfflineJson.intent, 'timing');
      assert.ok(chatOfflineJson.reply.includes('2026'));

      // Model discovery + streaming LLM chat test against local mock OpenAI endpoint
      const modelsRes = await fetch(`${url}/api/chat/models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: `http://127.0.0.1:${mockPort}/v1` }),
      });
      const modelsJson = await modelsRes.json();
      assert.equal(modelsJson.ok, true);
      assert.deepEqual(modelsJson.models, ['mock-fortune-model']);

      const chatStreamRes = await fetch(`${url}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'llm',
          stream: true,
          messages: [{ role: 'user', content: '給我一句總結' }],
          context: { bazi: syncJson.bazi, ziwei: syncJson.ziwei },
          llm: { baseUrl: `http://127.0.0.1:${mockPort}/v1`, model: 'mock-fortune-model' },
        }),
      });
      assert.equal(chatStreamRes.status, 200);
      const sseText = await chatStreamRes.text();
      assert.ok(sseText.includes('你的命盤'));
      assert.ok(sseText.includes('格局沉穩。'));

      const almRes = await fetch(`${url}/api/almanac/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: '2027-01-10', to: '2027-01-14', event: 'wedding' }),
      });
      const almJson = await almRes.json();
      assert.equal(almJson.ok, true);
      assert.equal(almJson.report.checkedDays, 5);

      const homeRes = await fetch(`${url}/`);
      assert.equal(homeRes.status, 200);
      const html = await homeRes.text();
      assert.ok(html.includes('歲時星曆'));

      const traversalRes = await fetch(`${url}/../package.json`);
      assert.ok([403, 404].includes(traversalRes.status));
    } finally {
      await new Promise((r) => server.close(r));
      await new Promise((r) => mockLlm.close(r));
    }

    // Public hardened mode must block client-supplied LLM SSRF proxy while supporting controlled one-time deep report unlock
    let mockPremiumMode = 'ok';
    const mockPremium = http.createServer((req, res) => {
      if (req.url === '/v1/chat/completions') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        if (mockPremiumMode === 'reasoning_only') {
          res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '', reasoning_content: 'only internal thinking' } }] }));
          return;
        }
        if (mockPremiumMode === 'truncated') {
          res.end(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '### 一、殘稿'.repeat(30) } }] }));
          return;
        }
        const fullText = [
          '<think>hidden</think>',
          '### 一、專屬詳批與核心盲點',
          '已通過伺服器端受控解鎖碼驗證。從雙方八字四柱與紫微命宮及夫妻宮綜合觀察，你們的核心磁場互補度高，但在壓力事件來臨時，彼此處理情緒的節奏截然不同，一方傾向先獨處消化、另一方希望立刻把話講清楚。',
          '### 二、實際分工與避雷建議',
          '建議在重大金錢或職涯決定前，預留二十四小時冷靜期並把關鍵條件條列討論，避免在疲憊時做情緒化表態；同時維持每週一次不滑手機的深度對話，能讓長期信任感穩定提升。',
        ].join('\n');
        res.end(JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: fullText } }],
        }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise((r) => mockPremium.listen(0, '127.0.0.1', r));
    const prevUrl = process.env.TAIWAN_FORTUNE_PREMIUM_LLM_URL;
    const prevModel = process.env.TAIWAN_FORTUNE_PREMIUM_LLM_MODEL;
    process.env.TAIWAN_FORTUNE_PREMIUM_LLM_URL = `http://127.0.0.1:${mockPremium.address().port}/v1`;
    process.env.TAIWAN_FORTUNE_PREMIUM_LLM_MODEL = 'mock-omlx-qwen';

    const pub = await startServer({ host: '127.0.0.1', port: 0, publicMode: true });
    try {
      const pubStatus = await (await fetch(`${pub.url}/api/status`)).json();
      assert.equal(pubStatus.publicMode, true);
      assert.equal(pubStatus.monetization.premiumAiConfigured, true);
      const blockedModels = await fetch(`${pub.url}/api/chat/models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: 'http://127.0.0.1:18083/v1' }),
      });
      assert.equal(blockedModels.status, 403);
      const blockedLlm = await fetch(`${pub.url}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'llm', messages: [{ role: 'user', content: 'hi' }] }),
      });
      assert.equal(blockedLlm.status, 403);
      const okOffline = await fetch(`${pub.url}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'offline', messages: [{ role: 'user', content: '整體命格' }] }),
      });
      assert.equal(okOffline.status, 200);

      // Deep report must reject invalid unlock code with 403
      const badUnlock = await fetch(`${pub.url}/api/report/deep`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unlockCode: 'STAR-FAKE-0000', synastry: { score: 80 } }),
      });
      assert.equal(badUnlock.status, 403);

      // Concurrent double-spend test: 3 simultaneous requests with the same 1-use code must yield exactly 1x 200 and 2x 403
      const issued = issueCode({ uses: 1, label: 'acceptance-test', expiresDays: 1 });
      const synSample = await calculateSynastry({
        personA: { date: '2000-08-16', time: '04:30', gender: 'female' },
        personB: { date: '1999-11-22', time: '14:00', gender: 'male' },
      });
      const raceRes = await Promise.all([1, 2, 3].map(() =>
        fetch(`${pub.url}/api/report/deep`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ unlockCode: issued.code, synastry: synSample }),
        })
      ));
      const raceStatuses = raceRes.map((r) => r.status).sort();
      assert.deepEqual(raceStatuses, [200, 403, 403]);
      const okResp = raceRes.find((r) => r.status === 200);
      const okDeepJson = await okResp.json();
      assert.equal(okDeepJson.engine, 'premium-ai');
      assert.equal(okDeepJson.remainingUses, 0);
      assert.ok(okDeepJson.report.includes('專屬詳批'));
      assert.ok(!okDeepJson.report.includes('<think>'));

      // Referral-verified share-to-unlock: legacy /api/share/unlock disabled (410), invite needs real friend visit (different IP + device), multi-share accumulates!
      const legacyShare = await fetch(`${pub.url}/api/share/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel: 'web-share' }),
      });
      assert.equal(legacyShare.status, 410);

      const ownerIp = `198.51.100.${Math.floor(Math.random() * 180) + 10}`;
      const friendIp1 = `203.0.113.${Math.floor(Math.random() * 180) + 10}`;
      const friendIp2 = `192.0.2.${Math.floor(Math.random() * 180) + 10}`;
      const devOwner = `devO_${Date.now()}_owner`;
      const devFriend1 = `devF1_${Date.now()}_f1`;
      const devFriend2 = `devF2_${Date.now()}_f2`;

      // 1) Creating invite does NOT issue unlock code yet
      const invRes = await fetch(`${pub.url}/api/share/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ownerIp },
        body: JSON.stringify({ kind: 'reading', deviceId: devOwner }),
      });
      assert.equal(invRes.status, 200);
      const invJson = await invRes.json();
      assert.equal(invJson.ok, true);
      assert.ok(invJson.inviteId && invJson.inviteUrl.includes(`?ref=${invJson.inviteId}`));
      assert.equal(invJson.code, null);
      assert.equal(invJson.verifiedClicks, 0);

      // 2) Self-click (same IP or same device) & link preview bot MUST be rejected
      const selfIpVisit = await (await fetch(`${pub.url}/api/share/visit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ownerIp, 'user-agent': 'Mozilla/5.0' },
        body: JSON.stringify({ inviteId: invJson.inviteId, deviceId: devFriend1 }),
      })).json();
      assert.equal(selfIpVisit.counted, false);

      const selfDevVisit = await (await fetch(`${pub.url}/api/share/visit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': friendIp1, 'user-agent': 'Mozilla/5.0' },
        body: JSON.stringify({ inviteId: invJson.inviteId, deviceId: devOwner }),
      })).json();
      assert.equal(selfDevVisit.counted, false);

      const botVisit = await (await fetch(`${pub.url}/api/share/visit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': friendIp1, 'user-agent': 'facebookexternalhit/1.1' },
        body: JSON.stringify({ inviteId: invJson.inviteId, deviceId: devFriend1 }),
      })).json();
      assert.equal(botVisit.counted, false);

      // 3) Stranger MUST NOT be able to steal owner's code via /api/share/status
      const strangerStatus = await fetch(`${pub.url}/api/share/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': friendIp1 },
        body: JSON.stringify({ inviteId: invJson.inviteId, deviceId: devFriend1 }),
      });
      assert.equal(strangerStatus.status, 403);

      // 4) Real friend #1 visits -> issues 1-use STAR code; duplicate click ignored
      const realVisit1 = await (await fetch(`${pub.url}/api/share/visit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': friendIp1, 'user-agent': 'Mozilla/5.0 Mobile' },
        body: JSON.stringify({ inviteId: invJson.inviteId, deviceId: devFriend1 }),
      })).json();
      assert.equal(realVisit1.counted, true);
      assert.equal(realVisit1.verifiedClicks, 1);

      const dupVisit1 = await (await fetch(`${pub.url}/api/share/visit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': friendIp1, 'user-agent': 'Mozilla/5.0 Mobile' },
        body: JSON.stringify({ inviteId: invJson.inviteId, deviceId: devFriend1 }),
      })).json();
      assert.equal(dupVisit1.counted, false);

      const st1 = await (await fetch(`${pub.url}/api/share/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ownerIp },
        body: JSON.stringify({ inviteId: invJson.inviteId, deviceId: devOwner }),
      })).json();
      assert.ok(st1.code && st1.code.startsWith('STAR-'));
      assert.equal(st1.remainingUses, 1);

      // 5) Real friend #2 visits -> accumulates +1 on the SAME code (multi-share earns more!)
      const realVisit2 = await (await fetch(`${pub.url}/api/share/visit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': friendIp2, 'user-agent': 'Mozilla/5.0 iPhone' },
        body: JSON.stringify({ inviteId: invJson.inviteId, deviceId: devFriend2 }),
      })).json();
      assert.equal(realVisit2.counted, true);
      assert.equal(realVisit2.verifiedClicks, 2);

      const st2 = await (await fetch(`${pub.url}/api/share/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ownerIp },
        body: JSON.stringify({ inviteId: invJson.inviteId, deviceId: devOwner }),
      })).json();
      assert.equal(st2.code, st1.code);
      assert.equal(st2.remainingUses, 2);

      // 6) Consuming 1 use leaves 1 remaining use!
      const shareDeep = await fetch(`${pub.url}/api/report/deep`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ownerIp },
        body: JSON.stringify({ unlockCode: st2.code, synastry: synSample }),
      });
      assert.equal(shareDeep.status, 200);
      assert.equal((await shareDeep.json()).remainingUses, 1);

      // Public mode MUST refuse to consume a paid code when AI is not configured (returns 503 and preserves remainingUses)
      const savedUrl = process.env.TAIWAN_FORTUNE_PREMIUM_LLM_URL;
      delete process.env.TAIWAN_FORTUNE_PREMIUM_LLM_URL;
      try {
        const preserved = issueCode({ uses: 1, label: 'preserve-test', expiresDays: 1 });
        const noAiRes = await fetch(`${pub.url}/api/report/deep`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ unlockCode: preserved.code, synastry: synSample }),
        });
        assert.equal(noAiRes.status, 503);
        process.env.TAIWAN_FORTUNE_PREMIUM_LLM_URL = savedUrl;
        const afterRestore = await fetch(`${pub.url}/api/report/deep`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ unlockCode: preserved.code, synastry: synSample }),
        });
        assert.equal(afterRestore.status, 200);
      } finally {
        process.env.TAIWAN_FORTUNE_PREMIUM_LLM_URL = savedUrl;
      }

      // P0 quality gate regression: reasoning-only or truncated (finish_reason=length) output MUST return 503 and REFUND the unlock code
      const qualityCode = issueCode({ uses: 1, label: 'quality-gate-test', expiresDays: 1 });
      mockPremiumMode = 'reasoning_only';
      const rOnly = await fetch(`${pub.url}/api/report/deep`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unlockCode: qualityCode.code, synastry: synSample }),
      });
      assert.equal(rOnly.status, 503);

      mockPremiumMode = 'truncated';
      const rTrunc = await fetch(`${pub.url}/api/report/deep`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unlockCode: qualityCode.code, synastry: synSample }),
      });
      assert.equal(rTrunc.status, 503);

      mockPremiumMode = 'ok';
      const rOkAfterRefund = await fetch(`${pub.url}/api/report/deep`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unlockCode: qualityCode.code, synastry: synSample }),
      });
      assert.equal(rOkAfterRefund.status, 200);

      // Portaly Webhook: HMAC-SHA256 verification, strict productId enforcement, idempotent paid order issuance, LINE claim anti-hijack, and refund revocation
      const prevPortalySecret = process.env.PORTALY_WEBHOOK_SECRET;
      const prevPortalyPid = process.env.PORTALY_PRODUCT_ID;
      const testSecret = 'test-portaly-secret-key-12345';
      process.env.PORTALY_WEBHOOK_SECRET = testSecret;
      process.env.PORTALY_PRODUCT_ID = 'WiQ3BjaLPXLdDYVXieI0';
      try {
        // Missing productId must be ignored when PORTALY_PRODUCT_ID is configured
        const missingPidPayload = { event: 'paid', data: { id: `missingPid${Date.now()}` } };
        const missingPidSig = crypto.createHmac('sha256', testSecret).update(JSON.stringify(missingPidPayload.data)).digest('hex');
        const missingPidRes = await fetch(`${pub.url}/api/webhook/portaly`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Portaly-Signature': missingPidSig },
          body: JSON.stringify(missingPidPayload),
        });
        assert.equal((await missingPidRes.json()).ignored, true);

        const orderId = `portalyTest${Date.now()}`;
        const paidPayload = {
          event: 'paid',
          timestamp: new Date().toISOString(),
          data: {
            id: orderId,
            productId: 'WiQ3BjaLPXLdDYVXieI0',
            amount: 99,
            currency: 'TWD',
            customerData: { email: 'buyer-test@example.com', name: 'Test', phone: '' },
          },
        };
        const badSigRes = await fetch(`${pub.url}/api/webhook/portaly`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Portaly-Signature': 'deadbeef' },
          body: JSON.stringify(paidPayload),
        });
        assert.equal(badSigRes.status, 401);

        const validSig = crypto.createHmac('sha256', testSecret).update(JSON.stringify(paidPayload.data)).digest('hex');
        const paidRes1 = await fetch(`${pub.url}/api/webhook/portaly`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Portaly-Signature': validSig },
          body: JSON.stringify(paidPayload),
        });
        assert.equal(paidRes1.status, 200);
        const paidJson1 = await paidRes1.json();
        assert.equal(paidJson1.created, true);

        // Idempotent retry must NOT mint a second code
        const paidRes2 = await fetch(`${pub.url}/api/webhook/portaly`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Portaly-Signature': validSig },
          body: JSON.stringify(paidPayload),
        });
        assert.equal((await paidRes2.json()).created, false);

        // Bare email MUST NOT claim someone else's order
        const emailAttempt = buildLineReplyMessages('buyer-test@example.com', 'https://liff.line.me/test', { lineUserId: 'U_EMAIL_ATTACKER' });
        assert.equal(emailAttempt.length, 1);

        // First LINE user with exact orderId claims cleanly; a different LINE user is blocked from hijacking
        const ownerReply = buildLineReplyMessages(orderId, 'https://liff.line.me/test', { lineUserId: 'U_OWNER_1' });
        assert.equal(ownerReply.length, 2);
        assert.ok(ownerReply[1].text.startsWith('STAR-'));
        const hijackerReply = buildLineReplyMessages(orderId, 'https://liff.line.me/test', { lineUserId: 'U_STRANGER_2' });
        assert.equal(hijackerReply.length, 1);
        assert.ok(hijackerReply[0].altText.includes('已被其他帳號領取'));

        // Refund webhook revokes the issued code immediately
        const refundPayload = { event: 'refund', data: { id: orderId, productId: 'WiQ3BjaLPXLdDYVXieI0' } };
        const refundSig = crypto.createHmac('sha256', testSecret).update(JSON.stringify(refundPayload.data)).digest('hex');
        const refundRes = await fetch(`${pub.url}/api/webhook/portaly`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Portaly-Signature': refundSig },
          body: JSON.stringify(refundPayload),
        });
        assert.equal((await refundRes.json()).revoked, true);

        const revokedDeep = await fetch(`${pub.url}/api/report/deep`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ unlockCode: ownerReply[1].text, synastry: synSample }),
        });
        assert.equal(revokedDeep.status, 403);
      } finally {
        if (prevPortalySecret === undefined) delete process.env.PORTALY_WEBHOOK_SECRET;
        else process.env.PORTALY_WEBHOOK_SECRET = prevPortalySecret;
        if (prevPortalyPid === undefined) delete process.env.PORTALY_PRODUCT_ID;
        else process.env.PORTALY_PRODUCT_ID = prevPortalyPid;
      }
    } finally {
      if (prevUrl === undefined) delete process.env.TAIWAN_FORTUNE_PREMIUM_LLM_URL;
      else process.env.TAIWAN_FORTUNE_PREMIUM_LLM_URL = prevUrl;
      if (prevModel === undefined) delete process.env.TAIWAN_FORTUNE_PREMIUM_LLM_MODEL;
      else process.env.TAIWAN_FORTUNE_PREMIUM_LLM_MODEL = prevModel;
      await new Promise((r) => pub.server.close(r));
      await new Promise((r) => mockPremium.close(r));
    }
  });

  const failures = results.filter((r) => !r.ok);
  const summary = {
    suite: 'taiwan-fortune-engine acceptance v5.0.0',
    platform: caps.platform,
    verificationMode:
      caps.cnlunar.available && caps.sxtwl.available
        ? 'full-multi-engine'
        : caps.cnlunar.available
          ? 'dual-almanac-no-sxtwl'
          : 'single-engine-fallback',
    total: results.length,
    passed: results.length - failures.length,
    failed: failures.length,
    tests: results,
  };
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
  if (failures.length) process.exitCode = 1;
}

runAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
