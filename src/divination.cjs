'use strict';
/**
 * Zero-friction Daily Divination / I Ching & Traditional Lot Drawer (v3.0.0)
 * Designed for LINE visitors who don't know their birth hour yet and want
 * an immediate, grounded, non-sycophantic reflection.
 */
const crypto = require('node:crypto');

const HEXAGRAMS = [
  {
    code: '01',
    name: '乾為天',
    gua: '䷀',
    level: '上吉',
    verdict: '時機已熟，別再等別人點頭。',
    summary: '這是一支主導權回到自己手上的卦。你心裡其實早有答案，只是還在顧慮旁人看法。',
    love: '與其猜測對方心意，不如直接把界線與期待說清楚，曖昧拉長對你不利。',
    career: '適合主動爭取舞台或提出新方案，但切忌一次開太多戰線，挑最重要的一件事先推到底。',
    action: '今天內把拖延最久的那一則關鍵訊息或決定送出去。',
  },
  {
    code: '02',
    name: '坤為地',
    gua: '䷁',
    level: '中平偏吉',
    verdict: '先承接，不硬碰，後發反而先至。',
    summary: '現在不是搶出頭的節奏，而是把基本盤與人脈穩住的時刻。誰先沉不住氣，誰就先失分。',
    love: '少給建議、多聽對方沒說出口的疲憊，關係會比急著講道理更快回溫。',
    career: '先把手邊正在跑的案子做出無可挑剔的交付，下一個機會會從現有合作方長出來。',
    action: '先觀察三天，不要在情緒高點做任何不可逆的承諾。',
  },
  {
    code: '11',
    name: '地天泰',
    gua: '䷊',
    level: '大吉',
    verdict: '上下互通，順流而行。',
    summary: '先前卡住的溝通與資源開始鬆動，這段時間適合談合作、解心結，別把好運浪費在舊怨上。',
    love: '適合安排一次不滑手機的長談或小旅行，彼此對未來的共識會清楚很多。',
    career: '跨部門協調、面試或談條件的成功率高於平常，可以適度把目標定高一點。',
    action: '主動約一位你想重新聯繫的關鍵對象喝杯咖啡。',
  },
  {
    code: '14',
    name: '火天大有',
    gua: '䷍',
    level: '上吉',
    verdict: '資源已在身邊，重點是懂得分享與聚焦。',
    summary: '你有實力也有籌碼，但容易因為太想面面俱到而分散火力。聚焦核心就能放大成果。',
    love: '自信與大方是你此刻最強的吸引力，不必刻意討好，做回舒服的自己即可。',
    career: '正財與口碑正在累積，記得把功勞分給幫過你的人，後續推力會倍增。',
    action: '盤點手邊三件最重要的事，果斷砍掉一件低報酬消耗。',
  },
  {
    code: '15',
    name: '地山謙',
    gua: '䷎',
    level: '吉',
    verdict: '退一步留白，反而贏得全局尊重。',
    summary: '這支卦提醒你「低調勝過張揚」。你不需要證明自己最聰明，把事做成才是硬道理。',
    love: '別在輸贏上較勁，先示弱不是吃虧，而是給彼此下台階。',
    career: '遇到爭議先收斂鋒芒、用數據與結果說話，反而能獲得上位者信任。',
    action: '面對下一個讓你皺眉的請求，先深呼吸十秒再回應。',
  },
  {
    code: '24',
    name: '地雷復',
    gua: '䷗',
    level: '轉折吉',
    verdict: '低谷已過，微光剛回來，別急著狂奔。',
    summary: '就像冬至後陽氣初生，方向已經翻正，但體力與信心還在恢復期，需要小步快跑。',
    love: '舊的相處模式正在鬆脫，給彼此一個重新認識的空間，別急著馬上定義結果。',
    career: '適合重啟一度擱置的計畫或進修，先求每天推進 10%，不要一開始就過度燃燒。',
    action: '今晚早睡一小時，把明天早上第一個小時留給最重要的事。',
  },
  {
    code: '31',
    name: '澤山咸',
    gua: '䷞',
    level: '吉',
    verdict: '感應相通，憑直覺就能察覺真假。',
    summary: '你對人事物氣氛的雷達這陣子特別準，覺得哪裡怪怪的，通常不是你多心。',
    love: '桃花與心動感明顯，單身者適合走出舒適圈；有伴者適合重燃生活小儀式。',
    career: '合作案首重「人對不對盤」，條件再漂亮若價值觀不合也別勉強簽字。',
    action: '相信你第一個安靜下來的直覺，不要被焦慮聲音蓋過。',
  },
  {
    code: '39',
    name: '水山蹇',
    gua: '䷦',
    level: '停看聽',
    verdict: '前方有霧，繞路不是退縮，硬闖才會受傷。',
    summary: '眼前的卡關不是你不夠努力，而是大環境或對方條件還沒到位。硬推只會白費力氣。',
    love: '暫時別逼對方給承諾，把重心收回到自己的生活節奏，焦慮會少一半。',
    career: '先向有經驗的前輩請益或補強關鍵缺口，等下一個節氣轉折再出手。',
    action: '列出目前最卡的一件事，找一位局外人聽聽不同角度。',
  },
  {
    code: '42',
    name: '風雷益',
    gua: '䷩',
    level: '上吉',
    verdict: '利人即是利己，順勢放大你的槓桿。',
    summary: '現在是「付出會有回聲」的窗口期，越願意分享專業與善意，機會回流越快。',
    love: '把心思放在一起完成一件具體小目標，會比反覆確認愛不愛更有安全感。',
    career: '適合發表作品、拓展新客源或承接跨界專案，動起來就會看見增益。',
    action: '把一個你擅長的小經驗寫下來或分享給需要的人。',
  },
  {
    code: '49',
    name: '澤火革',
    gua: '䷰',
    level: '大轉折',
    verdict: '舊皮囊已經裝不下現在的你，該換跑道或換作法了。',
    summary: '延續舊習慣只會越來越悶。變革雖然伴隨陣痛，但留守原地成本更高。',
    love: '關係需要新的互動規則；若一段連結長期只剩消耗，也到了誠實面對的時候。',
    career: '非常適合檢視履歷、調整商業模式或導入新工具，切忌拿舊地圖找新大陸。',
    action: '寫下一個你明知該改、卻拖了半年的習慣，今天先改第一步。',
  },
  {
    code: '50',
    name: '火風鼎',
    gua: '䷱',
    level: '上吉',
    verdict: '慢火熬出真功夫，穩定累積即是大成。',
    summary: '鼎象徵承載與器量。你正在建立能走很多年的基礎，別被別人的短線捷徑晃了心神。',
    love: '務實而長久的陪伴最能打動彼此，一起把日常過好勝過華麗誓言。',
    career: '適合深耕招牌技能或建立團隊制度，三個月後會看見明顯口碑回報。',
    action: '替自己正在做的核心專案定下一個可衡量的兩週小里程碑。',
  },
  {
    code: '63',
    name: '水火既濟',
    gua: '䷾',
    level: '持盈保泰',
    verdict: '階段成果將成，越接近終點越要防鬆懈。',
    summary: '很多事已經走到八九成，最容易出錯的往往是最後一哩的粗心與過度自信。',
    love: '感情進入穩定期後別把對方的好當理所當然，適時表達感謝能守住溫度。',
    career: '簽約、上線或交付前多核對一次細節與備案，就能穩穩把成果收進口袋。',
    action: '檢查正在收尾的一件事，把最容易漏掉的風險補上。',
  },
];

