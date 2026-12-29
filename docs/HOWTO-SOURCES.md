# 「怎麼做」的講解從哪裡來

「怎麼做」的細部講解（`src/ui/howToDetail.ts`）參考了哪些資料、怎麼標根據、哪些讀不到。整理日期：2026-12-23。

**講解是教學用的說明，不是專家認證的標準動作，也沒有給體育老師審過。** 系統的判定（`src/actions/*.json`）完全沒有因為這份講解改變。

## 每一步寫三件事

1. **做什麼**：原本的一句話（粗體）。
2. **再細一點**：手腳放哪裡、順序、力道、一個好想像的比喻。
3. **為什麼**：對應的運動生物力學，並標出根據是哪一種。

28 個動作共 112 步、84 個常犯的錯。112 個「為什麼」的根據：

| 標示 | 幾個 | 意思 |
| --- | --- | --- |
| 研究 | 29 | 有量過人的論文，讀過全文或摘要 |
| 教材 | 26 | 運動協會、學校體育單位給老師或教練的手冊 |
| 力學原理 | 43 | 沒有找到直接研究這一步的資料，用物理課本（或羽球教練手冊的力學章節）裡的原理推論 |
| 教學要點 | 14 | 體育課常見的說法，**沒有特定出處** |

## 沒有讀台灣的體育課本

高中體育課本（各家出版社）有版權，網路上沒有公開的全文，所以沒有參考。能對照的是課綱：高中的學習重點「技能原理」（1d-Ⅴ）要學生分析各項運動的技能原理，這次加的「為什麼」就是朝這個方向寫。**老師手上有課本的話，用詞和重點以課本為準，歡迎告訴我們哪裡不一樣。**

## 用了哪些資料（49 份）

最後一欄是用在幾個動作。內容都用自己的話寫，沒有抄原文；力學課本的授權是 CC BY-NC-SA 4.0，這裡只放連結。

