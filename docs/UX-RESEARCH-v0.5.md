# v0.5.0 介面改版：競品與設計規範研究

2026-12-13。給 v0.5.0「Mobile First 全面介面重構」用的參考。改了什麼、為什麼這樣改，在 [UI-v0.5.md](UI-v0.5.md)。

## 怎麼研究的、限制

- **只讀官方說明、操作手冊與設計規範，沒有實際操作這些 App。** 這台電腦是 Mac，沒有 iPhone、Android 手機或 Windows：Apple 相機、Onform、Nike Training Club 都是手機 App，Kinovea 只有 Windows 版。所以下面寫的是「官方文件怎麼描述介面」，不是我親手用過的感受。
- Apple 人機介面指南（HIG）的網頁要跑程式才顯示內容，改讀它的 JSON 版（內容相同）。Material Design 3 的網站（m3.material.io）讀不到內容（同樣要跑程式），改讀 Android 官方開發文件裡對應的頁面。
- Apple「相機基本操作」那一頁前面大部分是網站選單，相機的部分是讀取工具摘要出來的，不是逐字讀到的，可信度低一點。
- Nike Training Club 的官方說明**沒有寫手機上運動中的按鈕怎麼排**，只寫了 Apple Watch 上可以暫停、跳過、下一個動作。這一項沒有查證到。
- Onform 有一部分說明放在 GitHub（比較、繪圖工具的詳細步驟），沒有讀到；只讀到說明中心首頁與「分析工具」一頁。

## 來源

