import React, { useState, useEffect } from 'react';
import { MaintenanceRecord, Vehicle, ParsedReceiptData, ReceiptItem } from '../types';
import ReceiptScanner from './ReceiptScanner';
import ReceiptItemsTable, { itemsMismatch } from './ReceiptItemsTable';
import { useApp } from '../context/AppContext';
import { fmt } from '../translations';
import { normalizePlate } from '../api/_lib/receiptParser';

/** Fields that can be flagged amber after a receipt scan. */
type ReviewField = 'date' | 'kilometers' | 'costs' | 'items';

interface ScanInfo {
  source: 'gemini' | 'fallback';
  grandTotal: number | null;
  plate: string | null;
  /** 'matched' = bike auto-selected; 'mismatch' = plate didn't match any bike */
  plateStatus: 'matched' | 'mismatch' | null;
  kmFromOdometer: boolean;
}

const LOW_CONFIDENCE = 0.7;
const round2 = (n: number) => Math.round(n * 100) / 100;

interface MaintenanceFormProps {
  onAddRecord: (record: Omit<MaintenanceRecord, 'id'>) => void;
  onUpdateRecord: (id: string, record: Omit<MaintenanceRecord, 'id'>) => void;
  vehicles: Vehicle[];
  activeVehicle: Vehicle | null;
  editingRecord?: MaintenanceRecord | null;
  onCancelEdit?: () => void;
  /** Nonce from the FAB quick-action sheet: opens the choice screen (Add record) when it changes. */
  openChoiceTrigger?: number;
  /** Nonce from the FAB quick-action sheet: opens the receipt scanner directly (Scan receipt) when it changes. */
  openScannerTrigger?: number;
  /** Switch the active bike (used when a scanned receipt's plate matches another bike). */
  onSelectVehicle?: (vehicleId: string) => void | Promise<void>;
}

const PlusIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className}>
    <path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z" />
  </svg>
);

const PhotoIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className}>
    <path fillRule="evenodd" d="M1 5.25A2.25 2.25 0 013.25 3h13.5A2.25 2.25 0 0119 5.25v9.5A2.25 2.25 0 0116.75 17H3.25A2.25 2.25 0 011 14.75v-9.5zm1.5 5.81v3.69c0 .414.336.75.75.75h13.5a.75.75 0 00.75-.75v-2.69l-2.22-2.219a.75.75 0 00-1.06 0l-1.91 1.909.47.47a.75.75 0 11-1.06 1.06L6.53 8.091a.75.75 0 00-1.06 0l-2.97 2.97zM12 7a1 1 0 11-2 0 1 1 0 012 0z" clipRule="evenodd" />
  </svg>
);

const TrashIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className}>
    <path fillRule="evenodd" d="M8.75 1A2.75 2.75 0 006 3.75v.443c-.795.077-1.58.22-2.365.468a.75.75 0 10.23 1.482l.149-.022.841 10.518A2.75 2.75 0 007.596 19h4.807a2.75 2.75 0 002.742-2.53l.841-10.52.149.023a.75.75 0 00.23-1.482A41.03 41.03 0 0014 4.193V3.75A2.75 2.75 0 0011.25 1h-2.5zM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4zM8.58 7.72a.75.75 0 00-1.5.06l.3 7.5a.75.75 0 101.5-.06l-.3-7.5zm4.34.06a.75.75 0 10-1.5-.06l-.3 7.5a.75.75 0 101.5.06l.3-7.5z" clipRule="evenodd" />
  </svg>
);

const CameraIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className}>
    <path fillRule="evenodd" d="M1 8a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 018.07 3h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0016.07 6H17a2 2 0 012 2v7a2 2 0 01-2 2H3a2 2 0 01-2-2V8zm13.5 3a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM10 14a3 3 0 100-6 3 3 0 000 6z" clipRule="evenodd" />
  </svg>
);

const EditIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className}>
    <path d="M2.695 14.763l-1.262 3.154a.5.5 0 00.65.65l3.155-1.262a4 4 0 001.343-.885L17.5 5.5a2.121 2.121 0 00-3-3L3.58 13.42a4 4 0 00-.885 1.343z" />
  </svg>
);

