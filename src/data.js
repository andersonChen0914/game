// ==================== 2. 台灣開放世界靜態資料與 3D 座標比例 ====================
const WORLD_W = 2600;
const WORLD_H = 1900;
const SCALE = 0.05; // 邏輯座標 20px = 3D 世界 1 單位 (台灣都會街區 130x95 單位)

const to3DX = (x) => x * SCALE;
const to3DZ = (y) => y * SCALE;

// 台灣街頭勢力樣式設定
const FACTIONS = {
  authority: { name: '警政與政界', color: '#3b82f6', hex: 0x2563eb, badgeBg: 'bg-blue-900/80 text-blue-200 border-blue-500/40' },
  gang:      { name: '角頭與堂口', color: '#f43f5e', hex: 0xe11d48, badgeBg: 'bg-rose-900/80 text-rose-200 border-rose-500/40' },
  tech:      { name: '竹科與研發', color: '#14b8a6', hex: 0x0d9488, badgeBg: 'bg-teal-900/80 text-teal-200 border-teal-500/40' },
  market:    { name: '夜市與商圈', color: '#f59e0b', hex: 0xd97706, badgeBg: 'bg-amber-900/80 text-amber-200 border-amber-500/40' },
  citizen:   { name: '台灣市民',   color: '#94a3b8', hex: 0x64748b, badgeBg: 'bg-slate-800 text-slate-200 border-slate-500/40' }
};

// 全台灣 OpenStreetMap 真實地區預設（支援北中南東跨縣市無縫串流、真實 DEM 山脈海拔、河川橋樑與海岸線）
const OSM_PRESETS = {
  osm_ximen:      { name: '台北西門町・紅樓（全台灣實景）',     lat: 25.0423, lon: 121.5068 },
  osm_101:        { name: '台北信義區・101（全台灣實景）',      lat: 25.0339, lon: 121.5645 },
  osm_taipei_br:  { name: '台北橋・淡水河跨河大橋（河橋實景）', lat: 25.0630, lon: 121.5060 },
  osm_yangming:   { name: '陽明山・仰德大道（真實山路坡度）',   lat: 25.1375, lon: 121.5472 },
  osm_keelung:    { name: '基隆港・海洋廣場（真實海岸線）',     lat: 25.1318, lon: 121.7417 },
  osm_hsinchu:    { name: '新竹科學園區・光復路（全台灣實景）', lat: 24.7819, lon: 121.0055 },
  osm_fengjia:    { name: '台中逢甲夜市（全台灣實景）',         lat: 24.1788, lon: 120.6467 },
  osm_sunmoon:    { name: '南投日月潭・水社碼頭（湖泊山勢）',   lat: 23.8665, lon: 120.9102 },
  osm_cingjing:   { name: '南投清境農場・台14甲（高山公路）',   lat: 24.0582, lon: 121.1628 },
  osm_tainan:     { name: '台南赤崁樓・中西區（全台灣實景）',   lat: 22.9975, lon: 120.2025 },
  osm_kaohsiung:  { name: '高雄愛河・駁二藝術特區（河港實景）', lat: 22.6203, lon: 120.2816 },
  osm_kenting:    { name: '屏東墾丁大街・南灣海岸（海岸實景）', lat: 21.9455, lon: 120.7985 },
  osm_hualien:    { name: '花蓮東大門・太平洋海岸（東部實景）', lat: 23.9739, lon: 121.6130 }
};

// 1:1 台北西門町真實道路網（北→南：武昌街二段、峨眉街、成都路、內江街；西→東：昆明街、西寧南路、漢中街徒步區、中華路一段林蔭大道）
const XIMEN_EW_ROADS = [
  { y: 330, w: 100, name: '武昌街二段', isPedestrian: true },
  { y: 740, w: 100, name: '峨眉街',     isPedestrian: true },
  { y: 1160, w: 130, name: '成都路',    isArterial: true },
  { y: 1620, w: 95,  name: '內江街',    isArterial: false }
];
const XIMEN_NS_ROADS = [
  { x: 420,  w: 100, name: '昆明街',     isArterial: false },
  { x: 990,  w: 110, name: '西寧南路',   isArterial: true },
  { x: 1520, w: 110, name: '漢中街',     isPedestrian: true },
  { x: 2050, w: 220, name: '中華路一段', isBoulevard: true }
];

