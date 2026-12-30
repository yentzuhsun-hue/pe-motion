// 負責：「怎麼做」的細部講解：每一步再說細一點、為什麼要這樣做（運動生物力學）、常犯的錯怎麼改，和每一條的出處。
// 不負責：步驟本身（ui/howTo.ts 的 HOW_TO_STEPS）、姿勢圖（ui/howToPoses.ts）、系統怎麼判斷（actions/*.json）。
//
// 寫的規則：
//   1. steps 和 HOW_TO_STEPS 一對一，順序相同（howToDetail.test.ts 會檢查）。
//   2. why 有出處才標「研究」或「教材」；沒有就標「力學原理」，出處是那個原理的課本章節；連原理都套不上的標「教學要點」。只用讀過原文或原始摘要的資料。
//   3. 全部用自己的話寫，不抄原文。研究對象和人數寫在 REFS 的 note，不把成人或選手的數字說成高中生的標準。
//   4. 不改任何判定；也不說「這樣做就不會受傷」。
//   5. 左右不同的動作以右手為主寫，畫面上會提醒左手的同學相反。
// 讀了哪些、哪些讀不到：docs/HOWTO-SOURCES.md。

export type RefKind = 'study' | 'manual' | 'physics' | 'curriculum';
export interface Ref { kind: RefKind; title: string; url: string; /** 研究對象、用到哪一點、限制 */ note: string }

