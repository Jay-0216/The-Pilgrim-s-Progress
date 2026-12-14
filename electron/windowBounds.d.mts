export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export declare const MIN_VISIBLE: { width: number; height: number };
export declare function isVisibleOnSomeDisplay(bounds: Rect, workAreas: readonly Rect[]): boolean;
export declare function ensureOnScreen(bounds: Rect, workAreas: readonly Rect[], primary: Rect): Rect;
