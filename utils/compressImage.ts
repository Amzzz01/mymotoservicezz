/**
 * Shrink a photo in the browser before upload.
 *
 * Phone photos are often 3–8 MB. We resize the long side to `maxSide` and
 * re-encode as JPEG, lowering quality until the result fits `maxBytes`.
 * Keeps the request under Vercel's 4.5 MB body limit and keeps the attached
 * receipt photo small enough for the Firestore 1 MB document limit.
 */
export interface CompressedImage {
  /** data:image/jpeg;base64,... */
  dataUrl: string;
  /** base64 payload without the data: prefix */
  base64: string;
  mimeType: 'image/jpeg';
  bytes: number;
  width: number;
  height: number;
}

interface Options {
  maxSide?: number;
  maxBytes?: number;
  initialQuality?: number;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('IMAGE_DECODE_FAILED'));
    };
    img.src = url;
  });
}

const base64Bytes = (b64: string) => Math.floor((b64.length * 3) / 4);

export async function compressImage(file: File, opts: Options = {}): Promise<CompressedImage> {
  const { maxSide = 1600, maxBytes = 700 * 1024, initialQuality = 0.82 } = opts;

  const img = await loadImage(file); // <img> honours EXIF orientation in modern browsers
  let scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('CANVAS_UNAVAILABLE');

  let quality = initialQuality;
  for (let attempt = 0; attempt < 8; attempt++) {
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = '#ffffff'; // flatten PNG transparency
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const bytes = base64Bytes(base64);

    if (bytes <= maxBytes || attempt === 7) {
      return { dataUrl, base64, mimeType: 'image/jpeg', bytes, width, height };
    }

    // Too big: drop quality first (down to 0.6), then shrink dimensions.
    if (quality > 0.6) quality = Math.max(0.6, quality - 0.1);
    else scale *= 0.85;
  }

  throw new Error('COMPRESS_FAILED'); // unreachable
}
