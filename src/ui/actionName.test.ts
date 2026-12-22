import { describe, expect, it } from 'vitest';
import { actionName } from './actionName';

const plain = (s: string) => s.replace(/<[^>]+>/g, '');
describe('動作名稱的排法', () => {
  it('括號裡的字縮小放後面，讀出來的文字和原來一樣', () => {
    const h = String(actionName('攻擊步伐（正面）'));
    expect(h).toContain('nm-sub');
    expect(plain(h)).toBe('攻擊步伐（正面）');
  });
  it('沒有括號就照原樣；匯入動作的名稱會跳脫', () => {
    expect(String(actionName('深蹲'))).toBe('深蹲');
    expect(String(actionName('<b>壞</b>（<i>x</i>）'))).not.toMatch(/<b>|<i>x/);
  });
});
