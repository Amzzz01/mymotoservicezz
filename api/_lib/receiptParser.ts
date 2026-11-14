/**
 * Receipt parsing helpers shared by the /api/scan-receipt function and the
 * client-side dev fallback. Pure functions only: no network, no env access.
 *
 * Files under api/_lib are not exposed as Vercel routes (underscore prefix).
 */
import type { ReceiptItem, ReceiptItemType, ReceiptScanResult } from '../../types';

// ---------------------------------------------------------------------------
// Small utils
// ---------------------------------------------------------------------------

const round2 = (n: number): number => Math.round(n * 100) / 100;

const clamp01 = (n: unknown, fallback = 0): number => {
  const v = typeof n === 'number' && isFinite(n) ? n : fallback;
  return Math.min(1, Math.max(0, v));
};

const toNumber = (v: unknown): number | null => {
  if (typeof v === 'number' && isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = parseFloat(v.replace(/[^0-9.\-]/g, ''));
    return isFinite(n) ? n : null;
  }
  return null;
};

const cleanString = (v: unknown, max = 120): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};

const LABOUR_RE = /\b(labou?r|upah|workmanship|service\s*charge|caj\s*servis|caj\s*kerja|kos\s*kerja)\b/i;

export function guessItemType(name: string): ReceiptItemType {
  return LABOUR_RE.test(name) ? 'labour' : 'part';
}

/** Uppercase, no spaces/dashes: "kgc 1820" -> "KGC1820". */
export function normalizePlate(plate: string | null | undefined): string {
  return (plate || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// ---------------------------------------------------------------------------
// Date
// ---------------------------------------------------------------------------

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', mei: '05', jun: '06',
  jul: '07', aug: '08', ogo: '08', sep: '09', oct: '10', okt: '10', nov: '11', dec: '12', dis: '12',
};

function isValidIso(y: number, m: number, d: number): boolean {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Accepts ISO, DD/MM/YYYY (Malaysian), DD-MM-YYYY, "15 Jan 2024", "Jan 15, 2024". */
export function toIsoDate(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const s = input.trim();

  let m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
  if (m && isValidIso(+m[1], +m[2], +m[3])) return iso(+m[1], +m[2], +m[3]);

  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (isValidIso(y, +m[2], +m[1])) return iso(y, +m[2], +m[1]);
  }

  m = s.match(/(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})/i);
  if (m) {
    const mon = MONTHS[m[2].toLowerCase()];
    if (mon && isValidIso(+m[3], +mon, +m[1])) return iso(+m[3], +mon, +m[1]);
  }

  m = s.match(/([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/i);
  if (m) {
    const mon = MONTHS[m[1].toLowerCase()];
    if (mon && isValidIso(+m[3], +mon, +m[2])) return iso(+m[3], +mon, +m[2]);
  }

  return null;
}

// ---------------------------------------------------------------------------
// Normalise Gemini output (never trust the model's maths or shapes)
// ---------------------------------------------------------------------------

export function normalizeScanResult(raw: unknown, source: ReceiptScanResult['source']): ReceiptScanResult {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;

  const items: ReceiptItem[] = Array.isArray(r.items)
    ? r.items
        .map((it: any): ReceiptItem | null => {
          const name = cleanString(it?.name);
          const amount = toNumber(it?.amount);
          if (!name || amount === null) return null;
          const type: ReceiptItemType =
            it?.type === 'labour' || it?.type === 'part' || it?.type === 'other' ? it.type : guessItemType(name);
          const qty = toNumber(it?.qty);
          return { name, type, qty: qty && qty > 0 ? qty : 1, amount: round2(Math.max(0, amount)) };
        })
        .filter((x: ReceiptItem | null): x is ReceiptItem => x !== null)
        .slice(0, 50)
    : [];

  const sumBy = (t: (i: ReceiptItem) => boolean) => round2(items.filter(t).reduce((a, i) => a + i.amount, 0));

  const grandTotal = toNumber(r.grandTotal);
  let labourTotal = items.length ? sumBy((i) => i.type === 'labour') : toNumber(r.labourTotal) ?? 0;
  let partsTotal = items.length ? sumBy((i) => i.type !== 'labour') : toNumber(r.partsTotal) ?? 0;

  // No item prices at all, but we know the grand total: put it all under parts.
  if (!items.length && grandTotal !== null && partsTotal + labourTotal === 0) {
    partsTotal = round2(grandTotal);
  }

  const mileageRaw = toNumber(r.mileage);
  const mileage = mileageRaw !== null && mileageRaw > 0 && mileageRaw < 1_000_000 ? Math.round(mileageRaw) : null;

  const plateStr = cleanString(r.plate, 15);
  const c = (r.confidence && typeof r.confidence === 'object' ? r.confidence : {}) as Record<string, unknown>;

  const date = toIsoDate(r.date);

  return {
    source,
    date,
    shopName: cleanString(r.shopName, 80),
    plate: plateStr ? plateStr.toUpperCase() : null,
    mileage,
    items,
    partsTotal: round2(partsTotal),
    labourTotal: round2(labourTotal),
    grandTotal: grandTotal !== null && grandTotal >= 0 ? round2(grandTotal) : null,
    confidence: {
      date: date ? clamp01(c.date, 0.7) : 0,
      total: grandTotal !== null ? clamp01(c.total, 0.7) : 0,
      mileage: mileage !== null ? clamp01(c.mileage, 0.5) : 0,
      items: items.length ? clamp01(c.items, 0.6) : 0,
    },
  };
}

// ---------------------------------------------------------------------------
// Regex fallback (used when Gemini fails): works on raw OCR text
// ---------------------------------------------------------------------------

function extractDate(text: string): string | null {
  const patterns = [
    /\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{4}\b/,
    /\b\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}\b/,
    /\b\d{1,2}\s+[a-z]{3}[a-z]*\.?\s+\d{4}\b/i,
    /\b[a-z]{3}[a-z]*\.?\s+\d{1,2},?\s+\d{4}\b/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) {
      const d = toIsoDate(m[0]);
      if (d) return d;
    }
  }
  return null;
}

