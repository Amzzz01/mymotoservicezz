import { auth } from '../firebase';
import { ReceiptScanResult } from '../types';
import { compressImage, CompressedImage } from '../utils/compressImage';

/**
 * Error codes thrown by scanReceipt. The UI maps them to translated messages.
 */
export type ReceiptScanErrorCode =
  | 'NOT_IMAGE'
  | 'NOT_SIGNED_IN'
  | 'AUTH'
  | 'NO_TEXT'
  | 'TOO_LARGE'
  | 'NETWORK'
  | 'SERVER';

export class ReceiptScanError extends Error {
  constructor(public code: ReceiptScanErrorCode, message?: string) {
    super(message || code);
    this.name = 'ReceiptScanError';
  }
}

export interface ReceiptScanOutput {
  result: ReceiptScanResult;
  photo: CompressedImage;
}

/**
 * Scan a receipt photo:
 * 1. shrink it in the browser
 * 2. send it to /api/scan-receipt (Gemini, with Vision + regex fallback on the server)
 */
export async function scanReceipt(file: File): Promise<ReceiptScanOutput> {
  if (!file.type.startsWith('image/')) throw new ReceiptScanError('NOT_IMAGE');

  let photo: CompressedImage;
  try {
    photo = await compressImage(file);
  } catch {
    throw new ReceiptScanError('NOT_IMAGE');
  }

  const user = auth.currentUser;
  if (!user) throw new ReceiptScanError('NOT_SIGNED_IN');
  const token = await user.getIdToken();

  let resp: Response;
  try {
    resp = await fetch('/api/scan-receipt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ image: photo.base64, mimeType: photo.mimeType }),
    });
  } catch {
    throw new ReceiptScanError('NETWORK');
  }

  const isJson = resp.headers.get('content-type')?.includes('application/json');

  // `npm run dev` (plain Vite) has no /api routes. Use a client-side Vision fallback
  // in development only; this branch is removed from production builds.
  if (import.meta.env.DEV && (resp.status === 404 || !isJson)) {
    console.info('[receipt] /api not available in Vite dev, using dev Vision fallback. Use `vercel dev` to test Gemini.');
    const { scanWithVisionInBrowser } = await import('./devVisionScanner');
    return { result: await scanWithVisionInBrowser(photo.base64), photo };
  }

  const data = isJson ? await resp.json().catch(() => null) : null;

  if (!resp.ok) {
    if (resp.status === 401) throw new ReceiptScanError('AUTH', data?.error);
    if (resp.status === 413) throw new ReceiptScanError('TOO_LARGE', data?.error);
    if (resp.status === 422) throw new ReceiptScanError('NO_TEXT', data?.error);
    throw new ReceiptScanError('SERVER', data?.error || `HTTP ${resp.status}`);
  }

  if (!data) throw new ReceiptScanError('SERVER', 'Invalid response');
  return { result: data as ReceiptScanResult, photo };
}
