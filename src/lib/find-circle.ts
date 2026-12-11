/**
 * Finds the main round shape in a picture so it can be cut out and spun.
 * Looks at the bright (non-background) pixels, takes their bounding box and returns a circle around it,
 * as fractions of the image's width/height. Falls back to a centered circle if nothing stands out.
 */
export type SpinCircle = { cx: number; cy: number; r: number };

export function findCircle(src: string): Promise<SpinCircle> {
  return new Promise(resolve => {
    const fallback = (ratio: number) => resolve({ cx: 0.5, cy: 0.5, r: Math.min(1, 1 / ratio) * 0.48 });
    const image = new Image();
    image.onerror = () => fallback(1);
    image.onload = () => {
      const scale = Math.min(1, 320 / Math.max(image.naturalWidth, image.naturalHeight));
      const w = Math.max(1, Math.round(image.naturalWidth * scale)), h = Math.max(1, Math.round(image.naturalHeight * scale));
      const ratio = w / h;
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return fallback(ratio);
      ctx.drawImage(image, 0, 0, w, h);
      const { data } = ctx.getImageData(0, 0, w, h);
      // Background brightness = average of the border pixels; "bright" = clearly above it.
      let border = 0, count = 0;
      for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const i = (y * w + x) * 4; border += (data[i]! + data[i + 1]! + data[i + 2]!) / 3; count++; }
      for (let y = 0; y < h; y++) for (const x of [0, w - 1]) { const i = (y * w + x) * 4; border += (data[i]! + data[i + 1]! + data[i + 2]!) / 3; count++; }
      const threshold = border / count + 45;
      let minX = w, minY = h, maxX = -1, maxY = -1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if ((data[i]! + data[i + 1]! + data[i + 2]!) / 3 > threshold) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      }
      if (maxX < 0 || maxX - minX < w * 0.1 || maxY - minY < h * 0.1) return fallback(ratio);
      const cx = (minX + maxX + 1) / 2, cy = (minY + maxY + 1) / 2;
      const radius = Math.max(maxX - minX + 1, maxY - minY + 1) / 2 + 1.5;
      resolve({ cx: cx / w, cy: cy / h, r: radius / w });
    };
    image.src = src;
  });
}
