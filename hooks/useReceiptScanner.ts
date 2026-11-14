import { useCallback, useState } from 'react';
import { scanReceipt, ReceiptScanError, ReceiptScanErrorCode, ReceiptScanOutput } from '../services/receiptScanner';

interface UseReceiptScannerReturn {
  scanning: boolean;
  /** Error code (translate in the UI) */
  errorCode: ReceiptScanErrorCode | null;
  /** Raw error detail for the debug panel */
  errorDetail: string | null;
  scanReceiptImage: (file: File) => Promise<ReceiptScanOutput | null>;
  clearError: () => void;
}

/**
 * Hook for scanning receipts via /api/scan-receipt (Gemini + Vision fallback).
 * Returns the result directly from scanReceiptImage so callers don't need effects.
 */
export function useReceiptScanner(): UseReceiptScannerReturn {
  const [scanning, setScanning] = useState(false);
  const [errorCode, setErrorCode] = useState<ReceiptScanErrorCode | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);

  const scanReceiptImage = useCallback(async (file: File) => {
    setScanning(true);
    setErrorCode(null);
    setErrorDetail(null);
    try {
      const output = await scanReceipt(file);
      const r = output.result;
      if (!r.items.length && r.grandTotal === null && !r.date) {
        setErrorCode('NO_TEXT');
        return null;
      }
      return output;
    } catch (err) {
      console.error('Receipt scan error:', err);
      if (err instanceof ReceiptScanError) {
        setErrorCode(err.code);
        setErrorDetail(err.message !== err.code ? err.message : null);
      } else {
        setErrorCode('SERVER');
        setErrorDetail(err instanceof Error ? err.message : null);
      }
      return null;
    } finally {
      setScanning(false);
    }
  }, []);

  const clearError = useCallback(() => {
    setErrorCode(null);
    setErrorDetail(null);
  }, []);

  return { scanning, errorCode, errorDetail, scanReceiptImage, clearError };
}
