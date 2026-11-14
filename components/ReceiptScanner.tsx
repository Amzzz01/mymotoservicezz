import React, { useState, useRef } from 'react';
import { useReceiptQuota } from '../hooks/useReceiptQuota';
import { useReceiptScanner } from '../hooks/useReceiptScanner';
import { ParsedReceiptData, ReceiptScanResult } from '../types';
import { useApp } from '../context/AppContext';
import { fmt } from '../translations';
import type { ReceiptScanErrorCode } from '../services/receiptScanner';
import Spinner from './Spinner';

interface ReceiptScannerProps {
  onReceiptScanned: (data: ParsedReceiptData, imageFile: File) => void;
  onCancel: () => void;
}

const CameraIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className}>
    <path fillRule="evenodd" d="M1 8a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 018.07 3h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0016.07 6H17a2 2 0 012 2v7a2 2 0 01-2 2H3a2 2 0 01-2-2V8zm13.5 3a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM10 14a3 3 0 100-6 3 3 0 000 6z" clipRule="evenodd" />
  </svg>
);

const UploadIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className}>
    <path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zM6.293 6.707a1 1 0 010-1.414l3-3a1 1 0 011.414 0l3 3a1 1 0 01-1.414 1.414L11 5.414V13a1 1 0 11-2 0V5.414L7.707 6.707a1 1 0 01-1.414 0z" clipRule="evenodd" />
  </svg>
);

const WrenchIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className}>
    <path fillRule="evenodd" d="M19 5.5a4.5 4.5 0 01-4.791 4.49c-.873-.055-1.808.128-2.368.8l-6.024 7.23a2.724 2.724 0 11-3.837-3.837L9.21 8.16c.672-.56.855-1.495.8-2.368a4.5 4.5 0 015.873-4.575c.324.105.39.51.15.752L13.34 4.66a.455.455 0 00-.11.494 3.01 3.01 0 001.617 1.617c.17.07.363.02.493-.111l2.692-2.692c.241-.241.647-.174.752.15.14.435.216.9.216 1.382zM4 17a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
  </svg>
);

const CheckCircleIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className}>
    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.857-9.809a.75.75 0 00-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z" clipRule="evenodd" />
  </svg>
);

const ExclamationTriangleIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className}>
    <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
  </svg>
);

/** Convert the API result into the shape MaintenanceForm consumes. */
export function toParsedReceiptData(r: ReceiptScanResult, photoDataUrl: string): ParsedReceiptData {
  const names = r.items.map((i) => i.name);
  const conf = r.confidence;
  return {
    date: r.date || new Date().toISOString().split('T')[0],
    serviceDescription: names.length ? names.join(', ') : '',
    partsCost: r.partsTotal,
    laborCost: r.labourTotal,
    totalCost: r.grandTotal ?? r.partsTotal + r.labourTotal,
    supplierName: r.shopName || undefined,
    source: r.source,
    plate: r.plate,
    mileage: r.mileage,
    items: r.items,
    grandTotal: r.grandTotal,
    photoDataUrl,
    confidence: {
      date: conf.date,
      amount: conf.total,
      mileage: conf.mileage,
      items: conf.items,
      overall: (conf.date + conf.total + conf.items) / 3,
    },
  };
}

