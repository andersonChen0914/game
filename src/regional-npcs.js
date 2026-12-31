// ==================== 全台灣各縣市專屬在地 NPC 資料庫與動態在地角色生成器 ====================
// 確保切換不同地圖（基隆港、陽明山、台北橋、台北101、竹科、台中逢甲、日月潭、清境、台南、高雄、墾丁、花蓮或任意搜尋地名）
// 都會徹底重新生成「當地專屬、絕不重複」的台灣在地人物、台詞、讀心內容與在地警力！

const REGIONAL_NPC_ROSTERS = {
  // 1. 台北信義區・台北 101
  xinyi: [
    { name: '投銀副總傑森', role: '信義微風南山外商金融副總', faction: 'authority', avatar: '💼', coatHex: 0x1e293b, hatType: 'shades', surface: '「信義區時間就是金錢，這檔併購案今天一定要敲定。」', thought: '「其實我在 101 樓上私下訂了秘密包廂跟競爭對手談跳槽...」' },
    { name: '101導覽員佳佳', role: '台北 101 觀景台雙語導覽', faction: 'citizen', avatar: '🏙️', coatHex: 0xe11d48, hatType: 'none', female: true, surface: '「歡迎來到台北 101！今天高空能見度超好，看得到淡水河喔！」', thought: '「剛剛有外國貴賓忘了拿紀念品袋，好想找人幫忙跑腿送去君悅飯店...」', canRandomQuest: true },
    { name: '夜店公關阿凱', role: 'ATT 4 FUN 派對公關經理', faction: 'gang', avatar: '🎧', coatHex: 0x7c3aed, hatType: 'shades', surface: '「今晚信義區包廂全滿喔！想進 VIP 通道找我打點！」', thought: '「超跑車聚十點在松仁路集合，希望信義分局今天別來臨檢！」', canRandomQuest: true },
    { name: '精品櫃姐艾莉', role: '信義新光三越旗艦店顧問', faction: 'market', avatar: '👜', coatHex: 0xd97706, hatType: 'none', female: true, surface: '「這季限量款剛空運抵台，要不要進去喝杯香檳看看？」', thought: '「VIP 客人訂的柏金包卡在物流那邊，快急死我了！」', canRandomQuest: true },
    { name: '外商顧問大衛', role: '松仁路管理顧問合夥人', faction: 'tech', avatar: '📊', coatHex: 0x0f766e, hatType: 'visor', surface: '「台北金融核心區的數位轉型速度比想像中快很多。」', thought: '「這份外資評估報告要是外流，明天台股開盤會震盪！」' },
    { name: '街頭攝影師阿哲', role: '香堤大道街拍與超跑追焦手', faction: 'citizen', avatar: '📷', coatHex: 0x0284c7, hatType: 'cap', surface: '「香堤廣場週末超多超跑跟潮人，光線超讚！」', thought: '「剛拍到一台金色超跑飆過松壽路，這張一定爆紅！」', canRandomQuest: true },
    { name: '拉麵主廚健太', role: '信義商圈排隊拉麵店主廚', faction: 'market', avatar: '🍜', coatHex: 0x991b1b, hatType: 'none', surface: '「歡迎光臨！豚骨濃湯熬了十六小時，加麵免費喔！」', thought: '「今晚備料不夠了，需要有人幫忙去批發市場急送一批叉燒！」', canRandomQuest: true },
    { name: '商辦保全老周', role: '信義計畫區甲級商辦保全', faction: 'citizen', avatar: '🛡️', coatHex: 0x334155, hatType: 'cap', surface: '「大樓地下停車場限住戶與洽公車輛進出喔！」', thought: '「晚上值大夜班最怕遇到沒熄火的改裝跑車在廣場轟油門。」' },
    { name: '手搖飲外送員小翔', role: '信義區商辦午茶專送車手', faction: 'citizen', avatar: '🧋', coatHex: 0xdb2777, hatType: 'helmet', surface: '「五十嵐三十杯微糖微冰送到囉！借過借過！」', thought: '「這棟商辦電梯每次都要等十分鐘，快遲到了！」', canRandomQuest: true },
    { name: '貴婦名媛林太', role: '信義豪宅區常客', faction: 'authority', avatar: '💎', coatHex: 0xbe185d, hatType: 'none', female: true, surface: '「信義區下午茶就是要配法式千層派才優雅呀。」', thought: '「我老公以為我在做 SPA，其實我剛在拍賣會標下一只名錶...」' },
    { name: '信義分局長官', role: '台北市警局信義分局值星官', faction: 'authority', avatar: '👮', coatHex: 0x1d4ed8, hatType: 'cap', isEnforcer: true, surface: '「信義商圈人車密集，嚴禁危險競速與滋事！」', thought: '「週末夜店散場最容易出事，巡邏網得盯緊一點！」' },
    { name: '信義巡邏員警阿峰', role: '三張犁派出所巡邏員警', faction: 'authority', avatar: '🚔', coatHex: 0x2563eb, hatType: 'cap', isEnforcer: true, surface: '「松壽路與市府路保持暢通，請勿違規併排！」', thought: '「等下交班一定要去吳興街吃碗滷肉飯！」' }
  ],

  // 2. 台北橋・淡水河・三重・大稻埕
  taipei_bridge: [
    { name: '機車瀑布通勤族阿偉', role: '三重過台北橋上班族代表', faction: 'citizen', avatar: '🛵', coatHex: 0x0284c7, hatType: 'helmet', surface: '「每天早上八點騎台北橋那個機車瀑布才叫台灣奇蹟啦！」', thought: '「今天終於沒塞在橋頭，等等要去大橋頭買份油飯當早餐！」', canRandomQuest: true },
    { name: '大橋頭油飯美鳳姊', role: '延三夜市古早味油飯老闆娘', faction: 'market', avatar: '🍚', coatHex: 0xe11d48, hatType: 'none', female: true, surface: '「來喔！手工香菇油飯配四神湯，在地三重台北人都吃這味！」', thought: '「大稻埕碼頭那邊訂了二十碗外送，人手不夠誰來幫忙跑一趟？」', canRandomQuest: true },
    { name: '大稻埕中藥少東文傑', role: '迪化街百年中藥行第四代', faction: 'market', avatar: '🌿', coatHex: 0x92400e, hatType: 'none', surface: '「迪化街南北貨跟養生漢方最道地，進來奉杯紅棗茶！」', thought: '「一批高檔人蔘貨櫃剛到三重倉庫，得趕緊確認有沒有被調包。」', canRandomQuest: true },
    { name: '河濱慢跑教練豪哥', role: '淡水河左岸河濱路跑團長', faction: 'citizen', avatar: '🏃', coatHex: 0x16a34a, hatType: 'cap', surface: '「傍晚沿著淡水河堤吹風慢跑看夕陽，全台北最爽！」', thought: '「剛剛在台北橋下看到奇怪的紫光閃過，是我跑太累眼花嗎？」' },
    { name: '渡船頭老漁夫清伯', role: '淡水河畔資深釣客與船夫', faction: 'citizen', avatar: '🎣', coatHex: 0x475569, hatType: 'cap', surface: '「漲潮囉少年仔！淡水河水流急，千萬別把車開進河床裡！」', thought: '「今天這條烏魚夠大尾，晚上加菜配米酒剛剛好！」' },
    { name: '三重滷味攤阿坤', role: '三和夜市人氣煙燻滷味攤主', faction: 'market', avatar: '🍢', coatHex: 0xb45309, hatType: 'none', surface: '「鴨翅、甜不辣、百頁豆腐現切加酸菜，辣度自己挑喔！」', thought: '「隔壁條街的角頭最近老愛來白吃白喝，真煩人！」', canRandomQuest: true },
    { name: '單車租借員小魚', role: '大稻埕碼頭貨櫃市集店員', faction: 'market', avatar: '🚲', coatHex: 0x0d9488, hatType: 'none', female: true, surface: '「要不要租台腳踏車騎到淡水或關渡？風景超美的！」', thought: '「今天碼頭市集有煙火預演，晚上一定人山人海！」', canRandomQuest: true },
    { name: '跨橋運將阿泰', role: '三重—台北跨河計程車司機', faction: 'citizen', avatar: '🚕', coatHex: 0xca8a04, hatType: 'cap', surface: '「過台北橋還是忠孝橋？這時間走台北橋比較順啦！」', thought: '「剛載到一個神神秘秘的乘客，下車還掉了一張加密記憶卡...」', canRandomQuest: true },
    { name: '大稻埕文創設計師小晴', role: '老洋樓布藝工作室主理人', faction: 'tech', avatar: '🧵', coatHex: 0x7c3aed, hatType: 'none', female: true, surface: '「我們把台灣花布結合現代剪裁，連日本遊客都超愛！」', thought: '「趕著交件給信義區展覽，還缺一捲金絲緞帶！」' },
    { name: '三重分局交管員警', role: '新北市警局三重分局交通隊', faction: 'authority', avatar: '👮', coatHex: 0x1d4ed8, hatType: 'cap', isEnforcer: true, surface: '「台北橋引道請依序通行，嚴禁任意變換車道！」', thought: '「今天橋面秩序不錯，希望別有超跑上橋飆車！」' },
    { name: '大同巡邏員警阿明', role: '延平派出所河岸巡邏員警', faction: 'authority', avatar: '🚔', coatHex: 0x2563eb, hatType: 'cap', isEnforcer: true, surface: '「淡水河水門與橋下道路請減速慢行！」', thought: '「巡完大橋頭再繞去寧夏夜市看看治安狀況。」' }
  ],

  // 3. 陽明山・仰德大道
  yangming: [
    { name: '土雞城老闆阿水伯', role: '陽明山竹子湖白斬雞老店', faction: 'market', avatar: '🍗', coatHex: 0xb45309, hatType: 'none', surface: '「來陽明山沒吃放山白斬雞跟地瓜湯就白來了啦！進來坐！」', thought: '「山腳下訂的十隻放山雞還卡在仰德大道，誰能幫我衝去送？」', canRandomQuest: true },
    { name: '山道重機手阿哲', role: '文化大學後山夜跑車友', faction: 'gang', avatar: '🏍️', coatHex: 0x18181b, hatType: 'helmet', surface: '「仰德大道彎道配重機超有感，但下坡煞車千萬要顧好喔！」', thought: '「聽說今晚有台義式超跑要來挑戰陽明山爬坡紀錄，我也想跟！」', canRandomQuest: true },
    { name: '生態解說員小晴', role: '陽明山國家公園自然解說員', faction: 'tech', avatar: '🌿', coatHex: 0x15803d, hatType: 'cap', female: true, surface: '「這裡是大屯火山群地熱區，空氣中淡淡的硫磺味很特別吧！」', thought: '「最近小油坑測站的儀器收到奇怪的高頻電磁訊號，該不會是外星人？」', canRandomQuest: true },
    { name: '竹子湖花農秀英姊', role: '海芋與繡球花田園主', faction: 'market', avatar: '💐', coatHex: 0xe11d48, hatType: 'none', female: true, surface: '「現採海芋跟繡球花剛沾著露水喔，帶一束下山送人吧！」', thought: '「週末賞花團快來了，花束包裝紙還少兩箱得找人帶上山！」', canRandomQuest: true },
    { name: '溫泉會館管家林小姐', role: '陽明山硫磺溫泉度假村接待', faction: 'authority', avatar: '♨️', coatHex: 0x7c3aed, hatType: 'none', female: true, surface: '「泡一池天然白磺泉最能舒緩疲勞，要預約景觀湯屋嗎？」', thought: '「剛剛有幾位台北政商名流包下整棟密談，交代我們嚴禁外人靠近！」' },
    { name: '追焦攝影師阿宇', role: '仰德大道彎道動態攝影師', faction: 'citizen', avatar: '📸', coatHex: 0x0284c7, hatType: 'cap', surface: '「帥哥開跑車過彎記得帥一點，我幫你抓拍高清追焦照！」', thought: '「這裡海拔快四百公尺了，起霧前得趕快多拍幾組！」' },
    { name: '登山領隊老鄭', role: '七星山百岳暖身登山隊隊長', faction: 'citizen', avatar: '🥾', coatHex: 0x3f6212, hatType: 'cap', surface: '「攻完七星山主峰再走去冷水坑泡腳，身心舒暢啊！」', thought: '「山區午後天氣變化很快，提醒隊員外套一定要帶。」' },
    { name: '國家公園巡山員阿國', role: '陽明山保育巡查員', faction: 'authority', avatar: '🌲', coatHex: 0x065f46, hatType: 'cap', surface: '「請大家愛護山林生態，不要餵食台灣獼猴與牛群喔！」', thought: '「剛剛山坡邊有台車差點衝出邊坡，開車上山還是要小心坡度！」' },
    { name: '夜景咖啡師小安', role: '文化後山景觀餐廳調酒師', faction: 'market', avatar: '☕', coatHex: 0xd97706, hatType: 'none', female: true, surface: '「傍晚在這裡看整個台北盆地跟淡水河夕陽超浪漫喔！」', thought: '「今晚情人節訂位全滿，希望別有人在門口飆車鬧事！」', canRandomQuest: true },
    { name: '仰德交管員警阿忠', role: '士林分局山仔后派出所員警', faction: 'authority', avatar: '👮', coatHex: 0x1d4ed8, hatType: 'cap', isEnforcer: true, surface: '「仰德大道實施假日交管，山路陡峭請用低速檔慢行！」', thought: '「這段下坡最容易超速，測速照相前一定要盯緊！」' },
    { name: '北投山區巡邏員警', role: '北投分局陽明山駐點警員', faction: 'authority', avatar: '🚔', coatHex: 0x2563eb, hatType: 'cap', isEnforcer: true, surface: '「山區道路彎道多，禁止跨越雙黃線超車！」', thought: '「巡完仰德大道再去竹子湖繞一圈。」' }
  ],

  // 4. 基隆港・海洋廣場・廟口
  keelung: [
    { name: '鼎邊趖阿嬤', role: '基隆廟口百年老字號攤主', faction: 'market', avatar: '🍲', coatHex: 0xe11d48, hatType: 'none', female: true, surface: '「少年仔，來基隆沒吃廟口鼎邊趖跟營養三明治怎麼行！」', thought: '「今天郵輪靠港觀光客超多，湯頭快見底了得找人幫忙送高湯！」', canRandomQuest: true },
    { name: '基隆港引水人老船長', role: '基隆港務局資深領港船長', faction: 'authority', avatar: '⚓', coatHex: 0x1e293b, hatType: 'cap', surface: '「看到那艘十萬噸郵輪沒？靠港全靠我們引水人精準領航！」', thought: '「西岸碼頭今晚有批高機密貨櫃進港，海關全體加班中...」', canRandomQuest: true },
    { name: '崁仔頂喊價王阿龍', role: '北台灣最大魚市拍賣糶手', faction: 'gang', avatar: '🐟', coatHex: 0x0f766e, hatType: 'none', surface: '「現流黑鮪魚跟透抽剛下船！凌晨兩點崁仔頂才正熱鬧咧！」', thought: '「剛剛有批生鮮急單要送去台北飯店，給高薪找快車手載一趟！」', canRandomQuest: true },
    { name: '郵輪領隊曉琪', role: '基隆東岸旅客中心導遊', faction: 'citizen', avatar: '🛳️', coatHex: 0x7c3aed, hatType: 'none', female: true, surface: '「歡迎來到雨都基隆！海洋廣場看老鷹盤旋超壯觀喔！」', thought: '「有位日本旅客把護照掉在廟口夜市，得趕在開船前找回來！」', canRandomQuest: true },
    { name: '貨櫃吊車技師阿強', role: '基隆港貨櫃碼頭工程師', faction: 'tech', avatar: '🏗️', coatHex: 0xca8a04, hatType: 'helmet', surface: '「這排橋式起重機每天吊幾千個貨櫃，全靠精密感測器！」', thought: '「東岸高架橋上貨車流量好大，剛差點堵到港區出口。」' },
    { name: '和平島潛水教練阿海', role: '北海岸海洋生態潛導', faction: 'citizen', avatar: '🤿', coatHex: 0x0284c7, hatType: 'shades', surface: '「潮境公園跟和平島海底珊瑚超美，想學自由潛水找我！」', thought: '「今天東北季風不大，浪很平穩超適合出海！」' },
    { name: '仁愛市場生魚片阿宏', role: '基隆仁愛市場人氣日料師傅', faction: 'market', avatar: '🍣', coatHex: 0x991b1b, hatType: 'none', surface: '「產地直送現切紅甘跟干貝，台北吃不到這種 CP 值啦！」', thought: '「山葵跟醋飯剛補齊，等一下中午排隊人潮又要爆滿了。」' },
    { name: '彩繪屋咖啡師小樂', role: '正濱漁港海景咖啡店主理人', faction: 'market', avatar: '☕', coatHex: 0xd97706, hatType: 'none', female: true, surface: '「坐在港邊喝手沖咖啡看漁船進出，基隆其實超有味道！」', thought: '「如果天氣放晴，今天 IG 打卡的客人一定排到門口！」', canRandomQuest: true },
    { name: '海巡安檢官陳上尉', role: '海巡署北部分署港區安檢', faction: 'authority', avatar: '🛡️', coatHex: 0x1e3a8a, hatType: 'cap', isEnforcer: true, surface: '「基隆港區海岸線管制中，嚴禁車輛闖入碼頭水域！」', thought: '「昨晚雷達掃到外海有不明飛行物高速掠過基隆嶼！」' },
    { name: '港警巡邏員警阿勝', role: '基隆港務警察總隊巡邏警', faction: 'authority', avatar: '🚔', coatHex: 0x2563eb, hatType: 'cap', isEnforcer: true, surface: '「海洋廣場與東岸高架橋周邊請遵守交通規則！」', thought: '「下班順路買份天婦羅跟泡泡冰回家！」' }
  ],

  // 5. 新竹科學園區
  hsinchu: [
    { name: '晶圓製程工程師阿翰', role: '竹科 2 奈米先進製程主任', faction: 'tech', avatar: '💻', coatHex: 0x0f766e, hatType: 'visor', surface: '「剛下大夜班爆肝中！2 奈米良率今天又破紀錄啦！」', thought: '「我識別證忘在金山街租屋處了，等等進 FAB 刷不過就完了！」', canRandomQuest: true },
    { name: 'IC設計經理凱文', role: '竹科晶片研發部資深經理', faction: 'authority', avatar: '📱', coatHex: 0x1e293b, hatType: 'shades', surface: '「AI 算力晶片全球搶貨，我們今年分紅應該很可觀！」', thought: '「競爭對手派商業間諜潛伏在園區咖啡廳，得格外小心！」', canRandomQuest: true },
    { name: '金山街手搖店長小涵', role: '竹科園區團購飲料人氣店長', faction: 'market', avatar: '🧋', coatHex: 0xe11d48, hatType: 'none', female: true, surface: '「工程師最愛珍奶半糖少冰！一次訂五十杯馬上外送！」', thought: '「光復路又塞爆了，急需車手幫忙把一百杯下午茶送到三廠！」', canRandomQuest: true },
    { name: '科技業獵頭艾蜜莉', role: '竹科高階人才招募顧問', faction: 'market', avatar: '💼', coatHex: 0x7c3aed, hatType: 'none', female: true, surface: '「有興趣聊聊年薪三百萬起跳的新創 AI 團隊嗎？」', thought: '「今天約了三位首席架構師密談挖角，不能被原公司發現！」' },
    { name: '清交研究生阿翔', role: '半導體學院博士候選人', faction: 'tech', avatar: '🎓', coatHex: 0x0284c7, hatType: 'visor', surface: '「新竹風大到我安全帽差點飛走！實驗數據終於跑出來了！」', thought: '「論文明天口試，順路去城隍廟拜拜祈求教授高抬貴手！」', canRandomQuest: true },
    { name: '無塵室技師老吳', role: 'EUV 微影機台維護專家', faction: 'tech', avatar: '🔧', coatHex: 0x475569, hatType: 'helmet', surface: '「一台曝光機比十台超跑還貴，保養絲毫不能馬虎！」', thought: '「園區接駁車怎麼又塞在交流道口了？」' },
    { name: '新竹貢丸老闆娘秀霞', role: '城隍廟口手作貢丸米粉老店', faction: 'market', avatar: '🍜', coatHex: 0xd97706, hatType: 'none', female: true, surface: '「誰說新竹是美食沙漠？我這碗純豬肉手打貢丸湯彈牙得很！」', thought: '「外縣市團購包裹快趕不上貨運了！」', canRandomQuest: true },
    { name: '園區接駁司機阿忠', role: '竹科紅線巡迴巴士司機', faction: 'citizen', avatar: '🚌', coatHex: 0xca8a04, hatType: 'cap', surface: '「上下班尖峰園區一路塞到慈雲路，開車記得保持距離喔！」', thought: '「今天路況還算順暢，提早五分鐘到站！」' },
    { name: '保二園區警官', role: '保二總隊竹科中隊隊長', faction: 'authority', avatar: '👮', coatHex: 0x1d4ed8, hatType: 'cap', isEnforcer: true, surface: '「科學園區屬國家關鍵科技重鎮，嚴禁非法闖入廠區！」', thought: '「加強巡邏園區各主要幹道，嚴防營業秘密外洩！」' },
    { name: '竹科巡邏警員阿豪', role: '新竹市警局埔頂派出所警員', faction: 'authority', avatar: '🚔', coatHex: 0x2563eb, hatType: 'cap', isEnforcer: true, surface: '「園區內請減速禮讓行人與工程師！」', thought: '「晚上去清大夜市買份宵夜！」' }
  ],

  // 6. 台中逢甲夜市
  taichung: [
    { name: '大腸包小腸阿仁', role: '逢甲夜市元祖炭烤攤主', faction: 'market', avatar: '🌭', coatHex: 0xb45309, hatType: 'none', surface: '「來台中逢甲必吃炭烤大腸包小腸！蒜味還是黑胡椒？」', thought: '「週末排隊排到巷口，香腸快烤不及了，急需補貨！」', canRandomQuest: true },
    { name: '七期豪宅經理維尼', role: '台中西屯七期頂級房仲', faction: 'authority', avatar: '🏢', coatHex: 0x1e293b, hatType: 'shades', surface: '「歌劇院第一排百坪豪宅，視野直看整個台中盆地！」', thought: '「等等有個神秘大老闆要拿現金看房，絕對不能出差錯！」' },
    { name: '逢甲直播主糖糖', role: '美食夜市探店人氣網紅', faction: 'citizen', avatar: '📱', coatHex: 0xe11d48, hatType: 'none', female: true, surface: '「哈囉直播間的寶寶們！我們現在在台中逢甲夜市開吃囉！」', thought: '「剛剛鏡頭掃到一台超炫的超跑開進福星路，粉絲刷屏了！」', canRandomQuest: true },
    { name: '超跑改裝師阿豹', role: '西屯重劃區頂級改裝廠主理人', faction: 'gang', avatar: '🏎️', coatHex: 0x18181b, hatType: 'shades', surface: '「台中路又寬又直最適合試車！排氣聲浪調教找我就對了！」', thought: '「客戶訂的碳纖維尾翼剛到港口，找人幫忙去載回來！」', canRandomQuest: true },
    { name: '烤玉米攤素珍姊', role: '逢甲文華路炭火沙茶烤玉米', faction: 'market', avatar: '🌽', coatHex: 0xd97706, hatType: 'none', female: true, surface: '「秘製沙茶醬刷三層，焦香Ｑ彈趁熱吃最好吃！」', thought: '「台中天氣永遠這麼好，出攤心情就開心！」' },
    { name: '珍奶創始調茶師小慈', role: '台中泡沫紅茶文化職人', faction: 'market', avatar: '🧋', coatHex: 0x0d9488, hatType: 'none', female: true, surface: '「珍珠奶茶就是我們台中發明的啦！手搖雪克杯才有靈魂！」', thought: '「今天黑糖珍珠煮得特別Ｑ，一下就快賣光了。」', canRandomQuest: true },
    { name: '爵士薩克斯風手小宇', role: '草悟道街頭表演音樂家', faction: 'citizen', avatar: '🎷', coatHex: 0x7c3aed, hatType: 'cap', surface: '「週末草悟道跟逢甲夜晚氣氛超棒，來點爵士樂放鬆一下！」', thought: '「存夠錢就要去錄一張自己的獨立專輯！」' },
    { name: '一中街雞排阿國', role: '台中夜市小吃聯誼會幹部', faction: 'market', avatar: '🍗', coatHex: 0x991b1b, hatType: 'none', surface: '「台中夜市創意料理全台灣第一，明天又要研發新口味啦！」', thought: '「聽說有人在逢甲搶超跑，大家擺攤要多注意安全。」' },
    { name: '台中六分局警長', role: '台中市警局第六分局巡官', faction: 'authority', avatar: '👮', coatHex: 0x1d4ed8, hatType: 'cap', isEnforcer: true, surface: '「逢甲商圈與台灣大道加強取締酒駕與危險飆車！」', thought: '「西屯區車流量大，警網隨時待命支援！」' },
    { name: '西屯巡邏員警阿德', role: '西屯派出所巡邏員警', faction: 'authority', avatar: '🚔', coatHex: 0x2563eb, hatType: 'cap', isEnforcer: true, surface: '「福星路夜市行人多，開車請減速慢行！」', thought: '「值勤完買杯木瓜牛奶配地瓜球！」' }
  ],

  // 7. 南投日月潭
  sunmoon: [
    { name: '遊艇船長阿財伯', role: '水社碼頭資深觀光船長', faction: 'citizen', avatar: '🚤', coatHex: 0x0284c7, hatType: 'cap', surface: '「坐船遊日月潭看拉魯島跟涵碧半島，湖水碧綠像寶石喔！」', thought: '「今天湖面風平浪靜，開船最舒服，但別把車開下碼頭啊！」', canRandomQuest: true },
    { name: '邵族工藝師小雅', role: '伊達邵部落傳統織布與木雕師', faction: 'market', avatar: '🎨', coatHex: 0xe11d48, hatType: 'none', female: true, surface: '「歡迎來到伊達邵！這裡有手工小米酒、山豬肉刈包跟邵族工藝品！」', thought: '「祭典快到了，還缺幾樣從埔里訂的材料得找人載上來！」', canRandomQuest: true },
    { name: '阿婆茶葉蛋阿美', role: '玄光寺碼頭香菇茶葉蛋傳人', faction: 'market', avatar: '🥚', coatHex: 0xb45309, hatType: 'none', female: true, surface: '「阿薩姆紅茶配埔里香菇滷的茶葉蛋，全台灣最香喔！」', thought: '「一鍋剛起鍋馬上被搶光，今天又破千顆紀錄啦！」' },
    { name: '環湖單車客阿傑', role: '全球最美自行車道挑戰者', faction: 'citizen', avatar: '🚴', coatHex: 0x16a34a, hatType: 'helmet', surface: '「日月潭水上自行車道可是 CNN 評選全球十大最美車道呢！」', thought: '「環湖一圈三十公里爬坡好硬，但我一定要騎完！」', canRandomQuest: true },
    { name: '纜車站務員小雯', role: '日月潭高空纜車導引員', faction: 'citizen', avatar: '🚡', coatHex: 0x7c3aed, hatType: 'cap', female: true, surface: '「搭水晶纜車從高空俯瞰整個日月潭跟中央山脈超震撼喔！」', thought: '「下午山區容易起霧，提醒遊客早點搭纜車！」' },
    { name: '高山紅茶農阿山', role: '魚池鄉台茶 18 號紅玉茶農', faction: 'market', avatar: '🍵', coatHex: 0x15803d, hatType: 'cap', surface: '「現泡魚池紅玉紅茶帶著天然薄荷肉桂香，來喝一杯吧！」', thought: '「這季春茶品質特優，台北茶商已經出高價全包了！」', canRandomQuest: true },
    { name: '水社釣客老蔡', role: '日月潭畔悠閒老釣客', faction: 'citizen', avatar: '🎣', coatHex: 0x475569, hatType: 'cap', surface: '「這裡海拔七百多公尺，夏天吹湖風根本不用開冷氣！」', thought: '「希望外來種魚虎越來越少，讓原生曲腰魚回來！」' },
    { name: '風景區志工芳姊', role: '日月潭國家風景區導覽志工', faction: 'citizen', avatar: '🗺️', coatHex: 0xd97706, hatType: 'none', female: true, surface: '「環湖公路彎道多風景美，開車記得看指標別開太快喔！」', thought: '「剛剛看到湖心似乎有神秘光點閃過，真神奇！」' },
    { name: '魚池分駐所警官', role: '南投集集分局魚池分駐所', faction: 'authority', avatar: '👮', coatHex: 0x1d4ed8, hatType: 'cap', isEnforcer: true, surface: '「環湖公路觀光客眾多，請禮讓單車騎士與行人！」', thought: '「今天湖區交通順暢，維護好台灣觀光門面！」' },
    { name: '環湖巡邏員警', role: '日月潭伊達邵派出所員警', faction: 'authority', avatar: '🚔', coatHex: 0x2563eb, hatType: 'cap', isEnforcer: true, surface: '「山路與湖岸護欄外就是深潭，請謹慎駕駛！」', thought: '「巡完水社碼頭再去看玄光寺人潮。」' }
  ],

  // 8. 南投清境・台 14 甲高山
  cingjing: [
    { name: '牧羊人阿勇', role: '清境農場青青草原綿羊秀達人', faction: 'market', avatar: '🐑', coatHex: 0x15803d, hatType: 'cap', surface: '「海拔一千七百公尺的清境大草原！看我三分鐘幫綿羊剃完毛！」', thought: '「有隻調皮綿羊剛剛溜出柵欄跑到台 14 甲路邊了，快抓回來！」', canRandomQuest: true },
    { name: '擺夷料理娜娜姊', role: '清境雲南擺夷風味餐老闆娘', faction: 'market', avatar: '🍛', coatHex: 0xe11d48, hatType: 'none', female: true, surface: '「高山當歸葉煎蛋配椒麻雞跟錦灑，在冷冷的高山吃最暖胃！」', thought: '「霧社那邊送來的高山高麗菜超甜，今天一定要多炒幾盤！」', canRandomQuest: true },
    { name: '高山菜農阿財', role: '仁愛鄉高山高麗菜與水蜜桃農', faction: 'market', avatar: '🥬', coatHex: 0x3f6212, hatType: 'cap', surface: '「我們高山溫差大，種出來的高麗菜脆甜到可以生吃喔！」', thought: '「貨車爬台 14 甲陡坡好吃力，下坡也要用低速檔煞車！」', canRandomQuest: true },
    { name: '暗空觀星師小星', role: '合歡山國際暗空公園天文攝影師', faction: 'tech', avatar: '🔭', coatHex: 0x4338ca, hatType: 'visor', surface: '「清境往上開就是武嶺 3,275 公尺！晚上銀河清楚到像伸手摸得到！」', thought: '「昨晚拍銀河竟然拍到疑似外星飛船懸停在奇萊山上空...」', canRandomQuest: true },
    { name: '歐風民宿管家小柔', role: '清境山景城堡民宿管家', faction: 'citizen', avatar: '🏡', coatHex: 0xd97706, hatType: 'none', female: true, surface: '「推開窗就是雲海跟中央山脈群峰，這就是台灣的阿爾卑斯山！」', thought: '「這批從台北開超跑上山的客人好講究，趕緊準備高山烏龍茶！」' },
    { name: '採茶班長阿英', role: '梨山與合歡山高冷茶園採茶手', faction: 'market', avatar: '🍃', coatHex: 0x0f766e, hatType: 'cap', female: true, surface: '「高冷烏龍茶一定要趁上午雲霧還沒蓋下來前手工採一心二葉！」', thought: '「今天雲海超壯觀，整片山谷白茫茫一片！」' },
    { name: '武嶺跑山騎士阿翔', role: '台 14 甲攻頂武嶺熱血車手', faction: 'citizen', avatar: '🏍️', coatHex: 0x18181b, hatType: 'helmet', surface: '「一路從埔里拉轉爬上清境超爽！油門踩下去能感覺到真實陡坡阻力！」', thought: '「等等攻上武嶺牌樓拍完照就衝去花蓮吃海鮮！」', canRandomQuest: true },
    { name: '高山貨車司機老陳', role: '中橫高山蔬果運輸老司機', faction: 'citizen', avatar: '🚚', coatHex: 0x475569, hatType: 'cap', surface: '「開高山公路最重要的是看清坡度跟彎道，切忌煞車過熱！」', thought: '「這趟滿載水蜜桃下台中，開穩一點比較安全！」' },
    { name: '仁愛山地警官', role: '南投仁愛分局松岡派出所警官', faction: 'authority', avatar: '👮', coatHex: 0x1d4ed8, hatType: 'cap', isEnforcer: true, surface: '「台 14 甲山道海拔高彎道陡，嚴禁競速超車！」', thought: '「提醒上山遊客注意保暖與高山路況！」' },
    { name: '高山公路巡警', role: '清境翠峰線高山巡邏員警', faction: 'authority', avatar: '🚔', coatHex: 0x2563eb, hatType: 'cap', isEnforcer: true, surface: '「前方高海拔坡道，行車請開頭燈注意對向來車！」', thought: '「今天山上空氣真清澈，視野直達玉山！」' }
  ],

  // 9. 台南中西區・赤崁樓
  tainan: [
    { name: '牛肉湯主廚阿義', role: '台南中西區清晨溫體牛肉湯名店', faction: 'market', avatar: '🥩', coatHex: 0x991b1b, hatType: 'none', surface: '「善化現宰溫體牛滾湯一沖呈現粉紅色！配肉燥飯全台灣無敵啦！」', thought: '「凌晨四點就排滿人，今天的牛腩快賣完了！」', canRandomQuest: true },
    { name: '赤崁樓導覽員淑芬', role: '台南古蹟文史資深解說員', faction: 'citizen', avatar: '🏮', coatHex: 0xb45309, hatType: 'none', female: true, surface: '「赤崁樓見證荷蘭普羅民遮城到明鄭清代四百年府城歷史喔！」', thought: '「台南的巷弄跟古蹟每一轉角都是故事，最喜歡介紹給旅人聽！」', canRandomQuest: true },
    { name: '國華街碗粿阿明', role: '永樂市場百年碗粿第四代', faction: 'market', avatar: '🥣', coatHex: 0xd97706, hatType: 'none', surface: '「在來米漿蒸到Ｑ彈配甜甜醬油膏跟蒜泥，這才是正港台南味！」', thought: '「誰說台南食物太甜？這是歷史傳承的甘甜啦！」', canRandomQuest: true },
    { name: '神農街調酒師凱特', role: '百年老宅秘境酒吧主理人', faction: 'gang', avatar: '🍸', coatHex: 0x7c3aed, hatType: 'none', female: true, surface: '「晚上來神農街紅燈籠下喝一杯府城桂花調酒，超微醺喔！」', thought: '「這條老街聽得到全台南最精彩的江湖傳聞...」', canRandomQuest: true },
    { name: '安平蜜餞阿娥姊', role: '台南古早味蜜餞與椪餅行', faction: 'market', avatar: '🍬', coatHex: 0xe11d48, hatType: 'none', female: true, surface: '「化核應子跟情人果試吃免錢喔！帶幾包當伴手禮啦！」', thought: '「假日中西區遊客多到連騎機車都用牽的！」' },
    { name: '虱目魚粥老闆阿財', role: '府城無刺虱目魚肚粥老店', faction: 'market', avatar: '🐟', coatHex: 0x0f766e, hatType: 'cap', surface: '「台南人的早餐就是虱目魚肚湯配油條，鮮甜到不行！」', thought: '「七股漁塭剛送來的魚肚特別肥美！」' },
    { name: '成大文青咖啡師小筑', role: '中西區老屋甜點咖啡廳主理人', faction: 'tech', avatar: '☕', coatHex: 0x0284c7, hatType: 'none', female: true, surface: '「老花磚跟磨石子地板配單品冰釀，慢活就是台南的節奏！」', thought: '「剛剛有外地超跑開進圓環差點迷路，台南圓環真的很容易繞昏！」', canRandomQuest: true },
    { name: '府城三輪車夫老黃', role: '中西區古蹟老街活字典', faction: 'citizen', avatar: '🚲', coatHex: 0x475569, hatType: 'cap', surface: '「孔廟、林百貨、赤崁樓都在這附近，慢走慢吃最舒服！」', thought: '「這幾條老巷子我閉著眼睛都走得出來！」' },
    { name: '台南二分局警官', role: '台南市警局第二分局值星官', faction: 'authority', avatar: '👮', coatHex: 0x1d4ed8, hatType: 'cap', isEnforcer: true, surface: '「中西區古蹟周邊道路狹窄，請禮讓行人與遊客！」', thought: '「國華街跟海安路週末人潮爆滿，加強交通疏導！」' },
    { name: '中西區巡邏警員', role: '民權派出所赤崁樓巡邏員警', faction: 'authority', avatar: '🚔', coatHex: 0x2563eb, hatType: 'cap', isEnforcer: true, surface: '「民生綠園與圓環請依標誌行駛，禁止逆向！」', thought: '「交班順便買杯冬瓜檸檬降降溫！」' }
  ],

  // 10. 高雄愛河・駁二港灣
  kaohsiung: [
    { name: '駁二插畫家小葵', role: '駁二藝術特區駐村文創藝術家', faction: 'citizen', avatar: '🎨', coatHex: 0xe11d48, hatType: 'none', female: true, surface: '「駁二倉庫跟大港橋夕陽超好拍！晚上還有港邊文創市集喔！」', thought: '「這次展覽的大型公仔零件還卡在貨運站，急需人幫忙載來駁二！」', canRandomQuest: true },
    { name: '愛河船夫阿華', role: '愛河愛之船與貢多拉導覽船夫', faction: 'citizen', avatar: '⛵', coatHex: 0x0284c7, hatType: 'cap', surface: '「晚上搭船遊愛河看流行音樂中心燈光倒影，全高雄最浪漫！」', thought: '「海風吹起來真涼爽，高雄港灣這幾年變得有夠漂亮！」', canRandomQuest: true },
    { name: '旗津熱炒海哥', role: '高雄港畔現撈海產百元熱炒', faction: 'market', avatar: '🦐', coatHex: 0xb45309, hatType: 'none', surface: '「來港都就是要吃三杯中卷配冰啤酒！高雄人最海派啦！」', thought: '「前鎮漁港剛拍回來的龍蝦超肥，今晚包廂大客滿！」', canRandomQuest: true },
    { name: '港務工程師老鄭', role: '高雄港洲際貨櫃中心資深技師', faction: 'tech', avatar: '🚢', coatHex: 0x0f766e, hatType: 'helmet', surface: '「高雄港是台灣第一大國際商港，大港橋還會水平旋轉呢！」', thought: '「輕軌跟港區道路交會處最近科技執法上線，提醒大家別搶快！」' },
    { name: '木瓜牛奶阿美姊', role: '六合與鹽埕老牌鮮榨果汁店', faction: 'market', avatar: '🥤', coatHex: 0xd97706, hatType: 'none', female: true, surface: '「南台灣大太陽來一杯濃郁木瓜牛奶最消暑啦！」', thought: '「剛有群台北來的遊客一次點了二十杯！」', canRandomQuest: true },
    { name: '港都街舞團長阿哲', role: '高雄流行音樂中心戶外舞者', faction: 'gang', avatar: '🕺', coatHex: 0x7c3aed, hatType: 'shades', surface: '「晚上港邊海音館廣場有街舞 Battle，敢不敢一起來尬一下！」', thought: '「我們舞團音響設備還在車上，得趕快搬到舞台邊！」' },
    { name: '輕軌導引員小柔', role: '高雄環狀輕軌駁二大義站務員', faction: 'citizen', avatar: '🚊', coatHex: 0x16a34a, hatType: 'cap', female: true, surface: '「輕軌列車即將通過，請行人與汽機車禮讓軌道淨空喔！」', thought: '「穿過駁二跟龍貓隧道的輕軌路線真的好療癒！」' },
    { name: '西子灣衝浪教練阿浪', role: '西子灣海域水上活動教練', faction: 'citizen', avatar: '🏄', coatHex: 0x0891b2, hatType: 'shades', surface: '「傍晚去西子灣看大船入港配無敵海景落日，爽度破表！」', thought: '「今天浪況超穩，等下帶學員下水練習！」', canRandomQuest: true },
    { name: '鹽埕分局警長', role: '高雄市警局鹽埕分局巡官', faction: 'authority', avatar: '👮', coatHex: 0x1d4ed8, hatType: 'cap', isEnforcer: true, surface: '「愛河與駁二港灣區嚴禁飆車與危險駕駛！」', thought: '「高雄路大條很好開，但路口還是要守法才安全！」' },
    { name: '港都巡邏員警', role: '五福四路派出所巡邏員警', faction: 'authority', avatar: '🚔', coatHex: 0x2563eb, hatType: 'cap', isEnforcer: true, surface: '「愛河橋面與沿岸道路請保持順暢！」', thought: '「下班去鹽埕埔喝杯樺達奶茶配鴨肉珍！」' }
  ],

  // 11. 屏東墾丁・南灣海岸
  kenting: [
    { name: '南灣衝浪教練阿浪哥', role: '南灣沙灘資深衝浪俱樂部老闆', faction: 'citizen', avatar: '🏄', coatHex: 0x0284c7, hatType: 'shades', surface: '「國境之南今天浪超漂亮！脫掉外套來南灣玩水衝浪啦！」', thought: '「衝浪板蠟快用完了，誰幫我順路從恆春鎮帶一箱過來！」', canRandomQuest: true },
    { name: '大街調酒師美美', role: '墾丁大街沙灘微醺酒吧調酒師', faction: 'market', avatar: '🍹', coatHex: 0xe11d48, hatType: 'none', female: true, surface: '「來杯鳳梨椰奶特調配墾丁海風，這才是渡假人生呀！」', thought: '「今晚墾丁大街一定擠爆，希望別有醉客鬧事！」', canRandomQuest: true },
    { name: '水上救生員阿凱', role: '南灣海域安全巡邏救生員', faction: 'authority', avatar: '🛟', coatHex: 0xdc2626, hatType: 'cap', surface: '「海邊浪大請在警戒線內戲水，開車也別衝進沙灘深水區喔！」', thought: '「今天太陽超毒，防曬油補了三次還是曬黑！」' },
    { name: '恆春民謠阿伯', role: '月琴彈唱思想起在地國寶', faction: 'citizen', avatar: '🪕', coatHex: 0xb45309, hatType: 'cap', surface: '「思想起～來恆春墾丁吹落山風聽月琴，煩惱全都飛走囉！」', thought: '「台灣最南端的海永遠這麼藍，真美啊！」' },
    { name: '後壁湖潛導阿忠', role: '墾丁珊瑚礁深潛教練', faction: 'tech', avatar: '🐠', coatHex: 0x0f766e, hatType: 'shades', surface: '「後壁湖生魚片厚切又便宜，潛完水去吃一盤最過癮！」', thought: '「剛剛在海底看到一隻超大綠蠵龜從我旁邊游過去！」', canRandomQuest: true },
    { name: '海生館飼育員小魚', role: '車城國立海生館海洋生物專家', faction: 'tech', avatar: '🐧', coatHex: 0x7c3aed, hatType: 'none', female: true, surface: '「海生館的白鯨跟企鵝超受歡迎，還有夜宿海底隧道喔！」', thought: '「一批南極磷蝦飼料剛送到墾丁路口，得趕緊去簽收！」', canRandomQuest: true },
    { name: '陽光民宿老闆娘小夏', role: '船帆石面海度假別墅女主人', faction: 'market', avatar: '🌴', coatHex: 0xd97706, hatType: 'none', female: true, surface: '「從陽台直接看巴士海峽無敵海景，晚上聽海浪聲入睡！」', thought: '「住客從台北開超跑一路殺來墾丁，太熱血了吧！」' },
    { name: '沙灘排球大學生阿廷', role: '南灣熱血沙排與比基尼派對客', faction: 'citizen', avatar: '🏐', coatHex: 0x16a34a, hatType: 'cap', surface: '「環島開到台灣最南端墾丁啦！這片海藍得跟畫一樣！」', thought: '「明天準備走台 26 線往台東花蓮繼續環島！」' },
    { name: '恆春分局墾丁警官', role: '屏東恆春分局墾丁派出所長', faction: 'authority', avatar: '👮', coatHex: 0x1d4ed8, hatType: 'cap', isEnforcer: true, surface: '「台 26 線墾丁大街遊客眾多，請放慢車速禮讓行人！」', thought: '「連假南灣車潮多，警車加強沿線巡邏！」' },
    { name: '南灣巡邏員警', role: '墾丁海岸線機動巡邏員警', faction: 'authority', avatar: '🚔', coatHex: 0x2563eb, hatType: 'cap', isEnforcer: true, surface: '「海岸線風光好，請停在合法停車場別違規佔道！」', thought: '「這風景每天執勤看都不會膩！」' }
  ],

  // 12. 花蓮・七星潭・太平洋
  hualien: [
    { name: '賞鯨解說員阿飛', role: '花蓮港太平洋賞鯨船首席導覽', faction: 'citizen', avatar: '🐋', coatHex: 0x0284c7, hatType: 'cap', surface: '「今天黑潮靠近岸邊，出海看到飛旋海豚跟抹香鯨機率超高喔！」', thought: '「七星潭那片太平洋漸層藍，全台灣真的沒地方比得上！」', canRandomQuest: true },
    { name: '原民烤肉王阿勇', role: '東大門夜市原住民一條街名攤', faction: 'market', avatar: '🔥', coatHex: 0x991b1b, hatType: 'none', surface: '「馬告石板山豬肉配竹筒飯跟小米酒！遠道而來一定要吃飽！」', thought: '「山豬肉醃料剛用完，需要找人去吉安幫我補一桶馬告！」', canRandomQuest: true },
    { name: '太魯閣巡山員老林', role: '太魯閣國家公園峽谷巡查員', faction: 'authority', avatar: '⛰️', coatHex: 0x065f46, hatType: 'helmet', surface: '「花東縱谷一邊是中央山脈高山、一邊是太平洋，開車超壯觀！」', thought: '「山區偶有落石，巡山時得盯緊每一段峭壁路況。」' },
    { name: '花蓮麻糬老闆娘阿玉', role: '花蓮中華路手作杜倫麻糬老店', faction: 'market', avatar: '🍡', coatHex: 0xe11d48, hatType: 'none', female: true, surface: '「現搗小米麻糬包花生跟紅豆泥，買幾盒路上當點心啦！」', thought: '「台北團購的兩百盒麻糬等等要趕火車寄出去！」', canRandomQuest: true },
    { name: '蘇花砂石車老司機阿福', role: '台 9 線蘇花改資深運輸駕駛', faction: 'citizen', avatar: '🚛', coatHex: 0x475569, hatType: 'cap', surface: '「走蘇花改一路開來花蓮看太平洋，那海色會讓人忘記煩惱！」', thought: '「剛在七星潭邊休息喝完蠻牛，精神百倍！」' },
    { name: '獨木舟教練小海', role: '清水斷崖日出立槳與獨木舟', faction: 'citizen', avatar: '🛶', coatHex: 0x0d9488, hatType: 'shades', surface: '「清晨五點在太平洋上划獨木舟看日出配清水斷崖，此生必去！」', thought: '「明天早場預約客滿，裝備今晚要先檢查好！」', canRandomQuest: true },
    { name: '東華旅人小晴', role: '花蓮海濱慢活攝影與咖啡旅人', faction: 'citizen', avatar: '📷', coatHex: 0x7c3aed, hatType: 'none', female: true, surface: '「在七星潭聽鵝卵石被海浪沖刷的聲音，時間都慢下來了！」', thought: '「記得不能撿七星潭石頭回家喔，把美景留給太平洋！」' },
    { name: '玉石雕刻師傅老陳', role: '花蓮豐田玉與玫瑰石藝品名家', faction: 'market', avatar: '💎', coatHex: 0xd97706, hatType: 'none', surface: '「台灣豐田玉跟花蓮玫瑰石都是大地幾百萬年的寶藏喔！」', thought: '「這塊剛雕好的山水玉屏風被收藏家看中了！」', canRandomQuest: true },
    { name: '花蓮海線警官', role: '花蓮縣警局花蓮分局巡官', faction: 'authority', avatar: '👮', coatHex: 0x1d4ed8, hatType: 'cap', isEnforcer: true, surface: '「台 9 線與七星潭海濱道路請遵守速限，小心海岸強風！」', thought: '「花蓮治安純樸，絕不允許外來飆車族破壞安寧！」' },
    { name: '七星潭巡邏員警', role: '新城分局北埔派出所警員', faction: 'authority', avatar: '🚔', coatHex: 0x2563eb, hatType: 'cap', isEnforcer: true, surface: '「海邊浪大陡降，嚴禁將車輛駛入礫石海灘！」', thought: '「巡完海堤回花蓮市區吃碗公正包子！」' }
  ]
};

