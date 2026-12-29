import type { GarmentItem } from '../../types/wardrobe';
import { computeCollageLayout } from '../../components/outfits/collageLayout';
import { getTransparentCutoutImage } from '../image/transparentCutout';

/**
 * Renders a minimalist 1080×1350 magazine poster PNG completely offline:
 * pure 2D Split-Layer Collage on warm soft sand (#F2ECE3) + editorial title & subtitle.
 */
export async function exportLookbookPng(
  title: string,
  subtitle: string,
  garments: GarmentItem[],
): Promise<Blob> {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // Warm alabaster poster background
  ctx.fillStyle = '#FAF7F2';
  ctx.fillRect(0, 0, W, H);

  // Centered 3:4 soft sand collage card with generous editorial footer below
  const cardW = 780;
  const cardH = 1040;
  const cardX = (W - cardW) / 2;
  const cardY = 72;
  const cardR = 36;

  ctx.save();
  ctx.shadowColor = 'rgba(37, 35, 30, 0.08)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 14;
  ctx.fillStyle = '#F2ECE3';
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, cardR);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = '#E3DBD0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, cardR);
  ctx.stroke();

  // Clip all layers cleanly inside the rounded collage frame
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, cardR);
  ctx.clip();

  const layout = computeCollageLayout(garments);

  for (const layer of layout.layers) {
    const lx = cardX + (layer.x / 100) * cardW;
    const ly = cardY + (layer.y / 100) * cardH;
    const lw = (layer.width / 100) * cardW;
    const lh = (layer.height / 100) * cardH;

    let decoded: { img: HTMLImageElement; isTransparent: boolean } | null = null;
    try {
      decoded = await getTransparentCutoutImage(layer.garment);
    } catch {
      continue;
    }

    ctx.save();
    if (layer.clipInset) {
      const [cTop, cRight, cBottom, cLeft] = layer.clipInset;
      const rx = lx + (cLeft / 100) * lw;
      const ry = ly + (cTop / 100) * lh;
      const rw = lw * (1 - (cLeft + cRight) / 100);
      const rh = lh * (1 - (cTop + cBottom) / 100);
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
    }

    const { img, isTransparent } = decoded;
    if (isTransparent) {
      const scale = Math.min(lw / img.naturalWidth, lh / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      const dx = lx + (lw - dw) / 2;
      const dy = ly + (lh - dh) / 2;

      ctx.shadowColor = 'rgba(37, 35, 30, 0.14)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 8;
      ctx.drawImage(img, dx, dy, dw, dh);
    } else {
      // Non-transparent busy-background fallback: neat rounded cover card
      const padX = lw * 0.06;
      const padY = lh * 0.06;
      const bx = lx + padX;
      const by = ly + padY;
      const bw = lw - padX * 2;
      const bh = lh - padY * 2;

      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 20);
      ctx.fillStyle = '#FAF7F2';
      ctx.fill();
      ctx.save();
      ctx.clip();
      const scale = Math.max(bw / img.naturalWidth, bh / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      ctx.drawImage(img, bx + (bw - dw) / 2, by + (bh - dh) / 2, dw, dh);
      ctx.restore();

      ctx.strokeStyle = '#E3DBD0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 20);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Crisp vertical hairline seams for split top layers
  ctx.fillStyle = 'rgba(37, 35, 30, 0.18)';
  for (const seam of layout.seams) {
    const sx = cardX + (seam.x / 100) * cardW;
    const sy = cardY + (seam.y / 100) * cardH;
    const sh = (seam.height / 100) * cardH;
    ctx.fillRect(sx - 1, sy, 2, sh);
  }

  ctx.restore();

  // Centered editorial poster title & subtitle (no itemized grid)
  ctx.textAlign = 'center';
  ctx.fillStyle = '#25231E';
  ctx.font = '600 54px Georgia, serif';
  ctx.fillText(title, W / 2, 1200, W - 160);

  ctx.fillStyle = '#6A6459';
  ctx.font = '400 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(subtitle.toUpperCase(), W / 2, 1252, W - 160);

  ctx.fillStyle = '#9C9486';
  ctx.font = '500 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('WARDROBE STUDIO', W / 2, 1304);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Failed to export lookbook PNG.'))),
      'image/png',
    );
  });
}
