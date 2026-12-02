// 負責：課後報告的資料紀錄、統計（通過率、次數、前三名問題、時間軸）、CSV 與 PNG 匯出。
// 不負責：影像——報告只有數字與事件，不含任何畫面。學生只以座號或暱稱標示。

import type { ActionDef } from '../rules/schema';
import { missingSeats, seatRanges, type ClassRoster } from './roster';
import { palette, type Palette } from './theme/theme';

export interface RepRecord {
  t: number; set: number; n: number; partial: boolean; failed: string[];
  /** 看不清楚、沒評到的檢查。只用於老師報告附註，學生畫面不顯示 */
  skipped?: string[];
  /** 0–100，評到的項目太少或未完成時為 null */
  score?: number | null;
  /** trial 分類（例：殺球）與信心度——信心度只出現在老師報告附註 */
  cls?: string;
  classConf?: number;
  /** 動作定義 reportFields 列出的量（feature 名稱 → 值） */
  measures?: Record<string, number>;
}

export interface StudentRecord {
  label: string;
  /** 有選班級時：班級名稱與座號（標籤就是「701 5號」）；不分班時兩者都沒有 */
  klass?: string;
  seat?: number;
  actionId: string;
  actionName: string;
  unit: string;
  startedAt: number;
  reps: RepRecord[];
  /** 這個動作要在報告列出的量、分類名稱 */
  fields: NonNullable<ActionDef['reportFields']>;
  classLabels: Record<string, string>;
}

export interface CheckStat { id: string; label: string; attempts: number; fails: number; passRate: number }

export class SessionReport {
  readonly startedAt = Date.now();
  students: StudentRecord[] = [];
  /** 全班平均身高（公分）：把「幾個身高」換算成公分，報告標為推估 */
  classHeightCm = 160;
  private checkLabels = new Map<string, string>();

  begin(label: string, action: ActionDef, who?: { klass: string; seat: number }): StudentRecord {
    action.checks.forEach((c) => this.checkLabels.set(`${action.id}:${c.id}`, c.label));
    const s: StudentRecord = {
      label, ...who, actionId: action.id, actionName: action.name, unit: action.unit, startedAt: Date.now(), reps: [],
      fields: action.reportFields ?? [], classLabels: action.classify?.labels ?? {},
    };
    this.students.push(s);
    return s;
  }

  /** 這個班這堂課已經有紀錄（至少做完或做了一次）的座號 */
  doneSeats(klass: string): Set<number> {
    return new Set(this.students.filter((s) => s.klass === klass && s.seat && s.reps.length).map((s) => s.seat!));
  }

  /** 這堂課出現過的班級，各自還沒測到的座號（名單裡找不到的班級略過） */
  missing(rosters: ClassRoster[]): { klass: string; seats: number[]; text: string }[] {
    const used = [...new Set(this.students.filter((s) => s.klass && s.reps.length).map((s) => s.klass!))]
      .sort((a, b) => a.localeCompare(b, 'zh-TW', { numeric: true }));
    return used.flatMap((k) => {
      const r = rosters.find((c) => c.name === k);
      if (!r) return [];
      const seats = missingSeats(r.size, this.doneSeats(k));
      return [{ klass: k, seats, text: seatRanges(seats) }];
    });
  }

  /** 依班級、座號排序（不分班的照開始時間排在後面）；給「每位學生」表格用 */
  sortedStudents(): StudentRecord[] {
    return [...this.students].sort((a, b) =>
      (a.klass === undefined ? 1 : 0) - (b.klass === undefined ? 1 : 0)
      || (a.klass ?? '').localeCompare(b.klass ?? '', 'zh-TW', { numeric: true })
      || (a.seat ?? 0) - (b.seat ?? 0)
      || a.startedAt - b.startedAt);
  }

  checkLabel(actionId: string, id: string): string { return this.checkLabels.get(`${actionId}:${id}`) ?? id; }

  /** 每項 check 的通過率：有評到這項的次數中，沒有觸發這項的比例（看不清楚而跳過的次數不算） */
  checkStats(): CheckStat[] {
    const map = new Map<string, CheckStat>();
    for (const s of this.students) for (const [key, label] of this.checkLabels) {
      if (!key.startsWith(`${s.actionId}:`)) continue;
      const id = key.split(':')[1];
      const st = map.get(key) ?? { id: key, label: `${s.actionName}・${label}`, attempts: 0, fails: 0, passRate: 1 };
      st.attempts += s.reps.filter((r) => !r.skipped?.includes(id)).length;
      st.fails += s.reps.filter((r) => r.failed.includes(id)).length;
      map.set(key, st);
    }
    for (const st of map.values()) st.passRate = st.attempts ? 1 - st.fails / st.attempts : 1;
    return [...map.values()].filter((s) => s.attempts > 0);
  }

