// Thema-systeem: elk thema definieert dezelfde CSS-variabelen als :root (dark = default).
// applyTheme zet data-theme op <html> en bewaart de keuze in localStorage.

export interface ThemeDef {
  label: string;
  vars: Record<string, string>;
}

export const THEME_NAMES = ["dark", "light"] as const;
export type ThemeName = (typeof THEME_NAMES)[number];

export const THEMES: Record<ThemeName, ThemeDef> = {
  dark: {
    label: "Dark",
    vars: {
      "--bg": "#1a1a1f",
      "--bg-panel": "#232329",
      "--bg-hover": "#2e2e36",
      "--border": "#3a3a44",
      "--text": "#e8e8ec",
      "--text-dim": "#9a9aa5",
      "--accent": "#5b8def",
      "--accent-hover": "#4a7de0",
      "--danger": "#e05b5b",
      "--ok": "#4caf7d",
    },
  },
  light: {
    label: "Light",
    vars: {
      "--bg": "#f2f2f5",
      "--bg-panel": "#ffffff",
      "--bg-hover": "#e6e6ec",
      "--border": "#d0d0d8",
      "--text": "#1c1c22",
      "--text-dim": "#6a6a75",
      "--accent": "#3f6fd8",
      "--accent-hover": "#335fc0",
      "--danger": "#c94343",
      "--ok": "#2f8f5b",
    },
  },
};

const STORAGE_KEY = "v-splat-theme";

export function getTheme(): ThemeName {
  const t = localStorage.getItem(STORAGE_KEY);
  return THEME_NAMES.includes(t as ThemeName) ? (t as ThemeName) : "dark";
}

/** Zet data-theme op <html> + bewaar in localStorage. Zet de variabelen ook inline
 *  (inline style wint altijd van de stylesheet, óók als data-theme somehow mist). */
export function applyTheme(name: ThemeName) {
  const root = document.documentElement;
  root.dataset.theme = name;
  for (const [k, v] of Object.entries(THEMES[name].vars)) {
    root.style.setProperty(k, v);
  }
  localStorage.setItem(STORAGE_KEY, name);
}
