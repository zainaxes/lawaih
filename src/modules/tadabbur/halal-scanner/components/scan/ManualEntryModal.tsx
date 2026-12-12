/**
 * Taffarus Tadabbur — Manual Barcode & Local-Product Ingredients Paste / OCR Modal
 */

import React, { useRef, useState } from 'react';
import { Camera, FileText, Hash, X } from 'lucide-react';
import type { ScannerLang } from '../../types/scanner.types';

export interface ManualEntryModalProps {
  isOpen: boolean;
  initialBarcode?: string;
  initialTab?: 'barcode' | 'ingredients';
  bannerMessage?: string;
  ocrRunning: boolean;
  ocrProgress: number;
  ocrError: string | null;
  lang?: ScannerLang;
  onClose: () => void;
  onSubmitBarcode: (barcode: string) => void;
  onSubmitIngredients: (payload: {
    barcode?: string;
    productName?: string;
    brand?: string;
    ingredientsText: string;
    source: 'ocr_label' | 'manual_entry';
  }) => void;
  onRunOcrFile: (file: File) => Promise<string | null>;
}

export const ManualEntryModal: React.FC<ManualEntryModalProps> = ({
  isOpen,
  initialBarcode = '',
  initialTab = 'barcode',
  bannerMessage,
  ocrRunning,
  ocrProgress,
  ocrError,
  lang = 'en',
  onClose,
  onSubmitBarcode,
  onSubmitIngredients,
  onRunOcrFile,
}) => {
  const [tab, setTab] = useState<'barcode' | 'ingredients'>(initialTab);
  const [barcode, setBarcode] = useState(initialBarcode);
  const [brand, setBrand] = useState('');
  const [productName, setProductName] = useState('');
  const [ingredientsText, setIngredientsText] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const isUrdu = lang === 'ur';

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await onRunOcrFile(file);
    if (text) {
      setIngredientsText(text);
    }
    e.target.value = '';
  };

  return (
    <div className="hs-modal-backdrop" role="dialog" aria-modal="true" aria-label="Manual Entry">
      <div className="hs-modal-card">
        <div className="hs-modal-header">
          <h3 className="hs-modal-title">
            {isUrdu ? 'دستی بارکوڈ یا اجزاء چیک کریں' : 'Manual Barcode or Ingredients'}
          </h3>
          <button
            type="button"
            className="hs-icon-btn hs-tap-target"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {bannerMessage && (
          <div className="hs-inline-notice" dir={isUrdu ? 'rtl' : 'ltr'}>
            {bannerMessage}
          </div>
        )}

        <div className="hs-segmented" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'barcode'}
            className={`hs-seg-btn ${tab === 'barcode' ? 'is-active' : ''}`}
            onClick={() => setTab('barcode')}
          >
            <Hash size={14} aria-hidden="true" />
            <span>{isUrdu ? 'بارکوڈ نمبر' : 'Barcode'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ingredients'}
            className={`hs-seg-btn ${tab === 'ingredients' ? 'is-active' : ''}`}
            onClick={() => setTab('ingredients')}
          >
            <FileText size={14} aria-hidden="true" />
            <span>{isUrdu ? 'اجزاء / کیمرہ OCR' : 'Ingredients / OCR'}</span>
          </button>
        </div>

        {tab === 'barcode' ? (
          <form
            className="hs-form"
            onSubmit={(e) => {
              e.preventDefault();
              const clean = barcode.replace(/\s+/g, '').trim();
              if (!clean) return;
              onSubmitBarcode(clean);
            }}
          >
            <label className="hs-field-label" htmlFor="hs-barcode-input">
              {isUrdu ? 'EAN-13 / UPC بارکوڈ درج کریں' : 'Enter EAN-13 / UPC Barcode'}
            </label>
            <input
              id="hs-barcode-input"
              type="text"
              inputMode="numeric"
              dir="ltr"
              className="hs-input hs-mono"
              placeholder="e.g. 7290000123456 or 5449000000996"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              autoFocus
            />
            <button
              type="submit"
              className="hs-btn-primary hs-tap-target"
              disabled={!barcode.trim()}
            >
              {isUrdu ? 'بارکوڈ چیک کریں' : 'Check Barcode'}
            </button>
          </form>
        ) : (
          <form
            className="hs-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!ingredientsText.trim() && !brand.trim()) return;
              onSubmitIngredients({
                barcode: barcode.trim() || undefined,
                brand: brand.trim() || undefined,
                productName: productName.trim() || undefined,
                ingredientsText: ingredientsText.trim(),
                source: 'manual_entry',
              });
            }}
          >
            <div className="hs-ocr-bar">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hs-sr-only"
                onChange={(e) => void handleFileChange(e)}
              />
              <button
                type="button"
                className="hs-btn-outline hs-tap-target"
                disabled={ocrRunning}
                onClick={() => fileInputRef.current?.click()}
              >
                <Camera size={16} aria-hidden="true" />
                <span>
                  {ocrRunning
                    ? `Reading label (${ocrProgress}%)…`
                    : isUrdu
                      ? 'لیبل کی تصویر سے اجزاء پڑھیں (OCR)'
                      : 'Scan Label Photo (OCR)'}
                </span>
              </button>
              {ocrError && <p className="hs-error-text">{ocrError}</p>}
            </div>

            <div className="hs-two-col">
              <div>
                <label className="hs-field-label" htmlFor="hs-brand-input">
                  {isUrdu ? 'برانڈ (اختیاری)' : 'Brand (Optional)'}
                </label>
                <input
                  id="hs-brand-input"
                  type="text"
                  className="hs-input"
                  placeholder="e.g. Lays, Nestle, Kolson"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                />
              </div>
              <div>
                <label className="hs-field-label" htmlFor="hs-product-input">
                  {isUrdu ? 'پروڈکٹ نام (اختیاری)' : 'Product Name'}
                </label>
                <input
                  id="hs-product-input"
                  type="text"
                  className="hs-input"
                  placeholder="e.g. Chocolate Biscuits"
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                />
              </div>
            </div>

            <label className="hs-field-label" htmlFor="hs-ingredients-input">
              {isUrdu ? 'اجزاء کی فہرست پیسٹ کریں' : 'Paste Ingredients List'}
            </label>
            <textarea
              id="hs-ingredients-input"
              rows={4}
              dir="ltr"
              className="hs-textarea"
              placeholder="Sugar, wheat flour, emulsifier (E471), carmine (E120), gelatin..."
              value={ingredientsText}
              onChange={(e) => setIngredientsText(e.target.value)}
            />

            <button
              type="submit"
              className="hs-btn-primary hs-tap-target"
              disabled={!ingredientsText.trim() && !brand.trim()}
            >
              {isUrdu ? 'فقہ حنفی و بائیکاٹ چیک کریں' : 'Analyze Ingredients'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
