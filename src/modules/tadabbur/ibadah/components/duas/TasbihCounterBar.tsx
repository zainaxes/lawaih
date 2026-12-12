/**
 * Taffarus Tadabbur — Tactile Haptic Tasbih Counter Bar (`TasbihCounterBar`)
 *
 * Thumb-friendly interactive bottom bar rendered on counted Duas (`repetitions > 1`):
 *  - Displays `remaining / total` with tabular numerals & thin brand-accent progress fill
 *  - Fires subtle haptic feedback (`navigator.vibrate?.(12)` on tap, `[20, 40, 20]` on completion)
 *  - Prevents accidental double-tap text selection (`select-none`, `touch-action: manipulation`)
 *  - Full keyboard accessibility (`Enter` / `Space` natively trigger tap button)
 *  - Independent single-dua `Reset` button and `onComplete` callback for sequence auto-advance
 */

import React from 'react';
import { Check, RotateCcw } from 'lucide-react';

export interface TasbihCounterBarProps {
  duaId: string;
  duaTitle: string;
  remaining: number;
  total: number;
  onTap: () => void;
  onReset: () => void;
  onComplete?: () => void;
}

function triggerVibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported or restricted vibration APIs
  }
}

export const TasbihCounterBar: React.FC<TasbihCounterBarProps> = ({
  duaId,
  duaTitle,
  remaining,
  total,
  onTap,
  onReset,
  onComplete,
}) => {
  const safeTotal = Math.max(1, total);
  const safeRemaining = Math.max(0, Math.min(safeTotal, remaining));
  const completedCount = safeTotal - safeRemaining;
  const isDone = safeRemaining === 0;
  const progressRatio = completedCount / safeTotal;

  const handleTap = () => {
    if (isDone) return;
    const nextRemaining = Math.max(0, safeRemaining - 1);
    onTap();
    if (nextRemaining === 0) {
      triggerVibrate([20, 40, 20]);
      onComplete?.();
    } else {
      triggerVibrate(12);
    }
  };

  return (
    <div
      className="ibadah-tasbih-wrap"
      data-testid={`tasbih-bar-${duaId}`}
      data-completed={isDone ? 'true' : 'false'}
    >
      <div className="ibadah-tasbih-track" aria-hidden="true">
        <div
          className="ibadah-tasbih-fill"
          style={{ transform: `scaleX(${progressRatio})` }}
        />
      </div>

      <div className="ibadah-tasbih-row">
        <button
          type="button"
          data-testid={`tasbih-tap-${duaId}`}
          aria-label={
            isDone
              ? `${duaTitle} completed (${safeTotal} of ${safeTotal})`
              : `Count ${duaTitle}: ${safeRemaining} of ${safeTotal} remaining`
          }
          onClick={handleTap}
          disabled={isDone}
          className={
            isDone
              ? 'ibadah-tasbih-tap ibadah-tasbih-tap-done'
              : 'ibadah-tasbih-tap'
          }
        >
          <span className="ibadah-tasbih-label">
            {isDone ? (
              <>
                <Check size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>Done</span>
              </>
            ) : (
              <span>Tap to count</span>
            )}
          </span>

          <span
            aria-live="polite"
            data-testid={`tasbih-count-${duaId}`}
            className="ibadah-tasbih-count"
          >
            {safeRemaining} / {safeTotal}
          </span>
        </button>

        <button
          type="button"
          data-testid={`tasbih-reset-${duaId}`}
          aria-label={`Reset counter for ${duaTitle}`}
          onClick={onReset}
          disabled={safeRemaining === safeTotal}
          className="ibadah-tasbih-reset"
        >
          <RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

export default TasbihCounterBar;
