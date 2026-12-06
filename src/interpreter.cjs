'use strict';
/**
 * Deterministic Offline Vernacular Fortune Interpreter (v2.1.0)
 * Generates grounded, conversational Traditional Chinese readings directly from
 * verified BaZi, ZiWei Dou Shu, and Almanac engine outputs — zero hallucinations,
 * zero external API dependency. Also builds structured system prompts for optional LLM mode.
 */

const DAY_MASTER_PROFILES = {
  甲: { element: '陽木', image: '參天大樹', traits: '重原則、具向上生長與開創力，喜歡有方向感與主導空間，較不耐煩瑣碎妥協。', tip: '遇壓力時記得保留彈性，避免過度硬扛。' },
  乙: { element: '陰木', image: '藤蔓花草', traits: '細膩柔韌、適應環境能力強，善於察言觀色與借力使力，人際協調度高。', tip: '做重大決定時別太猶豫，先穩住自己的核心立場。' },
  丙: { element: '陽火', image: '太陽烈火', traits: '熱情明朗、感染力強，重視舞台與成就感，行事直率大方。', tip: '精力充沛時容易衝太快，留一點餘裕沉澱細節效果更好。' },
  丁: { element: '陰火', image: '燭火燈光', traits: '心思縝密、內斂專注，有洞見與品味，擅長深耕專業或在關鍵時刻點亮全局。', tip: '別把情緒悶在心裡，適時表達界線能減少內耗。' },
  戊: { element: '陽土', image: '高山厚土', traits: '沉穩可靠、承載力強，重視承諾與長期累積，給人很強的安全感。', tip: '偶爾需要主動擁抱變化，別讓穩重變成猶豫。' },
  己: { element: '陰土', image: '田園沃土', traits: '務實包容、細心周到，善於整合資源與照顧團隊細節，執行耐力佳。', tip: '注意不要攬下太多不屬於自己的責任。' },
  庚: { element: '陽金', image: '刀劍斧鉞', traits: '果斷俐落、講義氣、重效率，擅長破局與解決棘手問題，執行力突出。', tip: '溝通時多放一點緩衝語氣，能讓你的專業更受擁戴。' },
  辛: { element: '陰金', image: '珠寶首飾', traits: '敏銳講究、重視質感與尊嚴，對美感、細節與價值判斷有高標準。', tip: '對自己與他人不必求全責備，容錯空間反而能帶來驚喜。' },
  壬: { element: '陽水', image: '江河大海', traits: '格局宏大、思維靈活、學習快且包容度高，適合跨領域與動態環境。', tip: '想法多元時，挑定一兩個主軸深挖最容易變現成果。' },
  癸: { element: '陰水', image: '雨露清泉', traits: '直覺敏銳、善體人意、思慮深入，擅長策劃、觀察趨勢與幕後運籌。', tip: '避免過度預演未發生的擔憂，把靈感化成小步行動最有效。' },
};

const MAJOR_STAR_NOTES = {
  紫微: '具領導統御與主見意識，重視格局與品質，適合掌舵或建立個人專業權威。',
  天機: '頭腦靈動、善於策劃分析與變通，重視效率與創意，但不宜同時分散太多戰線。',
  太陽: '光明外放、熱心奉獻、重視名譽與影響力，適合對外溝通、服務或帶動團隊。',
  武曲: '務實果決、財星特質鮮明，重執行成果與數字紀律，抗壓性高。',
  天同: '溫和重感受、具福氣與人緣，講究生活品質，在正向環境中更能發揮潛力。',
  廉貞: '愛恨分明、公關與企圖心強，兼有藝術感與規矩意識，重視自我價值與分寸。',
  天府: '穩健守成、擅長資源統籌與風險控管，具庫星特質，重穩定累積。',
  太陰: '細膩溫柔、重視安全感與美感，擅長長期規劃、資產累積與幕後精細工作。',
  貪狼: '多才多藝、人際魅力強、好奇心旺，善於拓展人脈、行銷與多元嘗試。',
  巨門: '口才與思辨力佳、觀察入微，適合研究、顧問、教學、溝通或把關工作，留意言語分寸。',
  天相: '重視平衡、體面與合作精神，天生具備協調與輔佐能力，做事講究程序。',
  天梁: '具長者風範與原則感，重道義、擅長排憂解難與制度監理，帶蔭庇特質。',
  七殺: '行動力與魄力十足、獨立開創，越有挑戰的環境越能激發潛能，忌衝動決斷。',
  破軍: '富突破與革新能量，不甘於一成不變，適合轉型、開荒或從零到一的專案。',
};

