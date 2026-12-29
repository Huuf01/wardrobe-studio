// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { recolorGarmentImageData } from './recolorTemplate';

describe('recolorGarmentImageData', () => {
  it('replaces a smooth bilinear light-gray bottom-right studio vignette with #F2ECE3 while tinting the garment', () => {
    const w = 24;
    const h = 24;
    const data = new Uint8ClampedArray(w * h * 4);

    // Pure white top-left transitioning smoothly into a light-gray vignette (224,223,220) bottom-right
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const u = x / (w - 1);
        const v = y / (h - 1);
        const falloff = u * v;
        data[i] = Math.round(255 - falloff * 31);
        data[i + 1] = Math.round(255 - falloff * 32);
        data[i + 2] = Math.round(255 - falloff * 35);
        data[i + 3] = 255;
      }
    }

    // Mid-gray knit garment in the center
    for (let y = 7; y <= 16; y++) {
      for (let x = 7; x <= 16; x++) {
        const i = (y * w + x) * 4;
        data[i] = 170;
        data[i + 1] = 170;
        data[i + 2] = 170;
        data[i + 3] = 255;
      }
    }

    recolorGarmentImageData(data, w, h, '#3A7D8C', '#F2ECE3');

    // Bottom-right vignette corner should become warm sand #F2ECE3 (242, 236, 227), NOT teal
    const brIdx = ((h - 1) * w + (w - 1)) * 4;
    expect(data[brIdx]).toBe(0xf2);
    expect(data[brIdx + 1]).toBe(0xec);
    expect(data[brIdx + 2]).toBe(0xe3);

    // Center garment pixel should be tinted toward teal (#3A7D8C: b > g > r)
    const cIdx = (12 * w + 12) * 4;
    expect(data[cIdx + 2]).toBeGreaterThan(data[cIdx]);
    expect(data[cIdx + 1]).toBeGreaterThan(data[cIdx]);
  });

  it('preserves very light pearl-gray garment highlights (RGB 234,234,234) on a pure white studio background', () => {
    const w = 24;
    const h = 24;
    const data = new Uint8ClampedArray(w * h * 4);

    // Pure white studio backdrop
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = 255;
    }

    // Very light pearl-gray garment (e.g. white tee / linen shirt highlight right at the edge)
    for (let y = 6; y <= 17; y++) {
      for (let x = 6; x <= 17; x++) {
        const i = (y * w + x) * 4;
        data[i] = 234;
        data[i + 1] = 234;
        data[i + 2] = 234;
        data[i + 3] = 255;
      }
    }

    recolorGarmentImageData(data, w, h, '#3A7D8C', '#F2ECE3');

    // Outer background becomes warm sand #F2ECE3
    expect(data[0]).toBe(0xf2);
    expect(data[1]).toBe(0xec);
    expect(data[2]).toBe(0xe3);

    // Light garment edge & interior must NOT be eroded into #F2ECE3, and must be tinted toward teal
    const edgeIdx = (6 * w + 6) * 4;
    const innerIdx = (12 * w + 12) * 4;
    for (const idx of [edgeIdx, innerIdx]) {
      expect(data[idx]).not.toBe(0xf2);
      expect(data[idx + 2]).toBeGreaterThan(data[idx]);
      expect(data[idx + 1]).toBeGreaterThan(data[idx]);
    }
  });

  it('skips narrow pure-white pillarbox borders before sampling shadowed bottom corners', () => {
    const w = 32;
    const h = 32;
    const data = new Uint8ClampedArray(w * h * 4);

    // Inner studio frame (x in [4, 27]) with bottom-right floor shadow (218, 217, 214)
    // and 4px pure-white #FFFFFF pillarbox margins on left & right.
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (x < 4 || x >= w - 4) {
          data[i] = 255;
          data[i + 1] = 255;
          data[i + 2] = 255;
        } else {
          const u = (x - 4) / (w - 9);
          const v = y / (h - 1);
          const falloff = u * v;
          data[i] = Math.round(250 - falloff * 32);
          data[i + 1] = Math.round(250 - falloff * 33);
          data[i + 2] = Math.round(248 - falloff * 34);
        }
        data[i + 3] = 255;
      }
    }

    // Mid-gray trousers in the center
    for (let y = 6; y <= 25; y++) {
      for (let x = 11; x <= 20; x++) {
        const i = (y * w + x) * 4;
        data[i] = 165;
        data[i + 1] = 165;
        data[i + 2] = 165;
        data[i + 3] = 255;
      }
    }

    recolorGarmentImageData(data, w, h, '#3A7D8C', '#F2ECE3');

    // BOTH outer pure-white pillarbox bottom corners AND shadowed inner frame corners
    // should become #F2ECE3 (never left behind as solid-tinted corner triangles).
    for (const [x, y] of [
      [0, h - 1],
      [w - 1, h - 1],
      [w - 5, h - 2],
    ]) {
      const idx = (y * w + x) * 4;
      expect(data[idx]).toBe(0xf2);
      expect(data[idx + 1]).toBe(0xec);
      expect(data[idx + 2]).toBe(0xe3);
    }

    // Center garment pixel should be tinted toward teal (#3A7D8C)
    const cIdx = (16 * w + 16) * 4;
    expect(data[cIdx + 2]).toBeGreaterThan(data[cIdx]);
    expect(data[cIdx + 1]).toBeGreaterThan(data[cIdx]);
  });

  it('clears enclosed pure-white handle cutouts when clearInteriorWhitePockets is enabled', () => {
    const w = 24;
    const h = 24;
    const data = new Uint8ClampedArray(w * h * 4);

    // Pure white backdrop
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = 255;
    }

    // Closed gray handle ring enclosing a pure-white pocket in the center
    for (let y = 5; y <= 18; y++) {
      for (let x = 5; x <= 18; x++) {
        const isBorder = y <= 7 || y >= 16 || x <= 7 || x >= 16;
        if (!isBorder) continue;
        const i = (y * w + x) * 4;
        data[i] = 180;
        data[i + 1] = 180;
        data[i + 2] = 180;
        data[i + 3] = 255;
      }
    }

    recolorGarmentImageData(data, w, h, '#C68B59', '#F2ECE3', {
      clearInteriorWhitePockets: true,
    });

    // Enclosed pure-white pocket center becomes #F2ECE3
    const pocketIdx = (12 * w + 12) * 4;
    expect(data[pocketIdx]).toBe(0xf2);
    expect(data[pocketIdx + 1]).toBe(0xec);
    expect(data[pocketIdx + 2]).toBe(0xe3);

    // Handle leather stays tinted toward warm apricot (#C68B59: r > g > b)
    const handleIdx = (6 * w + 12) * 4;
    expect(data[handleIdx]).toBeGreaterThan(data[handleIdx + 2]);
  });
});
