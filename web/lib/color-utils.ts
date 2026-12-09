export function getLuminance(hex: string): number {
  const normalized = hex.replace("#", "").trim();
  if (normalized.length !== 6) return 0;

  const r = parseInt(normalized.slice(0, 2), 16) / 255;
  const g = parseInt(normalized.slice(2, 4), 16) / 255;
  const b = parseInt(normalized.slice(4, 6), 16) / 255;

  const toLinear = (channel: number) =>
    channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;

  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function getOnAccentColor(color: string): string {
  return getLuminance(color) > 0.45 ? "#111113" : "#ffffff";
}

function hexToHsl(hex: string): [number, number, number] | null {
  const normalized = hex.replace("#", "").trim();
  if (normalized.length !== 6) return null;

  const r = parseInt(normalized.slice(0, 2), 16) / 255;
  const g = parseInt(normalized.slice(2, 4), 16) / 255;
  const b = parseInt(normalized.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;

  if (max === min) {
    return [0, 0, l * 100];
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

  let h = 0;
  if (max === r) {
    h = (g - b) / d + (g < b ? 6 : 0);
  } else if (max === g) {
    h = (b - r) / d + 2;
  } else {
    h = (r - g) / d + 4;
  }

  return [h * 60, s * 100, l * 100];
}

function hslToHex(h: number, s: number, l: number): string {
  const sNorm = Math.max(0, Math.min(100, s)) / 100;
  const lNorm = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * lNorm - 1)) * sNorm;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lNorm - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;

  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, "0");

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Adjusts high-luminance neon item colors (cyan, yellow, lime, bright mint) so
 * icons, text badges, and borders remain legible on light surfaces while keeping
 * their original hue. In dark mode, returns the color unchanged.
 */
export function getReadableItemColor(
  hex: string,
  mode: "dark" | "light",
): string {
  if (mode === "dark") return hex;

  const luminance = getLuminance(hex);
  if (luminance <= 0.36) return hex;

  const hsl = hexToHsl(hex);
  if (!hsl) return hex;

  let [h, s, l] = hsl;
  // Pure yellows look muddy olive when darkened directly; warm slightly toward gold.
  if (h >= 50 && h <= 68) {
    h = 44;
  }
  s = Math.min(s, 88);

  while (l > 22 && getLuminance(hslToHex(h, s, l)) > 0.3) {
    l -= 2;
  }

  return hslToHex(h, s, l);
}
