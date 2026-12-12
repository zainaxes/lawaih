/**
 * Taffarus Tadabbur — Interactive Guide Step Card (`GuideStepCard`)
 */

import React from 'react';
import { Loader2, Pause, Play, RotateCcw, WifiOff } from 'lucide-react';
import type { IbadahReaderPrefs } from '../../storage/ibadahDb';
import type { GuideStep, StepRulingType } from '../../types/ibadah.types';
import {
  formatClipDuration,
  type VideoEngineState,
} from '../../media/useTimestampVideoEngine';

const RULING_LABELS: Record<StepRulingType, { en: string; ur: string }> = {
  fard: { en: 'Fard', ur: 'فرض' },
  wajib: { en: 'Wajib', ur: 'واجب' },
  sunnah: { en: 'Sunnah', ur: 'سنت' },
  mustahab: { en: 'Mustahab', ur: 'مستحب' },
  note: { en: 'Note', ur: 'نوٹ' },
};

export interface GuideStepCardProps {
  step: GuideStep;
  prefs: IbadahReaderPrefs;
  engineState: VideoEngineState;
  isActive: boolean;
  clipProgressPct: number;
  isOnline: boolean;
  onToggleClip: (step: GuideStep) => void;
}

export const GuideStepCard: React.FC<GuideStepCardProps> = ({
  step,
  prefs,
  engineState,
  isActive,
  clipProgressPct,
  isOnline,
  onToggleClip,
}) => {
  const isPlayingClip = isActive && engineState === 'PLAYING_CLIP';
  const isPausedMid = isActive && engineState === 'PAUSED_MID_CLIP';
  const isAtClipEnd = isActive && engineState === 'PAUSED_AT_CLIP_END';
  const isLoadingThis = isActive && engineState === 'LOADING_MEDIA';
  const isFullHighlighted = isActive && engineState === 'PLAYING_FULL';

  const durationLabel = formatClipDuration(step.clip.startSec, step.clip.endSec);
  const ruling = RULING_LABELS[step.rulingType];

  const showEn = prefs.showEnglish || !prefs.showUrdu;
  const showUr = prefs.showUrdu;

  let buttonText = durationLabel;
  let buttonAriaLabel = `Play Step ${step.stepNo} clip (${durationLabel})`;
  let buttonIcon: React.ReactNode = <Play size={14} strokeWidth={1.75} aria-hidden="true" />;
  let buttonMode: 'idle' | 'loading' | 'playing' | 'resume' | 'replay' | 'offline' = 'idle';

  if (!isOnline) {
    buttonText = 'Offline';
    buttonAriaLabel = `Step ${step.stepNo} video unavailable offline`;
    buttonIcon = <WifiOff size={14} strokeWidth={1.5} aria-hidden="true" />;
    buttonMode = 'offline';
  } else if (isLoadingThis) {
    buttonText = 'Loading';
    buttonAriaLabel = `Loading Step ${step.stepNo} clip`;
    buttonIcon = <Loader2 size={14} strokeWidth={1.75} className="ibadah-spin" aria-hidden="true" />;
    buttonMode = 'loading';
  } else if (isPlayingClip) {
    buttonText = 'Playing';
    buttonAriaLabel = `Pause Step ${step.stepNo} clip`;
    buttonIcon = <Pause size={14} strokeWidth={1.75} aria-hidden="true" />;
    buttonMode = 'playing';
  } else if (isPausedMid) {
    buttonText = 'Resume';
    buttonAriaLabel = `Resume Step ${step.stepNo} clip`;
    buttonIcon = <Play size={14} strokeWidth={1.75} aria-hidden="true" />;
    buttonMode = 'resume';
  } else if (isAtClipEnd) {
    buttonText = 'Replay';
    buttonAriaLabel = `Replay Step ${step.stepNo} clip`;
    buttonIcon = <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />;
    buttonMode = 'replay';
  }

  const showInlineProgress = isPlayingClip || isPausedMid;
  const cardClasses = [
    'ibadah-step-card',
    isActive || isFullHighlighted ? 'ibadah-step-card-active' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article
      data-testid={`ibadah-step-card-${step.stepNo}`}
      data-active={isActive ? 'true' : 'false'}
      data-ruling={step.rulingType}
      className={cardClasses}
    >
      <div className="ibadah-step-header">
        <div className="ibadah-step-badges">
          <span className="ibadah-step-no" aria-label={`Step ${step.stepNo}`}>
            {String(step.stepNo).padStart(2, '0')}
          </span>
          <span
            data-testid={`ibadah-step-ruling-${step.stepNo}`}
            className={`ibadah-ruling-tag ibadah-ruling-${step.rulingType}`}
          >
            {ruling.en}
          </span>
        </div>

        <button
          type="button"
          data-testid={`ibadah-step-clip-btn-${step.stepNo}`}
          data-clip-mode={buttonMode}
          aria-label={buttonAriaLabel}
          aria-pressed={isPlayingClip}
          disabled={!isOnline}
          onClick={() => onToggleClip(step)}
          className={
            isPlayingClip || isPausedMid || isAtClipEnd
              ? 'ibadah-clip-btn ibadah-clip-btn-active'
              : 'ibadah-clip-btn'
          }
        >
          <span className="ibadah-clip-btn-content">
            {buttonIcon}
            <span className="ibadah-clip-btn-label">{buttonText}</span>
          </span>

          {showInlineProgress ? (
            <span className="ibadah-clip-progress-track" aria-hidden="true">
              <span
                className="ibadah-clip-progress-fill"
                style={{
                  transform: `scaleX(${Math.max(0, Math.min(1, clipProgressPct / 100))})`,
                }}
              />
            </span>
          ) : null}
        </button>
      </div>

      <div className="ibadah-step-body">
        {showEn ? (
          <div className="ibadah-step-text-block">
            <h3 className="ibadah-step-heading-en">{step.heading.en}</h3>
            <p className="ibadah-step-instruction-en">{step.instruction.en}</p>
          </div>
        ) : null}

        {showUr ? (
          <div dir="rtl" lang="ur" className="ibadah-step-text-block ibadah-step-ur-block">
            <h3 className="ibadah-step-heading-ur">{step.heading.ur}</h3>
            <p className="ibadah-step-instruction-ur">{step.instruction.ur}</p>
          </div>
        ) : null}

        {step.arabic ? (
          <div
            data-testid={`ibadah-step-recitation-${step.stepNo}`}
            className="ibadah-step-recitation"
          >
            <p
              dir="rtl"
              lang="ar"
              data-testid={`ibadah-step-arabic-${step.stepNo}`}
              className="ibadah-step-arabic"
              style={{ fontSize: `${prefs.fontSizePx}px` }}
            >
              {step.arabic}
            </p>

            {prefs.showPhonetics && step.transliteration ? (
              <p className="ibadah-step-phonetics">{step.transliteration}</p>
            ) : null}

            {step.translation ? (
              <div className="ibadah-step-translations">
                {prefs.showUrdu ? (
                  <p dir="rtl" lang="ur" className="ibadah-step-trans-ur">
                    {step.translation.ur}
                  </p>
                ) : null}
                {prefs.showEnglish ? (
                  <p className="ibadah-step-trans-en">{step.translation.en}</p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
};
