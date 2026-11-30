// 負責：喇叭延遲自我檢查的錄音節點——把麥克風的每一塊樣本連同它的幀號傳回主執行緒。
// 不負責：找嗶聲起點與計算延遲（src/coach/latencyProbe.ts）。聲音只在記憶體裡，不存、不上傳。
// 放在 public/ 是因為頁面的 CSP 只允許同源腳本（不允許 blob:），AudioWorklet 模組必須是同源檔案。
class PeRec extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage({ frame: currentFrame, data: ch.slice(0) });
    return true;
  }
}
registerProcessor('pe-rec', PeRec);
