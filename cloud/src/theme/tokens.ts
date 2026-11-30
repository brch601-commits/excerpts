/**
 * Design tokens extracted from the dashboard reference image.
 *
 * Palette (light)
 *   page background        #F3F2F7  – soft lavender-grey behind everything
 *   card surface           #FFFFFF
 *   tinted card            #D8D0F9  – the highlighted "Total forms" card
 *   brand accent           #5436E8  – logo purple / progress ring stroke
 *   soft chip              #CFC5F6  – active quick-action tile & nav bubble
 *   text primary           #17151F
 *   text secondary         #6F6C80
 *   text tertiary          #9896A6
 *   ring track             #E7E3F3
 *   bottom nav pill        #1C1B23  – near-black floating pill
 *
 * Typography scale (SF / Roboto system font)
 *   display 28/700 · title 20/600 · heading 16/600 · body 15/400
 *   label 13/500 · caption 12/400 · micro 11/600 · metric 26/600
 *
 * Geometry
 *   card radius 24 · icon tile 44px circle · chip radius 18 · button radius 16
 *   page gutter 20 · card padding 18 · grid gap 12 · nav pill height 64
 */

export type ColorScheme = 'light' | 'dark';

export interface ThemeColors {
  background: string;
  surface: string;
  surfaceAlt: string;
  surfaceTint: string;
  surfaceTintStrong: string;
  accent: string;
  accentStrong: string;
  onAccent: string;
  chip: string;
  chipText: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  border: string;
  ringTrack: string;
  ringDark: string;
  navPill: string;
  navIcon: string;
  navActiveBg: string;
  navActiveIcon: string;
  danger: string;
  dangerSoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  overlay: string;
  inputBg: string;
  shadow: string;
}

export const lightColors: ThemeColors = {
  background: '#F3F2F7',
  surface: '#FFFFFF',
  surfaceAlt: '#F7F6FB',
  surfaceTint: '#D8D0F9',
  surfaceTintStrong: '#CBC0F6',
  accent: '#5436E8',
  accentStrong: '#4A2ED9',
  onAccent: '#FFFFFF',
  chip: '#CFC5F6',
  chipText: '#1F1538',
  text: '#17151F',
  textSecondary: '#6F6C80',
  textTertiary: '#9896A6',
  border: '#ECEAF3',
  ringTrack: '#E7E3F3',
  ringDark: '#1F1B2E',
  navPill: '#1C1B23',
  navIcon: '#F3F2F7',
  navActiveBg: '#CFC5F6',
  navActiveIcon: '#1C1B23',
  danger: '#E5484D',
  dangerSoft: '#FDE8E9',
  success: '#2BB673',
  successSoft: '#E3F6EC',
  warning: '#F5A524',
  warningSoft: '#FFF2DB',
  overlay: 'rgba(23, 21, 31, 0.45)',
  inputBg: '#F3F2F7',
  shadow: '#2A1F6B',
};

export const darkColors: ThemeColors = {
  background: '#0F0E14',
  surface: '#1A1922',
  surfaceAlt: '#211F2B',
  surfaceTint: '#2E2756',
  surfaceTintStrong: '#3A3169',
  accent: '#8C7BFF',
  accentStrong: '#A294FF',
  onAccent: '#0F0E14',
  chip: '#3A3169',
  chipText: '#ECE8FF',
  text: '#F3F2F7',
  textSecondary: '#A5A2B8',
  textTertiary: '#716E85',
  border: '#26242F',
  ringTrack: '#2C2A3A',
  ringDark: '#ECE8FF',
  navPill: '#23222B',
  navIcon: '#F3F2F7',
  navActiveBg: '#8C7BFF',
  navActiveIcon: '#0F0E14',
  danger: '#FF6B70',
  dangerSoft: '#3A1F22',
  success: '#4CD48F',
  successSoft: '#163327',
  warning: '#FFB84D',
  warningSoft: '#3A2E14',
  overlay: 'rgba(0, 0, 0, 0.6)',
  inputBg: '#23222B',
  shadow: '#000000',
};

export const radius = {
  card: 24,
  cardSm: 20,
  tile: 22,
  chip: 18,
  button: 16,
  input: 14,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  gutter: 20,
  cardPad: 18,
  gridGap: 12,
  navHeight: 64,
} as const;

export const typography = {
  display: { fontSize: 28, fontWeight: '700' as const, letterSpacing: -0.6, lineHeight: 34 },
  title: { fontSize: 20, fontWeight: '600' as const, letterSpacing: -0.3, lineHeight: 26 },
  heading: { fontSize: 16, fontWeight: '600' as const, letterSpacing: -0.2, lineHeight: 22 },
  body: { fontSize: 15, fontWeight: '400' as const, lineHeight: 21 },
  bodyStrong: { fontSize: 15, fontWeight: '600' as const, lineHeight: 21 },
  label: { fontSize: 13, fontWeight: '500' as const, lineHeight: 18 },
  caption: { fontSize: 12, fontWeight: '400' as const, lineHeight: 16 },
  micro: { fontSize: 11, fontWeight: '600' as const, lineHeight: 14 },
  metric: { fontSize: 26, fontWeight: '600' as const, letterSpacing: -0.8, lineHeight: 32 },
  metricUnit: { fontSize: 13, fontWeight: '400' as const, lineHeight: 18 },
  mono: { fontSize: 14, fontWeight: '600' as const, fontVariant: ['tabular-nums'] as const },
} as const;

export interface Theme {
  scheme: ColorScheme;
  colors: ThemeColors;
  radius: typeof radius;
  spacing: typeof spacing;
  typography: typeof typography;
}

export function buildTheme(scheme: ColorScheme): Theme {
  return {
    scheme,
    colors: scheme === 'dark' ? darkColors : lightColors,
    radius,
    spacing,
    typography,
  };
}

/** Folder colour-tags offered in the Notes module. */
export const folderPalette = [
  '#5436E8',
  '#2BB673',
  '#F5A524',
  '#E5484D',
  '#1FA2D9',
  '#D946A8',
  '#7C5A3A',
  '#4B5563',
] as const;