| 種類 | 資料 | 用到哪一點、限制 | 動作數 |
| --- | --- | --- | --- |
| 課綱 | [教育部（2018）十二年國教課綱：健康與體育領域](https://www.naer.edu.tw/upload/1/16/doc/814/%E5%8D%81%E4%BA%8C%E5%B9%B4%E5%9C%8B%E6%B0%91%E5%9F%BA%E6%9C%AC%E6%95%99%E8%82%B2%E8%AA%B2%E7%A8%8B%E7%B6%B1%E8%A6%81%E5%9C%8B%E6%B0%91%E4%B8%AD%E5%B0%8F%E5%AD%B8%E6%9A%A8%E6%99%AE%E9%80%9A%E5%9E%8B%E9%AB%98%E7%B4%9A%E4%B8%AD%E7%AD%89%E5%AD%B8%E6%A0%A1-%E5%81%A5%E5%BA%B7%E8%88%87%E9%AB%94%E8%82%B2%E9%A0%98%E5%9F%9F.pdf) | 高中的學習重點「技能原理」（1d-Ⅴ）：分析各項運動技能原理。 | 全部 |
| 教材 | [世界羽球聯盟（BWF）教練手冊 Level 1，第 2 版](https://badminton.lv/faili/bwf_coach_education_coaches_manual_l1-2nd-edition-midres.pdf) | 擊球的力學原則（第 74 頁）、分腿墊步、高遠球與殺球的分段說明。 | 13 |
| 教材 | [世界羽球聯盟（BWF）Shuttle Time 學校羽球教師手冊](https://badminton.gr/wp-content/uploads/2025/11/Shuttle-Time-Manual.pdf) | 準備姿勢（第 61 頁）、高遠球（第 71 頁）、切球（第 73 頁）。給中小學老師用。 | 3 |
| 教材 | [美國桌球協會 桌球教學手冊](https://archive.teamusa.com/usa-table-tennis/membership/-/media/usatt%20instructors_guide.pdf) | 準備姿勢（第 17 頁）、正手攻球（第 18 頁）。 | 2 |
| 教材 | [國際排球總會（FIVB）教練手冊 Level II](https://www.fivb.com/wp-content/uploads/2024/03/Coaches_Manual_Level_II_EN.pdf) | 扣球、發球、舉球的技術重點（第 36–47 頁）。對象是競技選手。 | 2 |
| 教材 | [加拿大排球協會：扣球基本動作（斜線）](https://volleyball.ca/uploads/Development/Coach/Skills/One_page_desc./DEV/English/Attacking_Basics_-_Basic_Mechanics_cross_court_for_e_module_skill_description.pdf) | 右手扣球：左腳踩在右腳前面，髖部側開、左肩在前起跳；用腹部帶動轉體，落地時肩膀正對球網。沒有寫要轉幾度。 | 3 |
| 教材 | [加拿大維多利亞大學體育師資課程：扣球助跑](https://web.uvic.ca/~thopper/Unitplan452/netwall2000/MikeKirklan/spikeapproach.html) | 舉球員把球舉出去之後，才開始助跑。學生教案，不是正式課本。 | 1 |
| 教材 | [美國排球協會：Karch Kiraly 談攻擊的助跑](https://usavolleyball.org/resource/pro-tips-for-attacking-middle-blockers/) | 助跑由慢到快：前面像走路，後面才爆發、踩穩、起跳。寫給中間攻擊手。 | 3 |
| 教材 | [特殊奧運（Special Olympics）排球教練手冊，2008](https://media.specialolympics.org/soi/files/sports/Volleyball+Coaching+Guide.pdf) | 發球、低手傳球、舉球的教法與常見錯誤（第 45–63 頁）。給初學者用。 | 5 |
| 教材 | [CoachUp：站著發飄浮球](https://www.coachup.com/nation/?p=288) | 拋球手到肩膀的高度就離手；球比頭高大約一顆球；拋球後，擊球手另一邊的腳往前踏。教練寫的文章，不是正式課本。 | 1 |
| 教材 | [SportsEdTV：排球高手飄浮發球](https://sportsedtv.com/blog/volleyball-overhead-floater-serve-power-consistency-accuracy-autonomy) | 拋球的手臂伸直，抬到大約和肩膀一樣高；在頭的前上方打到球。教練寫的文章。 | 1 |
| 教材 | [Gold Medal Squared：怎麼發球](https://goldmedalsquared.com/post/how-to-serve-a-volleyball) | 球放在擊球那一側肩膀的前面，不用拋高；手臂先拉好再拋。教練訓練單位的文章。 | 1 |
| 教材 | [美國排球協會：發球的十個訣竅](https://usavolleyball.org/resource/top-ten-serving-secrets/) | 拋球前，擊球手先拉到頭後面；球「放」上去，拋得很低。 | 1 |
| 教材 | [國際籃球總會（FIBA）WABC 教練手冊](https://assets.fiba.basketball/image/upload/documents-corporate-wabc-coaches-manual-eng.pdf) | 防守站姿、滑步、雙手位置（第 19、26 頁）。 | 1 |
| 教材 | [加拿大維多利亞大學體育師資課程：上籃與運球](https://web.uvic.ca/~thopper/iweb09/SammiDerek/Site/Lay-up_Dirbbling_Videos.html) | 運球用指腹、抬頭、另一手護球；上籃時同一側的膝蓋和手一起抬。學生教案，不是正式課本。 | 2 |
| 教材 | [青少年籃球講義：學上籃（DSYSA）](https://cdn3.sportngin.com/attachments/document/0100/1672/DSYSA_-_Learning_the_Layup.pdf) | 掌心朝上、手臂伸直出手，球從手掌滾到指尖。也寫：力氣還不夠的小小孩先用推的。一頁的球隊講義，不是正式課本。 | 1 |
| 教材 | [蘇格蘭田徑協會 4×100 接力教練講義（2016）](https://www.scottishathletics.org.uk/wp-content/uploads/2014/04/4x100_Handout_16-pdf.pdf) | 起跑標記、不回頭、兩種交棒法的優缺點。講者偏好上挑式。 | 2 |
| 教材 | [特殊奧運（威斯康辛）田徑教練手冊：接力](https://specialolympicswisconsin.org/wp-content/uploads/2024/10/Athletics-Coaching-Relays.pdf) | 每一棒用哪隻手、手掌怎麼放。這份認為下壓式對初學者比較好學。 | 2 |
| 教材 | [Derek Johnson《The Complete Guide to Pitching》節錄（Human Kinetics）](https://us.humankinetics.com/blogs/excerpt/improving-balance-and-momentum-will-help-you-on-the-mound) | 前腳是「抬」起來，不是甩出去；抬腿時腳大多留在膝蓋下面。棒球投手教練寫的書，只讀到網頁上的節錄。 | 1 |
| 教材 | [威爾斯體育局（Sport Wales）學校體育教材：過肩投](https://citbag.sport.wales/en/technical-skill/overarm-throw) | 過肩投的要領，和「看到什麼 → 怎麼改」。給學校老師用。 | 1 |
| 教材 | [FitnessGram 90 度伏地挺身（德州理工大學 K-12）](https://www.depts.ttu.edu/k12/support/fitnessgram/FitnessGramTestsTTUK12.pdf) | 美國學校體適能測驗：手肘彎到 90 度。 | 1 |
| 教材 | [Topend Sports：垂直跳測驗](https://topendsports.com/testing/tests/vertical-jump.htm) | 可以先蹲、可以擺臂；至少跳三次，取最好的一次，每次之間休息約 2 分鐘。那一頁是用滯空時間算高度，和這裡的量法不同。 | 1 |
| 研究 | [Myer 等（2014）深蹲動作的檢查方法，Strength Cond J](https://pmc.ncbi.nlm.nih.gov/articles/PMC4262933) | 整理文獻提出的深蹲檢查法：腳跟與肩同寬、腳尖外開不超過約 10 度、從髖部往後開始蹲、腳跟踩穩。 | 1 |
| 研究 | [Farrokhi 等（2008）弓箭步的上身位置，JOSPT 38(7)](https://pubmed.ncbi.nlm.nih.gov/18591759/) | 10 位成人。上身前傾時，臀部和大腿後側出力增加。只讀到摘要。 | 1 |
| 研究 | [Song 等（2023）分腿蹲的步伐長度，Front Bioeng Biotechnol](https://www.frontiersin.org/journals/bioengineering-and-biotechnology/articles/10.3389/fbioe.2023.1277493/full) | 20 位體育系男大學生，有負重。量的是前後腳固定的分腿蹲，不是跨出去的弓箭步。 | 1 |
| 研究 | [Cortell-Tormo 等（2017）棒式的肩胛骨與骨盆位置，J Strength Cond Res](https://pubmed.ncbi.nlm.nih.gov/27787465/) | 15 位受試者，量肌電。只讀到摘要。 | 1 |
| 研究 | [Schoenfeld 等（2014）手肘往前的棒式與一般棒式，Sports Biomech](https://pubmed.ncbi.nlm.nih.gov/25325773/) | 19 位受試者，量肌電。只讀到摘要。 | 1 |
| 研究 | [Cabarkapa 等（2021）投籃命中率高低的動作差異，Sports](https://pmc.ncbi.nlm.nih.gov/articles/PMC8822900) | 29 位大學年齡的男性。三分球命中率高的人，準備時手肘比較彎、球舉得比較高。 | 1 |
| 研究 | [高山等（2015）籃球防守站姿與反應時間，宮崎大學紀要](https://miyazaki-u.repo.nii.ac.jp/records/4530) | 19 位有打球經驗的女大學生。反應時間差不多，站得比較高（髖、膝各彎 30 度）時起步的速度反而快，所以不是越低越好。只讀到摘要。 | 1 |
| 研究 | [Thompson 等（2018）青少年投手動作的系統性回顧，Sports Health](https://pubmed.ncbi.nlm.nih.gov/29090988/) | 10 篇研究。跨步長度是身高的 66–85%。只讀到摘要；對象是棒球投手。 | 1 |
| 研究 | [Oyama 等（2014）高中投手的軀幹轉動順序，Am J Sports Med](https://pubmed.ncbi.nlm.nih.gov/24944296/) | 72 位高中投手，33 位的骨盆沒有先轉；他們肩膀受的力比較大，球速沒有明顯差別。只讀到摘要。 | 3 |
| 研究 | [Bullock 等（2020）肩髖分離與投球，Int J Sports Phys Ther](https://pmc.ncbi.nlm.nih.gov/articles/PMC7727427/) | 32 位 14–19 歲投手，前腳著地時肩髖約差 48 度。站著轉體的練習沒有找到研究。 | 2 |
| 研究 | [King 等（2020）羽球跳殺的動作，Appl Sci](https://mdpi.com/2076-3417/10/4/1248) | 18 位男選手，平均 24 歲。引拍到底時肩膀比骨盆多轉開約 33 度，擊球時反過來超前約 8 度。度數來自網頁摘要，沒有逐字核對原表。動畫照這個畫，高遠球也用同一組（那篇只量跳殺）。 | 2 |
| 研究 | [Coleman：排球跳發的上肢和軀幹，ISBS](https://ojs.ub.uni-konstanz.de/cpa/article/view/3718/3450) | 11 位國際選手。肩髖最多約差 34 度，擊球時平均差不到 2 度。量的是跳躍發球；扣球沒有查到度數，動畫借用這一組。 | 1 |
| 研究 | [跳躍飄浮發球和扣球的軀幹轉動，體育學研究（J-STAGE）](https://www.jstage.jst.go.jp/article/jjpehss/64/2/64_19008/_article/-char/en) | 飄浮發球的軀幹轉得比扣球少，沒有寫幾度。站著發球畫的約 27 度是配合這一點定的，不是量到的。 | 1 |
| 研究 | [Bezodis 等（2019）短跑起跑的生物力學回顧，Sports Med](https://pmc.ncbi.nlm.nih.gov/articles/PMC6684547) | 文獻回顧，對象多是選手。也說沒有一種預備姿勢對所有人都最好。 | 1 |
| 研究 | [Iino & Kojima（2009）桌球正手拉球的動作，J Sports Sci](https://pubmed.ncbi.nlm.nih.gov/19746298/) | 9 位進階、8 位中階男選手；量的是拉下旋球，不是一般攻球。只讀到摘要。 | 1 |
| 研究 | [Hsieh 等：扣球助跑起跳的地面反作用力，ISBS](https://ojs.ub.uni-konstanz.de/cpa/article/view/4581/4268) | 5 位大學女選手。從倒數第二步踩地到離地，平均 0.38 秒（標準差 0.05）。 | 1 |
| 研究 | [Fuchs 等（2019）女子排球扣球起跳的動作，J Sci Med Sport](https://pubmed.ncbi.nlm.nih.gov/30630741/) | 15 位菁英女選手。助跑的步伐和膝蓋伸直的速度，和跳得多高有關。只讀到摘要。 | 3 |
| 研究 | [Sarvestan 等（2020）青少年選手成功與失誤的扣球，J Sports Sci](https://pubmed.ncbi.nlm.nih.gov/32965184/) | 13 位青少年菁英選手。成功的扣球，起跳前擺臂和膝、髖伸直都比較快。只讀到摘要。 | 2 |
| 研究 | [Hara 等（2008）擺臂和下蹲對跳躍的作用，Hum Mov Sci](https://pubmed.ncbi.nlm.nih.gov/18674837/) | 只有 5 位受試者。擺臂和先蹲再跳各有幫助，兩個一起做跳得最高。只讀到摘要。 | 4 |
| 研究 | [Oñate 等（2005）看影片學落地，Am J Sports Med](https://pubmed.ncbi.nlm.nih.gov/15827359/) | 有運動習慣的大學生，摘要沒有寫幾位。看自己的影片學落地，膝蓋彎得比較多，著地的力也比較小。 | 2 |
| 研究 | [Aderinola 等（2023）用一支手機量跳躍高度，IEEE OJEMB](https://pmc.ncbi.nlm.nih.gov/articles/PMC10249733/) | 16 位成人。單支手機、每秒 30 張，和測力板比平均少約 2 公分，單次可能差到 7 公分。用的模型和這裡不同。 | 1 |
| 研究 | [Aleksic 等（2024）手機骨架和測力板量跳躍，Life](https://pmc.ncbi.nlm.nih.gov/articles/PMC11677309/) | 12 位成人。從站直開始量，會包含踮腳的高度，和從離地開始量的數字不一樣。用的模型和這裡不同。 | 1 |
| 研究 | [Ridgway & Hamilton：高、低技巧球員的低手傳球，ISBS](https://ojs.ub.uni-konstanz.de/cpa/article/view/2336) | 7 位國高中女生、7 位大學女生。技巧好的人手臂少擺約 10 度。作者說選手的做法不一定適合初學者。 | 1 |
| 研究 | [Ridgway、Hay & Gench（1985）高舉與快舉的動作分析，ISBS](https://ojs.ub.uni-konstanz.de/cpa/article/view/1463/1335) | 10 位大學女選手。膝蓋和手肘都會伸直，膝蓋先開始。 | 2 |
| 研究 | [Ridgway & Wilkerson（1986）前舉與背舉的動作分析，ISBS](https://ojs.ub.uni-konstanz.de/cpa/article/view/1517/1422) | 7 位大學女選手、14 次舉球：8 次手肘先伸直，6 次和膝蓋差不多同時。和上一份不同，先後沒有定論。 | 2 |
| 力學 | [大學物理開放課本（OpenStax）9.3 穩定](https://openstax.org/books/college-physics-2e/pages/9-3-stability) | 重心越低、支撐的範圍越大，越不容易倒。 | 16 |
| 力學 | [大學物理開放課本（OpenStax）4.4 牛頓第三運動定律](https://openstax.org/books/college-physics-2e/pages/4-4-newtons-third-law-of-motion-symmetry-in-forces) | 往後推地面，地面就把人往前推。 | 7 |
| 力學 | [大學物理開放課本（OpenStax）8.2 衝量](https://openstax.org/books/college-physics-2e/pages/8-2-impulse) | 同樣要停下來，時間拉長，力就變小。 | 14 |
| 力學 | [大學物理開放課本（OpenStax）9.6 肌肉和關節的力與力矩](https://openstax.org/books/college-physics-2e/pages/9-6-forces-and-torques-in-muscles-and-joints) | 重量離關節越遠，肌肉要出的力越大；上身前傾時背部要出力撐住。 | 4 |
| 力學 | [大學物理開放課本（OpenStax）6.1 轉動角度與角速度](https://openstax.org/books/college-physics-2e/pages/6-1-rotation-angle-and-angular-velocity) | 轉得一樣快時，離轉動中心越遠的點動得越快。 | 3 |

## 限制

- **研究對象大多不是高中生**：多是成人或選手，人數 5 到 72 人。只有投手的三份、低手傳球的一部分、一份扣球研究找的是青少年。
- **11 份研究只讀到摘要**，在上表的說明裡都有寫。
- **資料彼此不一致的地方，照實寫**：
  - 接力兩種交棒法：蘇格蘭的講義偏好上挑式，特殊奧運的手冊認為下壓式對初學者好學。兩邊的理由分別寫在各自的動作裡，不說哪一種比較好。
  - 上手傳球時膝蓋和手肘誰先伸直：1985 年的研究是膝蓋先，1986 年的研究是 14 次裡 8 次手肘先、6 次差不多同時。所以只寫「兩個都會伸直」。
  - 籃球防守不是蹲越低越好：站得比較高時，起步速度反而比較快（19 位女大學生）。
- **扣球側身起跳要轉幾度：找不到數字**（2026-12-23 查了兩次）。教材只說髖部側開、左肩在前。火柴人畫約 45 度，是為了看得清楚，不是量到的標準；系統也不判這一項。
- **扣球助跑每一步幾秒：只有最後一段有數字**。倒數第二步踩地到離地 0.38 秒是研究的平均；最後兩腳差約 0.1 秒，是同一篇一位選手一次的圖。前面兩步找不到研究，示範照教材的「慢 → 快」畫（0.52 秒、0.34 秒），不是標準。
- **扣球示範的場景是畫的**：右手扣球手從左邊上，舉球員在他的右手邊、同一側的球網前。舉球高度、站多遠是配合畫面定的。網畫 2.05 公尺，比正式比賽低，因為火柴人約 166 公分、跳 36 公分。
- **高手發球的拋球**（2026-12-23 重查）：以前畫成左手舉到頭頂才離手，球幾乎在頭的正上方，沒有出處。改成手到肩膀的高度離手（CoachUp、SportsEdTV）、球在擊球那一側肩膀的前面（Gold Medal Squared）、擊球手先拉好（美國排協）、拋球後踏一步（CoachUp）。
  - **要拋多高，資料不一致**：特殊奧運的手冊寫離手大約 1 公尺，美國排協和 Gold Medal Squared 寫低一點就好。示範畫的是低的：離手後再上升約 60 公分，最高點比打到球的位置高 20 公分（從動畫算的，不是量真人）。
  - 沒有一份寫「球要在肩膀前面幾公分」。示範裡打到球時，球在頭的前面約 26 公分，是配合手臂伸直的角度畫的。
- **上籃的手掌朝哪邊**：擁有者指定掌心朝上，青少年籃球講義也這樣寫。同一份講義說力氣還不夠的小小孩可以先用推的（掌心朝前）；高中生的圖和示範只畫掌心朝上。系統看不出手掌朝哪邊，不判這一項。
- **深蹲的示範人物**（2026-12-27 重畫）：最低點的姿勢照真人量的。動作捕捉資料 [REHAB24-6](https://zenodo.org/records/13305826) 裡，8 位成人、膝角 80–105 度的 54 下，中位數是小腿往前傾 33 度、大腿離垂直 57 度、上半身前傾 31 度。以前畫 20、70、40 度，臀部坐得太後面，沒有出處。這是「一般人怎麼蹲」，不是標準。
- **接力示範的跑步**（2026-12-28 重畫）：順序照一般跑步的樣子畫（著地、踩過身體下面、蹬出去、收小腿、抬膝、往前伸，兩步之間兩腳都離地）。每步 0.3 秒、每秒 4.4 公尺、踩著佔 31%、髖部上下約 5 公分，是配合兩個人同步交棒定的，沒有查到對應的研究，也不是量哪一個人；系統不判跑步的姿勢。
- **火柴人的呼吸、手臂晚一點到、頭髮和衣服飄動**（2026-12-28）：只是讓動畫看起來自然，不是動作要領。
- **找不到直接研究的**：上籃的腳步、運球、低手發球、接力時手要多高。這些標的是教材、力學原理或教學要點。

## 順便更正的錯誤

`volleyball_set.json` 和 `docs/RULES.md` 以前把兩篇上手傳球論文的**連結放反**，結論也寫錯（寫成「多數人膝、肘幾乎同時開始伸展」）。這次讀了兩篇全文之後改正。門檻和判定沒有變，也不影響和以前的紀錄比較。

2026-12-22 又核對了 `docs/RULES.md` 其他的出處，改正三個：深蹲的 Straub & Powers（2022）連結指到別篇、籃球投籃引用了結論相反的論文、排球助跑的廣島大學連結失效。細節在 AUDIT.md 第 28 節。

## 想讀但讀不到的

網站拒絕自動讀取、檔案太大或打不開，**所以沒有引用**：UGA 開放排球課本、OpenPhysEd、澳洲新南威爾斯州與西澳的教材、Human Kinetics 接力章節、國際排總 Level I 手冊、世界田徑 Run! Jump! Throw!。
