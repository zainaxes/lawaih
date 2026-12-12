/**
 * Taffarus Tadabbur — Context-Aware Time Strip (`TimeContextStrip`)
 *
 * Horizontal, zero-wrap quick-action strip surfacing the active Salah-time
 * Azkar pack first (`Subah Azkar`, `Shaam Azkar`, or `Sone Ki Duain` with
 * live completion fraction), followed by pinned 1-tap chips:
 * `Manzil`, `Al-Wazifah al-Karimah`, `6 Kalimas`, and `Saved`.
 */

import React from 'react';
import {
  Bookmark,
  BookOpen,
  Layers,
  Moon,
  Shield,
  Sun,
  Sunset,
} from 'lucide-react';
import type { TimeSlotContext } from '../../types/ibadah.types';
import {
  getPrimaryTimeSlotDescriptor,
  type SequencePackKey,
} from '../../utils/timeSlotResolver';
import type { SequenceCompletionSummary } from '../../state/useIbadahStore';

export interface TimeContextStripProps {
  activeTimeSlot: TimeSlotContext;
  primaryProgress: SequenceCompletionSummary;
  savedCount: number;
  onOpenSequence: (packKey: SequencePackKey) => void;
  onOpenSaved: () => void;
}

function ActiveSlotIcon({ slot }: { slot: TimeSlotContext }) {
  if (slot === 'asr_evening') {
    return <Sunset size={16} strokeWidth={1.5} aria-hidden="true" />;
  }
  if (slot === 'post_isha_sleep') {
    return <Moon size={16} strokeWidth={1.5} aria-hidden="true" />;
  }
  return <Sun size={16} strokeWidth={1.5} aria-hidden="true" />;
}

export const TimeContextStrip: React.FC<TimeContextStripProps> = ({
  activeTimeSlot,
  primaryProgress,
  savedCount,
  onOpenSequence,
  onOpenSaved,
}) => {
  const primary = getPrimaryTimeSlotDescriptor(activeTimeSlot);

  return (
    <nav
      aria-label="Quick Azkar Packs"
      data-testid="ibadah-time-context-strip"
      data-active-slot={activeTimeSlot}
      className="ibadah-time-strip"
    >
      <button
        type="button"
        data-testid="ibadah-chip-primary"
        data-sequence-key={primary.sequenceKey}
        onClick={() => onOpenSequence(primary.sequenceKey)}
        className="ibadah-chip ibadah-chip-primary"
      >
        <ActiveSlotIcon slot={activeTimeSlot} />
        <span>{primary.label.en}</span>
        <span
          data-testid="ibadah-chip-primary-progress"
          className="ibadah-chip-metric"
        >
          {primaryProgress.completed}/{primaryProgress.total}
        </span>
      </button>

      <button
        type="button"
        data-testid="ibadah-chip-manzil"
        onClick={() => onOpenSequence('manzil')}
        className="ibadah-chip"
      >
        <Shield size={15} strokeWidth={1.5} aria-hidden="true" />
        <span>Manzil</span>
      </button>

      <button
        type="button"
        data-testid="ibadah-chip-wazifah"
        onClick={() => onOpenSequence('wazifah_karimah')}
        className="ibadah-chip"
      >
        <BookOpen size={15} strokeWidth={1.5} aria-hidden="true" />
        <span>Al-Wazifah al-Karimah</span>
      </button>

      <button
        type="button"
        data-testid="ibadah-chip-kalimas"
        onClick={() => onOpenSequence('six_kalimas')}
        className="ibadah-chip"
      >
        <Layers size={15} strokeWidth={1.5} aria-hidden="true" />
        <span>6 Kalimas</span>
      </button>

      <button
        type="button"
        data-testid="ibadah-chip-saved"
        onClick={onOpenSaved}
        className="ibadah-chip"
      >
        <Bookmark size={15} strokeWidth={1.5} aria-hidden="true" />
        <span>Saved</span>
        {savedCount > 0 ? (
          <span
            data-testid="ibadah-chip-saved-count"
            className="ibadah-chip-metric"
          >
            {savedCount}
          </span>
        ) : null}
      </button>
    </nav>
  );
};

export default TimeContextStrip;