// 針對全台灣任意搜尋地點（如九份、淡水、宜蘭、嘉義、彰化、桃園、台東等）動態生成「專屬在地不重複 NPC」！
function generateRegionalNPCs(lat, lon, label = '') {
  const lbl = String(label || '');
  // 1. 若為台北西門町預設起點，完整保留原 16 位西門町主線劇情 NPC（5 大主線任務 100% 完整運作！）
  if (/西門/.test(lbl) || (Math.hypot(lat - 25.0423, lon - 121.5068) < 0.012 && !/台北橋|101|陽明山/.test(lbl))) {
    return NPC_TEMPLATES.map(t => ({
      ...t,
      x: t.home.x, y: t.home.y,
      facing: 0, walkPhase: Math.random() * 6,
      speed: t.isGossipHub ? 84 : (t.isEnforcer ? 98 : 72),
      radius: 18, patrolIdx: 0, waitTimer: Math.random() * 2,
      hp: 100, ko: false, koTimer: 0,
      suspicion: 0, headacheTimer: 0, hitCooldown: 0, nudgeTimer: 0, nudgeTarget: null,
      knockVx: 0, knockVy: 0, fallTimer: 0,
      rumor: null, rumorCooldown: 0, jamBypassed: false
    }));
  }

  // 2. 依地名與經緯度精準對應全台灣 12 大在地特色角色組
  let regionKey = null;
  if (/101|信義/.test(lbl) || Math.hypot(lat - 25.0339, lon - 121.5645) < 0.02) regionKey = 'xinyi';
  else if (/台北橋|淡水河|三重|大稻埕/.test(lbl) || Math.hypot(lat - 25.0630, lon - 121.5060) < 0.018) regionKey = 'taipei_bridge';
  else if (/陽明山|仰德|竹子湖|北投/.test(lbl) || Math.hypot(lat - 25.1375, lon - 121.5475) < 0.035) regionKey = 'yangming';
  else if (/基隆/.test(lbl) || Math.hypot(lat - 25.1318, lon - 121.7418) < 0.04) regionKey = 'keelung';
  else if (/新竹|竹科/.test(lbl) || Math.hypot(lat - 24.7818, lon - 121.0068) < 0.05) regionKey = 'hsinchu';
  else if (/台中|逢甲/.test(lbl) || Math.hypot(lat - 24.1788, lon - 120.6467) < 0.08) regionKey = 'taichung';
  else if (/日月潭|魚池/.test(lbl) || Math.hypot(lat - 23.8586, lon - 120.9159) < 0.05) regionKey = 'sunmoon';
  else if (/清境|合歡|武嶺|阿里山|仁愛/.test(lbl) || Math.hypot(lat - 24.0568, lon - 121.1636) < 0.07) regionKey = 'cingjing';
  else if (/台南|赤崁|安平/.test(lbl) || Math.hypot(lat - 22.9975, lon - 120.2025) < 0.08) regionKey = 'tainan';
  else if (/高雄|愛河|駁二|六合/.test(lbl) || Math.hypot(lat - 22.6208, lon - 120.2870) < 0.08) regionKey = 'kaohsiung';
  else if (/墾丁|南灣|恆春|屏東/.test(lbl) || Math.hypot(lat - 21.9465, lon - 120.7985) < 0.12) regionKey = 'kenting';
  else if (/花蓮|七星潭|太魯閣|台東/.test(lbl) || Math.hypot(lat - 23.9912, lon - 121.6225) < 0.15) regionKey = 'hualien';

  const makeNpcObj = (def, idx, prefix) => ({
    id: `${prefix}_${idx}`,
    name: def.name,
    role: def.role,
    faction: def.faction || 'citizen',
    avatar: def.avatar || '🧑',
    coatHex: def.coatHex || 0x334155,
    hatType: def.hatType || 'none',
    female: !!def.female,
    isEnforcer: !!def.isEnforcer,
    canRandomQuest: def.canRandomQuest !== undefined ? def.canRandomQuest : !def.isEnforcer,
    surface: def.surface,
    thought: def.thought,
    home: { x: 0, y: 0 },
    patrol: [{ x: 0, y: 0 }],
    x: 0, y: 0,
    facing: 0, walkPhase: Math.random() * 6,
    speed: def.isEnforcer ? 98 : (72 + (idx % 3) * 6),
    radius: 18, patrolIdx: 0, waitTimer: Math.random() * 2,
    hp: 100, ko: false, koTimer: 0,
    suspicion: 0, headacheTimer: 0, hitCooldown: 0, nudgeTimer: 0, nudgeTarget: null,
    knockVx: 0, knockVy: 0, fallTimer: 0,
    rumor: null, rumorCooldown: 0, jamBypassed: false
  });

  if (regionKey && REGIONAL_NPC_ROSTERS[regionKey]) {
    return REGIONAL_NPC_ROSTERS[regionKey].map((def, idx) => makeNpcObj(def, idx, `reg_${regionKey}`));
  }

  // 3. 任意自訂搜尋台灣鄉鎮／地名（如九份、淡水、宜蘭、嘉義、彰化、桃園等）：依地點種子動態生成 12 位當地專屬不重複 NPC！
  const placeShort = (lbl.split('（')[0] || '台灣小鎮').replace(/台灣實景.*$/, '在地街區').trim() || '在地街區';
  let seed = Math.abs(Math.round(lat * 10000) * 73856093 ^ Math.round(lon * 10000) * 19349663) >>> 0;
  const nextRand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

  const maleFirst = ['阿文', '阿豪', '阿傑', '志明', '冠宇', '家豪', '建宏', '宗翰', '承恩', '柏翰', '俊宏', '老林', '老陳', '阿福'];
  const femaleFirst = ['小晴', '雅婷', '怡君', '美玲', '佩珊', '佳穎', '詩涵', '欣怡', '小柔', '芳如', '秀英姊', '淑芬姊'];
  const jobPool = [
    { title: '老街小吃攤老闆', faction: 'market', avatar: '🍜', hat: 'none', color: 0xb45309, surf: `「歡迎來到${placeShort}！這道在地古早味保證別處吃不到！」`, tht: `「今天${placeShort}遊客比平常多，備料快不夠了急需有人幫忙跑腿！」` },
    { title: '在地文創咖啡師', faction: 'market', avatar: '☕', hat: 'none', color: 0x7c3aed, surf: `「走累了嗎？來杯手沖冰咖啡感受${placeShort}的慢活步調吧！」`, tht: `「剛有台帥氣超跑停在${placeShort}街口，不知道是哪位大人物？」` },
    { title: '觀光導覽達人', faction: 'citizen', avatar: '🗺️', hat: 'cap', color: 0x0284c7, surf: `「想找${placeShort}最私房的秘境景點跟美食問我就對了！」`, tht: `「這一帶每條巷子跟山海風景我都熟到不行！」` },
    { title: '在地農產青農', faction: 'market', avatar: '🌾', hat: 'cap', color: 0x15803d, surf: `「產地直送新鮮蔬果剛採下來，${placeShort}的好山好水才種得出來！」`, tht: `「等等貨車要把這批特產送去高速公路交流道！」` },
    { title: '單車環島旅人', faction: 'citizen', avatar: '🚴', hat: 'helmet', color: 0x16a34a, surf: `「我一路環島騎到${placeShort}囉！台灣沿途風景真的美呆了！」`, tht: `「休息完喝杯珍奶繼續往下一個縣市出發！」` },
    { title: '在地機車行師傅', faction: 'tech', avatar: '🔧', hat: 'none', color: 0x475569, surf: `「車子爬坡沒力還是輪胎要補氣？${placeShort}修車找我就對了！」`, tht: `「最近常有台北跟台中的重機車隊經過我們這裡。」` },
    { title: '夜市手搖飲店長', faction: 'market', avatar: '🧋', hat: 'none', color: 0xe11d48, surf: `「特調黑糖鮮奶跟冬瓜檸檬現搖好喝喔！要加珍珠嗎？」`, tht: `「附近公司訂了二十杯外送，好需要快車手幫忙送！」` },
    { title: '攝影部落客', faction: 'citizen', avatar: '📸', hat: 'shades', color: 0xd97706, surf: `「${placeShort}的夕陽跟街景隨手拍都像電影劇照！」`, tht: `「剛剛天空中好像閃過奇怪的飛行器，我鏡頭有拍到一點影子！」` },
    { title: '在地商會主委', faction: 'authority', avatar: '💼', hat: 'shades', color: 0x1e293b, surf: `「我們${placeShort}商圈正在推動觀光升級，歡迎各界投資！」`, tht: `「這塊地明年重劃案通過後地價一定翻倍，先保密！」` },
    { title: '急件物流車手', faction: 'citizen', avatar: '📦', hat: 'helmet', color: 0xdb2777, surf: `「${placeShort}全區當日急件配送！你有空幫忙跑一單分紅嗎？」`, tht: `「今天單量爆棚，還好全台灣公路都連通了！」` }
  ];

  const usedNames = new Set();
  const pickName = (isFem) => {
    const arr = isFem ? femaleFirst : maleFirst;
    for (let k = 0; k < 20; k++) {
      const n = arr[Math.floor(nextRand() * arr.length)];
      if (!usedNames.has(n)) { usedNames.add(n); return n; }
    }
    return arr[0];
  };

  const out = [];
  for (let i = 0; i < jobPool.length; i++) {
    const j = jobPool[i];
    const isFem = (i % 3 === 1);
    const n = pickName(isFem);
    out.push(makeNpcObj({
      name: `${j.title.slice(0, 4)}${n}`,
      role: `${placeShort}・${j.title}`,
      faction: j.faction,
      avatar: j.avatar,
      coatHex: j.color,
      hatType: isFem && j.hat === 'helmet' ? 'none' : j.hat,
      female: isFem,
      surface: j.surf,
      thought: j.tht,
      canRandomQuest: true
    }, i, `dyn_${seed % 9999}`));
  }
  // 每個自訂台灣地點皆配 2 位在地分局巡邏員警
  out.push(makeNpcObj({
    name: `${placeShort.slice(0, 3)}分局巡官`,
    role: `${placeShort}當地派出所值星官`,
    faction: 'authority', avatar: '👮', coatHex: 0x1d4ed8, hatType: 'cap', isEnforcer: true,
    surface: `「${placeShort}轄區巡邏中！請遵守交通規則切勿滋事！」`,
    thought: `「今天${placeShort}街頭秩序良好，保持警覺！」`
  }, 10, `dyn_${seed % 9999}`));
  out.push(makeNpcObj({
    name: `${placeShort.slice(0, 3)}巡邏警員`,
    role: `${placeShort}機動巡邏員警`,
    faction: 'authority', avatar: '🚔', coatHex: 0x2563eb, hatType: 'cap', isEnforcer: true,
    surface: `「前方道路車多請減速慢行，小心行人！」`,
    thought: `「巡完這條主幹道再去附近超商簽巡邏箱。」`
  }, 11, `dyn_${seed % 9999}`));
  return out;
}
