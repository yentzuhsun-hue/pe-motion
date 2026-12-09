// 負責：鏡頭打不開時，依錯誤種類給一句可以照做的話。
// 不負責：開鏡頭（camera.ts）與畫面（ui/app.ts）；錯誤原文只進 console，不給學生看。

export interface StartHelp { title: string; hint: string }

export function startHelp(e: unknown): StartHelp {
  const name = (e as { name?: string } | null)?.name ?? '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return { title: '請允許使用鏡頭', hint: '按網址列旁的鏡頭圖示，選「允許」，再按「再試一次」。沒有圖示時，改用 Chrome 或 Safari 打開，或按「用影片」選一支錄好的影片。' };
    case 'NotFoundError':
      return { title: '請接上鏡頭', hint: '接好鏡頭後，按「再試一次」。' };
    case 'NotReadableError':
    case 'AbortError':
      return { title: '請關掉其他正在用鏡頭的程式', hint: '例如視訊會議或相機程式，關掉後按「再試一次」。' };
    case 'VideoFileError':
      return { title: '請換一支影片', hint: '用 MP4 或 WebM 格式的影片，按「用影片」重選。' };
    case 'CameraStalledError':
      return { title: '鏡頭沒有畫面', hint: '外接鏡頭先拔掉再插上，然後按「再試一次」。上課紀錄會保留。' };
    case 'AssetLoadError':
      return { title: '分析用的檔案下載不到', hint: '檢查網路，然後按「再試一次」。沒有網路的場地，要先在有網路時按「?」→「下載離線版」。' };
    case 'IntegrityError':
      return { title: '分析用的檔案不完整', hint: '下載中斷，或網站正在更新。系統沒有使用它。請過幾分鐘重新整理再試。' };
    case 'ModelError':
      return { title: '畫面分析停住了', hint: '瀏覽器的顯示卡功能停住了。按瀏覽器的重新整理（鍵盤 Ctrl+R 或 ⌘R），上課紀錄會保留。常常發生的話，到「設定」→「鏡頭」把「分析方式」改成「輕量」，或用「?」→「裝置診斷」檢查這台裝置。' };
    case 'GpuUnstableError':
      return { title: '顯示卡一直停住，已停止自動重試', hint: '上課紀錄會保留。到「設定」→「鏡頭」把「分析方式」改成「輕量」再按「再試一次」；或用「?」→「裝置診斷」檢查這台裝置。也可以先改用不開相機的「老師觀察記錄」（相機關著的畫面最下面）。' };
    case 'CameraUnsupportedError':
      return { title: '請換瀏覽器打開', hint: '用 Chrome、Edge 或 Safari 打開，網址要是 https 或 localhost。' };
    default:
      return { title: '請再試一次', hint: '按「再試一次」；還是不行就重新整理網頁。' };
  }
}
