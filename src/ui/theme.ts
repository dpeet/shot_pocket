// Design tokens, dark-first: the E1 elevation scale and its values come from the design audit (docs/research/design-audit-2026-10-09.md); the older
// canvas Spec.dc.html colours survive only where the audit is silent.
import { useColorScheme } from 'react-native';
import { useAppearanceMode, type AppearanceMode } from '../storage/appearanceMode';

export type Tokens = {
  /** E1 elevation scale (design audit 2026-10-09). L0 ground: screen and list rows. */
  bg: string;
  /** L1: Event and overview cards, meta band, tab bar. */
  surface: string;
  /** L2 floating chrome: filter panel, sheets. */
  chrome: string;
  /** L3 floating object: the toast. The gear and viewer round buttons use `circle` instead, and the Waiting pill sits on `surface` for its text contrast. */
  floating: string;
  /** Segmented tracks, unselected chips, switch off, pressed surfaces. */
  fill: string;
  /** Fill of the round icon buttons (gear, viewer close and tag): `fill` plus the L3 rim on dark, white plus the L3 shadow on light. */
  circle: string;
  /** What a control resting on `fill` presses to (Press, Segmented). A step from `fill` of 1.38:1 dark, 1.27:1 light; `line` was only 1.11:1 from fill on dark. */
  pressed: string;
  /** Old name for `fill` (E1 mapping: the old `raised` was the lifted step, which `fill` now is); new code uses `fill` or `floating`. */
  raised: string;
  line: string;
  /** Row dividers, inset 0.5 pt. Unchanged role under E1; only its warmth moved. */
  hairline: string;
  /**
   * Multi-layer `boxShadow` stacks per level (outer shadows plus the dark inset top rim). L0 has none. Dark lifts by a lighter tone and a
   * 0.5-1 pt white rim because a black shadow is invisible on a near-black ground; light has no tone to spare, so it carries elevation by shadow.
   */
  shadowSurface: string;
  shadowChrome: string;
  shadowFloating: string;
  /** L4, the Shuffle FAB. */
  shadowFab: string;
  text: string;
  textMuted: string;
  accent: string;
  accentInk: string;
  accentText: string;
  later: string;
  /** Ink on the `later` swipe fill. */
  laterInk: string;
  danger: string;
  /** Ink on the `danger` swipe fill. */
  dangerInk: string;
  /** The swipe Edit button's fill and its ink (`ItemRow`'s editTint rule: `line` on dark, muted on light, where `line` is near-white). */
  editFill: string;
  editInk: string;
  dangerFill: string;
  dangerText: string;
  ringIdle: string;
  scrim: string;
};

// hairline (both schemes: a warm sibling of the old value, because the audit specifies no hairline), ringIdle, dangerText and scrim are canvas colours the spec table omits; their light values are plan additions.
export const darkTokens: Tokens = {
  bg: '#0C0B09',
  surface: '#1B1916',
  chrome: '#252421',
  floating: '#302F2C',
  fill: '#383633',
  raised: '#383633',
  circle: '#383633',
  pressed: '#4D4B47',
  line: '#3E3D3A',
  hairline: '#2B2926',
  shadowSurface: 'inset 0 0.5px 0 0 rgba(255,255,255,0.05)',
  shadowChrome: 'inset 0 0.5px 0 0 rgba(255,255,255,0.07), 0 -4px 16px 0 rgba(0,0,0,0.5)',
  shadowFloating: 'inset 0 1px 0 0 rgba(255,255,255,0.08), 0 0 0 0.5px rgba(255,255,255,0.08), 0 4px 12px 0 rgba(0,0,0,0.5)',
  shadowFab: '0 0 0 0.5px rgba(255,255,255,0.12), 0 6px 16px 0 rgba(0,0,0,0.6)',
  text: '#F2F0EA',
  // DP2: #ABA69C was under the APCA label floor (Lc 52-54) for 11-12 pt labels; this is Lc 61.5-64.
  textMuted: '#BDB8AE',
  accent: '#D9B95B',
  accentInk: '#141006',
  accentText: '#D9B95B',
  later: '#8DB8F2',
  laterInk: '#0B1A2E',
  danger: '#FF7A6B',
  dangerInk: '#1A0603',
  editFill: '#3E3D3A',
  editInk: '#F2F0EA',
  dangerFill: '#6B1F17',
  dangerText: '#FFE9E5',
  ringIdle: '#6E6E6E',
  scrim: 'rgba(0,0,0,0.6)',
};

