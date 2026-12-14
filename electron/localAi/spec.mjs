// PC 사양 판정(순수). 기준은 "너무 느리거나 안 들어가는 PC에 미리 알린다" 수준이다.
// 막는 것(block)은 디스크 부족·지원 안 되는 Windows뿐이고, 나머지는 경고(warn)만 한다(설치는 플레이어가 고른다).
// 기준 근거: docs/LOCAL_AI.md "사양 기준".
import { DEFAULT_MODEL, OLLAMA_INSTALLER } from './policy.mjs';

const GB = 1024 ** 3;

export const SPEC_RULES = Object.freeze({
  /** 이보다 적으면 모델(약 6GB)과 게임이 함께 메모리에 못 올라가 매우 느리거나 실패 */
  ramBadGB: 8,
  /** 이보다 적으면 동작은 하지만 다른 프로그램과 겹치면 느림 */
  ramOkGB: 16,
  /** 전용 GPU 메모리가 이 이상이면 모델 대부분을 GPU에 올린다 */
  vramGoodGB: 6,
  /** 디스크 여유분(임시 파일·로그) */
  diskMarginGB: 2,
  /** Windows 10 22H2 = 빌드 19045 (Ollama 공식 요구) */
  minWinBuild: 19045,
});

/** 필요한 디스크(바이트). 이미 설치된 것은 빼고 센다 */
export function requiredDiskBytes({ ollamaInstalled, modelPresent }) {
  let need = SPEC_RULES.diskMarginGB * GB;
  if (!ollamaInstalled) need += OLLAMA_INSTALLER.size + OLLAMA_INSTALLER.installedBytes;
  if (!modelPresent) need += DEFAULT_MODEL.bytes;
  return need;
}

const gb = (b) => Math.round((b / GB) * 10) / 10;

/**
 * @param {{ ramBytes: number, freeDiskBytes: number|null, gpus: {name: string, vramBytes: number|null}[], winBuild: number|null }} specs
 * @param {{ ollamaInstalled: boolean, modelPresent: boolean }} have
 * @returns {{ level: 'ok'|'warn'|'block', items: { key: string, level: 'ok'|'warn'|'block'|'info', text: string }[], needDiskBytes: number }}
 */
export function judgeSpecs(specs, have) {
  const items = [];
  const ram = gb(specs.ramBytes);
  if (ram < SPEC_RULES.ramBadGB) items.push({ key: 'ram', level: 'warn', text: `메모리 ${ram}GB: 로컬 AI에는 부족해. 대답이 아주 느리거나 실패할 수 있어(8GB 이상, 권장 16GB).` });
  else if (ram < SPEC_RULES.ramOkGB) items.push({ key: 'ram', level: 'warn', text: `메모리 ${ram}GB: 돌아가긴 하지만 다른 프로그램을 같이 켜면 느려질 수 있어(권장 16GB).` });
  else items.push({ key: 'ram', level: 'ok', text: `메모리 ${ram}GB: 충분해.` });

  const best = [...specs.gpus].filter((g) => g.vramBytes != null).sort((a, b) => b.vramBytes - a.vramBytes)[0];
  if (best && best.vramBytes >= SPEC_RULES.vramGoodGB * GB) {
    items.push({ key: 'gpu', level: 'ok', text: `그래픽 ${best.name}(${gb(best.vramBytes)}GB): 빠르게 대답할 수 있어.` });
  } else {
    const name = best?.name ?? specs.gpus[0]?.name;
    // 내장 그래픽·CPU로도 돈다(이 PC: 내장 그래픽 + 32GB에서 약 3초). 메모리가 적을 때만 경고
    const level = ram < SPEC_RULES.ramOkGB ? 'warn' : 'info';
    items.push({ key: 'gpu', level, text: `${name ? `그래픽 ${name}` : '그래픽 정보를 못 읽었어'}: 전용 그래픽 메모리가 넉넉하지 않아 CPU·내장 그래픽으로 돌아. 대답에 몇 초~십수 초 걸릴 수 있어.` });
  }

  const needDiskBytes = requiredDiskBytes(have);
  if (specs.freeDiskBytes == null) items.push({ key: 'disk', level: 'warn', text: `남은 디스크를 못 읽었어. 약 ${gb(needDiskBytes)}GB가 필요해.` });
  else if (specs.freeDiskBytes < needDiskBytes) items.push({ key: 'disk', level: 'block', text: `디스크가 부족해: 남은 ${gb(specs.freeDiskBytes)}GB, 필요 ${gb(needDiskBytes)}GB.` });
  else items.push({ key: 'disk', level: 'ok', text: `디스크 ${gb(specs.freeDiskBytes)}GB 남음(필요 ${gb(needDiskBytes)}GB).` });

  if (specs.winBuild != null && specs.winBuild < SPEC_RULES.minWinBuild) {
    items.push({ key: 'os', level: 'block', text: 'Windows 10 22H2 이상이 필요해. Windows 업데이트 후 다시 시도해 줘.' });
  }

  const level = items.some((i) => i.level === 'block') ? 'block' : items.some((i) => i.level === 'warn') ? 'warn' : 'ok';
  return { level, items, needDiskBytes };
}
