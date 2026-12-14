import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { physicalCode } from '../src/settings/keymap';
import { HeldKeys, isAction } from '../src/game/input/keys';

// 회귀: code가 빈 오른쪽 Shift를 보내는 키보드(설정 화면에서 누르면 칸이 '—'가 되던 버그)
const ev = (type: string, init: { code: string; key: string; keyCode?: number }) =>
  Object.assign(new Event(type), { ctrlKey: false, metaKey: false, altKey: false }, init) as unknown as KeyboardEvent;
const bareShift = { code: '', key: 'Shift', keyCode: 16 };

beforeAll(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', { documentElement: { style: { setProperty() {} } } });
  for (const name of ['HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement']) vi.stubGlobal(name, class {});
});
afterAll(() => void vi.unstubAllGlobals());

describe('code 없는 오른쪽 Shift', () => {
  it('code가 있으면 그대로, 없으면 Shift만 오른쪽으로 본다', () => {
    expect(physicalCode({ code: 'ShiftLeft', key: 'Shift', keyCode: 16 })).toBe('ShiftLeft');
    expect(physicalCode(bareShift)).toBe('ShiftRight');
    expect(physicalCode({ code: '', key: 'Process', keyCode: 16 })).toBe('ShiftRight');
    expect(physicalCode({ code: '', key: 'Unidentified', keyCode: 0 })).toBe('');
  });

  it('누르는 동안 달리고, 떼면 멈춘다', () => {
    const held = new HeldKeys();
    expect(isAction(ev('keydown', bareShift), 'run')).toBe(true);
    window.dispatchEvent(ev('keydown', bareShift));
    expect(held.isDown('run')).toBe(true);
    window.dispatchEvent(ev('keyup', bareShift));
    expect(held.isDown('run')).toBe(false);
    held.destroy();
  });
});
