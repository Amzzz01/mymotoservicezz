/**
 * POST /api/scan-receipt
 *
 * Body:    { image: "<base64 JPEG, no data: prefix>", mimeType?: "image/jpeg" }
 * Header:  Authorization: Bearer <Firebase ID token>
 * Returns: ReceiptScanResult (see types.ts)
 *
 * Main path: Gemini reads the image and returns structured JSON.
 * Fallback:  Google Cloud Vision OCR + regex parser.
 *
 * Env (server-only, set in Vercel):
 *   GEMINI_API_KEY          (falls back to VITE_GEMINI_API_KEY)
 *   GOOGLE_VISION_API_KEY   (falls back to VITE_GOOGLE_VISION_API_KEY)
 *   FIREBASE_PROJECT_ID     (falls back to VITE_FIREBASE_PROJECT_ID)
 */
import { GoogleGenAI, Type } from '@google/genai';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { normalizeScanResult, parseReceiptText } from './_lib/receiptParser.js';

// Minimal shapes of Vercel's Node request/response helpers (avoids adding @vercel/node).
interface Req {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: any;
}
interface Res {
  status(code: number): Res;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
}

const env = (...keys: string[]) => keys.map((k) => process.env[k]).find((v) => v && v.trim()) || '';

const GEMINI_KEY = env('GEMINI_API_KEY', 'VITE_GEMINI_API_KEY');
const VISION_KEY = env('GOOGLE_VISION_API_KEY', 'VITE_GOOGLE_VISION_API_KEY');
const PROJECT_ID = env('FIREBASE_PROJECT_ID', 'VITE_FIREBASE_PROJECT_ID');

const GEMINI_MODEL = 'gemini-2.5-flash';
const MAX_BASE64_CHARS = 4_000_000; // ~3 MB image; client sends < 1 MB after compression
const GEMINI_TIMEOUT_MS = 25_000;

const JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

async function verifyFirebaseToken(authHeader: string | undefined): Promise<string> {
  const token = authHeader?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw new HttpError(401, 'Missing auth token');
  if (!PROJECT_ID) throw new HttpError(500, 'Server is missing FIREBASE_PROJECT_ID');
  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: `https://securetoken.google.com/${PROJECT_ID}`,
      audience: PROJECT_ID,
    });
    if (!payload.sub) throw new Error('no sub');
    return payload.sub;
  } catch {
    throw new HttpError(401, 'Invalid or expired auth token');
  }
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Gemini
// ---------------------------------------------------------------------------

const PROMPT = `You read Malaysian motorcycle workshop receipts (English or Bahasa Melayu) and return JSON only.

Rules:
- date: the receipt date as YYYY-MM-DD. Malaysian receipts use DD/MM/YYYY.
- shopName: the business name only, e.g. "HK Auto Credit Sdn. Bhd." Drop registration numbers like "200601028335 (748091-W)".
- plate: the vehicle registration number if printed (e.g. "Vehicle: KGC1820"), uppercase, no spaces. null if absent.
- mileage: odometer reading in km only if explicitly printed (labels like Mileage, ODO, Meter, Bacaan meter). Never guess. null if absent.
- items: EVERY line item, in order. For each:
  - name: a short, clean, human-readable name in Title Case. Remove internal item codes (e.g. "VB27 -") and part numbers (e.g. ">>23100-K1Z-000S", "(08232-P99-BSHSL)"). Keep useful specs like oil grade (10W40), tyre size (130/70-13), plug model (LMAR8L), bike model (ADV160).
  - type: "labour" for labour, workmanship, service charge, upah, caj servis; "part" for parts, oil, fluids, tyres; "other" for anything else (e.g. delivery, rounding).
  - qty: the quantity (default 1).
  - amount: the LINE TOTAL in RM after any per-line discount (e.g. price 50.00, disc 10.00, qty 1 -> amount 40.00).
- partsTotal: sum of amounts for part and other items. labourTotal: sum of labour items.
- grandTotal: the final amount payable (Grand Total / Grant Total / Jumlah).
- confidence: 0..1 for how sure you are about date, total (grandTotal), mileage, items.
- Ignore the customer's name, phone number, cashier, bill number, payment mode.
- If the image is not a receipt, return items: [] and all other fields null with confidence 0.`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    date: { type: Type.STRING, nullable: true },
    shopName: { type: Type.STRING, nullable: true },
    plate: { type: Type.STRING, nullable: true },
    mileage: { type: Type.NUMBER, nullable: true },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          type: { type: Type.STRING, enum: ['part', 'labour', 'other'] },
          qty: { type: Type.NUMBER },
          amount: { type: Type.NUMBER },
        },
        required: ['name', 'type', 'qty', 'amount'],
        propertyOrdering: ['name', 'type', 'qty', 'amount'],
      },
    },
    partsTotal: { type: Type.NUMBER },
    labourTotal: { type: Type.NUMBER },
    grandTotal: { type: Type.NUMBER, nullable: true },
    confidence: {
      type: Type.OBJECT,
      properties: {
        date: { type: Type.NUMBER },
        total: { type: Type.NUMBER },
        mileage: { type: Type.NUMBER },
        items: { type: Type.NUMBER },
      },
      required: ['date', 'total', 'mileage', 'items'],
    },
  },
  required: ['date', 'shopName', 'plate', 'mileage', 'items', 'partsTotal', 'labourTotal', 'grandTotal', 'confidence'],
  propertyOrdering: ['date', 'shopName', 'plate', 'mileage', 'items', 'partsTotal', 'labourTotal', 'grandTotal', 'confidence'],
};

