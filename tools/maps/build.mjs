// 지역 맵 생성: tools/maps/regions/*.mjs의 설계 → src/content/maps/<id>.json. 실행: npm run maps
// 맵은 손으로 고치지 않는다(CLAUDE.md). 설계를 고치고 다시 실행한다.
import { writeFileSync } from 'node:fs';
import { buildMap } from './lib.mjs';
import ch1 from './regions/ch1.mjs';
import ch2 from './regions/ch2.mjs';
import ch3 from './regions/ch3.mjs';
import ch4 from './regions/ch4.mjs';

const specs = [...ch1, ...ch2, ...ch3, ...ch4];
const ids = new Set();
for (const spec of specs) {
  if (ids.has(spec.id)) throw new Error(`맵 id 중복 ${spec.id}`);
  ids.add(spec.id);
  const map = buildMap(spec);
  writeFileSync(new URL(`../../src/content/maps/${spec.id}.json`, import.meta.url), JSON.stringify(map));
  console.log(`${spec.id}.json ${map.width}x${map.height}`);
}
