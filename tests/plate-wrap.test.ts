/** 手机竖排的元件铭牌说明：中英两种语言、两种皮肤都不伸出元件（插队修复顺带发现）。 */
import { describe, expect, it } from 'vitest';

import { GATE_TYPES } from '../src/engine/circuit';
import { LOCALES, SKINS, resolveText, type TextKey } from '../src/engine/gameState';
import { wrapPlate } from '../src/ui/circuit';

describe('竖排铭牌折行', () => {
  it('每种语言、皮肤、门型：最多三行，每行不超过 14 个字', () => {
    for (const locale of LOCALES) {
      for (const skin of SKINS) {
        for (const gate of GATE_TYPES) {
          const text = resolveText(`circuit.plate.${gate}` as TextKey, { locale, skin });
          const lines = wrapPlate(text);
          expect(lines.length, `${locale}/${skin}/${gate}`).toBeLessThanOrEqual(3);
          for (const line of lines) expect(line.length, `${locale}/${skin}/${gate}: ${line}`).toBeLessThanOrEqual(14);
          // 折行不丢字
          expect(lines.join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, ''));
        }
      }
    }
  });

  it('中文照旧在逗号处断成两行；英文按词折行', () => {
    expect(wrapPlate('两只脚都来电，才断电')).toEqual(['两只脚都来电，', '才断电']);
    expect(wrapPlate('Power cut only when both legs have power')).toEqual(['Power cut only', 'when both legs', 'have power']);
    expect(wrapPlate('No power in, power out')).toEqual(['No power in,', 'power out']);
  });
});