async function scanWithGemini(base64: string, mimeType: string) {
  if (!GEMINI_KEY) throw new Error('GEMINI_API_KEY not configured');
  const ai = new GoogleGenAI({ apiKey: GEMINI_KEY });

  const call = ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: [
      {
        role: 'user',
        parts: [{ inlineData: { mimeType, data: base64 } }, { text: PROMPT }],
      },
    ],
    config: {
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA,
      temperature: 0,
      thinkingConfig: { thinkingBudget: 0 }, // extraction task: faster + cheaper without thinking
    },
  });

  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('Gemini timed out')), GEMINI_TIMEOUT_MS),
  );
  const response = await Promise.race([call, timeout]);
  const text = response.text;
  if (!text) throw new Error('Gemini returned an empty response');

  const result = normalizeScanResult(JSON.parse(text), 'gemini');
  if (!result.items.length && result.grandTotal === null && !result.date) {
    throw new Error('Gemini found nothing on the receipt');
  }
  return result;
}

// ---------------------------------------------------------------------------
// Vision fallback
// ---------------------------------------------------------------------------

async function scanWithVision(base64: string) {
  if (!VISION_KEY) throw new Error('GOOGLE_VISION_API_KEY not configured');
  const resp = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${VISION_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: [{ image: { content: base64 }, features: [{ type: 'DOCUMENT_TEXT_DETECTION' }] }],
    }),
  });
  if (!resp.ok) throw new Error(`Vision API ${resp.status}`);
  const data: any = await resp.json();
  const r = data?.responses?.[0];
  if (r?.error) throw new Error(`Vision API: ${r.error.message}`);
  const text: string = r?.fullTextAnnotation?.text || r?.textAnnotations?.[0]?.description || '';
  if (!text.trim()) throw new HttpError(422, 'NO_TEXT');
  return parseReceiptText(text);
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const auth = req.headers.authorization;
    await verifyFirebaseToken(Array.isArray(auth) ? auth[0] : auth);

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const image: unknown = body?.image;
    const mimeType: string = /^image\/(jpeg|png|webp)$/.test(body?.mimeType) ? body.mimeType : 'image/jpeg';

    if (typeof image !== 'string' || image.length < 100) throw new HttpError(400, 'Missing image');
    if (image.length > MAX_BASE64_CHARS) throw new HttpError(413, 'Image too large');

    try {
      return res.status(200).json(await scanWithGemini(image, mimeType));
    } catch (geminiErr) {
      console.warn('[scan-receipt] Gemini failed, using Vision fallback:', (geminiErr as Error).message);
    }

    return res.status(200).json(await scanWithVision(image));
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 502;
    const message = err instanceof Error ? err.message : 'Scan failed';
    if (status >= 500) console.error('[scan-receipt]', err);
    return res.status(status).json({ error: message });
  }
}