  topProblems(n = 3): CheckStat[] {
    return this.checkStats().filter((s) => s.fails > 0).sort((a, b) => b.fails - a.fails).slice(0, n);
  }

  totals(): { students: number; reps: number; partials: number; minutes: number } {
    const reps = this.students.flatMap((s) => s.reps);
    return {
      students: this.students.filter((s) => s.reps.length).length,
      reps: reps.filter((r) => !r.partial).length,
      partials: reps.filter((r) => r.partial).length,
      minutes: Math.round((Date.now() - this.startedAt) / 60000),
    };
  }

  /** 一位學生的平均分數（只算有分數的次數） */
  avgScore(s: StudentRecord): number | null {
    const sc = s.reps.map((r) => r.score).filter((x): x is number => typeof x === 'number');
    return sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : null;
  }

  /** 一位學生某個量的平均（只算有值的次數） */
  avgMeasure(s: StudentRecord, feature: string): number | null {
    const v = s.reps.map((r) => r.measures?.[feature]).filter((x): x is number => typeof x === 'number');
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }

  /** 量的文字：例「0.21 個身高（約 34 公分，推估）」 */
  fmtMeasure(f: StudentRecord['fields'][number], v: number | null): string {
    if (v === null) return '—';
    const base = `${v.toFixed(f.digits ?? 2)}${f.unit ? ' ' + f.unit : ''}`;
    return f.heightCm ? `${base}（約 ${Math.round(v * this.classHeightCm)} 公分，推估）` : base;
  }

  /**
   * 老師報告附註：誤差、信心度、推估方法只寫在這裡（與瀏覽器 console），不出現在學生畫面。
   */
  /** 不屬於某位學生的附註（例：老師示範校正改了哪些門檻） */
  private extraNotes: string[] = [];
  /** 喇叭延遲自我檢查的補償（毫秒）；null = 沒檢查過 */
  audioExtraMs: number | null = null;
  addNote(n: string): void { this.extraNotes.push(n); }
  /** 用錄好的影片分析過：附註寫一次 */
  noteVideoFile(): void {
    const n = '有使用錄好的影片分析，不是現場鏡頭；影片的拍攝角度和幀率會影響結果，請以老師觀察為準。';
    if (!this.extraNotes.includes(n)) this.extraNotes.push(n);
  }
  /** 畫過骨架上的角度扇形：附註寫一次度數怎麼來、誤差多大 */
  noteAngleArcs(): void {
    const n = '骨架上的角度扇形：度數是系統由 3D 關鍵點推估的角度，扇形和那條線依這個度數畫；斜角拍攝時可能和影像上看到的骨頭差幾度，請以老師觀察為準。';
    if (!this.extraNotes.includes(n)) this.extraNotes.push(n);
  }

