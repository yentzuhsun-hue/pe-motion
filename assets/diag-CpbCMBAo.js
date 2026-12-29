import{$ as e,C as t,Et as n,X as r,at as i,b as a,et as o,h as s,it as c,m as l,nt as u,r as d,st as f,w as p,wt as m}from"./settings-Bk8fLA0M.js";var h={name:`pe-motion`,private:!0,version:`0.17.0`,engines:{node:`>=22.12`},type:`module`,scripts:{dev:`vite`,typecheck:`tsc --noEmit`,build:`tsc --noEmit && vite build`,"build:cloudflare":`npm run build && node scripts/cloudflare.mjs`,preview:`vite preview`,test:`vitest run`,"test:e2e":`playwright test`,"setup:models":`node scripts/setup-models.mjs`,"setup:videos":`node scripts/setup-videos.mjs`,security:`node scripts/scan-secrets.mjs && npm audit --audit-level=low`,sbom:`node scripts/sbom.mjs`,"docs:rules":`node scripts/rules-doc.mjs`,validate:`VALIDATE_WRITE=1 vitest run src/validation/report.test.ts`},dependencies:{"@mediapipe/tasks-vision":`1.2.3`},devDependencies:{"@axe-core/playwright":`4.14.1`,"@playwright/test":`1.65.2`,"@types/node":`26.6.11`,typescript:`7.0.2`,vite:`8.4.1`,vitest:`5.1.2`}},g=e=>document.getElementById(e),_=10,v=e=>e?new Date(e).toLocaleString(`zh-TW`,{hour12:!1}):`—`,y=!1,b=null;function x(){let e=o();c();let t=f.files.find(e=>e.path.endsWith(`pose_landmarker_lite.task`)),r=`serviceWorker`in navigator?navigator.serviceWorker.controller?`有（離線快取接手中）`:`有，但這一頁還沒由它接手`:`沒有`;return a`
  <header class="row"><h1>裝置診斷</h1><a class="btn ghost" href="./">回到上課畫面</a></header>
  <p class="note">這一頁的檢查都在這台裝置上做，不上傳、不存影像。顯示卡名稱只顯示在這裡，不會存下來。短測試要用到相機時，請先關掉上課畫面的相機。</p>
  <section aria-labelledby="h-warn"><h2 id="h-warn">相容性提醒</h2>
    ${e.warnings.length?e.warnings.map(e=>a`<p class="warn-box">⚠ ${e}</p>`):a`<p class="ok">沒有發現已知的問題。</p><p class="note">這只代表沒有符合已知問題的條件，不代表這台裝置一定順。請按下面的「開始測試」實際量一次。</p>`}
  </section>
  <section aria-labelledby="h-dev"><h2 id="h-dev">這台裝置</h2><table><tbody>
    <tr><th>WebGL2</th><td>${e.webgl2?`有`:`沒有（無法分析）`}</td></tr>
    <tr><th>顯示卡</th><td>${e.renderer??`瀏覽器沒有提供`}${e.software?`（軟體模擬）`:``}</td></tr>
    <tr><th>WebAssembly SIMD</th><td>${e.wasmSimd?`有`:`沒有`}</td></tr>
    <tr><th>處理器核心</th><td>${e.cores??`瀏覽器沒有提供`}</td></tr>
    <tr><th>記憶體（概略）</th><td>${e.memoryGb?`約 ${e.memoryGb} GB`:`瀏覽器沒有提供`}</td></tr>
    <tr><th>OffscreenCanvas</th><td>${e.offscreen?`有`:`沒有`}</td></tr>
    <tr><th>Service Worker</th><td>${r}</td></tr>
  </tbody></table></section>
  <section aria-labelledby="h-ver"><h2 id="h-ver">版本</h2><table><tbody>
    <tr><th>PE MOTION</th><td>${n.text}</td></tr>
    <tr><th>姿態模型</th><td>MediaPipe Pose Landmarker lite（float16，第 ${t?.version??`?`} 版），SHA-256 ${t?.sha256.slice(0,12)??`?`}…，${t?(t.bytes/1048576).toFixed(1):`?`} MB</td></tr>
    <tr><th>推論程式</th><td>@mediapipe/tasks-vision ${h.dependencies[`@mediapipe/tasks-vision`]}</td></tr>
    <tr><th>動作規則</th><td>${[...p().values()].length} 個內建動作</td></tr>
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
  <section aria-labelledby="h-rec"><h2 id="h-rec">這台裝置的紀錄</h2><div id="d-record"></div></section>`}function S(){let e=c();t(g(`d-record`),a`<table><tbody>
    <tr><th>顯示卡出問題的次數</th><td>${e.gpuFailures}${e.gpuFailures?`（最近一次 ${v(e.lastFailureAt)}）`:``}</td></tr>
    <tr><th>上一次第一次分析</th><td>${e.lastFirst?`${e.lastFirst.ms} 毫秒（${e.lastFirst.delegate===`GPU`?`顯示卡`:`輕量`}，${v(e.lastFirst.at)}）`:`—`}</td></tr>
    <tr><th>「自動」會用</th><td>${i(e)?`輕量模式（最近顯示卡出過問題）`:`顯示卡`}</td></tr>
  </tbody></table>
  <p class="note">只記次數和時間，沒有任何學生資料。顯示卡或瀏覽器更新後，可以清除紀錄讓「自動」重新用顯示卡。</p>
  <button class="btn ghost" id="d-forget">清除這台裝置的紀錄</button>`),g(`d-forget`).addEventListener(`click`,()=>{u(),S()})}function C(){let n=b;if(!n){t(g(`d-result`),a``);return}let r=(e,t=` 毫秒`)=>e==null?`—`:`${e}${t}`,i=[`model`,`init`,`first`,`ready`],o=i.indexOf(n.stage),s=[...p().values()].map(e=>({name:e.name,fps:e.needs?.minFps??m.perf.minFps})).filter(e=>n.fps!==null&&n.done&&n.fps<e.fps);t(g(`d-result`),a`
    <div class="stages">
      ${i.map((t,i)=>a`<div class="stage ${i===o?`on`:``}"><span>${e[t]}</span><b>${t===`model`?r(n.timings.model):t===`init`?r(n.timings.init):t===`first`?r(n.timings.first):n.fps===null?`—`:`${n.fps} 張／秒`}</b></div>`)}
    </div>
    <table><tbody>
      <tr><th>方式／來源</th><td>${n.delegate===`GPU`?`顯示卡`:`輕量（CPU，每秒最多 15 張）`}／${n.source}</td></tr>
      <tr><th>每張分析時間</th><td>中位數 ${r(n.p50)}，95 百分位 ${r(n.p95)}</td></tr>
      <tr><th>畫面裡有找到人</th><td>${n.detectRate===null?`—`:`${Math.round(n.detectRate*100)}% 的分析`}</td></tr>
      <tr><th>狀態</th><td>${n.error?a`<b>停止：</b>${n.error}`:n.lost?`顯示卡被收走，測試已停止（不自動重試）`:n.done?`完成`:`${e[n.stage]}…`}</td></tr>
    </tbody></table>
    ${n.timings.first!==void 0&&n.timings.first>4e3?a`<p class="warn-box">⚠ 第一次分析花了 ${(n.timings.first/1e3).toFixed(1)} 秒，顯示卡可能不穩。上課建議改用輕量模式。</p>`:``}
    ${s.length?a`<p class="warn-box">⚠ 用這種方式每秒只能分析約 ${n.fps} 張，下面這些動作建議至少 ${Math.min(...s.map(e=>e.fps))}–${Math.max(...s.map(e=>e.fps))} 張，可能漏掉動作：${s.map(e=>e.name).join(`、`)}</p>`:``}
    <p class="note">這是這台裝置、這個瀏覽器、現在這個時候的一次量測；開著其他程式、電源模式不同時數字會變。</p>`)}async function w(e){if(y)return;y=!0;let t=g(`d-delegate`).value===`CPU`?`CPU`:`GPU`,n=g(`d-video`),i=null,a=``,o=new r(m.smoothing);o.maxFps=t===`CPU`?15:0,b={delegate:t,source:e===`camera`?`相機`:`影片`,stage:`idle`,timings:{},fps:null,p50:null,p95:null,detectRate:null,lost:!1,error:null,done:!1},o.onStage=e=>{b.stage=e,b.timings={...o.timings},C()};for(let e of[`d-camera`,`d-file`])g(e).disabled=!0;try{e===`camera`?(i=await navigator.mediaDevices.getUserMedia({video:{width:640,height:480},audio:!1}),n.srcObject=i):(a=URL.createObjectURL(e),n.src=a,n.loop=!0),n.classList.remove(`hidden`),await n.play(),await o.load(`lite`,1,t);let r=[],s=0,c=0,l=performance.now();await new Promise(e=>{let t=i=>{if(o.contextLost||i-l>_*1e3){e();return}let a=performance.now(),u=o.detect(n,i),d=performance.now()-a;u!==`same`&&(c++,u&&s++,o.stage===`ready`&&c>1&&r.push(d)),requestAnimationFrame(t)};requestAnimationFrame(t)});let u=(performance.now()-l)/1e3;r.sort((e,t)=>e-t),Object.assign(b,{timings:{...o.timings},lost:o.contextLost,done:!o.contextLost,fps:c>1?Math.round((c-1)/u*10)/10:null,p50:r.length?Math.round(r[r.length>>1]):null,p95:r.length?Math.round(r[Math.floor(r.length*.95)]):null,detectRate:c?s/c:null})}catch(e){b.error=e instanceof Error?`${e.name}：${e.message.slice(0,160)}`:`未知的錯誤`}finally{o.close(),i?.getTracks().forEach(e=>e.stop()),n.pause(),n.removeAttribute(`src`),n.srcObject=null,n.load(),n.classList.add(`hidden`),a&&URL.revokeObjectURL(a),y=!1;for(let e of[`d-camera`,`d-file`])g(e).disabled=!1;C(),S()}}s(d().theme),l(),t(g(`diag`),x()),S(),g(`d-camera`).addEventListener(`click`,()=>void w(`camera`)),g(`d-file`).addEventListener(`click`,()=>g(`d-file-input`).click()),g(`d-file-input`).addEventListener(`change`,e=>{let t=e.target.files?.[0];t&&w(t)}),window.addEventListener(`pagehide`,()=>{g(`d-video`).srcObject?.getTracks().forEach(e=>e.stop())});