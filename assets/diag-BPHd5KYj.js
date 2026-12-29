import{Dt as e,T as t,Tt as n,Z as r,at as i,ct as a,et as o,g as s,h as c,ot as l,r as u,rt as d,tt as f,w as p,x as m}from"./settings-B9CBiOeS.js";var h={name:`pe-motion`,private:!0,version:`0.18.0`,engines:{node:`>=22.12`},type:`module`,scripts:{dev:`vite`,typecheck:`tsc --noEmit`,build:`tsc --noEmit && vite build`,"build:cloudflare":`npm run build && node scripts/cloudflare.mjs`,preview:`vite preview`,test:`vitest run`,"test:e2e":`playwright test`,"setup:models":`node scripts/setup-models.mjs`,"setup:videos":`node scripts/setup-videos.mjs`,security:`node scripts/scan-secrets.mjs && npm audit --audit-level=low`,sbom:`node scripts/sbom.mjs`,"docs:rules":`node scripts/rules-doc.mjs`,validate:`VALIDATE_WRITE=1 vitest run src/validation/report.test.ts`},dependencies:{"@mediapipe/tasks-vision":`1.2.3`},devDependencies:{"@axe-core/playwright":`4.14.1`,"@playwright/test":`1.65.2`,"@types/node":`26.6.11`,typescript:`7.0.2`,vite:`8.4.1`,vitest:`5.1.2`}},g=e=>document.getElementById(e),_=10,v=e=>e?new Date(e).toLocaleString(`zh-TW`,{hour12:!1}):`—`,y=!1,b=null;function x(){let n=f();i();let r=a.files.find(e=>e.path.endsWith(`pose_landmarker_lite.task`)),o=`serviceWorker`in navigator?navigator.serviceWorker.controller?`有（離線快取接手中）`:`有，但這一頁還沒由它接手`:`沒有`;return m`
  <header class="row"><h1>裝置診斷</h1><a class="btn ghost" href="./">回到上課畫面</a></header>
  <p class="note">這一頁的檢查都在這台裝置上做，不上傳、不存影像。顯示卡名稱只顯示在這裡，不會存下來。短測試要用到相機時，請先關掉上課畫面的相機。</p>
  <section aria-labelledby="h-warn"><h2 id="h-warn">相容性提醒</h2>
    ${n.warnings.length?n.warnings.map(e=>m`<p class="warn-box">⚠ ${e}</p>`):m`<p class="ok">沒有發現已知的問題。</p><p class="note">這只代表沒有符合已知問題的條件，不代表這台裝置一定順。請按下面的「開始測試」實際量一次。</p>`}
  </section>
  <section aria-labelledby="h-dev"><h2 id="h-dev">這台裝置</h2><table><tbody>
    <tr><th>WebGL2</th><td>${n.webgl2?`有`:`沒有（無法分析）`}</td></tr>
    <tr><th>顯示卡</th><td>${n.renderer??`瀏覽器沒有提供`}${n.software?`（軟體模擬）`:``}</td></tr>
    <tr><th>WebAssembly SIMD</th><td>${n.wasmSimd?`有`:`沒有`}</td></tr>
    <tr><th>處理器核心</th><td>${n.cores??`瀏覽器沒有提供`}</td></tr>
    <tr><th>記憶體（概略）</th><td>${n.memoryGb?`約 ${n.memoryGb} GB`:`瀏覽器沒有提供`}</td></tr>
    <tr><th>OffscreenCanvas</th><td>${n.offscreen?`有`:`沒有`}</td></tr>
    <tr><th>Service Worker</th><td>${o}</td></tr>
  </tbody></table></section>
  <section aria-labelledby="h-ver"><h2 id="h-ver">版本</h2><table><tbody>
    <tr><th>PE MOTION</th><td>${e.text}</td></tr>
    <tr><th>姿態模型</th><td>MediaPipe Pose Landmarker lite（float16，第 ${r?.version??`?`} 版），SHA-256 ${r?.sha256.slice(0,12)??`?`}…，${r?(r.bytes/1048576).toFixed(1):`?`} MB</td></tr>
    <tr><th>推論程式</th><td>@mediapipe/tasks-vision ${h.dependencies[`@mediapipe/tasks-vision`]}</td></tr>
    <tr><th>動作規則</th><td>${[...t().values()].length} 個內建動作</td></tr>
  </tbody></table></section>
  <section aria-labelledby="h-test"><h2 id="h-test">短測試（${_} 秒）</h2>
    <p class="note">分段量：下載並核對檔案 → 準備推論引擎 → 第一次分析畫面 → 之後每秒分析幾張。開發用的 Intel Mac 上，顯示卡出問題都卡在「第一次分析畫面」。出錯就停下來，不會自動重試。</p>
    <div class="row">
      <label>分析方式 <select id="d-delegate"><option value="GPU">顯示卡</option><option value="CPU">輕量（CPU，每秒最多 ${15} 張）</option></select></label>
      <button class="btn primary" id="d-camera">用相機測</button>
      <button class="btn" id="d-file">選一支影片測</button>
      <input id="d-file-input" type="file" accept="video/*" class="hidden" aria-label="選一支影片" tabindex="-1" />
    </div>
    <video id="d-video" muted playsinline class="hidden" aria-label="測試畫面（只在這台裝置）"></video>
    <div id="d-result"></div>
  </section>
  <section aria-labelledby="h-rec"><h2 id="h-rec">這台裝置的紀錄</h2><div id="d-record"></div></section>`}function S(){let e=i();p(g(`d-record`),m`<table><tbody>
    <tr><th>顯示卡出問題的次數</th><td>${e.gpuFailures}${e.gpuFailures?`（最近一次 ${v(e.lastFailureAt)}）`:``}</td></tr>
    <tr><th>上一次第一次分析</th><td>${e.lastFirst?`${e.lastFirst.ms} 毫秒（${e.lastFirst.delegate===`GPU`?`顯示卡`:`輕量`}，${v(e.lastFirst.at)}）`:`—`}</td></tr>
    <tr><th>「自動」會用</th><td>${l(e)?`輕量模式（最近顯示卡出過問題）`:`顯示卡`}</td></tr>
  </tbody></table>
  <p class="note">只記次數和時間，沒有任何學生資料。顯示卡或瀏覽器更新後，可以清除紀錄讓「自動」重新用顯示卡。</p>
  <button class="btn ghost" id="d-forget">清除這台裝置的紀錄</button>`),g(`d-forget`).addEventListener(`click`,()=>{d(),S()})}function C(){let e=b;if(!e){p(g(`d-result`),m``);return}let r=(e,t=` 毫秒`)=>e==null?`—`:`${e}${t}`,i=[`model`,`init`,`first`,`ready`],a=i.indexOf(e.stage),s=[...t().values()].map(e=>({name:e.name,fps:e.needs?.minFps??n.perf.minFps})).filter(t=>e.fps!==null&&e.done&&e.fps<t.fps);p(g(`d-result`),m`
    <div class="stages">
      ${i.map((t,n)=>m`<div class="stage ${n===a?`on`:``}"><span>${o[t]}</span><b>${t===`model`?r(e.timings.model):t===`init`?r(e.timings.init):t===`first`?r(e.timings.first):e.fps===null?`—`:`${e.fps} 張／秒`}</b></div>`)}
    </div>
    <table><tbody>
      <tr><th>方式／來源</th><td>${e.delegate===`GPU`?`顯示卡`:`輕量（CPU，每秒最多 15 張）`}／${e.source}</td></tr>
      <tr><th>每張分析時間</th><td>中位數 ${r(e.p50)}，95 百分位 ${r(e.p95)}</td></tr>
      <tr><th>畫面裡有找到人</th><td>${e.detectRate===null?`—`:`${Math.round(e.detectRate*100)}% 的分析`}</td></tr>
      <tr><th>狀態</th><td>${e.error?m`<b>停止：</b>${e.error}`:e.lost?`顯示卡被收走，測試已停止（不自動重試）`:e.done?`完成`:`${o[e.stage]}…`}</td></tr>
    </tbody></table>
    ${e.timings.first!==void 0&&e.timings.first>4e3?m`<p class="warn-box">⚠ 第一次分析花了 ${(e.timings.first/1e3).toFixed(1)} 秒，顯示卡可能不穩。上課建議改用輕量模式。</p>`:``}
    ${s.length?m`<p class="warn-box">⚠ 用這種方式每秒只能分析約 ${e.fps} 張，下面這些動作建議至少 ${Math.min(...s.map(e=>e.fps))}–${Math.max(...s.map(e=>e.fps))} 張，可能漏掉動作：${s.map(e=>e.name).join(`、`)}</p>`:``}
    <p class="note">這是這台裝置、這個瀏覽器、現在這個時候的一次量測；開著其他程式、電源模式不同時數字會變。</p>`)}async function w(e){if(y)return;y=!0;let t=g(`d-delegate`).value===`CPU`?`CPU`:`GPU`,i=g(`d-video`),a=null,o=``,s=new r(n.smoothing);s.maxFps=t===`CPU`?15:0,b={delegate:t,source:e===`camera`?`相機`:`影片`,stage:`idle`,timings:{},fps:null,p50:null,p95:null,detectRate:null,lost:!1,error:null,done:!1},s.onStage=e=>{b.stage=e,b.timings={...s.timings},C()};for(let e of[`d-camera`,`d-file`])g(e).disabled=!0;try{e===`camera`?(a=await navigator.mediaDevices.getUserMedia({video:{width:640,height:480},audio:!1}),i.srcObject=a):(o=URL.createObjectURL(e),i.src=o,i.loop=!0),i.classList.remove(`hidden`),await i.play(),await s.load(`lite`,1,t);let n=[],r=0,c=0,l=performance.now();await new Promise(e=>{let t=a=>{if(s.contextLost||a-l>_*1e3){e();return}let o=performance.now(),u=s.detect(i,a),d=performance.now()-o;u!==`same`&&(c++,u&&r++,s.stage===`ready`&&c>1&&n.push(d)),requestAnimationFrame(t)};requestAnimationFrame(t)});let u=(performance.now()-l)/1e3;n.sort((e,t)=>e-t),Object.assign(b,{timings:{...s.timings},lost:s.contextLost,done:!s.contextLost,fps:c>1?Math.round((c-1)/u*10)/10:null,p50:n.length?Math.round(n[n.length>>1]):null,p95:n.length?Math.round(n[Math.floor(n.length*.95)]):null,detectRate:c?r/c:null})}catch(e){b.error=e instanceof Error?`${e.name}：${e.message.slice(0,160)}`:`未知的錯誤`}finally{s.close(),a?.getTracks().forEach(e=>e.stop()),i.pause(),i.removeAttribute(`src`),i.srcObject=null,i.load(),i.classList.add(`hidden`),o&&URL.revokeObjectURL(o),y=!1;for(let e of[`d-camera`,`d-file`])g(e).disabled=!1;C(),S()}}s(u().theme),c(),p(g(`diag`),x()),S(),g(`d-camera`).addEventListener(`click`,()=>void w(`camera`)),g(`d-file`).addEventListener(`click`,()=>g(`d-file-input`).click()),g(`d-file-input`).addEventListener(`change`,e=>{let t=e.target.files?.[0];t&&w(t)}),window.addEventListener(`pagehide`,()=>{g(`d-video`).srcObject?.getTracks().forEach(e=>e.stop())});