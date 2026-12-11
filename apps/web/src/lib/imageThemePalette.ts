import {
  THEME_COLOR_ROLES,
  type ThemeAppearance,
  type ThemeColors,
} from "@t3tools/shared/themePalettes";

import { createVividThemeColors, getThemeColorVariable } from "../themePalette";

export interface ImageThemeSeed {
  readonly backgroundHex: string;
  readonly accentHex: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function rgbToHsl(r255: number, g255: number, b255: number): [number, number, number] {
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return [0, 0, l];
  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / delta + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / delta + 2;
  else h = (r - g) / delta + 4;
  return [(h * 60) % 360, s, l];
}

function hslToHex(hDeg: number, s: number, l: number): string {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const sat = clamp(s, 0, 1);
  const light = clamp(l, 0, 1);

  const hue2rgb = (p: number, q: number, tInput: number) => {
    let t = tInput;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  let r: number;
  let g: number;
  let b: number;
  if (sat === 0) {
    r = g = b = light;
  } else {
    const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
    const p = 2 * light - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }

  const toHex = (channel: number) =>
    clamp(Math.round(channel * 255), 0, 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const num = Number.parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function mixHex(baseHex: string, tintHex: string, ratio: number): string {
  const [br, bg, bb] = hexToRgb(baseHex);
  const [tr, tg, tb] = hexToRgb(tintHex);
  const t = clamp(ratio, 0, 1);
  const ch = (a: number, b: number) =>
    clamp(Math.round(a + (b - a) * t), 0, 255)
      .toString(16)
      .padStart(2, "0");
  return `#${ch(br, tr)}${ch(bg, tg)}${ch(bb, tb)}`;
}

function readableOnHex(hex: string): string {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.34 ? "#14110f" : "#ffffff";
}

function shiftHexLightness(hex: string, deltaL: number): string {
  const [r, g, b] = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  return hslToHex(h, s, clamp(l + deltaL, 0.05, 0.95));
}

/** Extracts a harmonious background canvas hex and vivid accent hex from raw RGBA pixels. */
export function extractPaletteFromPixels(
  rgba: Uint8ClampedArray,
  appearance: ThemeAppearance,
): ImageThemeSeed | null {
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let totalWeight = 0;

  const bucketCount = 24;
  const bucketWeight = new Float64Array(bucketCount);
  const bucketR = new Float64Array(bucketCount);
  const bucketG = new Float64Array(bucketCount);
  const bucketB = new Float64Array(bucketCount);

  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const a = rgba[i + 3] ?? 0;
    if (a < 128) continue;
    const r = rgba[i] ?? 0;
    const g = rgba[i + 1] ?? 0;
    const b = rgba[i + 2] ?? 0;

    const [h, s, l] = rgbToHsl(r, g, b);
    const ambientWeight = 0.6 + (1 - Math.abs(l - 0.35)) * 0.4;
    sumR += r * ambientWeight;
    sumG += g * ambientWeight;
    sumB += b * ambientWeight;
    totalWeight += ambientWeight;

    if (s >= 0.16 && l >= 0.16 && l <= 0.88) {
      const idx = Math.floor((h / 360) * bucketCount) % bucketCount;
      // Favor vivid, clearly visible accent colors (flames, highlights, neons) over dark muddy shadows.
      const weight = s ** 2.4 * (0.35 + l * 0.65) * Math.max(0.2, 1 - Math.abs(l - 0.56) * 1.25);
      bucketWeight[idx] = (bucketWeight[idx] ?? 0) + weight;
      bucketR[idx] = (bucketR[idx] ?? 0) + r * weight;
      bucketG[idx] = (bucketG[idx] ?? 0) + g * weight;
      bucketB[idx] = (bucketB[idx] ?? 0) + b * weight;
    }
  }

  if (totalWeight <= 0) return null;

  const avgR = sumR / totalWeight;
  const avgG = sumG / totalWeight;
  const avgB = sumB / totalWeight;
  const [avgH, avgS] = rgbToHsl(avgR, avgG, avgB);

  let bestBucket = -1;
  let bestWeight = 0;
  for (let i = 0; i < bucketCount; i += 1) {
    const w = bucketWeight[i] ?? 0;
    if (w > bestWeight) {
      bestWeight = w;
      bestBucket = i;
    }
  }

  let accentH = avgH;
  let accentS = avgS;
  if (bestBucket >= 0 && bestWeight > 0) {
    const ar = (bucketR[bestBucket] ?? 0) / bestWeight;
    const ag = (bucketG[bestBucket] ?? 0) / bestWeight;
    const ab = (bucketB[bestBucket] ?? 0) / bestWeight;
    const [h, s] = rgbToHsl(ar, ag, ab);
    accentH = h;
    accentS = s;
  }

  const isMonochrome = bestBucket < 0 || accentS < 0.1;
  const bgHue = isMonochrome ? avgH : avgS >= 0.08 ? avgH : accentH;
  const bgSat = isMonochrome
    ? 0.04
    : appearance === "dark"
      ? clamp(avgS * 0.55 + 0.1, 0.12, 0.34)
      : clamp(avgS * 0.35 + 0.08, 0.1, 0.26);
  const bgLight = appearance === "dark" ? 0.125 : 0.955;

  const tunedAccentSat = isMonochrome ? 0.12 : clamp(accentS * 0.95 + 0.18, 0.65, 0.92);
  const tunedAccentLight = appearance === "dark" ? 0.61 : 0.46;

  return {
    backgroundHex: hslToHex(bgHue, bgSat, bgLight),
    accentHex: hslToHex(accentH, tunedAccentSat, tunedAccentLight),
  };
}

const imageSeedCache = new Map<string, ImageThemeSeed | null>();
const inFlightExtractions = new Map<string, Promise<ImageThemeSeed | null>>();

export function getCachedImageThemeSeed(
  imageUrl: string,
  appearance: ThemeAppearance,
): ImageThemeSeed | null | undefined {
  return imageSeedCache.get(`${appearance}:${imageUrl}`);
}

export function extractImageThemeSeed(
  imageUrl: string,
  appearance: ThemeAppearance,
): Promise<ImageThemeSeed | null> {
  const cacheKey = `${appearance}:${imageUrl}`;
  if (imageSeedCache.has(cacheKey)) {
    return Promise.resolve(imageSeedCache.get(cacheKey) ?? null);
  }
  const existing = inFlightExtractions.get(cacheKey);
  if (existing) return existing;

  const task = new Promise<ImageThemeSeed | null>((resolve) => {
    if (typeof document === "undefined" || typeof Image === "undefined") {
      resolve(null);
      return;
    }
    const image = new Image();
    if (!imageUrl.startsWith("blob:") && !imageUrl.startsWith("data:")) {
      image.crossOrigin = "anonymous";
    }
    image.decoding = "async";
    image.onload = () => {
      try {
        const size = 36;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) {
          resolve(null);
          return;
        }
        context.drawImage(image, 0, 0, size, size);
        const { data } = context.getImageData(0, 0, size, size);
        const seed = extractPaletteFromPixels(data, appearance);
        imageSeedCache.set(cacheKey, seed);
        resolve(seed);
      } catch {
        // Cross-origin images without CORS headers taint the canvas; skip gracefully.
        imageSeedCache.set(cacheKey, null);
        resolve(null);
      }
    };
    image.onerror = () => {
      imageSeedCache.set(cacheKey, null);
      resolve(null);
    };
    image.src = imageUrl;
  }).finally(() => {
    inFlightExtractions.delete(cacheKey);
  });

  inFlightExtractions.set(cacheKey, task);
  return task;
}

export function buildMatchedThemeColors(
  seed: ImageThemeSeed,
  appearance: ThemeAppearance,
): ThemeColors {
  const base = createVividThemeColors(appearance, seed.backgroundHex, seed.accentHex);
  const dark = appearance === "dark";
  const accent = seed.accentHex;
  const accentFg = readableOnHex(accent);
  const actionHover = shiftHexLightness(accent, dark ? 0.07 : -0.07);
  // Keep highlighted surfaces unmistakably tied to the wallpaper's real accent hue instead of muted brown/gray or hue-rotated greens.
  const highlightSurface = mixHex(seed.backgroundHex, accent, dark ? 0.28 : 0.18);
  const highlightHover = mixHex(seed.backgroundHex, accent, dark ? 0.18 : 0.12);
  const highlightActive = mixHex(seed.backgroundHex, accent, dark ? 0.24 : 0.16);
  const messageBubble = mixHex(seed.backgroundHex, accent, dark ? 0.34 : 0.2);

  return {
    ...base,
    accent,
    accentForeground: accentFg,
    focus: accent,
    messageAction: accent,
    messageActionForeground: accentFg,
    messageActionHover: actionHover,
    accentSurface: highlightSurface,
    accentSurfaceForeground: base.text,
    messageSurface: messageBubble,
    messageForeground: base.text,
    sidebarRowHover: highlightHover,
    sidebarRowActive: highlightActive,
    sidebarRowSelected: highlightSurface,
  };
}

export function buildMatchedThemeCssVariables(
  seed: ImageThemeSeed,
  appearance: ThemeAppearance,
): Readonly<Record<string, string>> {
  const colors = buildMatchedThemeColors(seed, appearance);
  const variables: Record<string, string> = {};
  for (const role of THEME_COLOR_ROLES) {
    variables[getThemeColorVariable(role)] = colors[role];
  }
  Object.assign(variables, {
    "--background": colors.canvas,
    "--app-chrome-background": colors.chrome,
    "--toolbar-background": colors.toolbar,
    "--toolbar-foreground": colors.toolbarForeground,
    "--toolbar-border": colors.toolbarBorder,
    "--toolbar-control": colors.toolbarControl,
    "--toolbar-control-foreground": colors.toolbarControlForeground,
    "--toolbar-control-hover": colors.toolbarControlHover,
    "--surface-raised": colors.surfaceRaised,
    "--foreground": colors.text,
    "--card": colors.surface,
    "--card-foreground": colors.text,
    "--popover": colors.surfaceOverlay,
    "--popover-foreground": colors.text,
    "--primary": colors.messageAction,
    "--primary-foreground": colors.messageActionForeground,
    "--secondary": colors.secondary,
    "--secondary-foreground": colors.secondaryForeground,
    "--muted": colors.muted,
    "--muted-foreground": colors.mutedForeground,
    "--placeholder": colors.placeholder,
    "--secondary-label": colors.secondaryLabel,
    "--icon-muted": colors.iconMuted,
    "--accent": colors.accentSurface,
    "--accent-foreground": colors.accentSurfaceForeground,
    "--message-surface": colors.messageSurface,
    "--message-foreground": colors.messageForeground,
    "--message-action": colors.messageAction,
    "--message-action-foreground": colors.messageActionForeground,
    "--message-action-hover": colors.messageActionHover,
    "--border": colors.border,
    "--input": colors.input,
    "--ring": colors.focus,
    "--sidebar": colors.sidebar,
    "--sidebar-foreground": colors.sidebarForeground,
    "--sidebar-muted-foreground": colors.sidebarMutedForeground,
    "--sidebar-control-surface": colors.sidebarControlSurface,
    "--sidebar-row-hover": colors.sidebarRowHover,
    "--sidebar-row-active": colors.sidebarRowActive,
    "--sidebar-row-selected": colors.sidebarRowSelected,
    "--sidebar-border": colors.sidebarBorder,
    "--sidebar-stage-fade": colors.sidebar,
    "--code-background": colors.codeBackground,
    "--code-foreground": colors.codeForeground,
    "--terminal-background": colors.terminalBackground,
    "--terminal-foreground": colors.terminalForeground,
    "--terminal-cursor": colors.terminalCursor,
    "--terminal-selection-background": colors.terminalSelection,
  });
  return variables;
}
