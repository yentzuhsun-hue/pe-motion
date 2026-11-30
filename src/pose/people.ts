// 負責：多人時跨幀維持身分（接力：傳棒者、接棒者），並依動作定義把人對應到角色。
// 做法：每幀用髖部中點的畫面位置，跟上一幀的人兩兩比距離，近的配在一起（只有兩三個人，貪婪配對就夠）。
// 角色在兩個人都第一次出現時決定一次，之後跟著身分走，不會因為兩人交錯就對調（除非兩人重疊到配錯）。
// 不負責：偵測（landmarker.ts）、計算（rules/）。

import { LANDMARK_INDEX } from './landmarks';
import type { PersonPose } from './landmarker';

export interface Track { id: number; pose: PersonPose; hip: { x: number; y: number }; size: number; lastSeen: number }

const hipOf = (p: PersonPose) => {
  const a = p.image[LANDMARK_INDEX.left_hip], b = p.image[LANDMARK_INDEX.right_hip];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
};
/** 人在畫面中的大小：肩中點到髖中點的長度（正規化座標）；越大代表離鏡頭越近 */
const sizeOf = (p: PersonPose) => {
  const I = LANDMARK_INDEX, im = p.image;
  const sx = (im[I.left_shoulder].x + im[I.right_shoulder].x) / 2, sy = (im[I.left_shoulder].y + im[I.right_shoulder].y) / 2;
  const h = hipOf(p);
  return Math.hypot(sx - h.x, sy - h.y);
};

export type RoleAssign = 'nearFirst' | 'farFirst' | 'leftFirst' | 'rightFirst';

export class PeopleTracker {
  private tracks: Track[] = [];
  private nextId = 1;
  private roleOf = new Map<number, string>();

  constructor(private roles: string[] = [], private assign: RoleAssign = 'nearFirst', private dropMs = 1000, private maxJump = 0.25) {}

  reset(): void { this.tracks = []; this.roleOf.clear(); this.nextId = 1; }

  update(people: PersonPose[], t: number): Track[] {
    const cand = people.map((p) => ({ pose: p, hip: hipOf(p), size: sizeOf(p) }));
    const used = new Set<number>();
    // 先用舊的身分配對（由近到遠）
    const pairs: { ti: number; ci: number; d: number }[] = [];
    this.tracks.forEach((tr, ti) => cand.forEach((c, ci) => pairs.push({ ti, ci, d: Math.hypot(tr.hip.x - c.hip.x, tr.hip.y - c.hip.y) })));
    pairs.sort((a, b) => a.d - b.d);
    const doneT = new Set<number>();
    for (const p of pairs) {
      if (doneT.has(p.ti) || used.has(p.ci) || p.d > this.maxJump) continue;
      const tr = this.tracks[p.ti], c = cand[p.ci];
      tr.pose = c.pose; tr.hip = c.hip; tr.size = c.size; tr.lastSeen = t;
      doneT.add(p.ti); used.add(p.ci);
    }
    cand.forEach((c, ci) => { if (!used.has(ci)) this.tracks.push({ id: this.nextId++, ...c, lastSeen: t }); });
    this.tracks = this.tracks.filter((tr) => t - tr.lastSeen <= this.dropMs);
    this.assignRoles(t);
    return this.tracks.filter((tr) => tr.lastSeen === t);
  }

  private assignRoles(t: number): void {
    if (!this.roles.length) return;
    // 角色有人失蹤太久就重新分配
    for (const [id] of this.roleOf) if (!this.tracks.some((tr) => tr.id === id)) this.roleOf.clear();
    const now = this.tracks.filter((tr) => tr.lastSeen === t);
    if (this.roleOf.size === 0 && now.length >= this.roles.length) {
      const key = (tr: Track) => this.assign === 'nearFirst' ? -tr.size : this.assign === 'farFirst' ? tr.size : this.assign === 'leftFirst' ? tr.hip.x : -tr.hip.x;
      [...now].sort((a, b) => key(a) - key(b)).slice(0, this.roles.length).forEach((tr, i) => this.roleOf.set(tr.id, this.roles[i]));
    }
  }

  /** 角色 → 這一幀的姿勢（看不到的角色不會出現） */
  byRole(t: number): Record<string, PersonPose> {
    const out: Record<string, PersonPose> = {};
    for (const tr of this.tracks) {
      const r = this.roleOf.get(tr.id);
      if (r && tr.lastSeen === t) out[r] = tr.pose;
    }
    return out;
  }

  get active(): Track[] { return this.tracks; }
}