const MUTAGEN_MEANING = {
  祿: '主資源、機會、順遂與人緣流動',
  權: '主掌控、企圖心、專業主導與突破力',
  科: '主名聲、貴人、學習考運與理性梳理',
  忌: '主執著、在意、責任壓力與需要修煉的課題（非單純壞事，常代表你最投入之處）',
};

function findPalace(ziwei, name) {
  return ziwei?.chart?.palaces?.find((p) => p.name === name) || null;
}

function formatPalaceSummary(p, allPalaces = []) {
  if (!p) return '（尚未排出此宮位）';
  const majors = (p.majorStars || [])
    .map((s) => `${s.name}${s.brightness ? `(${s.brightness})` : ''}${s.mutagen ? `[化${s.mutagen}]` : ''}`)
    .join('、');
  const minors = (p.minorStars || [])
    .slice(0, 6)
    .map((s) => `${s.name}${s.mutagen ? `[化${s.mutagen}]` : ''}`)
    .join('、');

  let base = `**${p.name}（${p.heavenlyStem}${p.branch}${p.isBodyPalace ? '・身宮' : ''}）**：`;
  if (majors) {
    base += `主星坐落 **${majors}**`;
  } else {
    const opp = allPalaces[p.sanFangSiZheng?.opposite];
    const oppStars = (opp?.majorStars || []).map((s) => s.name).join('、') || '無主星';
    base += `本宮為空宮，傳統三合派常參照對宮【${opp?.name || '對宮'}】之 **${oppStars}** 借星觀察`;
  }
  if (minors) base += `；輔星見 ${minors}`;
  base += '。';

  const notes = (p.majorStars || [])
    .map((s) => (MAJOR_STAR_NOTES[s.name] ? `- **${s.name}**：${MAJOR_STAR_NOTES[s.name]}` : null))
    .filter(Boolean);

  return [base, ...notes].join('\n');
}

function summarizeElements(elements = {}) {
  const entries = Object.entries(elements)
    .map(([k, v]) => ({ k, v: Number(v) || 0 }))
    .sort((a, b) => b.v - a.v);
  if (!entries.length) return '';
  const mapName = { wood: '木', fire: '火', earth: '土', metal: '金', water: '水' };
  const top = entries[0];
  const low = entries[entries.length - 1];
  const topName = mapName[top.k] || top.k;
  const lowName = mapName[low.k] || low.k;
  return `五行能量以 **${topName}（${top.v.toFixed(1)}%）** 最旺、**${lowName}（${low.v.toFixed(1)}%）** 相對最弱。實務上「強處看優勢發揮、弱處看平衡補強」，不等於缺什麼就一定不好，仍須配合月令與喜用神整體觀察。`;
}

function detectIntent(question) {
  const q = String(question || '').trim();
  if (/擇日|日子|好日|結婚日|登記|入宅|搬家|安床|開市|黃曆/.test(q)) return 'almanac';
  if (/流年|今年|明年|大運|大限|運勢|運氣|幾歲|202\d/.test(q)) return 'timing';
  if (/四化|化祿|化權|化科|化忌/.test(q)) return 'sihua';
  if (/感情|婚姻|對象|桃花|伴侶|另一半|結婚|夫妻|戀愛/.test(q)) return 'love';
  if (/事業|工作|轉職|升遷|創業|職場|官祿|老闆|專業/.test(q)) return 'career';
  if (/財運|賺錢|投資|理財|偏財|正財|財帛|收入|存款/.test(q)) return 'wealth';
  if (/五行|缺|補|健康|疾厄|身體|幸運/.test(q)) return 'elements';
  return 'overview';
}

