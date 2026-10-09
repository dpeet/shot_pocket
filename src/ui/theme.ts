// Design tokens from the canvas Spec.dc.html (plan "Design tokens and interaction details"), dark-first.
import { useColorScheme } from 'react-native';
import { useAppearanceMode, type AppearanceMode } from '../storage/appearanceMode';

export type Tokens = {
  bg: string;
  surface: string;
  raised: string;
  line: string;
  hairline: string;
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

// hairline, ringIdle, dangerText and scrim are canvas colours the spec table omits; their light values are plan additions.
export const darkTokens: Tokens = {
  bg: '#0B0B0B',
  surface: '#161616',
  raised: '#222222',
  line: '#3A3A3A',
  hairline: '#2A2A2A',
  text: '#F2F0EA',
  textMuted: '#ABA69C',
  accent: '#D9B95B',
  accentInk: '#141006',
  accentText: '#D9B95B',
  later: '#8DB8F2',
  laterInk: '#0B1A2E',
  danger: '#FF7A6B',
  dangerInk: '#1A0603',
  editFill: '#3A3A3A',
  editInk: '#F2F0EA',
  dangerFill: '#6B1F17',
  dangerText: '#FFE9E5',
  ringIdle: '#6E6E6E',
  scrim: 'rgba(0,0,0,0.6)',
};

export const lightTokens: Tokens = {
  bg: '#FAFAF7',
  surface: '#FFFFFF',
  raised: '#EFEFEA',
  line: '#D9D9D2',
  hairline: '#D9D9D2',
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
  ringIdle: '#A8A49B',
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
