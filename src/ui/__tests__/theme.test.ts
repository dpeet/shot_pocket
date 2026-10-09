import { darkTokens, lightTokens, resolveScheme } from '../theme';

/** WCAG 2.x relative luminance and contrast ratio of two #rrggbb colours. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('swipe drawer ink tokens', () => {
  it.each([
    ['dark', darkTokens],
    ['light', lightTokens],
  ])('%s: every drawer fill and its ink reach 4.5:1', (_scheme, tokens) => {
    expect(contrast(tokens.later, tokens.laterInk)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens.danger, tokens.dangerInk)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens.editFill, tokens.editInk)).toBeGreaterThanOrEqual(4.5);
  });

  it('the dark values are the canvas v13 inks', () => {
    expect(darkTokens.laterInk).toBe('#0B1A2E');
    expect(darkTokens.dangerInk).toBe('#1A0603');
    expect(darkTokens.editFill).toBe(darkTokens.line);
    expect(darkTokens.editInk).toBe(darkTokens.text);
  });

  it('light Edit takes the muted fill with white ink, because light `line` is near-white behind a white glyph', () => {
    expect(lightTokens.editFill).toBe(lightTokens.textMuted);
    expect(lightTokens.editInk).toBe('#FFFFFF');
  });
});

describe('resolveScheme (Appearance toggle)', () => {
  it.each([
    ['system', 'light', 'light'],
    ['system', 'dark', 'dark'],
    ['system', null, 'dark'],
    ['light', 'dark', 'light'],
    ['dark', 'light', 'dark'],
  ] as const)('%s with OS %s resolves to %s', (mode, os, expected) => {
    expect(resolveScheme(mode, os)).toBe(expected);
  });
});