function interpretOffline({ question, bazi = null, ziwei = null, almanac = null }) {
  const intent = detectIntent(question);
  const sections = [];
  const citations = [];
  let suggestions = [];

  if (!bazi && !ziwei && !almanac) {
    return {
      mode: 'offline-rules',
      intent,
      reply:
        '請先在左側設定你的出生日期、時間與性別，點選「**一鍵同步排盤（八字＋紫微）**」，我就能根據你真實的四柱干支、五行大運與紫微十二宮為你進行一對一白話互動解盤！',
      citations: [],
      suggestions: ['先用示範生辰排盤體驗看看'],
    };
  }

  const dm = bazi?.dayMaster;
  const dmInfo = dm ? DAY_MASTER_PROFILES[dm] : null;
  const allPalaces = ziwei?.chart?.palaces || [];

  if (intent === 'overview') {
    sections.push('### 命格總覽與核心特質');
    if (bazi && dmInfo) {
      citations.push(`八字四柱：${bazi.pillars.year.ganZhi} / ${bazi.pillars.month.ganZhi} / ${bazi.pillars.day.ganZhi} / ${bazi.pillars.hour.ganZhi}`);
      sections.push(
        `1. **八字日主（${dm}・${dmInfo.element}，象意：${dmInfo.image}）**\n   ${dmInfo.traits}\n   - 實用提醒：${dmInfo.tip}\n   - ${summarizeElements(bazi.elements)}`
      );
    }
    if (ziwei) {
      const ming = findPalace(ziwei, '命宮');
      citations.push(`紫微命宮：${ming?.heavenlyStem || ''}${ming?.branch || ''}（${ziwei.chart.fiveElementsClass}）`);
      sections.push(`2. **紫微斗數核心格局（${ziwei.chart.fiveElementsClass}，命主 ${ziwei.chart.soul}／身主 ${ziwei.chart.body}）**\n${formatPalaceSummary(ming, allPalaces)}`);
      if (ziwei.chart.natalMutagens?.length) {
        sections.push(
          `3. **生年四化焦點**\n` +
            ziwei.chart.natalMutagens
              .map((m) => `- **${m.star}化${m.mutagen}** 落入【${m.palace}】：${MUTAGEN_MEANING[m.mutagen] || ''}。`)
              .join('\n')
        );
      }
    }
    suggestions = ['深入看感情與夫妻宮', '深入看事業與轉職方向', '解析財運與理財特質', '看今年流年與目前大運'];
  } else if (intent === 'love') {
    sections.push('### 感情互動與婚姻格局解析');
    if (ziwei) {
      const spouse = findPalace(ziwei, '夫妻');
      const fude = findPalace(ziwei, '福德');
      citations.push(`紫微夫妻宮：${spouse?.heavenlyStem || ''}${spouse?.branch || ''}`, `紫微福德宮：${fude?.heavenlyStem || ''}${fude?.branch || ''}`);
      sections.push(`1. **伴侶互動模式（夫妻宮）**\n${formatPalaceSummary(spouse, allPalaces)}`);
      sections.push(`2. **內在情感需求（福德宮）**\n${formatPalaceSummary(fude, allPalaces)}`);
      const loveMut = (ziwei.chart.natalMutagens || []).filter((m) => ['夫妻', '福德', '子女', '命宮'].includes(m.palace));
      if (loveMut.length) {
        sections.push(
          '3. **與感情相關的生年四化**\n' +
            loveMut.map((m) => `- **${m.star}化${m.mutagen}** 在【${m.palace}】：${MUTAGEN_MEANING[m.mutagen]}。`).join('\n')
        );
      }
    }
    if (bazi) {
      citations.push(`八字日支（配偶宮）：${bazi.pillars.day.branch}（日柱 ${bazi.pillars.day.ganZhi}）`);
      sections.push(
        `**八字日柱觀察**：日柱為 **${bazi.pillars.day.ganZhi}**（納音${bazi.pillars.day.naYin}），日支「${bazi.pillars.day.branch}」為配偶宮所在，藏干包含 **${(bazi.pillars.day.hiddenStems || []).join('、')}**；互動上建議多留意雙方作息與溝通節奏的互補。`
      );
    }
    suggestions = ['看今年流年感情與人際走勢', '我們該如何篩選結婚／登記好日子？', '看事業與財運如何兼顧'];
  } else if (intent === 'career') {
    sections.push('### 事業發展與官祿宮解析');
    if (ziwei) {
      const career = findPalace(ziwei, '官祿');
      const travel = findPalace(ziwei, '遷移');
      citations.push(`紫微官祿宮：${career?.heavenlyStem || ''}${career?.branch || ''}`, `紫微遷移宮：${travel?.heavenlyStem || ''}${travel?.branch || ''}`);
      sections.push(`1. **工作型態與職場角色（官祿宮）**\n${formatPalaceSummary(career, allPalaces)}`);
      sections.push(`2. **外部舞台與貴人運（遷移宮）**\n${formatPalaceSummary(travel, allPalaces)}`);
    }
    if (bazi && dmInfo) {
      citations.push(`八字月柱（事業宮位參考）：${bazi.pillars.month.ganZhi}（十神：${bazi.pillars.month.tenGod}）`);
      sections.push(
        `3. **八字十神與氣勢**：月柱為 **${bazi.pillars.month.ganZhi}**（天干十神為 **${bazi.pillars.month.tenGod}**），搭配日主 ${dm}（${dmInfo.image}）特質，建議選擇能發揮核心專長且權責清晰的舞台。`
      );
    }
    suggestions = ['解析我的財運與理財風格', '看目前大運與今年流年機會', '我的生年四化該怎麼善用？'];
  } else if (intent === 'wealth') {
    sections.push('### 財運特質與資產累積解析');
    if (ziwei) {
      const wealth = findPalace(ziwei, '財帛');
      const prop = findPalace(ziwei, '田宅');
      citations.push(`紫微財帛宮：${wealth?.heavenlyStem || ''}${wealth?.branch || ''}`, `紫微田宅宮：${prop?.heavenlyStem || ''}${prop?.branch || ''}`);
      sections.push(`1. **現金流與進財模式（財帛宮）**\n${formatPalaceSummary(wealth, allPalaces)}`);
      sections.push(`2. **守財與置產庫位（田宅宮）**\n${formatPalaceSummary(prop, allPalaces)}`);
    }
    if (bazi) {
      const tenGods = ['year', 'month', 'hour'].map((k) => `${k === 'year' ? '年' : k === 'month' ? '月' : '時'}柱${bazi.pillars[k].tenGod}`).join('、');
      citations.push(`八字天干十神：${tenGods}`);
      sections.push(`3. **八字財星與配置**：命盤天干十神分布為 ${tenGods}；${summarizeElements(bazi.elements)}`);
    }
    suggestions = ['今年流年財運與大運節奏如何？', '看事業官祿宮如何帶動收入', '看整體命格優勢'];
  } else if (intent === 'timing') {
    sections.push('### 大運與流年運限節奏');
    if (bazi?.daYun) {
      const cur = bazi.daYun.cycles.find((c) => c.isCurrent);
      citations.push(`八字 ${bazi.annual.year} 流年：${bazi.annual.ganZhi}（${bazi.annual.zodiac}）`);
      sections.push(
        `1. **八字大運與 ${bazi.annual.year} 流年**\n` +
          (cur
            ? `- 目前行 **${cur.ganZhi}** 大運（${cur.startAge}–${cur.endAge} 歲，西元 ${cur.startYear}–${cur.endYear}），屬於十年階段主旋律。\n`
            : '- 請確認目標流年年份是否落在大運區間內。\n') +
          `- **${bazi.annual.year} 流年干支為 ${bazi.annual.ganZhi}**（生肖屬${bazi.annual.zodiac}，納音${bazi.annual.naYin}），建議結合原局日柱 ${bazi.pillars.day.ganZhi} 觀察年度變動重點。`
      );
    }
    if (ziwei?.horoscope && !ziwei.horoscope.error) {
      const h = ziwei.horoscope;
      citations.push(`紫微運限（${h.targetDate}，虛歲 ${h.nominalAge}）`);
      sections.push(
        `2. **紫微斗數運限（${h.targetDate}・虛歲 ${h.nominalAge} 歲）**\n` +
          `- **大限干支**：${h.decadal?.heavenlyStem || ''}${h.decadal?.earthlyBranch || ''}，大限四化依序為【祿／權／科／忌】：**${(h.decadal?.mutagen || []).join('、') || '無'}**。\n` +
          `- **流年干支**：${h.yearly?.heavenlyStem || ''}${h.yearly?.earthlyBranch || ''}，流年四化依序為【祿／權／科／忌】：**${(h.yearly?.mutagen || []).join('、') || '無'}**。\n` +
          '- 實務口訣：**大限看格局起伏、流年看事件應期**；化祿與化科處宜順勢拓展，化忌處宜提前預留緩衝並謹慎決策。'
      );
    }
    suggestions = ['改看明年或後年流年變化（可拖動左側流年滑桿）', '深入看事業與職場機會', '深入看感情與人際互動'];
  } else if (intent === 'sihua') {
    sections.push('### 生年四化（祿・權・科・忌）核心解讀');
    if (ziwei?.chart?.natalMutagens?.length) {
      citations.push(`生年四化共 ${ziwei.chart.natalMutagens.length} 顆`);
      sections.push(
        ziwei.chart.natalMutagens
          .map((m) => `- **${m.star}化${m.mutagen}**（落【${m.palace}】${m.branch}宮）：${MUTAGEN_MEANING[m.mutagen] || ''}。`)
          .join('\n')
      );
      sections.push('\n> 小提醒：不同紫微流派（如三合派、北派飛星、中州派）對部分天干四化表略有差異，本系統採用 `iztro` 預設標準供文化研究對照。');
    } else {
      sections.push('目前尚未排出紫微命盤，請先在左側點選「一鍵同步排盤」。');
    }
    suggestions = ['看今年流年四化怎麼連動', '看夫妻宮與感情解析', '看事業官祿宮'];
  } else if (intent === 'elements') {
    sections.push('### 八字五行能量與健康生活建議');
    if (bazi) {
      citations.push(`八字五行分佈：${Object.entries(bazi.elements).map(([k, v]) => `${k}:${v}%`).join(' / ')}`);
      sections.push(`1. **五行能量結構**：${summarizeElements(bazi.elements)}`);
      sections.push(`2. **輔助宮位參考**：胎元 ${bazi.auxiliary.taiYuan} ｜ 命宮 ${bazi.auxiliary.mingGong} ｜ 身宮 ${bazi.auxiliary.shenGong}。`);
    }
    if (ziwei) {
      const health = findPalace(ziwei, '疾厄');
      citations.push(`紫微疾厄宮：${health?.heavenlyStem || ''}${health?.branch || ''}`);
      sections.push(`3. **紫微疾厄宮（體質與壓力反應參考）**\n${formatPalaceSummary(health, allPalaces)}`);
    }
    sections.push('\n> 健康提醒：命理僅供作息與壓力覺察之文化參考，任何身體不適請務必諮詢專業醫師。');
    suggestions = ['看整體命格總覽', '看今年流年運勢', '看事業與工作節奏'];
  } else if (intent === 'almanac') {
    sections.push('### 台灣民俗擇日結合建議');
    if (almanac && almanac.ranked?.length) {
      const top = almanac.ranked.slice(0, 3);
      citations.push(`擇日區間：${almanac.parameters.from} ~ ${almanac.parameters.to}（${almanac.parameters.eventLabel}）`);
      sections.push(
        `根據你最近一次在「擇日日曆」掃描的 **${almanac.parameters.eventLabel}**（${almanac.parameters.from} ～ ${almanac.parameters.to}，共 ${almanac.checkedDays} 天），排名前三候選日為：\n` +
          top
            .map(
              (d, idx) =>
                `${idx + 1}. **${d.date}（週${d.weekday}・農曆 ${d.lunar.display}）** — ${d.pillars.day}日｜分數 ${d.score}｜狀態：${d.scope}${d.holiday.items.length ? `（${d.holiday.items.map((h) => h.name).join('、')}）` : ''}`
            )
            .join('\n')
      );
      if (bazi) {
        sections.push(
          `\n**與你八字的連動檢查**：你的年支為「**${bazi.pillars.year.branch}**」、日支為「**${bazi.pillars.day.branch}**」，建議在左側擇日頁將這兩個地支加入「當事人避沖」再重跑一次，即可自動排除直接相沖的日期並檢視當日十二時辰吉時！`
        );
      }
    } else {
      sections.push(
        '你可以先切到「擇日日曆與多源比對」分頁選好日期區間與事由（如嫁娶、戶政結婚登記、入宅、安床、開市），按下比對後再回來問我，我就會直接結合你的八字年支／日支幫你點評前幾名候選日！'
      );
    }
    suggestions = ['看感情與夫妻宮', '看今年流年與大運', '看整體命格優勢'];
  }

  sections.push('\n---\n*本回覆由內建離線白話命理規則引擎即時依據你的真實排盤生成（零外部資料上傳）。若想進行更開放的深度對談，可於右上方「AI 模型設定」接上你的本機模型或 API Key。*');

  return {
    mode: 'offline-rules',
    intent,
    reply: sections.join('\n\n'),
    citations,
    suggestions,
  };
}