// 1:1 台北西門町真實地標建築配置（依 OpenStreetMap 實際相對街廓排列）
const TOWN_BUILDINGS = [
  // 武昌街二段以北（電影街＆唐吉訶德＆7-11）
  { id: 'cinema_in89', name: '豪華戲院・西門電影街', x: 80,   y: 85,   w: 315, h: 220, height: 7.4, wallHex: 0x6b7280, roofHex: 0x1f2937, accentHex: 0xf43f5e, icon: '🎬', signText: '豪華戲院', signBg: '#881337', signFg: '#fde047', extraSigns: [{ text: '電影街', bg: '#1e1b4b', fg: '#38bdf8' }] },
  { id: 'eslite_wc',   name: '誠品生活武昌店',       x: 545,  y: 85,   w: 420, h: 220, height: 8.4, wallHex: 0xcbd5e1, roofHex: 0x334155, accentHex: 0x14b8a6, icon: '🛍️', signText: '誠品武昌', signBg: '#0f766e', signFg: '#ffffff', extraSigns: [{ text: '潮牌旗艦', bg: '#312e81', fg: '#f472b6' }] },
  { id: 'donki',       name: '唐吉訶德西門店',       x: 1125, y: 85,   w: 370, h: 220, height: 8.2, wallHex: 0xded9ce, roofHex: 0x1e3a8a, accentHex: 0xfacc15, icon: '🐧', signText: '唐吉訶德', signBg: '#1e3a8a', signFg: '#facc15', extraSigns: [{ text: '24H賣場', bg: '#b91c1c', fg: '#ffffff' }] },
  { id: 'convenience', name: '24H 7-ELEVEN 漢中店',  x: 1655, y: 105,  w: 365, h: 200, height: 5.2, wallHex: 0xe5e1d8, roofHex: 0x4b5563, accentHex: 0x16a34a, icon: '🏪', signText: '寶島超商', signBg: '#065f46', signFg: '#ffffff' },
  { id: 'zhonghua_n',  name: '中華路北段商辦大樓',   x: 2300, y: 85,   w: 235, h: 235, height: 9.4, wallHex: 0x9fb0c2, roofHex: 0x334155, accentHex: 0x38bdf8, icon: '🏢', signText: '西門商辦', signBg: '#0c4a6e', signFg: '#e0f2fe' },

  // 武昌街 ～ 峨眉街（西門核心徒步區：萬年商業大樓、峨眉停車場、阿宗麵線、錢櫃中華新館）
  { id: 'night_market',name: '西門美食徒步攤區',     x: 80,   y: 455,  w: 315, h: 680, height: 0.3, wallHex: 0x3b2820, roofHex: 0x7c2d12, accentHex: 0xf97316, icon: '🏮', isPlaza: true, isNightMarket: true },
  { id: 'emei_park',   name: '峨眉立體停車場',       x: 545,  y: 455,  w: 420, h: 260, height: 7.2, wallHex: 0xb5b8bd, roofHex: 0x475569, accentHex: 0x0ea5e9, icon: '🅿️', signText: '峨眉停車', signBg: '#0369a1', signFg: '#ffffff' },
  { id: 'wannian',     name: '萬年商業大樓',         x: 1125, y: 455,  w: 370, h: 260, height: 9.2, wallHex: 0xd6cab8, roofHex: 0x4b5563, accentHex: 0xf59e0b, icon: '🏬', signText: '萬年大樓', signBg: '#991b1b', signFg: '#fde047', extraSigns: [{ text: '模型玩具', bg: '#065f46', fg: '#fef08a' }, { text: '金萬年', bg: '#78350f', fg: '#fde68a' }] },
  { id: 'azong_block', name: '阿宗麵線・幸福堂街屋', x: 1655, y: 455,  w: 365, h: 260, height: 6.8, wallHex: 0xc9b49d, roofHex: 0x4a3b36, accentHex: 0xf97316, icon: '🍜', signText: '阿宗麵線', signBg: '#9a3412', signFg: '#fef08a', extraSigns: [{ text: '幸福堂珍奶', bg: '#78350f', fg: '#fde047' }, { text: '繼光香香雞', bg: '#b91c1c', fg: '#ffffff' }] },
  { id: 'cashbox_ktv', name: '錢櫃中華新館 KTV',     x: 2300, y: 445,  w: 235, h: 280, height: 9.8, wallHex: 0x5c3c54, roofHex: 0x1e1b4b, accentHex: 0xec4899, icon: '🎤', signText: '錢櫃KTV',  signBg: '#831843', signFg: '#fbcfe8' },

  // 峨眉街 ～ 成都路（台北天后宮、真善美劇院、捷運西門站 6 號出口廣場、西門町派出所）
  { id: 'temple',      name: '台北天后宮（西門媽祖）', x: 545,  y: 865,  w: 420, h: 270, height: 5.6, wallHex: 0xb84a39, roofHex: 0x8c2d19, accentHex: 0xf59e0b, icon: '🛕', signText: '台北天后宮', signBg: '#7f1d1d', signFg: '#fde047' },
  { id: 'tech_tower',  name: '真善美劇院・漢中商辦', x: 1125, y: 865,  w: 370, h: 270, height: 8.8, wallHex: 0xaab8c5, roofHex: 0x334155, accentHex: 0x14b8a6, icon: '🏢', signText: '真善美戲院', signBg: '#0f766e', signFg: '#ccfbf1', extraSigns: [{ text: '西門創投', bg: '#1e3a8a', fg: '#93c5fd' }] },
  { id: 'plaza',       name: '捷運西門站 6 號出口廣場', x: 1655, y: 865, w: 365, h: 270, height: 0.3, wallHex: 0x243447, roofHex: 0x1e293b, accentHex: 0x38bdf8, icon: '🚇', isPlaza: true, isXimenExit6: true },
  { id: 'police',      name: '萬華分局西門町派出所', x: 2300, y: 865,  w: 235, h: 270, height: 6.4, wallHex: 0xb97a68, roofHex: 0x3f454d, accentHex: 0xef4444, icon: '🚓', signText: '西門派出', signBg: '#1e3a8a', signFg: '#ffffff' },

  // 成都路 ～ 內江街（西門紅樓八角古蹟、成都路熱炒、皇家金豹 KTV、貨運倉儲、遠百寶慶）
  { id: 'depot',       name: '西門成都貨運倉儲',     x: 80,   y: 1315, w: 315, h: 280, height: 5.2, wallHex: 0x8d949e, roofHex: 0x374151, accentHex: 0xeab308, icon: '📦', signText: '成都倉儲', signBg: '#3f3f46', signFg: '#fde047' },
  { id: 'rechao',      name: '成都路熱炒＆楊桃冰街屋', x: 545,  y: 1315, w: 420, h: 280, height: 6.0, wallHex: 0xc8a98e, roofHex: 0x4a3b36, accentHex: 0xf97316, icon: '🍻', signText: '生猛熱炒', signBg: '#9a3412', signFg: '#fef08a', extraSigns: [{ text: '成都楊桃冰', bg: '#15803d', fg: '#fef08a' }] },
  { id: 'red_house',   name: '西門紅樓（百年八角樓）', x: 1125, y: 1315, w: 370, h: 280, height: 0.3, wallHex: 0x7c2d12, roofHex: 0x451a03, accentHex: 0xf59e0b, icon: '🏛️', isPlaza: true, isRedHouse: true },
  { id: 'ktv_club',    name: '皇家金豹 KTV 西門館',  x: 1655, y: 1315, w: 365, h: 280, height: 7.6, wallHex: 0x6e3f58, roofHex: 0x2e1a29, accentHex: 0xec4899, icon: '🎤', signText: '金豹KTV',  signBg: '#831843', signFg: '#fbcfe8', extraSigns: [{ text: 'VIP包廂', bg: '#581c87', fg: '#fde047' }] },
  { id: 'city_council',name: '中華路遠百・議員服務處', x: 2300, y: 1315, w: 235, h: 280, height: 9.0, wallHex: 0xd8cbb4, roofHex: 0x5b5b5e, accentHex: 0xf59e0b, icon: '🏛️', signText: '遠東百貨', signBg: '#1e3a8a', signFg: '#fde68a' }
];

