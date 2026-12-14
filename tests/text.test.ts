import { describe, expect, it } from 'vitest';
import { badPlaceholders, codaOf, fillLine, particle } from '../src/sim/story/text';
import { josa } from '../src/game/ui/bag';

// 이름 → 끝소리 + 조사 (대사에는 받침 있는 쪽을 쓴다)
const TABLE: [string, 'none' | 'final' | 'rieul', Record<string, string>][] = [
  ['하루', 'none', { 이라: '라', 이: '가', 은: '는', 을: '를', 과: '와', 아: '야', 으로: '로', 이랑: '랑', 이에요: '예요', 이야: '야' }],
  ['재윤', 'final', { 이라: '이라', 이: '이', 은: '은', 을: '을', 과: '과', 아: '아', 으로: '으로', 이랑: '이랑', 이에요: '이에요', 이야: '이야' }],
  ['한울', 'rieul', { 이라: '이라', 이: '이', 을: '을', 아: '아', 으로: '로', 이에요: '이에요' }],
  ['ㅋㅋ', 'final', { 이라: '이라', 으로: '으로' }],
  ['ㅏ', 'none', { 이라: '라' }],
  ['Mia', 'none', { 이라: '라', 을: '를' }],
  ['Tom', 'final', { 이라: '이라', 으로: '으로' }],
  ['Paul', 'rieul', { 이라: '이라', 으로: '로' }],
  ['Jack', 'final', { 이: '이' }],
  ['Mark', 'none', { 이: '가' }],
  ['Kate', 'none', { 은: '는' }],
  ['Bob', 'final', { 을: '을' }],
  ['R2D2', 'none', { 이라: '라' }], // 이
  ['Agent7', 'rieul', { 으로: '로', 이라: '이라' }], // 칠
  ['Unit3', 'final', { 으로: '으로' }], // 삼
  ['K9', 'none', { 이: '가' }], // 구
  ['X10', 'final', { 이라: '이라' }], // 십
  ['0', 'final', { 이라: '이라' }], // 영
  ['8', 'rieul', { 으로: '로' }], // 팔
];

describe('조사 자동 선택', () => {
  for (const [name, coda, ps] of TABLE) {
    it(`${name}: 끝소리 ${coda}`, () => {
      expect(codaOf(name)).toBe(coda);
      for (const [written, want] of Object.entries(ps)) expect(particle(name, written), `${name}+${written}`).toBe(want);
    });
  }
  it('받침 없는 쪽으로 써도 같은 결과(가·는·를·와·로·예요)', () => {
    expect(particle('재윤', '가')).toBe('이');
    expect(particle('하루', '를')).toBe('를');
    expect(particle('재윤', '로')).toBe('으로');
    expect(particle('재윤', '예요')).toBe('이에요');
  });
  it('가방·꾸미기 문구 도우미도 같은 규칙(ㄹ받침 → 로)', () => {
    expect(josa('칼', '으로', '로')).toBe('칼로');
    expect(josa('나무 마루', '으로', '로')).toBe('나무 마루로');
    expect(josa('빵', '을', '를')).toBe('빵을');
  });
});

describe('대사 치환 문법', () => {
  it('두부 영감 대사: 받침 있는 이름', () => {
    expect(fillLine('{hero|이라}. 바다에서 건진 것치곤 멀쩡한 이름이군.', '재윤', 'm')).toBe('재윤이라. 바다에서 건진 것치곤 멀쩡한 이름이군.');
    expect(fillLine('{hero|이라}. 바다에서 건진 것치곤 멀쩡한 이름이군.', '하루', 'm')).toBe('하루라. 바다에서 건진 것치곤 멀쩡한 이름이군.');
  });
  it('잘못된 표시를 잡는다', () => {
    expect(badPlaceholders('{hero|이라} {gender|총각|아가씨} {gender|형|누나|이}')).toEqual([]);
    expect(badPlaceholders('{총각|아가씨}')).toEqual(['{총각|아가씨}']);
    expect(badPlaceholders('{name}')).toEqual(['{name}']);
    expect(badPlaceholders('{hero|zz}')).toEqual(['{hero|zz}']);
    expect(badPlaceholders('{hero')).toHaveLength(1);
  });
});
