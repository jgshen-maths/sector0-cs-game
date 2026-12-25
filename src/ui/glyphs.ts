/**
 * 第四夜的十个方框字（WO-23 定稿字形，WO-24 挪到这里）：对讲台（交接本、拨号盘内圈、对照条）与
 * 守则夹 #04 第 4 页 018 的纸条共用同一套字形。四套皮肤 / 语言同形，不进字典。
 * 只画字形，不判断任何东西。
 */
import { DIAL_SIZE, GLYPHS, type GlyphId } from '../engine/radio';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * 十个方框字的笔画（24 × 24 的格子里，外框另画）。
 * 外框 + 点 / 竖 / 横 / 左斜 / 右斜 / 十字 / 叉 / 小方框 / 丁字 / 两竖。
 */
export const GLYPH_STROKES: Readonly<Record<GlyphId, string>> = {
  g0: 'M11 11h2v2h-2z',
  g1: 'M12 5v14',
  g2: 'M5 12h14',
  g3: 'M5 5L19 19',
  g4: 'M19 5L5 19',
  g5: 'M12 5v14M5 12h14',
  g6: 'M5 5L19 19M19 5L5 19',
  g7: 'M8 8h8v8h-8z',
  g8: 'M5 9h14M12 9v10',
  g9: 'M9 5v14M15 5v14',
};

export function glyphId(index: number): GlyphId {
  return GLYPHS[((index % DIAL_SIZE) + DIAL_SIZE) % DIAL_SIZE]!;
}

/** 一个方框字（外框 + 笔画）。`data-glyph` 只给 e2e 读，玩家看到的就是字形本身。 */
export function glyphNode(index: number, className = 'n4-glyph'): SVGSVGElement {
  const id = glyphId(index);
  const node = document.createElementNS(SVG_NS, 'svg');
  node.setAttribute('viewBox', '0 0 24 24');
  node.setAttribute('class', className);
  node.setAttribute('aria-hidden', 'true');
  node.dataset.glyph = id;
  const frame = document.createElementNS(SVG_NS, 'rect');
  for (const [k, v] of Object.entries({ x: 3, y: 3, width: 18, height: 18, class: 'n4-glyph-frame' })) frame.setAttribute(k, String(v));
  const stroke = document.createElementNS(SVG_NS, 'path');
  stroke.setAttribute('d', GLYPH_STROKES[id]);
  stroke.setAttribute('class', 'n4-glyph-stroke');
  node.append(frame, stroke);
  return node;
}
