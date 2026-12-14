import { describe, expect, it } from 'vitest';
import manifest from '../src/content/assetVersion.json';
import { assetUrl } from '../src/game/assetUrl';

// 프로젝트에 node 타입이 없어 fs 대신 Vite glob으로 읽는다(PNG는 base64 data URL, 코드는 원문)
const PNGS = import.meta.glob('../public/assets/**/*.png', { query: '?inline', import: 'default', eager: true }) as Record<string, string>;
const GAME_SOURCES = import.meta.glob('../src/game/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

async function sha1Prefix(dataUrl: string): Promise<string> {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 10);
}

describe('생성 에셋 캐시 무효화', () => {
  it('매니페스트가 public/assets의 모든 파일과 내용 해시가 일치한다(npm run assets 뒤 커밋 누락 방지)', async () => {
    const actual: Record<string, string> = {};
    for (const [path, url] of Object.entries(PNGS)) actual[path.replace('../public/assets/', '')] = await sha1Prefix(url);
    expect(Object.keys(actual).length).toBeGreaterThan(50);
    // glob으로는 PNG만 읽을 수 있어 매니페스트의 PNG 항목만 비교한다(생성기는 영상 등 다른 파일도 해시한다)
    const pngs = Object.fromEntries(Object.entries(manifest).filter(([k]) => k.endsWith('.png')));
    expect(pngs).toEqual(actual);
  });
  it('assetUrl은 해시를 ?v=로 붙이고, 매니페스트에 없는 파일은 그대로', () => {
    const [path, hash] = Object.entries(manifest as Record<string, string>)[0]!;
    expect(assetUrl(path)).toBe(`${path}?v=${hash}`);
    expect(assetUrl('nope/missing.png')).toBe('nope/missing.png');
  });
  it('게임 코드의 PNG 경로는 모두 assetUrl을 거친다(옛 그림 캐시 방지)', () => {
    const bad: string[] = [];
    for (const [file, src] of Object.entries(GAME_SOURCES))
      src.split('\n').forEach((line, i) => {
        if (/\.png[`'"]/.test(line) && !line.includes('assetUrl(')) bad.push(`${file}:${i + 1}`);
      });
    expect(Object.keys(GAME_SOURCES).length).toBeGreaterThan(20);
    expect(bad).toEqual([]);
  });
});
