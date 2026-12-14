/** 동료 따라오기(systems/party.ts): 주인공이 지나온 자리(최신이 앞). 따라오는 동료가 있을 때만 있다 */
export interface PartyState {
  map: string;
  trail: { x: number; y: number }[];
}