export const lightTokens: Tokens = {
  bg: '#F4F2EE',
  surface: '#FFFFFF',
  chrome: '#FFFFFF',
  floating: '#FFFFFF',
  fill: '#E8E6E2',
  raised: '#E8E6E2',
  circle: '#FFFFFF',
  pressed: '#D0CDC7',
  line: '#D3D1CD',
  hairline: '#D0CEC8',
  shadowSurface: '0 0 0 0.5px rgba(0,0,0,0.06), 0 1px 2px 0 rgba(0,0,0,0.05)',
  shadowChrome: '0 -1px 0 0 rgba(0,0,0,0.06), 0 -4px 16px 0 rgba(0,0,0,0.06)',
  shadowFloating: '0 1px 2px 0 rgba(0,0,0,0.08), 0 4px 12px 0 rgba(0,0,0,0.1)',
  shadowFab: '0 2px 4px 0 rgba(0,0,0,0.12), 0 8px 24px 0 rgba(0,0,0,0.16)',
  text: '#1A1A1A',
  textMuted: '#5C5850',
  accent: '#D9B95B',
  accentInk: '#141006',
  accentText: '#7A5F12',
  later: '#2459A8',
  laterInk: '#FFFFFF',
  danger: '#B3261E',
  dangerInk: '#FFFFFF',
  editFill: '#5C5850',
  editInk: '#FFFFFF',
  dangerFill: '#B3261E',
  dangerText: '#FFE9E5',
  // R1: #A8A49B was 2.4:1, under WCAG 1.4.11's 3:1 for a non-text mark.
  ringIdle: '#8D8980',
  scrim: 'rgba(0,0,0,0.35)',
};

export type Scheme = 'dark' | 'light';

/** Dark is the designed default, so a null OS scheme (not yet resolved) renders dark. An explicit Appearance choice beats the OS. */
export function resolveScheme(mode: AppearanceMode, os: string | null | undefined): Scheme {
  if (mode === 'light' || mode === 'dark') return mode;
  return os === 'light' ? 'light' : 'dark';
}

// Reads the stored choice itself instead of relying on Appearance.setColorScheme alone, so the very first render is already right
// (no flash of the OS scheme) and a store change re-themes in the same render pass.
export function useTheme(): { t: Tokens; scheme: Scheme } {
  const [mode] = useAppearanceMode();
  const scheme = resolveScheme(mode, useColorScheme());
  return { t: scheme === 'light' ? lightTokens : darkTokens, scheme };
}

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 24, xxxl: 32 } as const;
export const radii = { chip: 22, tile: 10, input: 12, card: 14, button: 16, sheet: 14 } as const;

export const type: Record<
  'largeTitle' | 'viewerCue' | 'primaryButton' | 'rowLabel' | 'body' | 'meta' | 'tab',
  { fontSize: number; fontWeight: '500' | '600' | '700' }
> = {
  largeTitle: { fontSize: 34, fontWeight: '700' },
  viewerCue: { fontSize: 20, fontWeight: '500' },
  primaryButton: { fontSize: 19, fontWeight: '700' },
  rowLabel: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 15, fontWeight: '500' },
  meta: { fontSize: 13, fontWeight: '500' },
  tab: { fontSize: 11, fontWeight: '600' },
};

export const MIN_TARGET = 44;
export const ROW_MIN_HEIGHT = 64;
export const VIEWER_CHECK_SIZE = 68;