const YAO_NAMES = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'];

function normalizeQuestion(q) {
  return String(q || '')
    .trim()
    .toLowerCase()
    .replace(/[\s？?！!。，,、；;：「」『』（）()]+/g, '');
}

function taipeiTodayIso() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function inferTopicFromQuestion(topic, question) {
  const q = String(question || '');
  if (topic && topic !== 'overview') return topic;
  if (/感情|曖昧|分手|複合|告白|男友|女友|老公|老婆|婚姻|桃花|對象/.test(q)) return 'love';
  if (/工作|轉職|離職|面試|升遷|創業|公司|外派|日本|出國|薪水|加薪|賺錢|投資|事業|財/.test(q)) return 'career';
  return topic || 'overview';
}

function drawDailyLot({ topic = 'overview', question = '', seed = null, clientKey = '' } = {}) {
  const lockedDate = taipeiTodayIso();
  const cleanQ = String(question || '').trim().slice(0, 120);
  const normQ = normalizeQuestion(cleanQ);
  const resolvedTopic = inferTopicFromQuestion(topic, cleanQ);

  // Follow I Ching "初筮告，再三瀆" (same day + same question + same visitor => deterministic hexagram & moving line)
  const deterministicKey = seed
    ? String(seed)
    : `iching-v4|${lockedDate}|${resolvedTopic}|${normQ || 'daily-general'}|${String(clientKey || 'anon').slice(0, 32)}`;

  const hash = crypto.createHash('sha256').update(deterministicKey).digest();
  const idx = hash.readUInt32BE(0) % HEXAGRAMS.length;
  const movingYaoIndex = (hash.readUInt32BE(4) % 6) + 1; // 1..6
  const pick = HEXAGRAMS[idx];

  const topicReading =
    resolvedTopic === 'love'
      ? pick.love
      : resolvedTopic === 'career' || resolvedTopic === 'wealth'
        ? pick.career
        : pick.summary;

  return {
    type: 'daily-hexagram',
    drawnAt: new Date().toISOString(),
    lockedDate,
    topic: resolvedTopic,
    question: cleanQ,
    movingYao: {
      index: movingYaoIndex,
      label: `${YAO_NAMES[movingYaoIndex - 1]}動`,
    },
    hexagram: pick,
    focusedAdvice: topicReading,
    ruleNote: cleanQ
      ? `依《易經》「初筮告，再三瀆」古例：今日（${lockedDate}）問此題已定此一卦，重複點擊不會變卦；換新問題或明日再問才會另起新卦。`
      : `今日（${lockedDate}）運勢定卦已完成；若想針對特定困擾占問，填寫上方問題即可重新針對該題起卦。`,
    caveat: '易經占象僅供靜心自省與文化體驗，不取代醫療、法律或重大財務專業判斷。',
  };
}

module.exports = { drawDailyLot, HEXAGRAMS };
