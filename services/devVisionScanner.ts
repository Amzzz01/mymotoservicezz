/**
 * DEVELOPMENT ONLY. Loaded via dynamic import inside an `import.meta.env.DEV`
 * branch, so it never ships in production and the Vision key is never bundled.
 *
 * Lets `npm run dev` (plain Vite, no /api routes) still scan receipts using
 * VITE_GOOGLE_VISION_API_KEY from your local .env plus the regex parser.
 * To test the real Gemini path locally, run `vercel dev` instead.
 */
import { parseReceiptText } from '../api/_lib/receiptParser';
import { ReceiptScanResult } from '../types';
import { ReceiptScanError } from './receiptScanner';

export async function scanWithVisionInBrowser(base64: string): Promise<ReceiptScanResult> {
  const key = import.meta.env.VITE_GOOGLE_VISION_API_KEY;
  if (!key) throw new ReceiptScanError('SERVER', 'Dev fallback needs VITE_GOOGLE_VISION_API_KEY in .env (or run `vercel dev`)');

  const resp = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${key}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: [{ image: { content: base64 }, features: [{ type: 'DOCUMENT_TEXT_DETECTION' }] }],
    }),
  });
  if (!resp.ok) throw new ReceiptScanError('SERVER', `Vision API ${resp.status}`);
  const data = await resp.json();
  const text: string = data?.responses?.[0]?.fullTextAnnotation?.text || '';
  if (!text.trim()) throw new ReceiptScanError('NO_TEXT');
  return parseReceiptText(text);
}
