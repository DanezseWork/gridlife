export type ThemeMode = "dark" | "light";

export function modeFromBaseColor(baseColor?: string | null): ThemeMode {
  if (!baseColor) return "dark";
  const normalized = baseColor.trim().toLowerCase();
  if (
    normalized === "#ffffff" ||
    normalized === "#fff" ||
    normalized === "#f4f4f6" ||
    normalized === "#f5f5f7" ||
    normalized === "#fafafa"
  ) {
    return "light";
  }
  return "dark";
}

export function settingsColorsForMode(mode: ThemeMode): {
  baseColor: string;
  accentColor: string;
} {
  return mode === "light"
    ? { baseColor: "#ffffff", accentColor: "#000000" }
    : { baseColor: "#000000", accentColor: "#ffffff" };
}

const LEGACY_INLINE_VARS = [
  "--color-base",
  "--color-inverse",
  "--color-accent",
  "--color-on-accent",
  "--color-accent-glow",
  "--color-accent-surface",
  "--color-surface",
  "--color-border",
  "color-scheme",
] as const;

export function applyThemeMode(root: HTMLElement, mode: ThemeMode) {
  for (const prop of LEGACY_INLINE_VARS) {
    root.style.removeProperty(prop);
  }

  root.dataset.theme = mode;
  root.classList.toggle("dark", mode === "dark");

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", mode === "light" ? "#f4f4f6" : "#000000");
  }
}
