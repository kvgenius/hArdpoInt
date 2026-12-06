import { isEmbeddedHttpMode } from './api';

export const AVAILABLE_THEMES = [
  'blue-oval-theme',
  'bubblegum-theme',
  'commander-keen-theme',
  'electric-lime-theme',
  'flambeau-theme',
  'flambeau-inverse-theme',
  'green-acres-theme',
  'hacker-theme',
  'hawkeye-theme',
  'lava-theme',
  'merica-theme',
  'neon-theme',
  'red-barn-theme',
  'retrowave-theme',
] as const;

export type Theme = (typeof AVAILABLE_THEMES)[number];

export const THEME_LABELS: Record<Theme, string> = {
  'blue-oval-theme': 'Blue Oval',
  'bubblegum-theme': 'Bubblegum',
  'commander-keen-theme': 'Commander Keen',
  'electric-lime-theme': 'Electric Lime',
  'flambeau-theme': 'Flambeau',
  'flambeau-inverse-theme': 'Flambeau Inverse',
  'green-acres-theme': 'Green Acres',
  'hacker-theme': 'Hacker',
  'hawkeye-theme': 'Hawkeye',
  'lava-theme': 'Lava',
  'merica-theme': 'Merica',
  'neon-theme': 'Neon',
  'red-barn-theme': 'Red Barn',
  'retrowave-theme': 'Retrowave',
};

const DEFAULT_THEME: Theme = 'hacker-theme';
const STORAGE_KEY = 'hardpoint-theme';

export function getStoredTheme(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && AVAILABLE_THEMES.includes(stored as Theme)) {
      return stored as Theme;
    }
  } catch {
    // localStorage not available
  }
  return DEFAULT_THEME;
}

export function saveTheme(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // localStorage not available
  }
}

export function applyTheme(theme: Theme | null): void {
  const body = document.body;
  AVAILABLE_THEMES.forEach((t) => body.classList.remove(t));
  body.classList.add(theme ?? DEFAULT_THEME);
  applyReadableColors();
}

type Rgb = [number, number, number];

function rgbOf(value: string): Rgb | null {
  const m = value.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function luminance([r, g, b]: Rgb): number {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `fg` at `alpha` opacity laid over `bg`. */
function over(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  return [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha)) as Rgb;
}

/**
 * The vendored themes only define colours, so two pairings the app relies on can fall below WCAG AA
 * (4.5:1) in some themes: dimmed secondary text, and button labels on the primary action colour.
 * Pick values that pass for the active theme and expose them as CSS variables:
 *   --dim-opacity     how much a "muted" text may fade (1 = no fade when the theme has no room)
 *   --color-on-action label colour for .btn and other primary-action surfaces
 */
export function applyReadableColors(): void {
  const body = document.body;
  const cs = getComputedStyle(body);
  const read = (name: string) => rgbOf(cs.getPropertyValue(name));
  const text = read('--color-text');
  const bg = read('--color-bg');
  const card = read('--color-bg-hover');
  const action = read('--color-primary-action');
  const hover = read('--color-primary-action-hover');

  if (text && bg && card) {
    const surfaces = [bg, card];
    // A little headroom over 4.5 because some cards sit on a faint extra tint.
    const dim = [0.8, 0.85, 0.9, 0.95].find((o) => surfaces.every((s) => contrast(over(text, s, o), s) >= 4.8));
    body.style.setProperty('--dim-opacity', String(dim ?? 1));
  } else {
    body.style.removeProperty('--dim-opacity');
  }

  if (text && bg && action && hover) {
    // The resting button matters most; the hover shade is only a moment. Keep the theme's own text
    // colour when it reads on the resting button, otherwise take the candidate that does best there
    // (and, among those that pass, the one that also reads best on hover).
    const rest = (c: Rgb) => contrast(c, action);
    const score = (c: Rgb) => (rest(c) >= 4.6 ? 100 + contrast(c, hover) : rest(c));
    const best =
      rest(text) >= 4.6
        ? null
        : ([bg, [255, 255, 255], [0, 0, 0]] as Rgb[]).reduce((a, c) => (score(c) > score(a) ? c : a));
    if (best) body.style.setProperty('--color-on-action', `rgb(${best.join(', ')})`);
    else body.style.removeProperty('--color-on-action');
  } else {
    body.style.removeProperty('--color-on-action');
  }
}

export interface EmbedOptions {
  /** Theme forced by the host app (not persisted), or null to use the stored one. */
  theme: Theme | null;
  /** Host app supplies its own chrome: hide the title bar and the embed banner. */
  bare: boolean;
}

/**
 * A host app embedding this page over HTTP can pass `?theme=<name>&bare=1`
 * to match its own look. Ignored in the desktop window.
 */
export function getEmbedOptions(): EmbedOptions {
  if (!isEmbeddedHttpMode()) return { theme: null, bare: false };
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('theme');
  const name = raw && !raw.endsWith('-theme') ? `${raw}-theme` : raw;
  const theme = AVAILABLE_THEMES.includes(name as Theme) ? (name as Theme) : null;
  const bare = ['1', 'true'].includes(params.get('bare') ?? '');
  return { theme, bare };
}
