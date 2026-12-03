import type { PDFDocument, PDFImage } from 'pdf-lib';

export type DetectedRasterFormat = 'png' | 'jpeg' | 'webp' | 'gif' | 'unknown';

export function detectImageFormatFromBytes(bytes: Uint8Array): DetectedRasterFormat {
  if (!bytes || bytes.length < 4) return 'unknown';

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }

  // GIF: "GIF8"
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'gif';
  }

  return 'unknown';
}

async function transcodeBrowserImageToPng(
  bytes: Uint8Array,
  mimeHint?: string
): Promise<Uint8Array> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    throw new Error('Unsupported image encoding. Please use a valid PNG or JPG image.');
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: mimeHint && mimeHint.startsWith('image/') ? mimeHint : 'image/webp',
  });
  const url = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file. Please provide a valid PNG, JPG, or WEBP image.'));
      el.src = url;
    });

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) {
      throw new Error('Image has zero dimensions.');
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable for image conversion.');
    }
    ctx.drawImage(img, 0, 0);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode image as PNG.'))),
        'image/png'
      );
    });
    return new Uint8Array(await pngBlob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function embedRasterImageInPdf(
  doc: PDFDocument,
  bytes: Uint8Array,
  mimeHint?: string
): Promise<PDFImage> {
  if (!bytes || bytes.length === 0) {
    throw new Error('Image data is empty.');
  }

  const detected = detectImageFormatFromBytes(bytes);
  if (detected === 'png') {
    return await doc.embedPng(bytes);
  }
  if (detected === 'jpeg') {
    return await doc.embedJpg(bytes);
  }

  // Fallback for WEBP / GIF / misnamed raster files in browser contexts
  const pngBytes = await transcodeBrowserImageToPng(bytes, mimeHint);
  return await doc.embedPng(pngBytes);
}