// 台北西門町商店與互動設施點
const TOWN_STATIONS = [
  { id: 'shop_711',     name: '7-ELEVEN 漢中門市',    x: 1835, y: 315,  icon: '🏪', hex: 0x22c55e, desc: '販售台灣黑糖珍奶、御便當補給能量，亦可購買口罩風衣低調變裝。', type: 'shop_711' },
  { id: 'shop_market',  name: '西門雞排＆地下改車攤', x: 395,  y: 790,  icon: '🏮', hex: 0xf97316, desc: '買豪大大雞排補滿異能，或花錢進行「非法車牌重烤漆」立即消除通緝星數！', type: 'shop_market' },
  { id: 'temple_altar', name: '台北天后宮天公爐',     x: 755,  y: 1148, icon: '🛕', hex: 0xf59e0b, desc: '添香油錢請廟公打點萬華地方關係，可消除通緝並平息街坊耳語。', type: 'temple' },
  { id: 'police_hub',   name: '西門町派出所勤務主機', x: 2285, y: 1000, icon: '📡', hex: 0x3b82f6, desc: '偽裝成員警或展開外星真身，可駭入清空全區通緝紀錄（或執行任務調包證物）。', type: 'police' },
  { id: 'quest_board',  name: '西門站 6 號出口佈告欄', x: 1715, y: 1125, icon: '📰', hex: 0x38bdf8, desc: '隨時接取台北西門町外送、代駕與讀心徵信懸賞賺取 NT$！', type: 'board' }
];

