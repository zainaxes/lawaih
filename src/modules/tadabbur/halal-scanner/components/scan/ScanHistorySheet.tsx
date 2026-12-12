/**
 * Taffarus Tadabbur — 50-Item Offline Scan History Sheet
 */

import React from 'react';
import { Clock, Trash2, X } from 'lucide-react';
import type { DualScanEvaluation, ScannerLang } from '../../types/scanner.types';

export interface ScanHistorySheetProps {
  isOpen: boolean;
  items: readonly DualScanEvaluation[];
  lang?: ScannerLang;
  onClose: () => void;
  onSelect: (item: DualScanEvaluation) => void;
  onClearAll: () => void;
}

export const ScanHistorySheet: React.FC<ScanHistorySheetProps> = ({
  isOpen,
  items,
  lang = 'en',
  onClose,
  onSelect,
  onClearAll,
}) => {
  if (!isOpen) return null;

  const isUrdu = lang === 'ur';

  return (
    <div className="hs-modal-backdrop" role="dialog" aria-modal="true" aria-label="Scan History">
      <div className="hs-modal-card">
        <div className="hs-modal-header">
          <div className="hs-history-heading">
            <Clock size={16} aria-hidden="true" />
            <h3 className="hs-modal-title">
              {isUrdu ? 'حالیہ اسکین ہسٹری' : 'Recent Scans'} ({items.length})
            </h3>
          </div>
          <div className="hs-modal-actions">
            {items.length > 0 && (
              <button
                type="button"
                className="hs-btn-ghost hs-tap-target"
                onClick={onClearAll}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>{isUrdu ? 'صاف کریں' : 'Clear'}</span>
              </button>
            )}
            <button
              type="button"
              className="hs-icon-btn hs-tap-target"
              onClick={onClose}
              aria-label="Close history"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {items.length === 0 ? (
          <div className="hs-empty-box" dir={isUrdu ? 'rtl' : 'ltr'}>
            {isUrdu
              ? 'ابھی تک کوئی اسکین محفوظ نہیں۔ آف لائن بھی حالیہ 50 اسکین محفوظ رہتے ہیں۔'
              : 'No scans yet. Your last 50 scans are cached offline automatically.'}
          </div>
        ) : (
          <ul className="hs-history-list">
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="hs-history-row"
                  onClick={() => {
                    onSelect(item);
                    onClose();
                  }}
                >
                  <div className="hs-history-meta">
                    <div className="hs-history-name">{item.productName}</div>
                    <div className="hs-history-sub" dir="ltr">
                      {item.brand || item.barcode || 'Manual'}
                    </div>
                  </div>
                  <div className="hs-history-badges">
                    <span className={`hs-tier-badge hs-tier-${item.halal.verdict.toLowerCase()}`}>
                      {item.halal.verdict}
                    </span>
                    {item.boycott.status !== 'NOT_LISTED' && (
                      <span className="hs-tier-badge hs-tier-boycott">BOYCOTT</span>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
