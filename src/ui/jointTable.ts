// 負責：「全身關節角度」那張表（重看片段、教師數據、標準示範動畫共用）。
// 不負責：怎麼量（kinematics/joints.ts）。只列數字，不判斷對錯。
import { deg5, jointKey, JOINTS, jointRange } from '../kinematics/joints';
import { html, type SafeHtml } from './html';

type Values = Record<string, number | undefined> | undefined;
export interface JointColumn {
  /** 這一刻的數值 */
  now: Values;
  /** 整段的每一格：有給就在下面用小字寫最小到最大 */
  frames?: readonly { values?: Record<string, number | undefined> }[];
}

const cell = (key: string, cols: readonly JointColumn[]): SafeHtml => html`${cols.map((c, i) => {
  const v = c.now?.[key], r = c.frames ? jointRange(c.frames, key) : null;
  return html`${i ? html`<i aria-hidden="true">｜</i>` : ''}<span class="jt-v"><b>${v === undefined ? '—' : `${deg5(v)}°`}</b>${r ? html`<small>${deg5(r[0])}–${deg5(r[1])}</small>` : ''}</span>`;
})}`;

/** cols 有兩欄時，每格寫「參考｜這一次」 */
export function jointTable(cols: readonly JointColumn[], caption: string): SafeHtml {
  return html`<table class="jt"><caption>${caption}</caption>
    <thead><tr><th scope="col">關節</th><th scope="col">左</th><th scope="col">右</th></tr></thead>
    <tbody>${JOINTS.map((j) => html`<tr><th scope="row">${j.label}<small>${j.hint}</small></th>${j.sides
      ? html`<td>${cell(jointKey(j.name, 'left'), cols)}</td><td>${cell(jointKey(j.name, 'right'), cols)}</td>`
      : html`<td colspan="2">${cell(jointKey(j.name), cols)}</td>`}</tr>`)}</tbody></table>`;
}
/** 表下面的說明：量得多準、為什麼沒有手腕 */
export const JOINT_NOTE = '用一個鏡頭量的，可能差 10 度以上；站直的人，膝和髖常常只量到 165 度左右；蹲低時，膝常常少彎 10–20 度，所以會和深蹲、弓箭步結果裡修正過的膝角不一樣。適合自己跟自己比，不要拿來跟別人比。對著鏡頭伸過來的手腳、被身體擋住的那一側比較不準。手腕量不準，所以沒有列。';