// 10 台可自由上下車駕駛的西門町街頭載具（沿成都路、中華路一段、西寧南路、昆明街停放與巡航）
const VEHICLE_SPAWNS = [
  { id: 'v_gold_super', name: '金色超跑（西門欠債車）', x: 1620, y: 1210, rotY: Math.PI / 2,  color: 0xeab308, variant: 'sports', maxSpeed: 550, questTag: 'debt_supercar' },
  { id: 'v_red_super',  name: '烈焰紅義式超跑',         x: 1840, y: 1265, rotY: -Math.PI / 2, color: 0xb91c1c, variant: 'sports', maxSpeed: 560 },
  { id: 'v_green_super',name: '翡翠綠雙門跑車',         x: 1045, y: 980,  rotY: 0,            color: 0x15803d, variant: 'sports', maxSpeed: 535 },
  { id: 'v_black_super',name: '闇夜黑改裝跑車',         x: 2095, y: 600,  rotY: Math.PI,      color: 0x18181b, variant: 'sports', maxSpeed: 545 },
  { id: 'v_taxi_1',     name: '台灣大車隊小黃 #1',      x: 2225, y: 580,  rotY: 0,            color: 0xfacc15, variant: 'taxi',   maxSpeed: 470 },
  { id: 'v_taxi_2',     name: '成都路排班小黃 #2',      x: 1280, y: 1255, rotY: Math.PI / 2,  color: 0xfacc15, variant: 'taxi',   maxSpeed: 470 },
  { id: 'v_truck_mkt',  name: '西門生鮮物流貨車',       x: 470,  y: 960,  rotY: 0,            color: 0x1d4ed8, variant: 'truck',  maxSpeed: 400 },
  { id: 'v_truck_711',  name: '超商低溫配送貨車',       x: 1045, y: 560,  rotY: 0,            color: 0x059669, variant: 'truck',  maxSpeed: 405 },
  { id: 'v_truck_depot',name: '成都倉儲重型貨車',       x: 470,  y: 1450, rotY: Math.PI,      color: 0xd4d4d8, variant: 'truck',  maxSpeed: 395 },
  { id: 'v_police_1',   name: '西門町派出所巡邏警車',   x: 2225, y: 1010, rotY: Math.PI,      color: 0x1e3a8a, variant: 'police', maxSpeed: 575, isPoliceCar: true }
];

