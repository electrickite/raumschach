/** Checks the colour tokens in app.css against the project's minimum contrast ratios. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const css = fs.readFileSync(new URL('../client/css/app.css', import.meta.url), 'utf8');
const tokens = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
const [lightBlock, darkBlock] = [...css.matchAll(/:root \{([^}]*)\}/g)].map((match) => tokens(match[1]));
const schemes = { light: lightBlock, dark: { ...lightBlock, ...darkBlock } };

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const value = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

const CELLS = ['cell-light', 'cell-dark', 'cell-a', 'cell-b', 'cell-c', 'cell-d', 'mark-selected', 'mark-last', 'mark-check'];
const TEXT = [
  ...['text', 'muted', 'accent', 'danger', 'success'].flatMap((name) => [[name, 'background'], [name, 'surface']]),
  ['on-accent', 'accent'],
  ['on-danger', 'danger'],
];
const GRAPHICS = [
  ['border', 'background'], ['border', 'surface'], ['focus', 'background'], ['focus', 'surface'],
  ['cell-light', 'cell-dark'], ['cell-a', 'cell-b'], ['cell-a', 'cell-c'], ['cell-d', 'cell-b'], ['cell-d', 'cell-c'],
  ['mark-last-line', 'mark-last'], ['mark-move', 'mark-line'], ['mark-preview', 'mark-line'],
];

/** Distance in the OKLab colour space, where 0.02 is about the smallest visible difference. */
const difference = (a, b) => {
  const lab = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const value = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0815 * bl);
    const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * bl);
    const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * bl);
    return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
  };
  return Math.hypot(...lab(a).map((value, i) => value - lab(b)[i]));
};

test('the four cell colours differ clearly from each other', () => {
  const cells = ['cell-a', 'cell-b', 'cell-c', 'cell-d'];
  for (const a of cells) {
    for (const b of cells.slice(cells.indexOf(a) + 1)) {
      assert.ok(difference(lightBlock[a], lightBlock[b]) > 0.12, `${a} and ${b}`);
    }
  }
});

for (const [scheme, colors] of Object.entries(schemes)) {
  const check = (pairs, minimum) => {
    for (const [a, b] of pairs) {
      const ratio = contrast(colors[a], colors[b]);
      assert.ok(ratio >= minimum, `${a} on ${b}: ${ratio.toFixed(2)} is below ${minimum}`);
    }
  };
  test(`${scheme} scheme: text is at least 4.5:1`, () => check(TEXT, 4.5));
  test(`${scheme} scheme: borders and marks are at least 3:1`, () => check(GRAPHICS, 3));
  test(`${scheme} scheme: every piece stands out on every cell`, () => {
    for (const cell of CELLS) {
      for (const piece of ['piece-white', 'piece-black']) {
        const best = Math.max(contrast(colors[piece], colors[cell]), contrast(colors[`${piece}-line`], colors[cell]));
        assert.ok(best >= 3, `${piece} on ${cell}: ${best.toFixed(2)}`);
      }
    }
  });
}