  notes(): string[] {
    const out: string[] = [...this.extraNotes];
    const byAction = new Map<string, StudentRecord[]>();
    for (const s of this.students) if (s.reps.length) byAction.set(s.actionId, [...(byAction.get(s.actionId) ?? []), s]);
    for (const [aid, list] of byAction) {
      const name = list[0].actionName;
      const reps = list.flatMap((s) => s.reps);
      const skipped = new Map<string, number>();
      reps.forEach((r) => r.skipped?.forEach((id) => skipped.set(id, (skipped.get(id) ?? 0) + 1)));
      for (const [id, n] of [...skipped].sort((a, b) => b[1] - a[1])) {
        out.push(`${name}・${this.checkLabel(aid, id)}：${n} / ${reps.length} 次因為看不清楚（可信度不足或被擋住）沒有評，也沒有計分。`);
      }
      const cls = reps.filter((r) => r.cls);
      if (cls.length) {
        const labels = list[0].classLabels;
        const counts = new Map<string, { n: number; conf: number }>();
        cls.forEach((r) => { const e = counts.get(r.cls!) ?? { n: 0, conf: 0 }; e.n++; e.conf += r.classConf ?? 0; counts.set(r.cls!, e); });
        out.push(`${name}・自動分類：${[...counts].map(([k, e]) => `${labels[k] ?? k} ${e.n} 次（平均信心度 ${(e.conf / e.n).toFixed(2)}）`).join('、')}。分類以前臂角速度等規則判斷，信心度低於 0.6 的請以老師觀察為準。`);
      }
      if (list[0].fields.some((f) => f.heightCm)) {
        out.push(`${name}：「個身高」是以學生對位時站直三秒的身高像素比換算；公分 = 個身高 × 全班平均身高 ${this.classHeightCm} 公分，是推估值（個人身高差、鏡頭透視都會影響）。`);
      }
      if (aid === 'track_crouch_start') {
        out.push('蹲踞式起跑・反應時間：以鏡頭拍攝時間與嗶聲實際輸出時間相減，誤差約一幀（30 FPS 約 ±0.033 秒、60 FPS 約 ±0.017 秒），未扣除鏡頭本身的感光延遲。');
        out.push(this.audioExtraMs === null
          ? '蹲踞式起跑・喇叭延遲：還沒做「設定 → 鏡頭 → 喇叭延遲 檢查」。藍牙喇叭可能比瀏覽器回報的晚 0.1–0.3 秒，這時反應時間會被算快。'
          : `蹲踞式起跑・喇叭延遲：已用麥克風自我檢查，額外補償 ${this.audioExtraMs} 毫秒（含約 10 毫秒的麥克風延遲假設）。`);
      }
    }
    return out;
  }

  toCSV(): string {
    // 所有動作出現過的量，各自一欄
    const fieldCols: { aid: string; f: StudentRecord['fields'][number] }[] = [];
    for (const s of this.students) for (const f of s.fields) if (!fieldCols.some((c) => c.aid === s.actionId && c.f.feature === f.feature)) fieldCols.push({ aid: s.actionId, f });
    const head = ['班級', '座號/暱稱', '動作', '組', '第幾次', '時間', '結果', '分數', '未通過項目', '類別', '類別信心度（附註）', '沒評到的項目（附註）'];
    for (const c of fieldCols) { head.push(`${c.f.label}${c.f.unit ? `（${c.f.unit}）` : ''}`); if (c.f.heightCm) head.push(`${c.f.label}（公分，推估）`); }
    const rows = [head];
    for (const s of this.sortedStudents()) for (const r of s.reps) {
      const row = [
        s.klass ?? '', s.seat !== undefined ? String(s.seat) : s.label, s.actionName, String(r.set), r.partial ? '' : String(r.n),
        new Date(r.t).toLocaleTimeString('zh-TW', { hour12: false }),
        r.partial ? '未完成' : r.failed.length ? '待改進' : '通過',
        typeof r.score === 'number' ? String(r.score) : '',
        r.failed.map((id) => this.checkLabel(s.actionId, id)).join('、'),
        r.cls ? s.classLabels[r.cls] ?? r.cls : '', r.classConf !== undefined ? r.classConf.toFixed(2) : '',
        (r.skipped ?? []).map((id) => this.checkLabel(s.actionId, id)).join('、'),
      ];
      for (const c of fieldCols) {
        const v = c.aid === s.actionId ? r.measures?.[c.f.feature] : undefined;
        row.push(v === undefined ? '' : v.toFixed(c.f.digits ?? 2));
        if (c.f.heightCm) row.push(v === undefined ? '' : String(Math.round(v * this.classHeightCm)));
      }
      rows.push(row);
    }
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\n'); // BOM：Excel 開中文不亂碼
  }