// 5 條台北西門町特色主支線劇情任務
const TAIWAN_QUESTS = [
  {
    id: 'q_temple',
    giverId: 'temple_keeper',
    title: '天后宮喬事：消失的媽祖金牌',
    reward: 4500,
    summary: '台北天后宮鎮殿媽祖金牌遭竊！廟公懷疑跟成都路皇家金豹 KTV 的角頭阿豹有關，請你查出下落並取回金牌。',
    mindHint: '先對角頭阿豹「深度讀心」再擬態變身成他的模樣去昆明街成都倉儲拿貨，就能零通緝完美取回！',
    steps: [
      { type: 'probe_or_talk', npcId: 'gang_boss', text: '前往成都路「皇家金豹 KTV」找【角頭阿豹】對話或深度讀心查出金牌下落', targetX: 1820, targetY: 1300 },
      { type: 'pickup_zone',   text: '前往西南「西門成都貨運倉儲」取回媽祖金牌（擬態成阿豹免通緝，硬闖 +2★）', targetX: 410, targetY: 1455, radius: 85, stealthDisguise: 'gang_boss', failStars: 2 },
      { type: 'talk_npc',      npcId: 'temple_keeper', text: '將媽祖金牌送回成都路「台北天后宮」交給【廟公阿伯】領賞', targetX: 755, targetY: 1150 }
    ]
  },
  {
    id: 'q_nightmarket_rush',
    giverId: 'vendor_auntie',
    title: '使命必達：西門雞排麵線極速外送',
    reward: 3200,
    timeLimit: 55,
    summary: '真善美商辦工程師訂了 30 份豪大大雞排配阿宗麵線，外送員臨時落跑！限時 55 秒送到漢中街商辦正門！',
    mindHint: '旁邊昆明街與成都路就有貨車與小黃，按 [G] 上車直衝漢中街最快！',
    steps: [
      { type: 'reach_zone', text: '限時內開車或衝刺將熱騰騰雞排麵線送達「真善美劇院・漢中商辦」正門光圈！', targetX: 1505, targetY: 980, radius: 95 }
    ]
  },
  {
    id: 'q_ktv_carjack',
    giverId: 'gang_boss',
    title: '堂口扣押令：西門站強扣金色超跑',
    reward: 5500,
    summary: '投資客欠堂口賭債不還，還把「金色超跑」停在捷運西門站 6 號出口彩虹斑馬線前炫耀！直接把車開回金豹 KTV 門口！',
    mindHint: '偷車瞬間觸發 2★ 通緝，直接踩油門沿成都路衝進皇家金豹 KTV 交車點即可結案消星！',
    steps: [
      { type: 'enter_tagged_car', questTag: 'debt_supercar', text: '前往「捷運西門站 6 號出口」成都路旁找到【金色超跑】按 [G] 強行開走（+2★ 通緝）', targetX: 1620, targetY: 1210, stealStars: 2 },
      { type: 'deliver_tagged_car', questTag: 'debt_supercar', text: '駕駛【金色超跑】甩開警網，開進「皇家金豹 KTV」正門車位交車！', targetX: 1835, targetY: 1295, radius: 115 }
    ]
  },
  {
    id: 'q_hsinchu_chip',
    giverId: 'engineer',
    title: '晶片風暴：西門町派出所證物調包',
    reward: 6000,
    summary: '團隊誤把裝有外星晶片的隨身碟當成行車紀錄器被扣進中華路「西門町派出所」！混進勤務主機把檔案調包出來！',
    mindHint: '先在中華路找巡邏員警按 [Q]「百變擬態」換上警服，就能大搖大擺操作派出所主機零通緝取件！',
    steps: [
      { type: 'hack_police_quest', text: '前往中華路一段「西門町派出所勤務主機」調包晶片（偽裝警員免通緝，硬闖 +3★）', targetX: 2285, targetY: 1000, radius: 85 },
      { type: 'talk_npc', npcId: 'engineer', text: '將外星晶片隨身碟交回「真善美劇院・漢中商辦」給【研發長周博】', targetX: 1505, targetY: 960 }
    ]
  },
  {
    id: 'q_paparazzi',
    giverId: 'reporter',
    title: '頭條抓猴：中華路議員密會醜聞',
    reward: 4200,
    summary: '政壇風聲說【林議員】今晚偷訂花束跟外遇對象密會！幫我深度讀心中華路的【林議員】與【助理小薇】挖出密會鐵證！',
    mindHint: '湊齊兩人秘密後，你可以回報記者領 NT$ 4,200，也能反過來直接找林議員勒索 NT$ 7,500 封口費！',
    steps: [
      { type: 'collect_secrets', secretsNeeded: ['mayor_safe', 'secret_date'], text: '分別對中華路服務處附近的【林議員】與【助理小薇】按 [E] 深度讀心湊齊密會鐵證', targetX: 2255, targetY: 1450 },
      { type: 'paparazzi_choice', npcId: 'reporter', altNpcId: 'mayor', text: '將鐵證交給紅樓旁【狗仔記者小蘇】(NT$ 4,200)，或去找【林議員】勒索封口費 (NT$ 7,500)！', targetX: 1320, targetY: 1300 }
    ]
  }
];

