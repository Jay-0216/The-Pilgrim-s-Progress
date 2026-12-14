import { filterInput } from '../../ai/inputFilter';

export const HERO_NAME_MAX = 8;

export type HeroNameResult = { ok: true; name: string } | { ok: false; message: string };

/** 한글(완성형·자모)·영문·숫자만. 공백·기호는 대사 치환과 UI를 깨뜨릴 수 있어 막는다 */
const ALLOWED = /^[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9]+$/;

/** 주인공 이름 검사. sim(명령 검증)과 이름 입력 UI(즉시 안내)가 같이 쓴다 */
export function validateHeroName(raw: string): HeroNameResult {
  return validateName(raw, HERO_NAME_MAX);
}

function validateName(raw: string, max: number): HeroNameResult {
  const name = raw.normalize('NFC').trim();
  if (!name) return { ok: false, message: '이름을 적어 줘.' };
  if ([...name].length > max) return { ok: false, message: `${max}자 이내로 정해 줘.` };
  if (!ALLOWED.test(name)) return { ok: false, message: '한글·영문·숫자만 쓸 수 있어.' };
  const filtered = filterInput(name);
  if (!filtered.ok) return { ok: false, message: '그 이름은 쓸 수 없어.' };
  return { ok: true, name };
}
