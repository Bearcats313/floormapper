// SVG -> PNG rasterization. This is the one place outside core/ that
// touches the DOM for export purposes (TRD §6 note on export/png.ts):
// it takes the already-generated SVG string as input, so the SVG
// generator itself (core/export/svg.ts) stays pure.

export type Dpi = 72 | 150 | 300;

const MM_PER_INCH = 25.4;

export function svgToPngBlob(
  svgText: string,
  widthMm: number,
  heightMm: number,
  dpi: Dpi = 150,
  transparent = false,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const pxWidth = Math.round((widthMm / MM_PER_INCH) * dpi);
    const pxHeight = Math.round((heightMm / MM_PER_INCH) * dpi);

    const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();

    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = pxWidth;
      canvas.height = pxHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error('2D canvas context unavailable'));
        return;
      }
      if (!transparent) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pxWidth, pxHeight);
      }
      ctx.drawImage(img, 0, 0, pxWidth, pxHeight);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Canvas rasterization failed'));
      }, 'image/png');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load SVG for rasterization'));
    };
    img.src = url;
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