// 16 位台北西門町街頭真人 NPC（座標精準對應西門紅樓、6號出口、萬年大樓、電影街、中華路一段）
const NPC_TEMPLATES = [
  {
    id: 'temple_keeper', name: '廟公阿伯', role: '台北天后宮主委 · 萬華公道伯', faction: 'market', avatar: '🛕',
    coatHex: 0xb45309, hatType: 'none', questId: 'q_temple',
    home: { x: 760, y: 1152 }, patrol: [{ x: 760, y: 1152 }, { x: 920, y: 1152 }, { x: 610, y: 1152 }],
    surface: '「少年仔，來成都路台北天后宮拜媽祖保平安喔！」',
    thought: '「媽祖娘娘的鎮殿金牌不見了，八成是金豹 KTV 那群少年仔偷去藏在昆明街成都倉儲...」',
    secretId: 'temple_clue', secretTitle: '天后宮金牌線索', secretDesc: '廟公懷疑金牌被 KTV 角頭阿豹藏往昆明街成都貨運倉儲。'
  },
  {
    id: 'vendor_auntie', name: '雞排老闆娘阿珠', role: '西門美食徒步區人氣攤王', faction: 'market', avatar: '🍗',
    coatHex: 0xe11d48, pantsHex: 0x334155, skinHex: 0xf0c6a4, hairHex: 0x261c19, hatType: 'none', female: true, questId: 'q_nightmarket_rush',
    home: { x: 405, y: 710 }, patrol: [{ x: 405, y: 710 }, { x: 410, y: 920 }, { x: 525, y: 790 }],
    surface: '「帥哥要不要切？西門豪大大雞排加辣配阿宗麵線最對味啦！」',
    thought: '「慘了，漢中街真善美商辦訂了 30 份雞排麵線沒人送，誰能幫我送過去我給雙倍跑腿費！」',
    isGossipHub: true
  },
  {
    id: 'gang_boss', name: '角頭阿豹', role: '皇家金豹 KTV 西門館堂口大哥', faction: 'gang', avatar: '🕶️',
    coatHex: 0x18181b, hatType: 'shades', questId: 'q_ktv_carjack',
    home: { x: 1825, y: 1300 }, patrol: [{ x: 1825, y: 1300 }, { x: 1960, y: 1300 }, { x: 1680, y: 1300 }],
    surface: '「看三小？西門町成都路這一帶的規矩懂不懂，想賺快錢就拿出膽識！」',
    thought: '「小弟偷來的媽祖金牌我先鎖在成都貨運倉儲了；倒是西門 6 號出口那台金色超跑一定要扣回來！」',
    secretId: 'gold_medal_loc', secretTitle: '金牌藏匿成都倉儲', secretDesc: '阿豹把金牌鎖在昆明街成都貨運倉儲，偽裝成阿豹就能騙過看守直接拿走。'
  },
  {
    id: 'engineer', name: '竹科研發長周博', role: '漢中商辦首席架構師', faction: 'tech', avatar: '🧑‍🔬',
    coatHex: 0x0f766e, hatType: 'visor', questId: 'q_hsinchu_chip',
    home: { x: 1508, y: 960 }, patrol: [{ x: 1508, y: 960 }, { x: 1515, y: 805 }, { x: 1512, y: 1090 }],
    surface: '「台股跟晶圓良率一樣不能掉！這批先進製程資料絕對不能外流...」',
    thought: '「完蛋，裝有外星逆向晶片的隨身碟被當成違規記憶卡扣在中華路西門町派出所了！」',
    secretId: 'tech_energy', secretTitle: '竹科外星晶片機密', secretDesc: '周博急需從西門町派出所取回晶片，並願意高價收購外星微核技術。',
    wantsTech: 'micro_core', techOfferName: '出售「外星微核晶圓專利」（賞金 NT$ 5,000）'
  },
  {
    id: 'reporter', name: '狗仔記者小蘇', role: '西門紅樓特約調查狗仔', faction: 'citizen', avatar: '📸',
    coatHex: 0x7c3aed, pantsHex: 0x1e293b, skinHex: 0xf2ccb0, hairHex: 0x1c1917, hatType: 'none', female: true, questId: 'q_paparazzi',
    home: { x: 1465, y: 1298 }, patrol: [{ x: 1465, y: 1298 }, { x: 1320, y: 1300 }, { x: 1545, y: 1120 }],
    surface: '「獨家頭條就差最後一張照片！紅樓跟中華路這邊八卦超多喔！」',
    thought: '「林議員最近常溜去大直摩鐵，要是能挖出他跟助理偷訂花的日期密碼就是年度大新聞！」'
  },
  {
    id: 'mayor', name: '林國棟議員', role: '萬華中正區議員 · 政商名流', faction: 'authority', avatar: '🎩',
    coatHex: 0x1e293b, hatType: 'tophat',
    home: { x: 2280, y: 1445 }, patrol: [{ x: 2280, y: 1445 }, { x: 2280, y: 1260 }, { x: 2280, y: 1570 }],
    surface: '「各位西門鄉親好！國棟全力推動中華路都更與紅樓觀光！」',
    thought: '「服務處金庫密碼設成秘密情人 10/14 生日，千萬不能被狗仔記者抓到把柄...」',
    fakeThought: '「今天議會質詢稿要記得念完。」',
    secretId: 'mayor_safe', secretTitle: '林議員金庫與緋聞線索', secretDesc: '議員金庫密碼與摩鐵密會日都設成秘密情人生日。'
  },
  {
    id: 'secretary', name: '議員助理小薇', role: '中華路服務處隨行特助', faction: 'authority', avatar: '📋',
    coatHex: 0xd97706, pantsHex: 0x1f2937, skinHex: 0xf4d0b6, hairHex: 0x3b261d, hatType: 'none', female: true,
    home: { x: 2280, y: 1350 }, patrol: [{ x: 2280, y: 1350 }, { x: 2020, y: 1130 }, { x: 1960, y: 1020 }],
    surface: '「議員行程滿檔喔，陳情請先留名片登記！」',
    thought: '「議員又叫我用公帳偷訂 10/14 的摩鐵總統套房跟紅玫瑰，被爆出來就慘了...」',
    secretId: 'secret_date', secretTitle: '摩鐵密會日期 10/14', secretDesc: '林議員偷訂 10/14 玫瑰與套房——與議員讀心拼起來就是完整醜聞鐵證！'
  },
  {
    id: 'sheriff', name: '派出所所長老陳', role: '西門町派出所所長 · 中華路巡邏', faction: 'authority', avatar: '👮',
    coatHex: 0x1d4ed8, hatType: 'cap',
    home: { x: 2282, y: 920 }, patrol: [{ x: 2282, y: 920 }, { x: 2040, y: 1180 }, { x: 1580, y: 1180 }, { x: 2282, y: 1140 }],
    surface: '「萬華分局西門町派出所臨檢！成都路與漢中街別滋事啊！」',
    thought: '「最近西門町飆車跟偷車案有夠多，還好沒人發現我把扣押的高粱私酒藏在值班台下...」',
    secretId: 'sheriff_booze', secretTitle: '所長私酒與勤務密碼', secretDesc: '掌握所長把柄可在對話中直接要求撤銷通緝！',
    isEnforcer: true
  },
  {
    id: 'guard1', name: '巡邏員警阿豪', role: '西門徒步區巡邏員警', faction: 'authority', avatar: '🚔',
    coatHex: 0x2563eb, hatType: 'cap',
    home: { x: 1575, y: 785 }, patrol: [{ x: 1575, y: 785 }, { x: 1045, y: 785 }, { x: 1045, y: 1185 }, { x: 1575, y: 1140 }],
    surface: '「彩虹斑馬線前別違規停車喔，保持路口淨空！」',
    thought: '「巡邏完好想去買碗阿宗麵線配幸福堂黑糖珍奶...」',
    isEnforcer: true
  },
  {
    id: 'guard2', name: '巡邏員警大壯', role: '中華路與電影街員警', faction: 'authority', avatar: '🚓',
    coatHex: 0x1e40af, hatType: 'cap',
    home: { x: 2040, y: 600 }, patrol: [{ x: 2040, y: 600 }, { x: 1575, y: 380 }, { x: 1045, y: 380 }, { x: 2040, y: 800 }],
    surface: '「西門町人潮多，注意隨身財物安全！」',
    thought: '「錢櫃跟金豹 KTV 外面那群黑衣人最近很囂張，得盯緊一點。」',
    isEnforcer: true
  },
  {
    id: 'doctor', name: '林醫師', role: '西門醫美健檢診所院長', faction: 'tech', avatar: '🩺',
    coatHex: 0xf1f5f9, hatType: 'visor',
    home: { x: 1575, y: 560 }, patrol: [{ x: 1575, y: 560 }, { x: 1320, y: 785 }, { x: 1620, y: 785 }],
    surface: '「少年仔氣色不錯喔，要不要做個全身精密健檢？」',
    thought: '「要是能引進外星細胞再生黑科技，全台北貴婦都會來西門排隊！」',
    secretId: 'tech_med', secretTitle: '頂級醫美再生需求', secretDesc: '林醫師願出高價收購外星基因修復配方。',
    wantsTech: 'bio_cure', techOfferName: '出售「外星細胞再生配方」（賞金 NT$ 5,000）'
  },
  {
    id: 'barista', name: '超商店員小琳', role: '7-ELEVEN 漢中門市全能店員', faction: 'market', avatar: '🏪',
    coatHex: 0x15803d, pantsHex: 0x1e293b, skinHex: 0xf3ccb2, hairHex: 0x291d19, hatType: 'cap', female: true,
    home: { x: 1740, y: 325 }, patrol: [{ x: 1740, y: 325 }, { x: 1920, y: 325 }, { x: 1600, y: 380 }],
    surface: '「歡迎光臨！取貨、繳費、買冰拿鐵找我就對了，也有急件打工喔！」',
    thought: '「又要煮咖啡又要補貨還要收蝦皮包裹，好想找人幫忙跑腿送西門急件...」',
    canRandomQuest: true
  },
  {
    id: 'bartender', name: '熱炒店老闆阿福', role: '成都路生猛熱炒主廚 · 情報通', faction: 'market', avatar: '🍺',
    coatHex: 0x9f1239, hatType: 'none',
    home: { x: 750, y: 1300 }, patrol: [{ x: 750, y: 1300 }, { x: 930, y: 1300 }, { x: 580, y: 1300 }],
    surface: '「來喔裡面坐！三杯雞配成都楊桃冰最銷魂，冰啤酒自己拿！」',
    thought: '「在西門町惹事找我搓湯圓散播假消息準沒錯！」',
    secretId: 'gossip_spin', secretTitle: '熱炒店搓湯圓洗白管道', secretDesc: '請阿福請客帶風向可消除通緝熱度。',
    canRandomQuest: true
  },
  {
    id: 'driver', name: '小黃運將老王', role: '西門 6 號出口排班計程車司機', faction: 'citizen', avatar: '🚕',
    coatHex: 0xca8a04, hatType: 'cap',
    home: { x: 1740, y: 1148 }, patrol: [{ x: 1740, y: 1148 }, { x: 1930, y: 1148 }, { x: 1620, y: 1110 }],
    surface: '「搭車嗎？成都路跟中華路哪裡臨檢問我就對了！我這也有代駕差事！」',
    thought: '「今天西門町觀光客爆滿，找個車手幫忙跑一趟給他分紅也不錯。」',
    canRandomQuest: true
  },
  {
    id: 'tech1', name: '外送車手阿凱', role: '西門町全職美食外送員', faction: 'citizen', avatar: '🛵',
    coatHex: 0xdb2777, hatType: 'helmet',
    home: { x: 1620, y: 980 }, patrol: [{ x: 1620, y: 980 }, { x: 1565, y: 785 }, { x: 1625, y: 1130 }],
    surface: '「阿宗麵線外送到囉！這單疊單快來不及了，你要不要接單幫忙跑？」',
    thought: '「剛經過昆明街成都倉儲看到黑衣人在搬神秘木箱，嚇死人...」',
    canRandomQuest: true
  },
  {
    id: 'teacher', name: '陳里長伯', role: '西門里資深里長 · 熱心委託人', faction: 'citizen', avatar: '👓',
    coatHex: 0x475569, hatType: 'none',
    home: { x: 1055, y: 785 }, patrol: [{ x: 1055, y: 785 }, { x: 1290, y: 785 }, { x: 1045, y: 540 }],
    surface: '「里民有事找里長！萬年大樓跟電影街附近有幾件差事需要幫忙！」',
    thought: '「最近西門町多了好多跑車跟生面孔，希望別出什麼亂子才好。」',
    canRandomQuest: true
  }
];