| 產品／規範 | 實際讀的頁面 |
| --- | --- |
| Apple HIG | 標籤列 tab-bars、按鈕 buttons、表單 sheets、版面 layout、無障礙 accessibility、播放影片 playing-video（developer.apple.com 的 JSON 版） |
| Apple 相機 | [iPhone 使用手冊：相機基本操作](https://support.apple.com/guide/iphone/camera-basics-iph263472f78/ios) |
| Material 3／Android | [版面與導覽模式](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns)、[導覽列](https://developer.android.com/develop/ui/compose/components/navigation-bar)、[底部面板](https://developer.android.com/develop/ui/compose/components/bottom-sheets)、[主要動作按鈕 FAB](https://developer.android.com/develop/ui/compose/components/fab)、[視窗大小類別](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes)、[無障礙：觸控區域](https://developer.android.com/guide/topics/ui/accessibility/apps) |
| Kinovea | [官方手冊首頁](https://kinovea.readthedocs.io/en/stable/)、[比較與同步](https://kinovea.readthedocs.io/en/stable/observation/comparison.html)、[同步](https://kinovea.readthedocs.io/en/latest/comparison/synchronization.html)、介面目錄 |
| Onform | [首頁](https://onform.com/)、[說明中心](https://help.onform.com/)、[分析工具](https://help.onform.com/how-onform-works/analysis-tools.md) |
| Nike Training Club | [Nike 說明：NTC App](https://www.nike.com/help/a/ntc-info/app)、[NTC 介紹頁](https://www.nike.com/ntc-app)、[App Store 頁面](https://apps.apple.com/us/app/-/id301521403) |

## 重點分析

### 1. 首次使用流程

- **Onform**：先選身分（教練、學校教練、自己練的運動員、家長…），每種身分有自己的「第一週快速上手」幾個步驟。學生用老師給的邀請碼加入。
- **NTC**：官方文件沒有寫首次使用流程（沒查證到）。
- **Apple 相機**：打開就是「拍照」模式，不用設定就能按快門。
- **對 PE MOTION 的意思**：老師第一次打開，不需要先讀說明。首頁直接給三個入口（即時分析、影片分析、動作比較）；預設值（深蹲、匿名、1 組 10 下）可以直接開始。隱私說明放在開相機前那一頁，一句話講完，不擋操作。

### 2. 手機相機介面

- **Apple 相機**：主要按鈕（快門）大、放在下方正中間；換鏡頭在右下；看剛拍的在左下；模式用左右滑切換（不是標籤列）；相機使用中右上角有隱私指示。
- **HIG 表單**：相機畫面、多步驟編輯這類長時間的工作，用**全螢幕**而不是半高的表單。
- **HIG 播放影片**：照原始比例顯示；資訊只在有用時才出現，而且不要擋住畫面。
- **對 PE MOTION 的意思**：即時分析做成全螢幕、隱藏一般導覽；主要按鈕（開始／暫停／繼續）在下方正中間；「停止相機」固定在主要按鈕旁邊，不收進選單；影像用 contain 保持原始比例（骨架才對得上）。

### 3. 單手操作與拇指可及範圍

- **HIG 按鈕**：觸控區域至少 44×44 pt；按鈕之間留約 12 pt（有外框）到 24 pt（沒外框）。
- **Android**：觸控區域至少 48×48 dp，「越大越好」。
- **Android 導覽**：抽屜式選單比底部導覽差，因為小螢幕上要伸手到最上面。
- **對 PE MOTION 的意思**：常用操作都放下半部；主要按鈕 ≥ 56 px 高、次要按鈕 ≥ 48 px；頂部只放不常按的（返回、相機翻轉、只看骨架）。

### 4. 主要與次要操作

- **HIG 按鈕**：一個畫面裡醒目樣式的按鈕最多一到兩個；用樣式（不是大小）區分主要與次要；破壞性的動作不能當主要按鈕。
- **Android FAB**：一個畫面只放一個最主要的動作；次要的放頂部列、相關內容旁邊或更多選單。
- **HIG 標籤列**：標籤列是換區域用的，不是放操作用的。
- **對 PE MOTION 的意思**：即時分析的底部只留「次數與組數」「一個主要按鈕」「停止相機」「依狀態出現的下一組／下一位」；重設、結束這組、延遲重播等依狀態出現，不一直佔位置。底部導覽（首頁、課堂紀錄、設定）只放區域，不放操作。

### 5. 運動項目選擇

- **NTC**：依類型分（重量、體能、核心、伸展…）；每個訓練清楚寫目的、組數與次數。
- **HIG 表單**：選東西可以用半高表單（medium detent）先給短清單，需要時拉到全高。
- **對 PE MOTION 的意思**：運動選擇依運動分類、可搜尋、有最近使用和收藏；每個動作寫名稱、圖示、拍攝方向、驗證程度（比對過／少數影片看過／實驗中）。手機上做成獨立一頁（清單長，半高表單放不下分類加搜尋）。

### 6. 即時回饋與計次

- **NTC**：手錶上可以暫停、跳過、下一個動作（手機上的排法官方沒寫）。
- **HIG 無障礙**：不要只用顏色表達；提示最好等使用者自己關掉，不要自己消失；要能放大到 200%。
- **對 PE MOTION 的意思**：一次只講一句技術回饋、字放大；結果「已達成／待改善／無法判定」一律文字＋圖示＋顏色三者並用。

### 7. 影片時間軸與比較

- **Kinovea**：兩個播放畫面各自有時間軸；用「時間原點」（兩支影片各標一個共同事件）同步，之後一起播、一起逐格；速度預設連動、可以分開；可以疊在一起（各 50% 透明）；可以交換左右。
- **Onform**：比較可以左右並排或上下排；可以「連動」（一起播、一起逐格）或「解除連動」（各自對齊）；疊合有透明度滑桿；速度是固定幾檔（2× 到 1/8×）；逐格有前後按鈕，也可以在畫面上拖；畫線、量角是按鉛筆才出現的工具列，不是一直擺著。
- **Android 視窗大小**：橫放的手機高度是「小」，兩欄排版不實際。
- **對 PE MOTION 的意思**：手機直放的比較用「上下兩個畫面」或「切換參考／學生」，加上「疊骨架」；「一起播／只動一邊」用明確的切換；時間軸與播放鍵最優先；量線、量角、曲線收在「工具」裡按了才出現；一直標示目前操作的是哪一段。手機橫放才左右並排，而且不放固定側欄。

### 8. 平板與電腦

- **Android**：導覽列給小螢幕；大螢幕用側邊導覽（navigation rail），不要把底部導覽搬上去。寬度先決定，高度也要看（手機橫放 = 高度小）。依視窗大小判斷，不依裝置類型（分割畫面、旋轉會改變）。
- **HIG 版面**：依大小類別排版，不依裝置或方向；要考慮安全區（瀏海、動態島）。
- **對 PE MOTION 的意思**：寬度 ≥ 840 px 時，一般頁面的導覽放左側；即時分析時教師數據可以放右側欄（大螢幕夠寬）；手機與矮的橫放畫面不放側欄。斷點同時看寬度和高度（矮的橫放手機另外處理）。

## 可以借鏡、但這一輪不做的

- Onform 的旁白錄影、雲端分享：會把影像存下來或送出裝置，違反「影像不離開裝置、不存影片」，不做。
- Onform 的「差異」比較模式（只顯示兩支影片不同的地方）：需要逐畫素處理，這一輪只做介面，不新增分析功能。
- Kinovea 的距離校正、時間計時器：新功能，不在這一輪範圍。
