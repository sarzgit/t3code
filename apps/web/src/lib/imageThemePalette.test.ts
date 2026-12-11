import { describe, expect, it } from "vite-plus/test";

import { buildMatchedThemeCssVariables, extractPaletteFromPixels } from "./imageThemePalette";

function solidPixels(r: number, g: number, b: number, count = 16): Uint8ClampedArray {
  const out = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i += 1) {
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = 255;
  }
  return out;
}

describe("imageThemePalette", () => {
  it("extracts a dark-mode matching background and vivid accent from a warm sunset image", () => {
    // Deep warm indigo sky + vivid orange sunset pixels.
    const pixels = new Uint8ClampedArray(32 * 4);
    for (let i = 0; i < 20; i += 1) {
      pixels[i * 4] = 38;
      pixels[i * 4 + 1] = 28;
      pixels[i * 4 + 2] = 68;
      pixels[i * 4 + 3] = 255;
    }
    for (let i = 20; i < 32; i += 1) {
      pixels[i * 4] = 245;
      pixels[i * 4 + 1] = 122;
      pixels[i * 4 + 2] = 56;
      pixels[i * 4 + 3] = 255;
    }

    const seed = extractPaletteFromPixels(pixels, "dark");
    expect(seed).not.toBeNull();
    expect(seed?.backgroundHex).toMatch(/^#[0-9a-f]{6}$/);
    expect(seed?.accentHex).toMatch(/^#[0-9a-f]{6}$/);

    const vars = buildMatchedThemeCssVariables(seed!, "dark");
    expect(vars["--background"]).toBeTruthy();
    expect(vars["--sidebar"]).toBeTruthy();
    expect(vars["--primary"]).toBeTruthy();
    expect(vars["--card"]).toBeTruthy();
  });

  it("handles monochrome images gracefully in light mode", () => {
    const seed = extractPaletteFromPixels(solidPixels(140, 140, 140), "light");
    expect(seed).not.toBeNull();
    expect(seed?.backgroundHex).toMatch(/^#[0-9a-f]{6}$/);
    expect(seed?.accentHex).toMatch(/^#[0-9a-f]{6}$/);
  });
});