export const REFS = {
  curriculum: { kind: 'curriculum', title: '教育部（2018）十二年國教課綱：健康與體育領域', url: 'https://www.naer.edu.tw/upload/1/16/doc/814/%E5%8D%81%E4%BA%8C%E5%B9%B4%E5%9C%8B%E6%B0%91%E5%9F%BA%E6%9C%AC%E6%95%99%E8%82%B2%E8%AA%B2%E7%A8%8B%E7%B6%B1%E8%A6%81%E5%9C%8B%E6%B0%91%E4%B8%AD%E5%B0%8F%E5%AD%B8%E6%9A%A8%E6%99%AE%E9%80%9A%E5%9E%8B%E9%AB%98%E7%B4%9A%E4%B8%AD%E7%AD%89%E5%AD%B8%E6%A0%A1-%E5%81%A5%E5%BA%B7%E8%88%87%E9%AB%94%E8%82%B2%E9%A0%98%E5%9F%9F.pdf', note: '高中的學習重點「技能原理」（1d-Ⅴ）：分析各項運動技能原理。' },
  // 力學原理（開放課本，只放連結，內容用自己的話寫）
  stability: { kind: 'physics', title: '大學物理開放課本（OpenStax）9.3 穩定', url: 'https://openstax.org/books/college-physics-2e/pages/9-3-stability', note: '重心越低、支撐的範圍越大，越不容易倒。' },
  newton3: { kind: 'physics', title: '大學物理開放課本（OpenStax）4.4 牛頓第三運動定律', url: 'https://openstax.org/books/college-physics-2e/pages/4-4-newtons-third-law-of-motion-symmetry-in-forces', note: '往後推地面，地面就把人往前推。' },
  impulse: { kind: 'physics', title: '大學物理開放課本（OpenStax）8.2 衝量', url: 'https://openstax.org/books/college-physics-2e/pages/8-2-impulse', note: '同樣要停下來，時間拉長，力就變小。' },
  torque: { kind: 'physics', title: '大學物理開放課本（OpenStax）9.6 肌肉和關節的力與力矩', url: 'https://openstax.org/books/college-physics-2e/pages/9-6-forces-and-torques-in-muscles-and-joints', note: '重量離關節越遠，肌肉要出的力越大；上身前傾時背部要出力撐住。' },
  radius: { kind: 'physics', title: '大學物理開放課本（OpenStax）6.1 轉動角度與角速度', url: 'https://openstax.org/books/college-physics-2e/pages/6-1-rotation-angle-and-angular-velocity', note: '轉得一樣快時，離轉動中心越遠的點動得越快。' },
  // 教材、教練手冊
  bwf1: { kind: 'manual', title: '世界羽球聯盟（BWF）教練手冊 Level 1，第 2 版', url: 'https://badminton.lv/faili/bwf_coach_education_coaches_manual_l1-2nd-edition-midres.pdf', note: '擊球的力學原則（第 74 頁）、分腿墊步、高遠球與殺球的分段說明。' },
  shuttle: { kind: 'manual', title: '世界羽球聯盟（BWF）Shuttle Time 學校羽球教師手冊', url: 'https://badminton.gr/wp-content/uploads/2025/11/Shuttle-Time-Manual.pdf', note: '準備姿勢（第 61 頁）、高遠球（第 71 頁）、切球（第 73 頁）。給中小學老師用。' },
  usatt: { kind: 'manual', title: '美國桌球協會 桌球教學手冊', url: 'https://archive.teamusa.com/usa-table-tennis/membership/-/media/usatt%20instructors_guide.pdf', note: '準備姿勢（第 17 頁）、正手攻球（第 18 頁）。' },
  fivb2: { kind: 'manual', title: '國際排球總會（FIVB）教練手冊 Level II', url: 'https://www.fivb.com/wp-content/uploads/2024/03/Coaches_Manual_Level_II_EN.pdf', note: '扣球、發球、舉球的技術重點（第 36–47 頁）。對象是競技選手。' },
  volleyCanada: { kind: 'manual', title: '加拿大排球協會：扣球基本動作（斜線）', url: 'https://volleyball.ca/uploads/Development/Coach/Skills/One_page_desc./DEV/English/Attacking_Basics_-_Basic_Mechanics_cross_court_for_e_module_skill_description.pdf', note: '一頁的分解說明：左腳踩在右腳前面，髖部側開、左肩在前起跳；用腹部帶動轉體，落地時肩膀正對球網。沒有寫要轉幾度。' },
  uvicSpike: { kind: 'manual', title: '加拿大維多利亞大學體育師資課程：扣球助跑', url: 'https://web.uvic.ca/~thopper/Unitplan452/netwall2000/MikeKirklan/spikeapproach.html', note: '舉球員把球舉出去之後，才開始助跑。學生教案，不是正式課本。' },
  usavSpike: { kind: 'manual', title: '美國排球協會：Karch Kiraly 談攻擊的助跑', url: 'https://usavolleyball.org/resource/pro-tips-for-attacking-middle-blockers/', note: '助跑由慢到快：前面像走路，後面才爆發、踩穩、起跳。寫給中間攻擊手。' },
  soVolley: { kind: 'manual', title: '特殊奧運（Special Olympics）排球教練手冊，2008', url: 'https://media.specialolympics.org/soi/files/sports/Volleyball+Coaching+Guide.pdf', note: '發球、低手傳球、舉球的教法與常見錯誤（第 45–63 頁）。給初學者用。' },
  coachup: { kind: 'manual', title: 'CoachUp：站著發飄浮球', url: 'https://www.coachup.com/nation/?p=288', note: '拋球手到肩膀的高度就離手；球比頭高大約一顆球；拋球後，擊球手另一邊的腳往前踏。教練寫的文章，不是正式課本。' },
  sportsEdtv: { kind: 'manual', title: 'SportsEdTV：排球高手飄浮發球', url: 'https://sportsedtv.com/blog/volleyball-overhead-floater-serve-power-consistency-accuracy-autonomy', note: '拋球的手臂伸直，抬到大約和肩膀一樣高；在頭的前上方打到球。教練寫的文章。' },
  gms: { kind: 'manual', title: 'Gold Medal Squared：怎麼發球', url: 'https://goldmedalsquared.com/post/how-to-serve-a-volleyball', note: '球放在擊球那一側肩膀的前面，不用拋高；手臂先拉好再拋。教練訓練單位的文章。' },
  usavServe: { kind: 'manual', title: '美國排球協會：發球的十個訣竅', url: 'https://usavolleyball.org/resource/top-ten-serving-secrets/', note: '拋球前，擊球手先拉到頭後面；球「放」上去，拋得很低。' },
  fiba: { kind: 'manual', title: '國際籃球總會（FIBA）WABC 教練手冊', url: 'https://assets.fiba.basketball/image/upload/documents-corporate-wabc-coaches-manual-eng.pdf', note: '防守站姿、滑步、雙手位置（第 19、26 頁）。' },
  uvicBall: { kind: 'manual', title: '加拿大維多利亞大學體育師資課程：上籃與運球', url: 'https://web.uvic.ca/~thopper/iweb09/SammiDerek/Site/Lay-up_Dirbbling_Videos.html', note: '運球用指腹、抬頭、另一手護球；上籃時同一側的膝蓋和手一起抬。學生教案，不是正式課本。' },
  layupSheet: { kind: 'manual', title: '青少年籃球講義：學上籃（DSYSA）', url: 'https://cdn3.sportngin.com/attachments/document/0100/1672/DSYSA_-_Learning_the_Layup.pdf', note: '一頁的講義。掌心朝上、手臂伸直出手，球從手掌滾到指尖；力氣還不夠的小小孩，可以先用推的。' },
  relayGuide: { kind: 'manual', title: '蘇格蘭田徑協會 4×100 接力教練講義（2016）', url: 'https://www.scottishathletics.org.uk/wp-content/uploads/2014/04/4x100_Handout_16-pdf.pdf', note: '起跑標記、不回頭、兩種交棒法的優缺點。講者偏好上挑式。' },
  soRelay: { kind: 'manual', title: '特殊奧運（威斯康辛）田徑教練手冊：接力', url: 'https://specialolympicswisconsin.org/wp-content/uploads/2024/10/Athletics-Coaching-Relays.pdf', note: '每一棒用哪隻手、手掌怎麼放。這份認為下壓式對初學者比較好學。' },
  johnsonPitch: { kind: 'manual', title: 'Derek Johnson《The Complete Guide to Pitching》節錄（Human Kinetics）', url: 'https://us.humankinetics.com/blogs/excerpt/improving-balance-and-momentum-will-help-you-on-the-mound', note: '前腳是「抬」起來，不是甩出去；抬腿時腳大多留在膝蓋下面。棒球投手教練寫的書，只讀到網頁上的節錄。' },
  walesThrow: { kind: 'manual', title: '威爾斯體育局（Sport Wales）學校體育教材：過肩投', url: 'https://citbag.sport.wales/en/technical-skill/overarm-throw', note: '過肩投的要領，和「看到什麼 → 怎麼改」。給學校老師用。' },
  fitnessgram: { kind: 'manual', title: 'FitnessGram 90 度伏地挺身（德州理工大學 K-12）', url: 'https://www.depts.ttu.edu/k12/support/fitnessgram/FitnessGramTestsTTUK12.pdf', note: '美國學校體適能測驗：手肘彎到 90 度。' },
  // 研究
  myer: { kind: 'study', title: 'Myer 等（2014）深蹲動作的檢查方法，Strength Cond J', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4262933', note: '整理文獻提出的深蹲檢查法：腳跟與肩同寬、腳尖外開不超過約 10 度、從髖部往後開始蹲、腳跟踩穩。' },
  farrokhi: { kind: 'study', title: 'Farrokhi 等（2008）弓箭步的上身位置，JOSPT 38(7)', url: 'https://pubmed.ncbi.nlm.nih.gov/18591759/', note: '10 位成人。上身前傾時，臀部和大腿後側出力增加。只讀到摘要。' },
  songLunge: { kind: 'study', title: 'Song 等（2023）分腿蹲的步伐長度，Front Bioeng Biotechnol', url: 'https://www.frontiersin.org/journals/bioengineering-and-biotechnology/articles/10.3389/fbioe.2023.1277493/full', note: '20 位體育系男大學生，有負重。量的是前後腳固定的分腿蹲，不是跨出去的弓箭步。' },
  cortell: { kind: 'study', title: 'Cortell-Tormo 等（2017）棒式的肩胛骨與骨盆位置，J Strength Cond Res', url: 'https://pubmed.ncbi.nlm.nih.gov/27787465/', note: '15 位受試者，量肌電。只讀到摘要。' },
  longLever: { kind: 'study', title: 'Schoenfeld 等（2014）手肘往前的棒式與一般棒式，Sports Biomech', url: 'https://pubmed.ncbi.nlm.nih.gov/25325773/', note: '19 位受試者，量肌電。只讀到摘要。' },
  cabarkapa: { kind: 'study', title: 'Cabarkapa 等（2021）投籃命中率高低的動作差異，Sports', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8822900', note: '29 位大學年齡的男性。三分球命中率高的人，準備時手肘比較彎、球舉得比較高。' },
  takayama: { kind: 'study', title: '高山等（2015）籃球防守站姿與反應時間，宮崎大學紀要', url: 'https://miyazaki-u.repo.nii.ac.jp/records/4530', note: '19 位有打球經驗的女大學生。反應時間差不多，站得比較高（髖、膝各彎 30 度）時起步的速度反而快，所以不是越低越好。只讀到摘要。' },
  thompson: { kind: 'study', title: 'Thompson 等（2018）青少年投手動作的系統性回顧，Sports Health', url: 'https://pubmed.ncbi.nlm.nih.gov/29090988/', note: '10 篇研究。跨步長度是身高的 66–85%。只讀到摘要；對象是棒球投手。' },
  oyama: { kind: 'study', title: 'Oyama 等（2014）高中投手的軀幹轉動順序，Am J Sports Med', url: 'https://pubmed.ncbi.nlm.nih.gov/24944296/', note: '72 位高中投手，33 位的骨盆沒有先轉；他們肩膀受的力比較大，球速沒有明顯差別。只讀到摘要。' },
  bullock: { kind: 'study', title: 'Bullock 等（2020）肩髖分離與投球，Int J Sports Phys Ther', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7727427/', note: '32 位 14–19 歲投手，前腳著地時肩髖約差 48 度。站著轉體的練習沒有找到研究。' },
  bezodis: { kind: 'study', title: 'Bezodis 等（2019）短跑起跑的生物力學回顧，Sports Med', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6684547', note: '文獻回顧，對象多是選手。也說沒有一種預備姿勢對所有人都最好。' },
  iino: { kind: 'study', title: 'Iino & Kojima（2009）桌球正手拉球的動作，J Sports Sci', url: 'https://pubmed.ncbi.nlm.nih.gov/19746298/', note: '9 位進階、8 位中階男選手；量的是拉下旋球，不是一般攻球。只讀到摘要。' },
  hsieh: { kind: 'study', title: 'Hsieh 等：扣球助跑起跳的地面反作用力，ISBS', url: 'https://ojs.ub.uni-konstanz.de/cpa/article/view/4581/4268', note: '5 位大學女選手。從倒數第二步踩地到離地，平均 0.38 秒。' },
  fuchs: { kind: 'study', title: 'Fuchs 等（2019）女子排球扣球起跳的動作，J Sci Med Sport', url: 'https://pubmed.ncbi.nlm.nih.gov/30630741/', note: '15 位菁英女選手。助跑的步伐和膝蓋伸直的速度，和跳得多高有關。只讀到摘要。' },
  sarvestan: { kind: 'study', title: 'Sarvestan 等（2020）青少年選手成功與失誤的扣球，J Sports Sci', url: 'https://pubmed.ncbi.nlm.nih.gov/32965184/', note: '13 位青少年菁英選手。成功的扣球，起跳前擺臂和膝、髖伸直都比較快。只讀到摘要。' },
  jumpTest: { kind: 'manual', title: 'Topend Sports：垂直跳測驗', url: 'https://topendsports.com/testing/tests/vertical-jump.htm', note: '可以先蹲、可以擺臂；至少跳三次，取最好的一次，每次之間休息約 2 分鐘。那一頁是用滯空時間算高度，和這裡的量法不同。' },
  aderinola: { kind: 'study', title: 'Aderinola 等（2023）用一支手機量跳躍高度，IEEE OJEMB', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10249733/', note: '16 位成人。單支手機、每秒 30 張，和測力板比平均少約 2 公分，單次可能差到 7 公分。用的模型和這裡不同。' },
  aleksic: { kind: 'study', title: 'Aleksic 等（2024）手機骨架和測力板量跳躍，Life', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC11677309/', note: '12 位成人。從站直開始量，會包含踮腳的高度，和從離地開始量的數字不一樣。用的模型和這裡不同。' },
  hara: { kind: 'study', title: 'Hara 等（2008）擺臂和下蹲對跳躍的作用，Hum Mov Sci', url: 'https://pubmed.ncbi.nlm.nih.gov/18674837/', note: '只有 5 位受試者。擺臂和先蹲再跳各有幫助，兩個一起做跳得最高。只讀到摘要。' },
  onate: { kind: 'study', title: 'Oñate 等（2005）看影片學落地，Am J Sports Med', url: 'https://pubmed.ncbi.nlm.nih.gov/15827359/', note: '有運動習慣的大學生，摘要沒有寫幾位。看自己的影片學落地，膝蓋彎得比較多，著地的力也比較小。' },
  ridgwayPass: { kind: 'study', title: 'Ridgway & Hamilton：高、低技巧球員的低手傳球，ISBS', url: 'https://ojs.ub.uni-konstanz.de/cpa/article/view/2336', note: '7 位國高中女生、7 位大學女生。技巧好的人手臂少擺約 10 度。作者說選手的做法不一定適合初學者。' },
  ridgwayHigh: { kind: 'study', title: 'Ridgway、Hay & Gench（1985）高舉與快舉的動作分析，ISBS', url: 'https://ojs.ub.uni-konstanz.de/cpa/article/view/1463/1335', note: '10 位大學女選手。膝蓋和手肘都會伸直，膝蓋先開始。' },
  ridgwaySet: { kind: 'study', title: 'Ridgway & Wilkerson（1986）前舉與背舉的動作分析，ISBS', url: 'https://ojs.ub.uni-konstanz.de/cpa/article/view/1517/1422', note: '7 位大學女選手、14 次舉球：8 次手肘先伸直，6 次和膝蓋差不多同時。和上一份不同，先後沒有定論。' },
} as const satisfies Record<string, Ref>;
export type RefId = keyof typeof REFS;

/** 為什麼：對應的力學原理（學生看得懂的名字、一句解釋、原理本身的出處） */
export const PRINCIPLES = {
  base: { name: '重心與支撐', text: '腳張得開、重心放得低，人就不容易倒。', ref: 'stability' },
  reaction: { name: '反作用力', text: '你往地面推，地面用一樣大的力推回來。', ref: 'newton3' },
  chain: { name: '動力鏈', text: '大塊的肌肉先動、小塊的後動：腳、腰、肩膀，最後才到手。', ref: 'bwf1' },
  stretch: { name: '先拉長再發力', text: '先往反方向動，把肌肉拉長，再往前會比較有力。', ref: 'bwf1' },
  radius: { name: '轉動半徑', text: '轉得一樣快時，離中心越遠的地方動得越快。', ref: 'radius' },
  torque: { name: '力臂', text: '重量離關節越遠，肌肉要出的力越大。', ref: 'torque' },
  cushion: { name: '緩衝', text: '停下來的時間拉長，受到的力就變小。', ref: 'impulse' },
  momentum: { name: '速度的轉換', text: '跑出來的速度不會馬上不見；腳踩地推一下，就能把它轉到別的方向。', ref: 'impulse' },
  /** 不是力學：比賽或測驗的需要 */
  game: { name: '實際需要', text: '比賽或測驗時用得到。', ref: null },
} as const satisfies Record<string, { name: string; text: string; ref: RefId | null }>;
export type PrincipleId = keyof typeof PRINCIPLES;

/** p = 對應的力學原理；null = 單純的研究發現或測驗標準，不硬套名詞 */
export interface Why { p: PrincipleId | null; text: string; refs?: RefId[] }
export interface StepDetail { /** 再細一點：怎麼做 */ more: string; why?: Why; /** more 的出處（教材） */ refs?: RefId[] }
export interface HowToDetail { steps: StepDetail[]; /** 常犯的錯 → 怎麼改 */ mistakes: [see: string, fix: string][]; refs?: RefId[]; /** 左右不同：以右手為主寫 */ rightHanded?: boolean }

const w = (p: PrincipleId | null, text: string, ...refs: RefId[]): Why => (refs.length ? { p, text, refs } : { p, text });

export const HOW_TO_DETAIL: Record<string, HowToDetail> = {
  squat: {
    steps: [
      { more: '腳尖朝前，或往外開一點點就好。整個腳掌踩滿，重心放在腳掌中間。', refs: ['myer'], why: w('base', '兩腳張開，支撐的範圍變大，蹲下去比較不會晃。') },
      { more: '從屁股往後開始，膝蓋再跟著彎。吸一口氣，把肚子撐緊。', refs: ['myer'], why: w('torque', '屁股往後坐，臀部和大腿後側會一起幫忙，不會只靠大腿前面。', 'myer') },
      { more: '膝蓋可以稍微超過腳尖，只要腳跟還踩著。彎到約 90 度就夠了，不用硬要更低。', refs: ['myer'], why: w('torque', '上身越往前倒，背部要出越大的力才撐得住，所以胸口要抬起來。') },
      { more: '用整個腳掌把地板往下踩，胸口和屁股一起上來，邊站邊吐氣。', why: w('reaction', '你把地板往下踩，地面就把你往上推。') },
    ],
    mistakes: [['膝蓋往內夾', '想像用兩隻腳把地板往左右撐開，膝蓋就會跟著往外。'], ['屁股先起來，胸口還在下面', '站起來時想著胸口先往上，兩個一起到。'], ['腳跟離地', '重心往後坐一點，先蹲淺一點，做得穩再加深。']],
  },
  vertical_jump: {
    steps: [
      { more: '兩腳平踩，眼睛看前方，手自然放下，數「一、二」再跳。沒有先站直，系統就不知道你從哪裡開始跳。', refs: ['aleksic'], why: w('game', '高度是從站直量到最高點，所以踮腳的高度也算在裡面。', 'aleksic') },
      { more: '蹲到自己最好發力的深度就好，不用蹲到底。腳跟踩著，胸口不要整個趴下去。', why: w('stretch', '先往下蹲、再往上跳，比蹲著停住才跳更有力。', 'hara') },
      { more: '手從後面經過身體旁邊，一路甩到頭上，腳踝、膝蓋、髖部一起伸直。', why: w('reaction', '你用力蹬地，地面就把你往上推。擺臂和先蹲再跳各有幫助，一起做跳得最高。', 'hara') },
      { more: '兩腳一起落地，前腳掌先碰地，膝蓋和髖部再彎下去。往前跳，公分會不準。', why: w('cushion', '膝蓋彎下去，停下來的時間變長，著地的力就比較小。', 'onate') },
      { more: '測驗常跳三次、取最好的一次。每次中間休息一下，不要急著連跳。', refs: ['jumpTest'], why: w(null, '用手機量，單次可能差到幾公分。多跳幾次，只和自己比。', 'aderinola') },
    ],
    mistakes: [['還沒站直就跳', '落地後先站直不動，聽到公分再跳下一次。'], ['蹲下去停住才跳', '往下、往上連在一起，像彈簧一樣。'], ['越跳越往前', '在地上貼一條線，跳完看腳有沒有回到線上。']],
  },
  pushup: {
    steps: [
      { more: '手指張開朝前，整個手掌貼地，手腕大約在肩膀下方。兩腳併攏或打開一點都可以。', why: w('base', '兩手和兩腳是四個支撐點，撐得穩，身體才不會左右晃。') },
      { more: '肚子收緊、屁股夾緊，脖子和背連成一直線。', why: w('torque', '身體只有兩頭撐著，中間離支撐點最遠，最容易往下掉，要靠腹部撐住。') },
      { more: '手肘往斜後方彎，不要往兩邊張到最開。下去數兩拍，不要用掉的。', why: w(null, '體適能測驗用「手肘彎到 90 度」當標準。每一下一樣深，次數才能比較。', 'fitnessgram') },
      { more: '手掌把地板往下推，肩膀和屁股一起上來，手臂伸直。', why: w('reaction', '推地板，地板就把你往上推。身體繃成一直線，這個力才推得動整個人。') },
    ],
    mistakes: [['腰往下掉', '先把肚子和屁股收緊再下去。撐不住就停，少做幾下沒關係。'], ['只有頭往下點', '用胸口去靠近地板，不是用鼻子。'], ['做很快，但沒有彎到底', '下去數兩拍，彎到約 90 度再推起來。']],
  },
  plank: {
    steps: [
      { more: '兩隻前臂平行，手掌平放或握拳，肩膀往下放，不要聳到耳朵旁邊。', why: w('torque', '研究比較過：手肘往前放，身體變長，腹部要出的力就變大。先從肩膀正下方開始。', 'longLever') },
      { more: '兩腳打開和髖部差不多寬。腳靠得越近越難。', why: w('base', '腳打開，支撐的範圍比較大，身體比較不會左右晃。') },
      { more: '把肚臍往上收、屁股夾緊，骨盆稍微往後捲，腰比較不會往下掉。', why: w(null, '研究比較過四種做法：骨盆往後捲、肩胛骨往中間收的時候，腹部兩側最用力。', 'cortell') },
      { more: '每次吐氣，就再把肚子收緊一次。撐不住一直線就停下來休息。', why: w('game', '練的是「撐住一直線」。腰掉下去以後，秒數再長也不是同一個動作。') },
    ],
    mistakes: [['腰往下掉', '把屁股夾緊、骨盆往後捲。還是掉，就先縮短秒數。'], ['屁股翹得很高', '請同學從側面看，慢慢降到和肩膀、腳跟一直線。'], ['憋氣', '小聲數秒，出得了聲音就表示有在呼吸。']],
  },
  lunge: {
    steps: [
      { more: '腳尖朝前，兩腳和髖部同寬，等一下往正前方跨。', why: w('base', '兩腳左右留一點寬度，支撐的範圍比較大，蹲下去才不會晃。') },
      { more: '腳跟先著地，再踩滿整個腳掌。一步大約是一條腿的長度。', refs: ['songLunge'], why: w('torque', '步伐短，前腳膝蓋彎得比較多；步伐長，臀部要出的力比較大。', 'songLunge') },
      { more: '想像坐電梯，直直往下、直直往上。前腳膝蓋和腳尖朝同一個方向。', why: w('torque', '上身往前倒，會變成臀部和大腿後側多出力。這裡先練上身直立。', 'farrokhi') },
      { more: '前腳整個腳掌往前、往下推地，站穩了再換另一隻腳。', why: w('reaction', '你往前推地，地面就把你往後推，這就是站回來的力量。') },
    ],
    mistakes: [['上身往前倒', '眼睛看前面，手叉腰，感覺肩膀在屁股正上方。'], ['左右搖晃', '兩腳不要踩在同一條線上，左右留大約一個拳頭以上的寬度。'], ['步伐太小，前腳腳跟離地', '再跨大一點，讓前腳小腿接近直立。']],
  },
  basketball_defense: {
    steps: [
      { more: '腳尖朝前或稍微朝外，一隻腳可以比另一隻前面一點。', refs: ['fiba'], why: w('base', '腳張開、重心放低，被碰到或要變方向時比較站得住。') },
      { more: '屁股往下坐，重心多放在前腳掌，腳跟輕輕碰地。', why: w('reaction', '膝蓋已經彎好，對手一動就能馬上蹬地，不用先蹲再跑。') },
      { more: '胸口對著對手，頭在兩腳中間的上方，不要往前撲。', refs: ['fiba'], why: w('base', '頭和上身在兩腳中間，重心才在支撐的範圍裡，往左往右都能動。', 'fiba') },
      { more: '一手在腰的高度防運球，一手抬到肩膀高度防傳球。', refs: ['fiba'], why: w('base', '兩手張開比較平衡。只伸一隻手去抄球，就比較難往旁邊移動。', 'fiba') },
    ],
    mistakes: [['移動時兩腳併攏或交叉', '往右就右腳先跨，左腳再跟上，兩腳一直保持張開。'], ['只彎腰，膝蓋沒有彎', '先把屁股坐低，再把胸口抬起來。'], ['整個人站太直', '想像坐在一張高椅子上，隨時可以離開椅子。']],
    refs: ['takayama'],
  },
  basketball_shot: {
    rightHanded: true,
    steps: [
      { more: '右腳可以稍微前面一點。手指張開，球放在手指和指根，掌心留一點空。', why: w('base', '兩腳與肩同寬站穩，出手時身體才不會歪一邊。') },
      { more: '手肘在球的下方，朝著籃框，不要往外開。', why: w(null, '研究裡三分球比較準的人，準備時手肘彎得比較多，球也舉得比較高。', 'cabarkapa') },
      { more: '順序是腿先蹬、身體往上，手臂再伸直。出手後手腕下壓，手指指向籃框，停一下。', why: w('chain', '力量從腿來，手臂就不用硬推，比較好控制方向。') },
      { more: '起跳和落地差不多在同一個地方。', why: w('momentum', '身體往後倒或往前撲，球也會帶著那個速度，遠近就不好抓。') },
    ],
    mistakes: [['手肘往外開', '先不跳，近距離用一隻手投，看手肘有沒有對著籃框。'], ['左手也用力推', '左手只扶著球的側邊，出手前就離開。'], ['出手後手馬上收回來', '手留在空中，等球碰到籃框再放下。']],
  },
  bb_dribble: {
    rightHanded: true,
    steps: [
      { more: '左腳稍微在前面，球在身體右側，不要在正前方。', why: w('base', '重心低、腳張開，被靠近時比較站得穩。') },
      { more: '手指張開，用指腹往下推。球彈上來時，手跟著往上接一小段再推下去。', refs: ['uvicBall'], why: w('cushion', '手跟著球走一段，碰到球的時間比較長，比較好控制。用手掌拍，球一下就彈走。') },
      { more: '用眼角餘光看球就好，感覺球回到手上。', refs: ['uvicBall'], why: w('game', '頭抬起來，才看得到隊友和防守的人。', 'uvicBall') },
      { more: '手臂彎著，擋在球和對手中間；不可以推人。', refs: ['uvicBall'], why: w('game', '身體和手臂擋在中間，對手要伸更遠才碰得到球。') },
    ],
    mistakes: [['用手掌拍球', '先原地慢慢運，只讓指腹碰到球。'], ['一直低頭看球', '請同學在前面比數字，邊運球邊唸出來。'], ['球彈到自己的腳', '把球移到身體側邊，左腳在前。']],
  },
  bb_layup: {
    rightHanded: true,
    steps: [
      { more: '最後一次運球稍微用力，球彈上來時兩手接住，收在胸口和腰之間。', why: w('momentum', '跑的速度帶進最後兩步，起跳時才轉得成往上的高度。') },
      { more: '右手上籃的節奏是「右、左、跳」：第一步大，第二步小一點、快一點。', why: w('momentum', '最後一步小而快，腳撐在身體前面，往前的速度比較容易變成往上。') },
      { more: '右膝和右手一起往上抬，想像手和膝蓋綁著一條線。手轉到球的下面，像端著盤子。', refs: ['uvicBall', 'layupSheet'], why: w('momentum', '膝蓋往上抬，會帶著整個身體再往上一點。') },
      { more: '從右邊上籃，就看著籃板方框的右上角。球從手掌滾到指尖，輕輕放上去，不是用丟的。', refs: ['uvicBall', 'layupSheet'], why: w('cushion', '落地時膝蓋彎下去，停下來的時間變長，腿受的力比較小。') },
    ],
    mistakes: [['同手同腳（右手上籃、右腳起跳）', '先不運球，用走的練「右、左、跳」。'], ['一直往前衝，跳不高', '第二步踩下去時，想著往上，不是往前。'], ['掌心朝前，把球推出去', '先站在籃框旁不跑，掌心朝上把球往上送，熟了再加腳步。']],
  },
  bd_clear: {
    rightHanded: true,
    steps: [
      { more: '右腳在後面，重心先放在右腳上，拍子舉在頭旁邊。', refs: ['shuttle'], why: w('chain', '側身站，等一下才有轉身的空間；這一球的力量主要從轉身來。') },
      { more: '右腳蹬地，右邊的髖部先往前，手肘再往上、往前帶，手腕放鬆。', refs: ['shuttle'], why: w('stretch', '引拍把肌肉先拉長，往前揮的時候縮回來，揮拍會比較有力。', 'bwf1') },
      { more: '前臂往內轉，把拍頭甩出去。擊球點在右肩的上方，稍微前面一點。', refs: ['shuttle'], why: w('chain', '大塊的肌肉先動、小塊的最後動，打出去的力量最大。', 'bwf1') },
      { more: '右腳跟著轉到前面，變成新的前腳，順勢回到場中央。', refs: ['shuttle'], why: w('cushion', '手臂順著揮下去，有時間慢慢停；右腳跨過來，剛好往中間回去。') },
    ],
    mistakes: [['正面站著打，只用手臂揮', '先不拿拍，練側身丟羽球：轉身、手肘往前、丟出去。'], ['手肘夾在身體旁邊', '左手指向球的時候，右手肘也抬到肩膀高。'], ['球掉到頭後面才打', '早一點往後退，退到球的後面再打。']],
  },
  bd_overhead: {
    rightHanded: true,
    steps: [
      { more: '右腳在後面，重心放在右腳上。左手指向球，也幫忙保持平衡。', refs: ['bwf1'], why: w('stretch', '側身把身體轉開，等一下轉回來才有力量。', 'bwf1') },
      { more: '右腳蹬地，髖部先轉、肩膀跟著轉，手最後才揮。', refs: ['bwf1'], why: w('radius', '手臂伸直，拍頭離轉動的中心最遠，動得最快，打到球的位置也最高。') },
      { more: '殺球：在右肩前面一點打，把球往下壓。切球：最後一刻改成輕輕推，不要揮滿。', refs: ['bwf1', 'shuttle'], why: w('game', '兩種球的準備動作一樣，對手就猜不到你要打深還是打短。') },
      { more: '打完手臂放鬆，拍子順著往下，再舉回身體前面。', refs: ['shuttle'], why: w('game', '每一球打完就準備下一球，對手回得快也來得及。', 'shuttle') },
    ],
    mistakes: [['揮拍點在頭的後面', '早一點往後退，讓球在你的前上方。'], ['只用手臂打，身體沒有轉', '先做「側身、轉到正面」的空揮，再加上球。'], ['切球時一開始就慢慢揮', '前半段揮得和殺球一樣快，碰到球之前才放輕。']],
  },
  bd_ready: {
    steps: [
      { more: '站在場地中間，前後左右都走得到。右手拿拍的人，右腳可以稍微前面一點。', why: w('base', '兩腳張開，支撐的範圍比較大，往哪個方向都推得出去。') },
      { more: '重心放在前腳掌。對手打球的瞬間，輕輕跳一小步，兩腳張開落地，再蹬出去。', refs: ['shuttle', 'bwf1'], why: w('stretch', '落地時膝蓋彎一下再彈起來，比從站著不動起步快。這叫分腿墊步。', 'bwf1') },
      { more: '拍頭比手高，放在身體前面，手不要握太緊。', refs: ['shuttle'], why: w('game', '球過網很快。拍子已經在前面，就省下舉拍的時間。') },
    ],
    mistakes: [['膝蓋打直站著等', '微微蹲下，腳跟離地一張紙的高度。'], ['拍子垂在腳邊', '打完每一球，都把拍子舉回胸前。'], ['跳太高，落地後黏在地上', '小跳就好，一落地馬上蹬出去。']],
  },
  bs_pitch: {
    rightHanded: true,
    steps: [
      { more: '左肩對著目標。用手指拿球，掌心留一點空。', refs: ['walesThrow'], why: w('chain', '側身站，髖部和肩膀才有轉的空間；力量從轉身來，不是只靠手臂。') },
      { more: '是抬膝蓋，不是把腳往旁邊甩。左膝抬起來時先站穩，重心在右腳上。', refs: ['johnsonPitch', 'walesThrow'], why: w('base', '只有一隻腳撐著，支撐的範圍很小，所以要先站穩再往前跨。') },
      { more: '左手指向目標，左腳腳尖朝目標。步伐可以大一點：青少年投手的研究，大約是身高的 66–85%。', refs: ['walesThrow', 'thompson'], why: w('chain', '左腳踩穩之後，骨盆先轉、肩膀再轉。72 位高中投手裡，有 33 位沒有做到這個順序。', 'oyama') },
      { more: '手肘在前面帶，手最後才甩出去；丟完手往左邊的腰落下。', refs: ['walesThrow'], why: w('cushion', '手順著往下走，手臂就有比較長的時間慢慢停下來。') },
    ],
    mistakes: [['正面站著丟', '先把左肩對準目標，再開始動作。'], ['手肘掉到肩膀下面', '手往後拉開時停一下，看手肘有沒有和肩膀一樣高。'], ['球一直往天上飛', '太早放手了，等手過了耳朵旁邊再放。']],
  },
  relay_downsweep: {
    steps: [
      { more: '標記點先放在起跑位置往後 18–26 個腳長的地方，再依兩個人的速度調整。', refs: ['relayGuide'], why: w('momentum', '接力比的是棒子的速度。接棒的人先跑起來，換手時棒子才不會慢下來。', 'relayGuide') },
      { more: '手臂幾乎和地面平行，掌心朝上，拇指張開、在靠近身體的那一側。', refs: ['soRelay'], why: w('game', '傳棒的人看得到要放在哪裡，初學者比較好學。', 'soRelay') },
      { more: '聽到隊友喊「接」，再把手往後伸。', refs: ['relayGuide'], why: w('game', '回頭看，肩膀會跟著轉開，跑的方向和速度都會受影響。') },
      { more: '用全速跑進接力區，看準手掌再放。對方握住了，才放手。', refs: ['relayGuide'], why: w('momentum', '傳棒的人一慢下來，兩個人就接不上，棒子也跟著變慢。', 'relayGuide') },
      { more: '在接力區的後半段交棒，交完也先不要急著停下來。', refs: ['relayGuide'], why: w('momentum', '越後面交棒，接棒的人跑得越快；但要留一點距離，不要超出接力區。', 'relayGuide') },
    ],
    mistakes: [['接棒的人回頭找棒子', '先站著不動練，只聽口令伸手；再慢跑，最後才全速。'], ['手一直晃，棒子放不進去', '伸手之後就固定，讓傳棒的人來對準你。'], ['交棒時兩個人擠在一起', '接棒的人早一點起跑，或把標記點往後移。']],
  },
  relay_upsweep: {
    steps: [
      { more: '標記點先放在起跑位置往後 18–26 個腳長的地方，再依兩個人的速度調整。', refs: ['relayGuide'], why: w('momentum', '接力比的是棒子的速度。接棒的人先跑起來，換手時棒子才不會慢下來。', 'relayGuide') },
      { more: '掌心朝下，拇指和四指張開，像一個倒過來的 V。', refs: ['soRelay'], why: w('momentum', '手的位置接近平常擺臂，跑步的動作改變比較少，速度比較能保持。', 'relayGuide') },
      { more: '聽到隊友喊「接」，再把手往後伸。', refs: ['relayGuide'], why: w('game', '回頭看，肩膀會跟著轉開，跑的方向和速度都會受影響。') },
      { more: '用全速跑進接力區，把棒子往上送進虎口。對方握住了，才放手。', refs: ['relayGuide'], why: w('momentum', '傳棒的人一慢下來，兩個人就接不上，棒子也跟著變慢。', 'relayGuide') },
      { more: '接到後手往棒子的下端移，留出前面一段給下一棒握。', refs: ['relayGuide'], why: w('game', '上挑式每交一次，露出來的棒子就短一點，所以要重新握好。', 'relayGuide') },
    ],
    mistakes: [['接棒的人回頭找棒子', '先站著不動練，只聽口令伸手；再慢跑，最後才全速。'], ['手抬太高，虎口沒有張開', '手放在髖部旁邊往後伸，虎口朝下張開。'], ['交棒時兩個人擠在一起', '接棒的人早一點起跑，或把標記點往後移。']],
  },
  track_crouch_start: {
    steps: [
      { more: '拇指和食指張開，撐在起跑線後面，手臂打直，眼睛看地上。', why: w('base', '雙手、雙腳和後腳膝蓋都著地，支撐的範圍大，可以完全靜止。') },
      { more: '吸一口氣，屁股抬起來就停住，兩隻腳都頂住起跑架。', why: w('reaction', '選手大多是屁股高過肩膀、肩膀超過起跑線。但研究也說，沒有一個姿勢適合所有人。', 'bezodis') },
      { more: '手先離地，兩隻腳同時往後踩，不要只靠前腳。', why: w('reaction', '往後踩，起跑架就把你往前推。研究裡，後腳踩得越用力的選手，起跑表現通常越好。', 'bezodis') },
      { more: '前幾步往後下方踩，身體一步一步慢慢抬起來。', why: w('reaction', '身體往前傾，腳才能往後推地，地面也才會把你往前推。') },
    ],
    mistakes: [['預備時身體還在晃', '抬起來就停住，心裡數「一、二」都不動。'], ['出發後馬上站直', '眼睛先看前面一、兩公尺的地上，慢慢再往前看。'], ['第一步跨太大', '第一步小而快，往後踩，不要用腳去勾前面。']],
  },
  tt_forehand: {
    rightHanded: true,
    steps: [
      { more: '左腳稍微前面一點，身體微微側向右邊。重心放在前腳掌。', refs: ['usatt'], why: w('base', '腳比肩膀寬、重心放低，轉腰的時候才站得穩。') },
      { more: '重心移到右腳。手肘離身體大約一個拳頭，彎約 120 度。', refs: ['usatt'], why: w('stretch', '先往右轉，把腰和肩膀的肌肉拉長，往前打就比較有力。', 'bwf1') },
      { more: '重心先移到左腳，再轉腰，手臂最後跟上。球彈到最高時，在身體右前方打。', refs: ['usatt'], why: w('chain', '研究比較過：程度好的選手，拍子的速度有比較多是從轉腰來的。', 'iino') },
      { more: '像敬禮一樣收到額頭前面，這時重心在左腳。', refs: ['usatt'], why: w('game', '收得短、收在身體前面，下一球就來得及準備。') },
    ],
    mistakes: [['只用手臂打，身體沒有動', '先空揮，手肘不動，只用轉腰帶著手走。'], ['手肘離身體太遠', '左手扶著右手肘空揮幾下，讓手肘留在身體旁邊。'], ['一碰到球就停住', '把球「送」出去，揮到額頭前才停。']],
  },
  tt_ready: {
    steps: [
      { more: '離球桌大約一隻手臂的距離，兩腳平均站。', why: w('base', '兩腳張開，支撐的範圍比較大，左右移動不會失去平衡。') },
      { more: '像要接住別人丟過來的東西一樣，微微蹲下，腳跟輕輕離地。', refs: ['usatt'], why: w('reaction', '膝蓋已經彎好，球一來就能馬上蹬地移動。') },
      { more: '手肘在身體前面、不要夾在腋下，拍頭朝前。', refs: ['usatt'], why: w('game', '正手和反手都是繞著手肘打，手肘放在中間，兩邊都來得及。', 'usatt') },
    ],
    mistakes: [['膝蓋打直', '蹲到大腿有一點點用力的感覺。'], ['手垂在桌子下面', '拍子保持在桌面以上、身體前面。'], ['重心在腳跟上', '試著輕輕原地踏步，踏得動就對了。']],
  },
  kinetic_chain: {
    rightHanded: true,
    steps: [
      { more: '兩腳比肩膀寬，膝蓋微彎，重心放在後腳。不用拿球。', why: w('base', '重心先在後腳，等一下才能往前送。') },
      { more: '用後腳蹬地，把髖推過去。想像肚臍是手電筒，先照到目標，胸口的光還照著鏡頭。', refs: ['oyama'], why: w('chain', '投球時，骨盆會比胸口先轉。研究裡 72 位高中投手，有 33 位的骨盆沒有先轉，肩膀受的力比較大。', 'oyama') },
      { more: '心裡數「一」再轉。肚子兩側有被拉開的感覺，就對了。', why: w('stretch', '髖先走、胸口留住，中間的腹部肌肉被拉長，再像橡皮筋一樣把胸口帶過去。') },
      { more: '手是最後一個。順序是：髖、肩、手肘、手。', why: w('game', '慢慢做順了，再一次比一次快一點，最後才拿球、拿拍子。') },
    ],
    mistakes: [['髖和肩一起轉', '請同學從後面輕輕扶住肩膀，先只轉髖，放開才轉胸口。'], ['手先伸出去，身體才轉', '先不要動手：只做髖、肩兩步，做 5 次再加上手。'], ['做太快', '每一步都停一下，心裡數「髖、肩、手」。']],
    refs: ['bullock'],
  },
  twist_hips: {
    steps: [
      { more: '膝蓋微彎，腳掌踩穩。眼睛看前面固定的一點。', why: w('base', '腳站穩了，上下兩段身體才分得開來轉。') },
      { more: '想像肚臍是手電筒，用它去照左邊、照右邊，胸口的光一直朝前。', why: w('stretch', '骨盆和胸口轉到不同方向，中間的腹部肌肉就被拉長，像擰毛巾。') },
      { more: '轉到底停一下，再慢慢回到中間。膝蓋可以跟著轉一點。', why: w('chain', '投球時，骨盆會比胸口先轉。這裡先單獨練骨盆。', 'oyama') },
      { more: '做得到再加快。照著鏡子做，或請同學輕輕扶住你的肩膀。', why: w('game', '先慢，才感覺得到是哪裡在轉。') },
    ],
    mistakes: [['胸口也跟著轉', '背靠近牆站，肩膀輕輕碰牆，只動骨盆。'], ['變成左右扭屁股，沒有轉', '想的是「轉」不是「推」：肚臍朝左前方、朝右前方。'], ['膝蓋打直', '膝蓋微彎，骨盆才轉得動。']],
    refs: ['bullock'],
  },
  twist_shoulders: {
    steps: [
      { more: '膝蓋微彎，腳掌踩穩。眼睛可以跟著胸口轉。', why: w('base', '腳站穩了，上下兩段身體才分得開來轉。') },
      { more: '想像胸口是手電筒，用它去照左邊、照右邊，肚臍的光一直朝前。', why: w('stretch', '胸口和骨盆轉到不同方向，中間的腹部肌肉就被拉長，像擰毛巾。') },
      { more: '轉到底停一下，再慢慢回到中間。', why: w('chain', '投球時，胸口會比骨盆晚一點轉。這裡先單獨練胸口。', 'oyama') },
      { more: '做得到再加快。坐在椅子上做會更容易，因為骨盆被椅子固定住了。', why: w('game', '先慢，才感覺得到是哪裡在轉。') },
    ],
    mistakes: [['骨盆也跟著轉', '先坐在椅子上練，再站起來做。'], ['只有手臂在動', '手貼緊胸口，讓胸口帶著手走。'], ['身體往旁邊倒', '頭頂往上拉，像一根柱子在轉。']],
    refs: ['bullock'],
  },
  vb_approach_front: {
    rightHanded: true,
    steps: [
      { more: '先走一次，記住從哪裡開始、在哪裡起跳。', why: w('game', '起點固定，每次才會剛好跳在一樣的位置。') },
      { more: '節奏是「慢、快、快」：第一步小、找方向，第二步大，最後一步馬上併上。', refs: ['usavSpike'], why: w('momentum', '助跑和跳得多高有關：先有往前的速度，起跳時再轉成往上。', 'fuchs') },
      { more: '腳跟先著地，再滾到前腳掌。左腳踩在右腳前面一點，身體自然側開。', refs: ['volleyCanada'], why: w('momentum', '往前的速度停下來，才變成往上跳。研究裡的大學選手，從踩地到離地只有約 0.4 秒。', 'hsieh') },
      { more: '手臂先往後擺到底，再一起往上甩。膝蓋和髖部跟著快速伸直。', why: w('stretch', '研究裡，擺臂和先蹲再跳各有幫助，兩個一起做跳得最高。', 'hara') },
    ],
    mistakes: [['助跑到一半停下來再跳', '先用走的練節奏，走順了再跑。'], ['只用腳跳，手沒有擺', '原地練：手往後、蹲、手往上、跳。'], ['跳起來一直往前飄', '最後一步踩短、踩快，用腳跟煞住。']],
    refs: ['sarvestan'],
  },
  vb_approach_side: {
    rightHanded: true,
    steps: [
      { more: '先走一次，記住從哪裡開始、在哪裡起跳。', why: w('game', '起點固定，每次才會剛好跳在一樣的位置。') },
      { more: '節奏是「慢、快、快」：第一步小、找方向，後面越來越快。', refs: ['usavSpike'], why: w('momentum', '助跑和跳得多高有關：先有往前的速度，起跳時再轉成往上。', 'fuchs') },
      { more: '第二步跨大的時候，兩隻手臂往後擺到底，身體自然蹲低。', why: w('stretch', '先蹲低、手往後擺，再往上跳，會比直接往上跳得高。', 'hara') },
      { more: '左腳踩在右腳前面一點，側身起跳；手臂往上甩，膝蓋和髖部快速伸直。', refs: ['volleyCanada'], why: w('momentum', '青少年選手的研究裡，成功的扣球，擺臂和膝、髖伸直都比較快。', 'sarvestan') },
    ],
    mistakes: [['最後兩步一樣大', '第二步跨大，最後一步只是把後腳併上來。'], ['助跑到一半停下來再跳', '先用走的練節奏，走順了再跑。'], ['手臂只擺到身體旁邊', '往後擺到手在屁股後面，再往上甩。']],
  },
  vb_serve_over: {
    rightHanded: true,
    steps: [
      { more: '左腳在前，腳尖指向你想發的地方。重心先放在後面的右腳。', refs: ['soVolley'], why: w('chain', '重心先在後腳，擊球時往前移，力量才能從腳傳到手。') },
      { more: '左手到肩膀的高度就放開，球在右肩的前面往上。不用拋高，比你伸手打得到的地方再高一點就好。', refs: ['coachup', 'sportsEdtv', 'gms', 'usavServe'], why: w('game', '發球最常見的問題是球沒拋好。每次拋到同一個地方，才能用一樣的動作打。', 'soVolley') },
      { more: '手肘和耳朵差不多高，手掌在耳朵旁邊張開。球離手之後，左腳往球的方向踏一步。', refs: ['soVolley', 'coachup'], why: w('stretch', '手肘往後拉，胸口和髖部跟著打開，像拉弓一樣，往前揮才有空間加速。', 'fivb2') },
      { more: '重心移到左腳，髖部和肩膀轉向球網，手肘再帶著手掌打在球的正後方，手腕固定。', refs: ['fivb2', 'soVolley'], why: w('radius', '手臂伸直，手離肩膀最遠，揮得最快，打到球的位置也最高。') },
    ],
    mistakes: [['球拋得忽前忽後', '先只練拋球不打，讓它落在左腳前面同一個點。'], ['只用手臂揮，球過不了網', '重心從右腳移到左腳，身體跟著轉過去。'], ['球一直往天上飛', '球拋到頭後面了，拋前面一點再打。']],
  },
  vb_serve_under: {
    rightHanded: true,
    steps: [
      { more: '左腳在前，膝蓋微彎，重心先放在後面的右腳。', why: w('base', '前後站開，重心可以從後面移到前面，還是站得穩。') },
      { more: '左手掌心朝上托著球，輕輕往上拋約 30 公分。剛開始練可以先不拋；比賽時球一定要先離手。', refs: ['soVolley'], why: w('game', '球拋得越低越好控制，才打得到同一個地方。', 'soVolley') },
      { more: '握拳打，打擊的面要硬，手腕不要鬆掉。眼睛看著球。', refs: ['soVolley'], why: w('radius', '手臂打直，手離肩膀最遠；擺得一樣快時，手的速度最快。') },
      { more: '打在球的後下方，手繼續往目標的方向送，重心移到左腳。', refs: ['soVolley'], why: w('momentum', '手穿過球繼續往前，身體的速度才會傳給球；打到就停，球會短掉。', 'soVolley') },
    ],
    mistakes: [['球發不遠', '用整個身體往前送，不是只彎手肘打。'], ['球飛太高又太短', '打得太下面了，往球的後面打一點。'], ['球偏左或偏右', '手臂往目標直直擺，身體不要跟著扭。']],
  },
  vb_set_height: {
    steps: [
      { more: '拇指朝著自己的額頭，手指朝上，兩手之間像捧著一顆球。', refs: ['soVolley'], why: w('game', '手先舉好，球來的時候兩手才能同時碰到球。', 'soVolley') },
      { more: '人先移動到球的下面，再用手指接，不要用掌心拍。', refs: ['soVolley'], why: w('cushion', '手肘和手指彎一下，碰球的時間比較長，球比較不會亂跳。') },
      { more: '膝蓋一伸直，手肘就跟著伸直，最後手指指向球。', refs: ['soVolley'], why: w(null, '研究量過大學選手：傳球時膝蓋和手肘都會伸直。腿也出力，手指就只要控制方向。', 'ridgwayHigh', 'ridgwaySet') },
      { more: '推完手停在上面，看球往上、往下，再移動到球的下面。', why: w('game', '球推得高，自己或隊友才有時間準備下一球。') },
    ],
    mistakes: [['球打到掌心，發出「啪」一聲', '手指張開，只讓手指碰到球。'], ['只用手推，球上不去', '先蹲一點，用腿把球送上去。'], ['球跑到身後', '在額頭的前上方接，不要在頭頂正上方。']],
  },
  vb_spike_jump: {
    rightHanded: true,
    steps: [
      { more: '太早跑，會跑到球的下面，只能停下來等。眼睛先看舉球員的手，再看球往哪裡飛。', refs: ['uvicSpike'], why: w('game', '球出來了，才知道要跑到哪裡、什麼時候跳。') },
      { more: '前面像走路，後面才加速。左腳踩在右腳前面一點，兩腳幾乎同時踩穩，蹲低。', refs: ['usavSpike', 'volleyCanada'], why: w('momentum', '助跑和跳得多高有關：先有往前的速度，起跳時再轉成往上。', 'fuchs') },
      { more: '兩手往後擺到底，再用力往上甩。側身跳起來：左肩在前，左手指向球，右手往後拉開。', refs: ['volleyCanada'], why: w('stretch', '擺臂和先蹲再跳各有幫助，兩個一起做跳得最高。', 'hara') },
      { more: '在空中從側身轉正：肚子出力，髖部先轉、肩膀跟著轉，右手最後揮過去，在右肩前上方打。', refs: ['fivb2', 'volleyCanada'], why: w('chain', '側身起跳才有轉的空間；轉體把腿和腰的力量傳到手，不是只靠手臂。', 'volleyCanada') },
      { more: '兩腳一起落地，前腳掌先碰地，膝蓋和髖部再彎下去。', why: w('cushion', '膝蓋彎下去，停下來的時間變長，著地的力就比較小。', 'onate') },
    ],
    mistakes: [['球還沒舉出來就先跑', '等球離開舉球員的手，再踏第一步。'], ['膝蓋直直落地', '想像落地不要讓別人聽到聲音，輕輕蹲下去。'], ['正面起跳，只有手臂在打', '左腳踩前面一點，側身跳，再用轉身帶動右手。']],
  },
  volleyball_bump: {
    steps: [
      { more: '一隻腳稍微在前面，上身微微往前。先移動到球的下面，再停下來打。', refs: ['soVolley'], why: w('base', '重心低、站穩了再打，手的平台才不會歪。') },
      { more: '兩手疊好，兩根拇指併齊、朝向地板，手肘鎖直。', refs: ['soVolley'], why: w('game', '拇指併齊，兩隻前臂才一樣高，球才不會往旁邊彈。') },
      { more: '用前臂碰球，大約在手腕上面 5–15 公分。膝蓋伸直把球送出去，手臂幾乎不揮。', refs: ['ridgwayPass', 'soVolley'], why: w(null, '研究比較過：技巧好的人手臂擺得比較少，膝蓋伸得比較快。作者也建議初學者多用腿送球。', 'ridgwayPass') },
    ],
    mistakes: [['手臂用力往上揮', '手固定不動，蹲下再站起來，用腿把球送出去。'], ['球打到手腕或拇指', '再靠近球一點，讓球落在手腕上面的前臂。'], ['站在原地伸手去搆球', '腳先移動，讓球落在兩隻手臂中間。']],
  },
  volleyball_set: {
    steps: [
      { more: '拇指朝著自己的額頭，手指朝上。身體朝著要傳的方向，不是朝著球來的方向。', refs: ['soVolley'], why: w('game', '身體先朝向目標，往前推就會往那裡去。', 'soVolley') },
      { more: '人先移動到球的下面，兩手同時碰球，用手指不是掌心。', refs: ['soVolley'], why: w('cushion', '手肘和手指彎一下，碰球的時間比較長，球比較不會亂跳。') },
      { more: '手臂伸到底，最後手指指著飛出去的球。', refs: ['soVolley'], why: w(null, '研究量過大學選手：傳球時膝蓋和手肘都會伸直。腿也出力，手指就只要控制方向。', 'ridgwayHigh', 'ridgwaySet') },
    ],
    mistakes: [['兩手一高一低，球會轉', '碰球前先看兩手的拇指有沒有一樣高。'], ['只用手推，球傳不遠', '先蹲一點，用腿把球送出去。'], ['球落在頭頂或身後', '腳先動，讓球落在額頭的前上方。']],
  },
};

const KIND_ORDER: Record<RefKind, number> = { manual: 0, study: 1, physics: 2, curriculum: 3 };
export const REF_KIND_LABEL: Record<RefKind, string> = { study: '研究', manual: '教材', physics: '力學', curriculum: '課綱' };

/** 這一條「為什麼」的根據：有研究就標研究，其次教材；都沒有就是力學原理；「實際需要」沒有出處時，老實標成一般的教學要點 */
export function whyBasis(why: Why): '研究' | '教材' | '力學原理' | '教學要點' {
  const kinds = (why.refs ?? []).map((r) => REFS[r].kind);
  if (kinds.includes('study')) return '研究';
  if (kinds.includes('manual')) return '教材';
  return why.p && PRINCIPLES[why.p].ref ? '力學原理' : '教學要點';
}

/** 這個動作用到的全部出處：教材、研究、力學課本、課綱，各列一次 */
export function detailRefs(d: HowToDetail): RefId[] {
  const ids = new Set<RefId>();
  for (const s of d.steps) { s.refs?.forEach((r) => ids.add(r)); s.why?.refs?.forEach((r) => ids.add(r)); const p = s.why?.p && PRINCIPLES[s.why.p].ref; if (p) ids.add(p); }
  d.refs?.forEach((r) => ids.add(r)); ids.add('curriculum');
  return [...ids].sort((a, b) => KIND_ORDER[REFS[a].kind] - KIND_ORDER[REFS[b].kind]);
}

/** 這個動作講到的力學名詞（照出現順序，各列一次）；「實際需要」不是力學，不列 */
export function detailPrinciples(d: HowToDetail): PrincipleId[] {
  return [...new Set(d.steps.flatMap((s) => (s.why?.p && PRINCIPLES[s.why.p].ref ? [s.why.p] : [])))];
}
