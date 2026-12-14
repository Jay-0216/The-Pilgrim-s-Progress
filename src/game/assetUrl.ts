import manifest from '../content/assetVersion.json';

const VERSIONS: Readonly<Record<string, string>> = manifest;

/**
 * 생성 에셋 경로(assets/ 기준, 예: tilesets/village.png)에 내용 해시를 `?v=`로 붙인다.
 * 에셋을 다시 만들면 해시가 바뀌어 브라우저가 옛 그림을 캐시에서 쓰지 않는다(tools/assetManifest.mjs가 생성).
 */
export function assetUrl(path: string): string {
  const v = VERSIONS[path];
  return v ? `${path}?v=${v}` : path;
}
