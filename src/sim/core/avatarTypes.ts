// 주인공 외모(성별·피부·머리·입은 옷). 그림 레이어는 src/game/avatar/(public/assets/avatar).
// 천로역정 1단계: 외모는 avatar.json의 default 한 벌로 고정(캐릭터 만들기·옷장은 걷어냄)

/** 대사 호칭만 바꾼다. 외모·옷은 성별과 상관없이 모두 고를 수 있다 */
export type Gender = 'm' | 'f';

export const CLOTHING_SLOTS = ['top', 'bottom', 'hat', 'shoes'] as const;
export type ClothingSlot = (typeof CLOTHING_SLOTS)[number];

/** 입은 옷(아이템 id). 모자만 null(안 씀)이 된다 */
export interface Outfit {
  top: string;
  bottom: string;
  hat: string | null;
  shoes: string;
}

/** 외모 한 벌(캐릭터 만들기에서 고르는 것) */
export interface AvatarLook {
  gender: Gender;
  /** src/content/avatar.json의 skins·hairStyles·hairColors id */
  skin: string;
  hairStyle: string;
  hairColor: string;
  outfit: Outfit;
}
