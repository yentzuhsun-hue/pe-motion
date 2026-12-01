// 負責：在背景執行緒把重播用的畫面壓成 JPEG，讓主執行緒（姿勢偵測）不被拖慢。
// 不負責：保存——壓好的 JPEG 直接傳回主執行緒的記憶體緩衝區，不寫入任何地方。

let canvas: OffscreenCanvas | null = null;
let ctx: OffscreenCanvasRenderingContext2D | null = null;

self.onmessage = async (e: MessageEvent<{ id: number; bm: ImageBitmap }>) => {
  const { id, bm } = e.data;
  try {
    if (!canvas || canvas.width !== bm.width || canvas.height !== bm.height) {
      canvas = new OffscreenCanvas(bm.width, bm.height);
      ctx = canvas.getContext('2d');
    }
    ctx!.drawImage(bm, 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
    self.postMessage({ id, blob });
  } catch {
    self.postMessage({ id, blob: null });
  } finally {
    bm.close();
  }
};