function buildLlmSystemPrompt({ bazi = null, ziwei = null, almanac = null }) {
  const contextParts = [];
  if (bazi) {
    contextParts.push(
      '【已計算驗證之八字四柱資料】\n' +
        JSON.stringify(
          {
            input: bazi.input,
            lunarDate: bazi.lunarDate,
            zodiac: bazi.zodiac,
            dayMaster: bazi.dayMaster,
            pillars: bazi.pillars,
            elements: bazi.elements,
            auxiliary: bazi.auxiliary,
            daYun: bazi.daYun,
            annual: bazi.annual,
            scenarios: bazi.scenarios,
            confidencePolicy: bazi.confidencePolicy,
          },
          null,
          2
        )
    );
  }
  if (ziwei) {
    contextParts.push(
      '【已計算驗證之紫微斗數十二宮與運限資料】\n' +
        JSON.stringify(
          {
            date: ziwei.date,
            timeLabel: ziwei.timeLabel,
            gender: ziwei.gender,
            fiveElementsClass: ziwei.chart.fiveElementsClass,
            soul: ziwei.chart.soul,
            body: ziwei.chart.body,
            natalMutagens: ziwei.chart.natalMutagens,
            palaces: ziwei.chart.palaces.map((p) => ({
              name: p.name,
              stemBranch: p.heavenlyStem + p.branch,
              isBodyPalace: p.isBodyPalace,
              decadal: p.decadal?.range,
              majorStars: p.majorStars,
              minorStars: p.minorStars.slice(0, 6),
            })),
            horoscope: ziwei.horoscope,
          },
          null,
          2
        )
    );
  }
  if (almanac && almanac.ranked?.length) {
    contextParts.push(
      '【最近一次台灣民俗擇日多源比對前五名摘要】\n' +
        JSON.stringify(
          {
            parameters: almanac.parameters,
            verificationMode: almanac.verificationMode,
            top5: almanac.ranked.slice(0, 5).map((d) => ({
              date: d.date,
              weekday: d.weekday,
              lunar: d.lunar.display,
              dayPillar: d.pillars.day,
              scope: d.scope,
              score: d.score,
              holiday: d.holiday.items.map((h) => h.name),
              warnings: d.warnings,
            })),
          },
          null,
          2
        )
    );
  }

  return [
    '你是一位溫和、博學且務實的台灣傳統命理與民俗文化研究顧問（精熟子平八字、台灣紫微斗數與傳統擇日通書）。',
    '請嚴格遵守以下原則：',
    '1. 一律使用道地「繁體中文（台灣用語）」自然對話回覆，語氣沉穩有溫度、結構清晰，避免恐嚇、宿命論或江湖術士腔。',
    '2. **嚴格忠於下方引擎算出的排盤數據**：提到任何干支、十神、五行比例、紫微宮位、主星亮度、四化與大限流年時，必須 100% 對應下方 JSON，絕不可自行重算或捏造不存在的星曜。',
    '3. 若生辰資料標註為估計（approximate）且有 scenarios 差異，主動提醒使用者相鄰時辰的差別。',
    '4. 若有健康、法律、婚姻重大決策或財務投資問題，提供傳統命理觀點的同時，保持理性邊界與文化研究立場。',
    '5. 每次回答結尾可簡短拋出 2～3 個自然延續的互動追問方向，讓對話有來有往。',
    '',
    contextParts.length ? contextParts.join('\n\n') : '（使用者尚未排盤，請溫和引導他於左側填寫生辰或選擇擇日區間。）',
  ].join('\n');
}

module.exports = { interpretOffline, buildLlmSystemPrompt, detectIntent };
