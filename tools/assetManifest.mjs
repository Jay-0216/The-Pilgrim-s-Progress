// 생성 에셋 캐시 무효화: public/assets 모든 파일의 내용 해시(sha1 앞 10자)를 src/content/assetVersion.json에 쓴다.
// 게임은 src/game/assetUrl.ts로 `?v=해시`를 붙여 요청한다. 맵 JSON(번들)과 타일셋 PNG가 어긋나게 캐시되는 것을 막는다.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
}

export function writeAssetManifest(root) {
  const assets = join(root, 'public', 'assets');
  // 그림(PNG)만 본다(tests/assetVersion.test.ts도 PNG만 본다)
  const entries = files(assets)
    .filter((f) => f.endsWith('.png'))
    .map((f) => [relative(assets, f).split(sep).join('/'), createHash('sha1').update(readFileSync(f)).digest('hex').slice(0, 10)])
    .sort(([a], [b]) => (a < b ? -1 : 1));
  writeFileSync(join(root, 'src', 'content', 'assetVersion.json'), JSON.stringify(Object.fromEntries(entries), null, 2) + '\n');
  return entries.length;
}

// 직접 실행(npm run assets)하면 매니페스트를 다시 쓴다
if (import.meta.url === `file://${process.argv[1]}`) {
  const n = writeAssetManifest(join(import.meta.dirname, '..'));
  console.log(`assetVersion.json: ${n}개`);
}