// 地下國安收容實驗室配置（4★~5★ 重度通緝或真身被捕時觸發越獄反殺關卡）
const LAB_CONFIG = {
  width: 1100,
  height: 680,
  cellRect: { x: 120, y: 200, w: 230, h: 260 },
  exitRect: { x: 940, y: 260, w: 100, h: 150 },
  consolePos: { x: 235, y: 245 }
};

// 玩家可於街頭撿取與擊倒員警掉落的 3 種 GTA 武器庫（手槍零飄移精準命中準星，衝鋒槍極緊密彈道）
const WEAPON_CATALOG = {
  pistol:  { id: 'pistol',  key: '1', name: '警用手槍',   icon: '🔫', dmg: 35, fireRate: 0.30, pellets: 1, spread: 0.0,   speed: 780, life: 1.0,  pickupAmmo: 18, colorHex: 0x38bdf8 },
  smg:     { id: 'smg',     key: '2', name: 'MP5 衝鋒槍', icon: '🔫', dmg: 22, fireRate: 0.12, pellets: 1, spread: 0.012, speed: 780, life: 0.95, pickupAmmo: 40, colorHex: 0xfbbf24 },
  shotgun: { id: 'shotgun', key: '3', name: '鎮暴霰彈槍', icon: '💥', dmg: 22, fireRate: 0.72, pellets: 5, spread: 0.065, speed: 680, life: 0.58, pickupAmmo: 12, colorHex: 0xf97316 }
};