  /** 把報告畫成一張 PNG（不含任何影像）。顏色取自目前主題。 */
  toPNG(rosters: ClassRoster[] = []): HTMLCanvasElement {
    const p = palette();
    const stats = this.checkStats();
    const top = this.topProblems();
    const tot = this.totals();
    const miss = this.missing(rosters);
    const W = 1200, rowH = 44;
    const H = 260 + stats.length * rowH + 80 + Math.max(1, top.length) * 40 + (miss.length ? 70 + miss.length * 36 : 0) + 120 + this.students.length * 36 + 80;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    g.fillStyle = p['chart-bg']; g.fillRect(0, 0, W, H);
    g.fillStyle = p.pass; g.fillRect(48, 44, 10, 44);
    g.fillStyle = p['chart-text']; g.font = 'bold 44px system-ui, sans-serif';
    g.fillText('PE MOTION 課後報告', 74, 80);
    g.font = '24px system-ui, sans-serif'; g.fillStyle = p['chart-muted'];
    g.fillText(`${new Date(this.startedAt).toLocaleString('zh-TW')}　${tot.students} 人・完成 ${tot.reps} 次・未完成 ${tot.partials} 次・${tot.minutes} 分鐘`, 48, 124);
    g.fillText('僅供學習參考，不是評分依據', 48, 160);

    let y = 220;
    g.fillStyle = p['chart-text']; g.font = 'bold 28px system-ui, sans-serif'; g.fillText('各項檢查通過率', 48, y); y += 20;
    g.font = '22px system-ui, sans-serif';
    for (const s of stats) {
      y += rowH;
      g.fillStyle = p['chart-text']; g.fillText(s.label, 48, y);
      g.fillStyle = p['chart-track']; g.fillRect(480, y - 24, 560, 28);
      g.fillStyle = s.passRate >= 0.8 ? p.pass : s.passRate >= 0.5 ? p.form : p.safety;
      g.fillRect(480, y - 24, 560 * s.passRate, 28);
      g.fillStyle = p['chart-text']; g.fillText(`${Math.round(s.passRate * 100)}%`, 1060, y);
    }
    y += 70;
    g.font = 'bold 28px system-ui, sans-serif'; g.fillText('最常出現的問題', 48, y);
    g.font = '22px system-ui, sans-serif';
    if (!top.length) { y += 40; g.fillStyle = p['chart-muted']; g.fillText('沒有', 48, y); }
    top.forEach((s, i) => { y += 40; g.fillStyle = p.form; g.fillText(`${i + 1}. ${s.label}（${s.fails} 次）`, 48, y); });

    if (miss.length) {
      y += 70;
      g.fillStyle = p['chart-text']; g.font = 'bold 28px system-ui, sans-serif'; g.fillText('還沒測到的座號', 48, y);
      g.font = '22px system-ui, sans-serif';
      for (const m of miss) {
        y += 36;
        g.fillStyle = p['chart-text']; g.fillText(m.klass, 48, y);
        g.fillStyle = p['chart-muted']; g.fillText(m.seats.length ? `${m.text}（${m.seats.length} 人）` : '全班都測過了', 160, y);
      }
    }

    y += 70;
    g.fillStyle = p['chart-text']; g.font = 'bold 28px system-ui, sans-serif'; g.fillText('時間軸', 48, y);
    g.font = '18px system-ui, sans-serif'; g.fillStyle = p['chart-muted'];
    g.fillText('● 通過　▲ 待改進　○ 未完成', 200, y);
    y += 20;
    this.drawTimeline(g, 48, y, W - 96, 36, p);
    return c;
  }

  /**
   * 每位學生一列，每次動作一個記號。顏色之外也用形狀區分：
   * 實心圓 = 通過、三角形 = 待改進、空心圓 = 未完成（色盲也分得出來）。
   */
  drawTimeline(g: CanvasRenderingContext2D, x: number, y: number, w: number, rowH: number, p: Palette = palette()): void {
    const all = this.students.flatMap((s) => s.reps.map((r) => r.t));
    if (!all.length) return;
    const t0 = this.startedAt, t1 = Math.max(Date.now(), ...all);
    const labelW = 160;
    g.font = '20px system-ui, sans-serif';
    this.students.forEach((s, i) => {
      const yy = y + (i + 1) * rowH;
      g.fillStyle = p['chart-text']; g.fillText(s.label, x, yy);
      g.fillStyle = p['chart-track']; g.fillRect(x + labelW, yy - 6, w - labelW, 2);
      for (const r of s.reps) {
        const px = x + labelW + ((r.t - t0) / Math.max(1, t1 - t0)) * (w - labelW);
        const cy = yy - 5;
        g.beginPath();
        if (r.partial) {
          g.arc(px, cy, 6, 0, Math.PI * 2); g.lineWidth = 2.5; g.strokeStyle = p['chart-partial']; g.stroke();
        } else if (r.failed.length) {
          g.moveTo(px, cy - 8); g.lineTo(px + 8, cy + 6); g.lineTo(px - 8, cy + 6); g.closePath(); g.fillStyle = p.form; g.fill();
        } else {
          g.arc(px, cy, 7, 0, Math.PI * 2); g.fillStyle = p.pass; g.fill();
        }
      }
    });
  }
}

export function download(name: string, data: Blob): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
