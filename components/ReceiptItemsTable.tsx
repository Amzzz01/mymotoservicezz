import React from 'react';
import { ReceiptItem, ReceiptItemType } from '../types';
import { useApp } from '../context/AppContext';
import { fmt } from '../translations';

interface ReceiptItemsTableProps {
  items: ReceiptItem[];
  /** Omit for a read-only list (record details). */
  onChange?: (items: ReceiptItem[]) => void;
  /** Receipt grand total, used for the "items don't add up" check. */
  grandTotal?: number | null;
  /** Highlight the whole list for review (low confidence from the scan). */
  highlight?: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const sumItems = (items: ReceiptItem[]) => round2(items.reduce((a, i) => a + (Number(i.amount) || 0), 0));

export const itemsMismatch = (items: ReceiptItem[], grandTotal?: number | null) =>
  grandTotal != null && items.length > 0 && Math.abs(sumItems(items) - grandTotal) > 0.01;

const XIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className} aria-hidden="true">
    <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
  </svg>
);

const ReceiptItemsTable: React.FC<ReceiptItemsTableProps> = ({ items, onChange, grandTotal, highlight }) => {
  const { t } = useApp();
  const editable = !!onChange;
  const total = sumItems(items);
  const mismatch = itemsMismatch(items, grandTotal);

  const typeLabel: Record<ReceiptItemType, string> = {
    part: t.itemTypePart,
    labour: t.itemTypeLabour,
    other: t.itemTypeOther,
  };
  const typeBadge: Record<ReceiptItemType, string> = {
    part: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900/40 dark:text-cyan-300',
    labour: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300',
    other: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
  };

  const update = (index: number, patch: Partial<ReceiptItem>) =>
    onChange?.(items.map((it, i) => (i === index ? { ...it, ...patch } : it)));
  const remove = (index: number) => onChange?.(items.filter((_, i) => i !== index));
  const add = () => onChange?.([...items, { name: '', type: 'part', qty: 1, amount: 0 }]);

  const inputCls =
    'bg-slate-50 dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-md px-2 py-1.5 text-sm text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500';

  const warn = mismatch || highlight;

  return (
    <div
      className={`rounded-md p-3 ${
        warn
          ? 'bg-amber-50 dark:bg-amber-900/20 border border-amber-400 dark:border-amber-500/70'
          : 'bg-slate-50 dark:bg-slate-900/50'
      }`}
    >
      <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
        {t.receiptItems} ({items.length})
      </h4>

      <ul className="divide-y divide-slate-200 dark:divide-slate-700">
        {items.map((item, i) =>
          editable ? (
            <li key={i} className="py-2 space-y-1.5">
              <input
                type="text"
                value={item.name}
                onChange={(e) => update(i, { name: e.target.value })}
                placeholder={t.itemName}
                aria-label={t.itemName}
                className={`${inputCls} w-full`}
              />
              <div className="flex items-center gap-2">
                <select
                  value={item.type}
                  onChange={(e) => update(i, { type: e.target.value as ReceiptItemType })}
                  className={`${inputCls} flex-1 min-w-0`}
                >
                  <option value="part">{t.itemTypePart}</option>
                  <option value="labour">{t.itemTypeLabour}</option>
                  <option value="other">{t.itemTypeOther}</option>
                </select>
                <div className="relative w-28 shrink-0">
                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">RM</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={Number.isFinite(item.amount) ? item.amount : ''}
                    onChange={(e) => update(i, { amount: e.target.value === '' ? 0 : parseFloat(e.target.value) })}
                    className={`${inputCls} w-full pl-8 text-right`}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => remove(i)}
                  aria-label={t.removeItem}
                  title={t.removeItem}
                  className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
                >
                  <XIcon className="w-4 h-4" />
                </button>
              </div>
            </li>
          ) : (
            <li key={i} className="py-1.5 flex items-start justify-between gap-3 text-sm">
              <div className="min-w-0">
                <span className="text-slate-800 dark:text-slate-200">{item.name}</span>
                <span className={`ml-2 inline-block text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${typeBadge[item.type]}`}>
                  {typeLabel[item.type]}
                </span>
              </div>
              <span className="text-slate-800 dark:text-slate-200 font-medium whitespace-nowrap">RM {item.amount.toFixed(2)}</span>
            </li>
          ),
        )}
      </ul>

      {editable && (
        <button
          type="button"
          onClick={add}
          className="mt-2 text-sm text-cyan-600 dark:text-cyan-400 hover:text-cyan-500 font-medium"
        >
          + {t.addItem}
        </button>
      )}

      <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1 text-sm">
        <div className="flex justify-between">
          <span className="text-slate-500 dark:text-slate-400">{t.itemsTotal}</span>
          <span className="font-semibold text-slate-800 dark:text-slate-100">RM {total.toFixed(2)}</span>
        </div>
        {grandTotal != null && (
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">{t.receiptTotal}</span>
            <span className="font-semibold text-slate-800 dark:text-slate-100">RM {grandTotal.toFixed(2)}</span>
          </div>
        )}
      </div>

      {mismatch && (
        <p className="mt-2 text-xs text-amber-800 dark:text-amber-300">
          {fmt(t.itemsMismatch, { sum: total.toFixed(2), total: (grandTotal as number).toFixed(2) })}
        </p>
      )}
      {editable && !mismatch && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{t.itemsCostSync}</p>}
    </div>
  );
};

export default ReceiptItemsTable;
