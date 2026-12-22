// 負責：「存影片」視窗——選哪一段（整組、某一次、老師示範）、先看一遍、存到這台裝置、或用系統的分享選單輸出到別的 App。
// 不負責：錄影（setRecorder.ts）、把片段畫成影片（exportClip.ts）、什麼時候可以打開（app.ts）。
//
// 隱私：影像離開這個分頁的唯一出口。App 自己不上傳；儲存、分享都要使用者在這裡按，按之前寫清楚裡面有誰、會到哪裡去。
import { html, resetHtml } from './html';

export interface VideoItem {
  key: string;
  label: string;
  /** 做好的檔案；還沒有就用 render 現做 */
  blob?: Blob;
  render?: (onProgress: (p: number) => void, signal: AbortSignal) => Promise<Blob | null>;
  ms: number;
  hasImage: boolean;
  /** 影片裡是誰（座號、代號，或「老師」） */
  who: string;
  /** 補充說明（例：只錄到前 3 分鐘） */
  note?: string;
  /** 檔名，不含副檔名 */
  name: string;
  onSaved?: () => void;
}

/** 檔名：動作、代號、哪一段、時間。去掉檔名不能用的字 */
export function videoName(parts: { action: string; who?: string; label: string; at: Date }): string {
  const p2 = (n: number) => String(n).padStart(2, '0'), d = parts.at;
  const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
  const clean = (x: string) => x.replace(/[\u0000-\u001f\\/:*?"<>|.\s]+/g, '').slice(0, 24);
  return ['PE-MOTION', clean(parts.action), clean(parts.who ?? ''), clean(parts.label), stamp].filter(Boolean).join('_');
}

export const extOf = (type: string): string => (type.includes('mp4') ? 'mp4' : 'webm');
const clock = (ms: number) => { const s = Math.max(1, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const mb = (n: number) => `${n < 1e6 ? (n / 1e6).toFixed(1) : Math.round(n / 1e6)} MB`;

/** 系統的分享選單收不收這種檔案（電腦上的瀏覽器很多不支援，就不顯示那個按鈕） */
export function canShareFile(f: File): boolean {
  try { return typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [f] }); } catch { return false; }
}
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** 打開視窗；關掉時 resolve */
export function openVideos(dlg: HTMLDialogElement, o: { items: VideoItem[]; first?: string; hint?: string }): Promise<void> {
  if (dlg.open) dlg.close();
  const items = o.items;
  resetHtml(dlg, html`<div class="ask vd"><h2 id="video-title">存影片</h2>
    <label class="vd-pick ${items.length > 1 ? '' : 'hidden'}">哪一段<select id="vd-pick">${items.map((x) => html`<option value="${x.key}">${x.label}（${clock(x.ms)}）</option>`)}</select></label>
    <div class="vd-box"><video id="vd-video" controls playsinline aria-label="影片預覽"></video><div id="vd-wait" class="vd-wait"><span id="vd-wait-text" role="status"></span><progress id="vd-bar" max="1" value="0"></progress></div></div>
    <p id="vd-info" class="vd-info"></p>
    <p id="vd-who" class="note"></p>
    <div class="ask-actions"><button id="vd-save" class="btn big primary">儲存到這台裝置</button><button id="vd-share" class="btn big hidden">分享到別的 App</button><button id="vd-close" class="btn big">關閉</button></div>
    <p id="vd-msg" class="vd-msg" role="status"></p>
    ${o.hint ? html`<p class="note">${o.hint}</p>` : ''}</div>`);
  const q = <T extends HTMLElement>(id: string) => dlg.querySelector<T>(`#${id}`)!;
  const video = q<HTMLVideoElement>('vd-video'), save = q<HTMLButtonElement>('vd-save'), share = q<HTMLButtonElement>('vd-share');
  let abort = new AbortController(), file: File | null = null, url = '', item = items[0];
  video.muted = true;

  const release = (used: boolean) => {
    video.pause(); video.removeAttribute('src'); video.load();
    // 剛存過的：瀏覽器可能還在讀（iPhone 會先問要不要下載），晚一點再收掉
    if (url) { const u = url; if (used) setTimeout(() => URL.revokeObjectURL(u), 60_000); else URL.revokeObjectURL(u); }
    url = ''; file = null;
  };
  let used = false;

  const show = async (x: VideoItem) => {
    abort.abort(); abort = new AbortController();
    const { signal } = abort;
    release(used); used = false;
    item = x;
    save.disabled = true; share.classList.add('hidden');
    q('vd-msg').textContent = '';
    q('vd-wait').classList.toggle('hidden', !!x.blob);
    q('vd-wait-text').textContent = '準備影片中…';
    q<HTMLProgressElement>('vd-bar').value = 0; q('vd-bar').classList.remove('hidden');
    q('vd-info').textContent = '';
    q('vd-who').textContent = `${x.hasImage ? `影片裡有「${x.who}」的影像，也可能拍到旁邊的人` : `這支影片只有「${x.who}」的骨架，沒有影像`}。檔名會寫「${x.who}」，沒有聲音。App 不會上傳，存下來後由你保管、刪除。`;
    const blob = x.blob ?? await x.render?.((p) => { if (!signal.aborted) q<HTMLProgressElement>('vd-bar').value = p; }, signal).catch((e) => { console.error(e); return null; });
    if (signal.aborted) return;
    if (!blob?.size) {
      q('vd-bar').classList.add('hidden');
      q('vd-wait-text').textContent = '這個瀏覽器不能存影片。請更新瀏覽器，或改用手機、電腦的螢幕錄影。';
      return;
    }
    const ext = extOf(blob.type);
    file = new File([blob], `${x.name}.${ext}`, { type: blob.type });
    url = URL.createObjectURL(file);
    video.src = url;
    q('vd-wait').classList.add('hidden');
    q('vd-info').textContent = [clock(x.ms), mb(blob.size), ext.toUpperCase(), x.note].filter(Boolean).join('・');
    save.disabled = false;
    share.classList.toggle('hidden', !canShareFile(file));
  };

  save.addEventListener('click', () => {
    if (!file) return;
    const a = document.createElement('a');
    a.href = url; a.download = file.name; a.click();
    used = true; item.onSaved?.();
    q('vd-msg').textContent = isIOS() ? '瀏覽器問要不要下載時，按「下載」。檔案會在「檔案」App 的「下載項目」。要放進相簿，改按「分享到別的 App」，再選「儲存影片」。' : '已經交給瀏覽器下載，檔案在「下載」資料夾。';
  });
  share.addEventListener('click', () => {
    if (!file) return;
    const x = item;
    share.disabled = true;
    // 使用者在系統選單裡選要給誰；取消不算錯
    navigator.share({ files: [file] }).then(
      () => { x.onSaved?.(); if (x === item) q('vd-msg').textContent = '已經交給你選的 App。'; },
      (e: unknown) => { if ((e as Error)?.name !== 'AbortError' && x === item) q('vd-msg').textContent = '這次沒有分享出去。可以改按「儲存到這台裝置」。'; },
    ).finally(() => { share.disabled = false; });
  });
  const pick = q<HTMLSelectElement>('vd-pick');
  pick.addEventListener('change', () => { const x = items.find((i) => i.key === pick.value); if (x) void show(x); });
  q('vd-close').addEventListener('click', () => dlg.close());

  return new Promise((resolve) => {
    const onClose = () => {
      if (dlg.open) return;
      dlg.removeEventListener('close', onClose);
      abort.abort(); release(used);
      // 視窗裡的預覽、說明有這位同學的資料：關掉就清掉
      resetHtml(dlg, html``);
      resolve();
    };
    dlg.addEventListener('close', onClose);
    dlg.showModal();
    q('vd-close').focus();
    const first = items.find((x) => x.key === o.first) ?? items[0];
    pick.value = first.key;
    void show(first);
  });
}
