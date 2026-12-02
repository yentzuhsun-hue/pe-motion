// 鏡頭打不開時的說明：每一種都要有可以照做的一句話，不把錯誤原文給學生看；存的鏡頭不在時改用預設鏡頭
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Camera } from './camera';
import { startHelp } from './cameraError';

const err = (name: string) => Object.assign(new Error('raw message'), { name });

describe('鏡頭打不開的說明', () => {
  it('依錯誤種類給不同的做法', () => {
    expect(startHelp(err('NotAllowedError')).title).toBe('請允許使用鏡頭');
    expect(startHelp(err('NotFoundError')).title).toBe('請接上鏡頭');
    expect(startHelp(err('NotReadableError')).title).toContain('其他正在用鏡頭的程式');
    expect(startHelp(err('CameraUnsupportedError')).title).toBe('請換瀏覽器打開');
    expect(startHelp(err('VideoFileError')).title).toBe('請換一支影片');
  });

  it('不認得的錯誤也有做法，而且不出現錯誤原文', () => {
    for (const e of [err('Whatever'), 'x', null, undefined]) {
      const h = startHelp(e);
      expect(h.hint).toContain('再試一次');
      expect(h.title + h.hint).not.toMatch(/raw message|失敗|無法/);
    }
  });
});

describe('開鏡頭', () => {
  afterEach(() => vi.unstubAllGlobals());
  const video = () => ({ play: async () => {} }) as unknown as HTMLVideoElement;
  const stream = { getVideoTracks: () => [{ getSettings: () => ({ frameRate: 30 }) }], getTracks: () => [] };

  it('設定裡存的鏡頭已經不在：改用預設鏡頭', async () => {
    const gum = vi.fn().mockRejectedValueOnce(err('OverconstrainedError')).mockResolvedValueOnce(stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: gum } });
    await new Camera(video()).start(1280, 720, 'old-cam');
    expect(gum).toHaveBeenCalledTimes(2);
    expect(gum.mock.calls[1][0].video.deviceId).toBeUndefined();
  });

  it('使用者不允許：不重複詢問，錯誤往外丟', async () => {
    const gum = vi.fn().mockRejectedValue(err('NotAllowedError'));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: gum } });
    await expect(new Camera(video()).start(1280, 720, 'cam')).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(gum).toHaveBeenCalledTimes(1);
  });
});