function extractGrandTotal(text: string): number | null {
  const patterns = [
    /(?:grand|grant)\s*total[:\s]*(?:RM)?\s*([\d,]+\.\d{2})/i,
    /(?:jumlah\s*besar|jumlah\s*keseluruhan)[:\s]*(?:RM)?\s*([\d,]+\.\d{2})/i,
    /(?:^|\n)\s*(?:net\s*)?total[:\s]*(?:RM)?\s*([\d,]+\.\d{2})/i,
    /(?:^|\n)\s*jumlah[:\s]*(?:RM)?\s*([\d,]+\.\d{2})/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) {
      const n = parseFloat(m[1].replace(/,/g, ''));
      if (isFinite(n) && n > 0) return n;
    }
  }
  // Last resort: the largest money-looking number on the receipt.
  const all = [...text.matchAll(/\b(\d{1,6}(?:,\d{3})*\.\d{2})\b/g)].map((m) => parseFloat(m[1].replace(/,/g, '')));
  return all.length ? Math.max(...all) : null;
}

function cleanItemName(raw: string): string {
  return raw
    .replace(/>>.*$/, '') // "...ADV160>>23100-K1Z-000S" -> "...ADV160"
    .replace(/\(\s*[A-Z0-9]{3,}-[A-Z0-9\-]+\s*\)/gi, '') // "(08232-P99-BSHSL)"
    .replace(/(\s+-?\d{1,6}(?:,\d{3})*\.\d{2})+\s*$/, '') // trailing price columns
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[\s\-]+$/, '')
    .trim();
}

