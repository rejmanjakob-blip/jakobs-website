/** Largest picture (as data URL text) that fits in one request to the site: hosts refuse bodies over 4.5 MB. */
export const MAX_PICTURE = 3_500_000;

/** Returns the picture unchanged when it fits, else re-encoded just small enough. */
export function shrinkPicture(src: string, image: HTMLImageElement): string {
  if (src.length <= MAX_PICTURE) return src;
  if (src.startsWith("data:image/gif")) throw new Error("This GIF is too big to sync. Use one under 2.5 MB.");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This picture is too big to sync.");
  const opaque = /^data:image\/jpe?g/.test(src);
  for (let side = 4096; side >= 512; side = Math.round(side * 0.75)) {
    const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // WebP keeps transparency; browsers that cannot write it return a PNG instead, which still works.
    const out = canvas.toDataURL(opaque ? "image/jpeg" : "image/webp", 0.9);
    if (out.startsWith("data:image/") && out.length <= MAX_PICTURE) return out;
  }
  throw new Error("This picture is too big to sync.");
}
