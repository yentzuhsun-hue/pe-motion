// 負責：動作名稱的排法。「攻擊步伐（正面）」在窄的手機上會被縮成「攻擊步伐…」，正好少了最重要的字：
// 括號裡的字縮小放在後面（括號只留給報讀軟體），放不下就換行，不切掉。文字內容和原來一樣。
import { html, type SafeHtml } from './html';

export function actionName(name: string): SafeHtml {
  const m = /^(.+?)（([^（）]+)）$/.exec(name);
  return m ? html`${m[1]}<small class="nm-sub"><i>（</i>${m[2]}<i>）</i></small>` : html`${name}`;
}