function extractItems(text: string): ReceiptItem[] {
  const items: ReceiptItem[] = [];
  for (const line of text.split('\n')) {
    // "1) VB27 - DRIVE BELT KIT ..." / "1. ITEM" / "- ITEM"
    const m =
      line.match(/^\s*\d{1,2}[\).]\s*(?:[A-Z0-9]{2,10}\s*[-–]\s*)?(.{3,})$/i) ||
      line.match(/^\s*[\-\*•]\s*(.{3,})$/);
    if (!m) continue;
    const name = cleanItemName(m[1]);
    if (name.length < 3 || /^(item|qty|price|total|subtotal|tax)\b/i.test(name)) continue;

    // Price on the same line? Use the last money value (line total after discount).
    const money = [...line.matchAll(/\b(\d{1,6}(?:,\d{3})*\.\d{2})\b/g)].map((x) => parseFloat(x[1].replace(/,/g, '')));
    const amount = money.length ? money[money.length - 1] : 0;

    if (!items.some((i) => i.name.toLowerCase() === name.toLowerCase())) {
      items.push({ name, type: guessItemType(name), qty: 1, amount: round2(amount) });
    }
  }
  return items.slice(0, 50);
}

function extractPlate(text: string): string | null {
  const m = text.match(
    /(?:vehicle(?:\s*no\.?)?|no\.?\s*kenderaan|kenderaan|plate(?:\s*no\.?)?|reg(?:istration)?\s*no\.?)\s*[:\-]?\s*([A-Z]{1,3}\s?\d{1,4}\s?[A-Z]{0,2})\b/i,
  );
  return m ? m[1].replace(/\s+/g, '').toUpperCase() : null;
}

function extractMileage(text: string): number | null {
  // Labelled values only: a bare "123 km" on a receipt is too often a part spec.
  const m = text.match(/(?:mileage|odometer|odo|meter|bacaan\s*meter|km\s*reading)\s*[:\-]?\s*(\d{1,3}(?:,\d{3})+|\d{2,7})/i);
  if (!m) return null;
  const n = parseInt(m[1].replace(/,/g, ''), 10);
  return n > 0 && n < 1_000_000 ? n : null;
}

function extractShopName(text: string): string | null {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 10);
  const skip = /^(receipt|invoice|bill|tax|date|cashier|clerk|vehicle|sales\s*to|cash\s*sales|resit|no\.?\s)/i;
  const tidy = (l: string) =>
    l
      .replace(/\s+\d{6,}.*$/, '') // company reg number after the name
      .replace(/\(\s*\d+-[A-Z]\s*\)/gi, '')
      .trim();

  for (const l of lines) {
    if (l.length > 6 && l.length < 90 && !skip.test(l) && /sdn\.?\s*bhd|\bplt\b|enterprise|trading|motor|workshop|bengkel/i.test(l)) {
      return tidy(l);
    }
  }
  for (const l of lines) {
    const caps = (l.match(/[A-Z]/g) || []).length;
    if (l.length > 8 && l.length < 80 && !skip.test(l) && caps >= 3 && caps > l.length * 0.4) return tidy(l);
  }
  return null;
}

/** Build a ReceiptScanResult from raw OCR text with regex heuristics. */
export function parseReceiptText(text: string): ReceiptScanResult {
  const items = extractItems(text);
  const grandTotal = extractGrandTotal(text);
  const labourTotal = round2(items.filter((i) => i.type === 'labour').reduce((a, i) => a + i.amount, 0));
  const itemsHavePrices = items.some((i) => i.amount > 0);

  // Prices often sit in separate OCR columns; if we couldn't pair them, derive parts from the grand total.
  const partsTotal = itemsHavePrices
    ? round2(items.filter((i) => i.type !== 'labour').reduce((a, i) => a + i.amount, 0))
    : round2(Math.max(0, (grandTotal ?? 0) - labourTotal));

  const date = extractDate(text);
  const mileage = extractMileage(text);

  return {
    source: 'fallback',
    date,
    shopName: extractShopName(text),
    plate: extractPlate(text),
    mileage,
    items,
    partsTotal,
    labourTotal,
    grandTotal: grandTotal !== null ? round2(grandTotal) : null,
    confidence: {
      date: date ? 0.7 : 0,
      total: grandTotal !== null ? 0.6 : 0,
      mileage: mileage !== null ? 0.4 : 0,
      items: items.length ? (itemsHavePrices ? 0.5 : 0.3) : 0,
    },
  };
}
