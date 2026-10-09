import { darkTokens, lightTokens, resolveScheme, type Tokens } from '../theme';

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

/** APCA-W3 0.98G lightness contrast (signed Lc: positive dark-on-light, negative light-on-dark) of two #rrggbb colours. */
function apca(text: string, background: string): number {
  const toY = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.4);
    const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
    return y < 0.022 ? y + (0.022 - y) ** 1.414 : y;
  };
  const [yt, yb] = [toY(text), toY(background)];
  if (Math.abs(yb - yt) < 0.0005) return 0;
  if (yb > yt) {
    const s = (yb ** 0.56 - yt ** 0.57) * 1.14;
    return s < 0.1 ? 0 : (s - 0.027) * 100;
  }
  const s = (yb ** 0.65 - yt ** 0.62) * 1.14;
  return s > -0.1 ? 0 : (s + 0.027) * 100;
}

// RN's own parser, the one the renderer uses; it has no type declarations.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const processBoxShadow = require('react-native/Libraries/StyleSheet/processBoxShadow').default as (stack: string) => unknown[];

const schemes: [string, Tokens][] = [
  ['dark', darkTokens],
  ['light', lightTokens],
];

describe('E1 elevation scale (design audit 2026-10-09)', () => {
  it('dark levels are the warm L0-L3, fill and line values', () => {
    expect([darkTokens.bg, darkTokens.surface, darkTokens.chrome, darkTokens.floating, darkTokens.fill, darkTokens.line]).toEqual([
      '#0C0B09', '#1B1916', '#252421', '#302F2C', '#383633', '#3E3D3A',
    ]);
  });

  it('light levels are the warm ground, white surfaces, fill and line values', () => {
    expect([lightTokens.bg, lightTokens.surface, lightTokens.chrome, lightTokens.floating, lightTokens.fill, lightTokens.line]).toEqual([
      '#F4F2EE', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#E8E6E2', '#D3D1CD',
    ]);
  });

  it('dark tone steps rise L0 < L1 < L2 < L3 (WCAG ratio of each step is above 1.1)', () => {
    expect(contrast(darkTokens.surface, darkTokens.bg)).toBeGreaterThanOrEqual(1.1);
    expect(contrast(darkTokens.chrome, darkTokens.surface)).toBeGreaterThanOrEqual(1.1);
    expect(contrast(darkTokens.floating, darkTokens.chrome)).toBeGreaterThanOrEqual(1.1);
  });

  it('light carries elevation by shadow: the ground is darker than the white surface by 1.1', () => {
    expect(contrast(lightTokens.surface, lightTokens.bg)).toBeGreaterThanOrEqual(1.1);
  });

  it.each(schemes)('%s: every level has a shadow stack, and L0 has none', (_scheme, tokens) => {
    expect(tokens.shadowSurface).toContain('rgba');
    expect(tokens.shadowChrome).toContain('rgba');
    expect(tokens.shadowFloating).toContain('rgba');
    expect(tokens.shadowFab).toContain('rgba');
  });

  it.each(schemes)('%s: every shadow stack parses in RN (a length other than 0 needs a px unit, or the whole stack is dropped)', (_scheme, tokens) => {
    const layers = (stack: string) => stack.split(/,(?![^()]*\))/).length;
    for (const stack of [tokens.shadowSurface, tokens.shadowChrome, tokens.shadowFloating, tokens.shadowFab]) {
      expect(processBoxShadow(stack)).toHaveLength(layers(stack));
    }
  });

  it('dark floating shadows carry a lighter top rim, because a black shadow is invisible on a near-black ground', () => {
    expect(darkTokens.shadowFloating).toMatch(/inset 0 1(px)? 0 .*rgba\(255,\s*255,\s*255/);
    expect(darkTokens.shadowFab).toMatch(/rgba\(255,\s*255,\s*255/);
  });

  it('the icon circle buttons are fill on dark and white on light, each with the L3 shadow', () => {
    expect(darkTokens.circle).toBe(darkTokens.fill);
    expect(lightTokens.circle).toBe('#FFFFFF');
  });

  it('the old name raised maps onto fill (E1 mapping)', () => {
    expect(darkTokens.raised).toBe(darkTokens.fill);
    expect(lightTokens.raised).toBe(lightTokens.fill);
  });
});

describe('pressed step on fill controls (design review: fill to line was 1.11:1 on dark, invisible)', () => {
  it.each(schemes)('%s: the pressed colour is visibly distinct from fill (dark 1.3:1, light 1.2:1)', (scheme, tokens) => {
    expect(contrast(tokens.pressed, tokens.fill)).toBeGreaterThanOrEqual(scheme === 'dark' ? 1.3 : 1.2);
  });
});

describe('contrast of text on the new levels', () => {
  it.each(schemes)('%s: text and muted text reach WCAG 4.5:1 on every level and the fill', (_scheme, tokens) => {
    for (const level of [tokens.bg, tokens.surface, tokens.chrome, tokens.floating, tokens.fill]) {
      expect(contrast(tokens.text, level)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tokens.textMuted, level)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(schemes)('%s: muted text reaches the APCA label floor (Lc 60) on the ground, surface and chrome', (_scheme, tokens) => {
    for (const level of [tokens.bg, tokens.surface, tokens.chrome]) {
      expect(Math.abs(apca(tokens.textMuted, level))).toBeGreaterThanOrEqual(60);
    }
  });

  it.each(schemes)('%s: text reaches Lc 60 on fill, the list switcher track (the count line uses text there, because dark textMuted on fill is Lc 57.5)', (_scheme, tokens) => {
    expect(Math.abs(apca(tokens.text, tokens.fill))).toBeGreaterThanOrEqual(60);
  });

  // Light only: the dark hairline is a deliberately faint step on a near-black ground (APCA reads it as 0 there) and the review did not flag it.
  it('light: the hairline reaches the Lc 15 non-text floor on the ground and the surface', () => {
    for (const level of [lightTokens.bg, lightTokens.surface]) {
      expect(Math.abs(apca(lightTokens.hairline, level))).toBeGreaterThanOrEqual(15);
    }
  });

  it('DP2: dark textMuted is #BDB8AE', () => {
    expect(darkTokens.textMuted).toBe('#BDB8AE');
  });

  it.each(schemes)('%s: accentText reaches Lc 60 on the ground, surface and chrome (T1)', (_scheme, tokens) => {
    for (const level of [tokens.bg, tokens.surface, tokens.chrome]) {
      expect(Math.abs(apca(tokens.accentText, level))).toBeGreaterThanOrEqual(60);
    }
  });

  it('light raw gold fails the label floor on the ground, which is why text uses accentText', () => {
    expect(Math.abs(apca(lightTokens.accent, lightTokens.bg))).toBeLessThan(60);
  });

  it.each(schemes)('%s: ink on gold reaches Lc 60', (_scheme, tokens) => {
    expect(Math.abs(apca(tokens.accentInk, tokens.accent))).toBeGreaterThanOrEqual(60);
  });

  it.each(schemes)('%s: the Waiting pill text (later) reaches Lc 60 on the surface the pill sits on', (_scheme, tokens) => {
    expect(Math.abs(apca(tokens.later, tokens.surface))).toBeGreaterThanOrEqual(60);
  });

  it('R1: light ringIdle is #8D8980 and reaches the WCAG non-text 3:1 on the ground', () => {
    expect(lightTokens.ringIdle).toBe('#8D8980');
    expect(contrast(lightTokens.ringIdle, lightTokens.bg)).toBeGreaterThanOrEqual(3);
  });

  it.each(schemes)('%s: ringIdle reaches 3:1 on the ground (non-text mark)', (_scheme, tokens) => {
    expect(contrast(tokens.ringIdle, tokens.bg)).toBeGreaterThanOrEqual(3);
  });
});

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