const ReceiptScanner: React.FC<ReceiptScannerProps> = ({ onReceiptScanned, onCancel }) => {
  const { t } = useApp();
  const { quotaStatus, incrementQuota, loading: quotaLoading } = useReceiptQuota();
  const { scanning, errorCode, errorDetail, scanReceiptImage, clearError } = useReceiptScanner();

  const [localError, setLocalError] = useState<string | null>(null);
  const [showQuotaWarning, setShowQuotaWarning] = useState(false);
  const [showDebugPanel, setShowDebugPanel] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const errorMessages: Record<ReceiptScanErrorCode, string> = {
    NOT_IMAGE: t.scanErrNotImage,
    NOT_SIGNED_IN: t.scanErrNotSignedIn,
    AUTH: t.scanErrAuth,
    NO_TEXT: t.scanErrNoText,
    TOO_LARGE: t.scanErrTooLarge,
    NETWORK: t.scanErrNetwork,
    SERVER: t.scanErrServer,
  };
  const displayError = localError ?? (errorCode ? errorMessages[errorCode] : null);

  const performScan = async (file: File) => {
    setShowQuotaWarning(false);
    setLocalError(null);
    clearError();

    console.log('🔍 Scanning receipt:', file.name, `(${(file.size / 1024).toFixed(0)} KB)`);
    const output = await scanReceiptImage(file);
    if (!output) return;

    console.log(`✅ Receipt scanned (${output.result.source}):`, output.result);

    incrementQuota().then((ok) => {
      if (!ok) console.warn('Failed to update scan quota');
    });

    onReceiptScanned(toParsedReceiptData(output.result, output.photo.dataUrl), file);
  };

  const handleFileSelect = async (file: File) => {
    if (!file) return;
    setLocalError(null);
    clearError();

    if (!file.type.startsWith('image/')) {
      setLocalError(t.scanErrNotImage);
      return;
    }
    // Large photos are fine now: they're shrunk in the browser before upload.
    if (file.size > 25 * 1024 * 1024) {
      setLocalError(t.scanErrTooLarge);
      return;
    }

    if (!quotaStatus) {
      setLocalError(t.quotaCheckFailed);
      return;
    }
    if (quotaStatus.remaining <= 0) {
      setLocalError(
        fmt(t.monthlyLimitReached, {
          used: quotaStatus.limit,
          limit: quotaStatus.limit,
          date: quotaStatus.nextReset.toLocaleDateString(),
        }),
      );
      return;
    }
    if (quotaStatus.remaining < 10) {
      setPendingFile(file);
      setShowQuotaWarning(true);
      return;
    }

    await performScan(file);
  };

  const handleQuotaWarningContinue = () => {
    if (pendingFile) {
      performScan(pendingFile);
      setPendingFile(null);
    }
  };

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow picking the same file again after an error
    if (file) handleFileSelect(file);
  };

  if (quotaLoading) {
    return (
      <div className="text-center py-8">
        <Spinner size="lg" variant="brand" className="mx-auto mb-4" />
        <p className="text-slate-400">{t.loadingShort}</p>
      </div>
    );
  }

  if (showQuotaWarning && quotaStatus) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3 text-yellow-400">
          <ExclamationTriangleIcon className="w-8 h-8" />
          <h3 className="text-xl font-bold">{t.lowScanQuota}</h3>
        </div>

        <div className="bg-slate-700/50 rounded-lg p-4 space-y-2">
          <p className="text-slate-300">{fmt(t.lowQuotaMessage, { n: quotaStatus.remaining })}</p>
          <p className="text-sm text-slate-400">
            {fmt(t.quotaResetsOn, { date: quotaStatus.nextReset.toLocaleDateString() })}
          </p>
        </div>

        <div className="flex gap-3 justify-end">
          <button
            onClick={() => {
              setShowQuotaWarning(false);
              setPendingFile(null);
            }}
            className="px-4 py-2 text-slate-300 hover:bg-slate-700 rounded-md transition-colors"
          >
            {t.cancel}
          </button>
          <button
            onClick={handleQuotaWarningContinue}
            className="px-4 py-2 bg-cyan-500 text-slate-900 font-semibold rounded-md hover:bg-cyan-400 transition-colors"
          >
            {t.continueAnyway}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Quota Status */}
      {quotaStatus && (
        <div className="bg-slate-700/50 rounded-lg p-4">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-sm font-medium text-slate-300">{t.receiptScansThisMonth}</h4>
            <button
              onClick={() => setShowDebugPanel(!showDebugPanel)}
              className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
            >
              <WrenchIcon className="w-4 h-4" />
              {showDebugPanel ? t.hideDebug : t.showDebug}
            </button>
          </div>
          <div className="flex items-center justify-between text-lg font-bold">
            <span className={quotaStatus.status === 'danger' ? 'text-red-400' : quotaStatus.status === 'warning' ? 'text-yellow-400' : 'text-green-400'}>
              {quotaStatus.used}/{quotaStatus.limit}
            </span>
            <span className="text-slate-400 text-sm">
              {fmt(t.resetsOn, { date: quotaStatus.nextReset.toLocaleDateString() })}
            </span>
          </div>
          <div className="mt-2 bg-slate-600 rounded-full h-2 overflow-hidden">
            <div
              className={`h-full transition-all ${
                quotaStatus.status === 'danger' ? 'bg-red-500' :
                quotaStatus.status === 'warning' ? 'bg-yellow-500' :
                'bg-green-500'
              }`}
              style={{ width: `${quotaStatus.percentage}%` }}
            />
          </div>
        </div>
      )}

      {/* Debug Panel */}
      {showDebugPanel && (
        <div className="bg-slate-700/50 rounded-lg p-4 space-y-2 border border-slate-600 text-xs text-slate-400">
          <p className="flex items-center gap-2 text-cyan-300 font-semibold">
            <CheckCircleIcon className="w-4 h-4 text-cyan-400" />
            {t.debugEngine}
          </p>
          <p>{t.debugCompress}</p>
          <p>{t.debugConsole}</p>
          {errorDetail && <p className="font-mono text-red-300 break-all">{errorDetail}</p>}
        </div>
      )}

      {/* Error Display */}
      {displayError && (
        <div className="bg-red-900/30 border border-red-600 rounded-lg p-4">
          <div className="flex items-start gap-3">
            <ExclamationTriangleIcon className="w-6 h-6 text-red-400 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <h4 className="font-semibold text-red-300 mb-1">{t.scanFailed}</h4>
              <p className="text-sm text-red-200 whitespace-pre-line">{displayError}</p>
            </div>
          </div>
        </div>
      )}

      {/* Main Scanner Interface */}
      {!scanning ? (
        <div className="space-y-4">
          <div className="text-center">
            <h3 className="text-xl font-bold text-cyan-400 mb-2">{t.scanReceipt}</h3>
            <p className="text-slate-400 text-sm mb-4">{t.scanReceiptIntro}</p>
          </div>

          {/* Camera Button */}
          <div className="bg-slate-700/30 border-2 border-dashed border-slate-600 rounded-lg p-6 hover:border-cyan-500 transition-colors group cursor-pointer">
            <label htmlFor="camera-input" className="cursor-pointer flex flex-col items-center">
              <div className="w-24 h-24 rounded-full bg-slate-700 group-hover:bg-slate-600 transition-colors flex items-center justify-center mb-3">
                <CameraIcon className="w-12 h-12 text-cyan-400" />
              </div>
              <span className="text-lg font-semibold text-slate-200 group-hover:text-cyan-400 transition-colors">
                {t.takePhoto}
              </span>
              <span className="text-sm text-slate-400 mt-1">{t.useCamera}</span>
              <input
                id="camera-input"
                type="file"
                accept="image/*"
                capture="environment"
                onChange={onInputChange}
                className="hidden"
              />
            </label>
          </div>

          {/* Upload Button */}
          <div className="bg-slate-700/30 border-2 border-dashed border-slate-600 rounded-lg p-6 hover:border-cyan-500 transition-colors group cursor-pointer">
            <label htmlFor="file-input" className="cursor-pointer flex flex-col items-center">
              <div className="w-24 h-24 rounded-full bg-slate-700 group-hover:bg-slate-600 transition-colors flex items-center justify-center mb-3">
                <UploadIcon className="w-12 h-12 text-cyan-400" />
              </div>
              <span className="text-lg font-semibold text-slate-200 group-hover:text-cyan-400 transition-colors">
                {t.uploadImage}
              </span>
              <span className="text-sm text-slate-400 mt-1">{t.fromGallery}</span>
              <input
                id="file-input"
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={onInputChange}
                className="hidden"
              />
            </label>
          </div>

          <div className="mt-6 flex justify-end">
            <button
              onClick={onCancel}
              className="px-4 py-2 text-slate-300 hover:bg-slate-700 rounded-md transition-colors"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      ) : (
        <div className="text-center py-8">
          <Spinner size="xl" variant="brand" className="mx-auto mb-4" />
          <h3 className="text-xl font-bold text-cyan-400 mb-2">{t.scanningReceipt}</h3>
          <p className="text-slate-400 text-sm">{t.scanningReceiptDesc}</p>
          <div className="mt-4 flex items-center justify-center gap-2 text-slate-500 text-xs">
            <span className="animate-pulse">●</span>
            <span>{t.scanUsuallyTakes}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default ReceiptScanner;