const MaintenanceForm: React.FC<MaintenanceFormProps> = ({
  onAddRecord,
  onUpdateRecord,
  vehicles,
  activeVehicle,
  editingRecord = null,
  onCancelEdit,
  openChoiceTrigger,
  openScannerTrigger,
  onSelectVehicle
}) => {
  const { t } = useApp();
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [description, setDescription] = useState('');
  const [kilometers, setKilometers] = useState('');
  const [partsCost, setPartsCost] = useState('');
  const [laborCost, setLaborCost] = useState('');
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [isFormVisible, setIsFormVisible] = useState(false);
  const [showReceiptScanner, setShowReceiptScanner] = useState(false);
  const [showChoiceScreen, setShowChoiceScreen] = useState(false);
  const [shopName, setShopName] = useState('');
  const [items, setItems] = useState<ReceiptItem[]>([]);
  const [scanInfo, setScanInfo] = useState<ScanInfo | null>(null);
  const [reviewFields, setReviewFields] = useState<Set<ReviewField>>(new Set());

  const needsReview = (f: ReviewField) => reviewFields.has(f);
  const markReviewed = (f: ReviewField) =>
    setReviewFields((prev) => {
      if (!prev.has(f)) return prev;
      const next = new Set(prev);
      next.delete(f);
      return next;
    });

  const baseInputCls =
    'w-full bg-slate-50 dark:bg-slate-700 border rounded-md p-2 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500';
  const inputCls = (f?: ReviewField) =>
    `${baseInputCls} ${
      f && needsReview(f)
        ? 'border-amber-400 dark:border-amber-500 ring-1 ring-amber-400/60 bg-amber-50 dark:bg-amber-900/20'
        : 'border-slate-300 dark:border-slate-600'
    }`;

  const resetScanState = () => {
    setShopName('');
    setItems([]);
    setScanInfo(null);
    setReviewFields(new Set());
  };

  /** Editing the item list keeps the parts/labour totals in sync. */
  const handleItemsChange = (next: ReceiptItem[]) => {
    setItems(next);
    const labour = next.filter((i) => i.type === 'labour').reduce((a, i) => a + (Number(i.amount) || 0), 0);
    const parts = next.filter((i) => i.type !== 'labour').reduce((a, i) => a + (Number(i.amount) || 0), 0);
    setPartsCost(round2(parts).toString());
    setLaborCost(round2(labour).toString());
    markReviewed('items');
    markReviewed('costs');
  };

  // Load editing record data when editingRecord changes
  useEffect(() => {
    if (editingRecord) {
      setDate(editingRecord.date);
      setDescription(editingRecord.description);
      setKilometers(editingRecord.kilometers.toString());
      setPartsCost(editingRecord.partsCost ? editingRecord.partsCost.toString() : '');
      setLaborCost(editingRecord.laborCost ? editingRecord.laborCost.toString() : '');
      setNotes(editingRecord.notes || '');
      setPhotos(editingRecord.photos || []);
      setShopName(editingRecord.shopName || '');
      setItems(editingRecord.items || []);
      setScanInfo(null);
      setReviewFields(new Set());
      setIsFormVisible(true);
      setShowReceiptScanner(false);
      setShowChoiceScreen(false);
      setError('');
    }
  }, [editingRecord]);

  // FAB "Add record" quick action: open the same choice screen the inline button opens.
  useEffect(() => {
    if (openChoiceTrigger) {
      setShowChoiceScreen(true);
      setIsFormVisible(false);
      setShowReceiptScanner(false);
    }
  }, [openChoiceTrigger]);

  // FAB "Scan receipt" quick action: skip the choice screen and open the scanner directly.
  useEffect(() => {
    if (openScannerTrigger) {
      setShowChoiceScreen(false);
      setIsFormVisible(false);
      setShowReceiptScanner(true);
    }
  }, [openScannerTrigger]);

  const handleReceiptScanned = (data: ParsedReceiptData, imageFile: File) => {
    const conf = data.confidence;
    const scannedItems = data.items || [];

    // 1. Pick the bike: match the receipt's plate against registered bikes.
    const plate = normalizePlate(data.plate);
    const matched = plate ? vehicles.find((v) => normalizePlate(v.registrationNumber) === plate) : undefined;
    const targetVehicle = matched || activeVehicle;
    if (matched && activeVehicle && matched.id !== activeVehicle.id && onSelectVehicle) {
      Promise.resolve(onSelectVehicle(matched.id)).catch((err) => console.error('Failed to switch bike:', err));
    }
    const plateStatus: ScanInfo['plateStatus'] = !plate
      ? null
      : matched
        ? 'matched'
        : vehicles.some((v) => v.registrationNumber)
          ? 'mismatch'
          : null; // user never saved plates: nothing to compare

    // 2. Kilometers: receipt mileage if printed, else the bike's current odometer (to confirm).
    const kmFromOdometer = data.mileage == null;
    const km = data.mileage ?? targetVehicle?.currentOdometer;

    // 3. Fill the form.
    setDate(data.date);
    setDescription(data.serviceDescription);
    setKilometers(km != null ? String(km) : '');
    setPartsCost(data.partsCost ? data.partsCost.toString() : '');
    setLaborCost(data.laborCost ? data.laborCost.toString() : '');
    setShopName(data.supplierName || '');
    setItems(scannedItems);
    if (data.notes) setNotes((prev) => (prev ? `${prev}\n\n${data.notes}` : data.notes!));

    // 4. Flag what the user should double-check.
    const review = new Set<ReviewField>();
    if (conf.date < LOW_CONFIDENCE) review.add('date');
    if (kmFromOdometer || (conf.mileage ?? 0) < LOW_CONFIDENCE) review.add('kilometers');
    const mismatch = itemsMismatch(scannedItems, data.grandTotal);
    if (conf.amount < LOW_CONFIDENCE || mismatch) review.add('costs');
    if (scannedItems.length && ((conf.items ?? 0) < LOW_CONFIDENCE || mismatch)) review.add('items');
    if (data.source === 'fallback') {
      review.add('costs');
      if (scannedItems.length) review.add('items');
    }
    setReviewFields(review);
    setScanInfo({
      source: data.source || 'gemini',
      grandTotal: data.grandTotal ?? null,
      plate: data.plate || null,
      plateStatus,
      kmFromOdometer,
    });

    // 5. Attach the (already compressed) receipt photo.
    if (data.photoDataUrl) {
      setPhotos((prev) => [...prev, data.photoDataUrl!].slice(0, 5));
    } else {
      const reader = new FileReader();
      reader.onloadend = () => setPhotos((prev) => [...prev, reader.result as string].slice(0, 5));
      reader.readAsDataURL(imageFile);
    }

    setShowReceiptScanner(false);
    setIsFormVisible(true);
    setError('');
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    // Limit to 5 photos
    if (photos.length + files.length > 5) {
      setError(t.maxPhotosAllowed);
      return;
    }

    Array.from(files).forEach((file: File) => {
      // Check file size (max 2MB per photo)
      if (file.size > 2 * 1024 * 1024) {
        setError(t.photoSizeLimit);
        return;
      }

      const reader = new FileReader();
      reader.onloadend = () => {
        setPhotos(prev => [...prev, reader.result as string]);
      };
      reader.readAsDataURL(file);
    });
  };

  const removePhoto = (index: number) => {
    setPhotos(prev => prev.filter((_, i) => i !== index));
  };

  const handleCancel = () => {
    setIsFormVisible(false);
    setShowReceiptScanner(false);
    setShowChoiceScreen(false);
    setError('');
    setPhotos([]);
    resetScanState();

    // Reset form if editing
    if (editingRecord && onCancelEdit) {
      onCancelEdit();
      setDescription('');
      setKilometers('');
      setPartsCost('');
      setLaborCost('');
      setNotes('');
      setPhotos([]);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!activeVehicle) {
      setError(t.pleaseSelectVehicle);
      return;
    }

    if (!date || !description || !kilometers) {
      setError(t.dateDescKmRequired);
      return;
    }

    const kmNumber = parseInt(kilometers, 10);
    if (isNaN(kmNumber) || kmNumber < 0) {
      setError(t.invalidKilometers);
      return;
    }

    // Validate costs if provided
    if (partsCost && (isNaN(parseFloat(partsCost)) || parseFloat(partsCost) < 0)) {
      setError(t.partsCostInvalid);
      return;
    }

    if (laborCost && (isNaN(parseFloat(laborCost)) || parseFloat(laborCost) < 0)) {
      setError(t.laborCostInvalid);
      return;
    }

    const cleanItems: ReceiptItem[] = items
      .map((i) => ({ ...i, name: i.name.trim(), amount: round2(Number(i.amount) || 0), qty: i.qty || 1 }))
      .filter((i) => i.name);

    const recordData = {
      date,
      description,
      kilometers: kmNumber,
      motorcycleName: activeVehicle.name,
      motorcycleType: activeVehicle.type,
      vehicleId: activeVehicle.id,
      partsCost: partsCost ? parseFloat(partsCost) : undefined,
      laborCost: laborCost ? parseFloat(laborCost) : undefined,
      notes: notes || undefined,
      photos: photos.length > 0 ? photos : undefined,
      shopName: shopName.trim() || undefined,
      items: cleanItems.length > 0 ? cleanItems : undefined
    };

    if (editingRecord) {
      // Update existing record
      onUpdateRecord(editingRecord.id, recordData);
      if (onCancelEdit) onCancelEdit();
    } else {
      // Add new record
      onAddRecord(recordData);
    }

    // Reset form
    setDescription('');
    setKilometers('');
    setPartsCost('');
    setLaborCost('');
    setNotes('');
    setPhotos([]);
    resetScanState();
    setError('');
    setIsFormVisible(false);
  };

  if (!activeVehicle) {
    return (
      <div className="mb-8 text-center py-8 bg-white dark:bg-slate-800 rounded-lg">
        <p className="text-slate-500 dark:text-slate-400">{t.addVehicleFirst}</p>
      </div>
    );
  }

  return (
    <div className="mb-8">
      {/* Single "Add Maintenance Record" Button - Shows First. Desktop/tablet only:
          on mobile this is redundant with the BottomNav FAB, which has no md+ equivalent yet. */}
      {!isFormVisible && !showReceiptScanner && !showChoiceScreen ? (
        <div className="hidden md:block text-center">
          <button
            onClick={() => setShowChoiceScreen(true)}
            className="inline-flex items-center gap-2 bg-cyan-500 hover:bg-cyan-400 text-slate-900 font-bold py-2 px-4 sm:py-3 sm:px-6 rounded-lg shadow-lg shadow-cyan-500/20 transition-all duration-300 transform hover:scale-105 text-sm sm:text-base"
          >
            <PlusIcon className="w-5 h-5" />
            {t.addNewMaintenanceRecord}
          </button>
        </div>
      ) : null}

      {/* Choice Screen Modal - Scan or Manual Entry */}
      {showChoiceScreen && !isFormVisible && !showReceiptScanner ? (
        <>
          {/* Backdrop Overlay */}
          <div
            className="fixed inset-0 bg-black bg-opacity-50 z-40 animate-fade-in"
            onClick={() => setShowChoiceScreen(false)}
          />

          {/* Modal Content */}
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="bg-white dark:bg-slate-800 w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl shadow-2xl animate-slide-up sm:animate-fade-in overflow-hidden">
              {/* Modal Header */}
              <div className="bg-slate-100 dark:bg-slate-700 px-6 py-4 border-b border-slate-200 dark:border-slate-600">
                <h3 className="text-lg font-bold text-cyan-600 dark:text-cyan-400">{t.addMaintenanceRecord}</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{t.chooseMethod}</p>
              </div>

              {/* Modal Body */}
              <div className="p-6 space-y-4">
                {/* Scan Receipt Option */}
                <button
                  onClick={() => {
                    setShowChoiceScreen(false);
                    setShowReceiptScanner(true);
                  }}
                  className="w-full flex items-center gap-4 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-white font-bold p-5 rounded-xl shadow-lg transition-all duration-300 transform hover:scale-[1.02] active:scale-[0.98]"
                >
                  <div className="bg-white bg-opacity-20 p-3 rounded-lg">
                    <CameraIcon className="w-8 h-8" />
                  </div>
                  <div className="text-left flex-1">
                    <div className="text-lg font-bold">{t.scanReceipt}</div>
                    <div className="text-sm opacity-90">{t.autoFillFromPhoto}</div>
                  </div>
                  <svg className="w-6 h-6 opacity-70" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </button>

                {/* Manual Entry Option */}
                <button
                  onClick={() => {
                    setShowChoiceScreen(false);
                    setIsFormVisible(true);
                  }}
                  className="w-full flex items-center gap-4 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-800 dark:text-white font-bold p-5 rounded-xl shadow-lg transition-all duration-300 transform hover:scale-[1.02] active:scale-[0.98]"
                >
                  <div className="bg-slate-200 dark:bg-slate-600 p-3 rounded-lg">
                    <EditIcon className="w-8 h-8" />
                  </div>
                  <div className="text-left flex-1">
                    <div className="text-lg font-bold">{t.manualEntry}</div>
                    <div className="text-sm opacity-90">{t.typeDetailsYourself}</div>
                  </div>
                  <svg className="w-6 h-6 opacity-70" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </div>

              {/* Modal Footer */}
              <div className="px-6 py-4 bg-slate-100 dark:bg-slate-700 border-t border-slate-200 dark:border-slate-600">
                <button
                  onClick={() => setShowChoiceScreen(false)}
                  className="w-full py-3 text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white font-medium transition-colors rounded-lg hover:bg-slate-200 dark:hover:bg-slate-600"
                >
                  {t.cancel}
                </button>
              </div>
            </div>
          </div>
        </>
      ) : null}

      {/* Receipt Scanner Component */}
      {showReceiptScanner && (
        <ReceiptScanner
          onReceiptScanned={handleReceiptScanned}
          onCancel={() => setShowReceiptScanner(false)}
        />
      )}

      {/* Maintenance Form */}
      {isFormVisible && (
        <div className="bg-white dark:bg-slate-800 p-4 sm:p-6 rounded-lg shadow-2xl animate-fade-in">
          <h2 className="text-xl font-bold mb-4 text-cyan-600 dark:text-cyan-400">
            {editingRecord ? t.editMaintenanceRecord : t.addMaintenanceRecord} - {activeVehicle.name}
          </h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Receipt scan summary */}
            {scanInfo && (
              <div className="rounded-md border border-cyan-300 dark:border-cyan-700 bg-cyan-50 dark:bg-cyan-900/20 px-3 py-2.5 text-sm space-y-1">
                <p className="font-medium text-cyan-800 dark:text-cyan-200">
                  {scanInfo.source === 'gemini' ? t.scannedWithAi : t.scannedWithBackup}
                </p>
                {scanInfo.plateStatus === 'matched' && scanInfo.plate && (
                  <p className="text-cyan-700 dark:text-cyan-300">✓ {fmt(t.vehicleMatched, { plate: scanInfo.plate })}</p>
                )}
                {scanInfo.plateStatus === 'mismatch' && scanInfo.plate && (
                  <p className="text-amber-700 dark:text-amber-300">
                    ⚠ {fmt(t.plateNoMatch, { plate: scanInfo.plate, bike: activeVehicle.name })}
                  </p>
                )}
                {reviewFields.size > 0 && (
                  <p className="text-amber-700 dark:text-amber-300">⚠ {t.fieldsToCheck}</p>
                )}
              </div>
            )}

            {/* Basic Info */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="date" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.date} *
                </label>
                <input
                  type="date"
                  id="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    markReviewed('date');
                  }}
                  className={inputCls('date')}
                />
              </div>
              <div>
                <label htmlFor="kilometers" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.odometerReading} (km) *
                </label>
                <input
                  type="number"
                  id="kilometers"
                  value={kilometers}
                  onChange={(e) => {
                    setKilometers(e.target.value);
                    markReviewed('kilometers');
                  }}
                  onFocus={() => markReviewed('kilometers')}
                  placeholder={`Current: ${activeVehicle.currentOdometer.toLocaleString()} km`}
                  className={inputCls('kilometers')}
                />
                {scanInfo?.kmFromOdometer && needsReview('kilometers') && (
                  <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{t.kmFromOdometer}</p>
                )}
              </div>
            </div>

            {/* Description */}
            <div>
              <label htmlFor="description" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t.serviceDescription} *
              </label>
              <textarea
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t.serviceDescPlaceholder}
                rows={3}
                className={inputCls()}
              />
            </div>

            {/* Shop / workshop */}
            <div>
              <label htmlFor="shopName" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t.shopName}
              </label>
              <input
                type="text"
                id="shopName"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder={t.shopNamePlaceholder}
                maxLength={80}
                className={inputCls()}
              />
            </div>

            {/* Cost Tracking */}
            <div className="border-t border-slate-200 dark:border-slate-700 pt-4">
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-3">{t.costBreakdown}</h3>
              {items.length > 0 && (
                <div className="mb-4">
                  <ReceiptItemsTable
                    items={items}
                    onChange={handleItemsChange}
                    grandTotal={scanInfo?.grandTotal}
                    highlight={needsReview('items')}
                  />
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="partsCost" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.partsCostLabel}
                  </label>
                  <input
                    type="number"
                    id="partsCost"
                    value={partsCost}
                    onChange={(e) => {
                      setPartsCost(e.target.value);
                      markReviewed('costs');
                    }}
                    placeholder="0.00"
                    step="0.01"
                    min="0"
                    className={inputCls('costs')}
                  />
                </div>
                <div>
                  <label htmlFor="laborCost" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.laborCostLabel}
                  </label>
                  <input
                    type="number"
                    id="laborCost"
                    value={laborCost}
                    onChange={(e) => {
                      setLaborCost(e.target.value);
                      markReviewed('costs');
                    }}
                    placeholder="0.00"
                    step="0.01"
                    min="0"
                    className={inputCls('costs')}
                  />
                </div>
              </div>
            </div>

            {/* Photos */}
            <div className="border-t border-slate-200 dark:border-slate-700 pt-4">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                {t.photosOptional}
              </label>
              <div className="flex items-center gap-4">
                <label className="cursor-pointer bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 px-4 py-2 rounded-md border border-slate-300 dark:border-slate-600 transition-colors inline-flex items-center gap-2">
                  <PhotoIcon className="w-5 h-5" />
                  <span className="text-sm">{t.uploadPhotos}</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
                <span className="text-xs text-slate-500 dark:text-slate-400">{photos.length}/5 {t.maxPhotos}</span>
              </div>
              {photos.length > 0 && (
                <div className="mt-3 grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {photos.map((photo, index) => (
                    <div key={index} className="relative group">
                      <img src={photo} alt={`${t.photos} ${index + 1}`} className="w-full h-20 object-cover rounded-md" />
                      <button
                        type="button"
                        onClick={() => removePhoto(index)}
                        className="absolute top-1 right-1 bg-red-600 hover:bg-red-500 text-white p-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        <TrashIcon className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Notes */}
            <div className="border-t border-slate-200 dark:border-slate-700 pt-4">
              <label htmlFor="notes" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t.additionalNotesOptional}
              </label>
              <textarea
                id="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.notesPlaceholder}
                rows={3}
                className="w-full bg-slate-50 dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-md p-2 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500"
              />
            </div>

            {error && (
              <div className="bg-red-50 dark:bg-red-900/50 border border-red-200 dark:border-red-700 text-red-600 dark:text-red-300 px-4 py-3 rounded-lg">
                {error}
              </div>
            )}

            <div className="flex justify-end gap-4 pt-2">
              <button
                type="button"
                onClick={handleCancel}
                className="py-2 px-4 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                className="bg-cyan-500 hover:bg-cyan-400 text-slate-900 font-bold py-2 px-4 rounded-md shadow-md shadow-cyan-500/20 transition-colors"
              >
                {editingRecord ? t.updateRecord : t.saveRecord}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default MaintenanceForm;
