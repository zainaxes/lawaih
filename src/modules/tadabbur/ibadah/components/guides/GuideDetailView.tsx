/**
 * Lawaih Tadabbur — Interactive Guide Detail & Stepper View (`GuideDetailView`)
 */

import React, { useMemo } from 'react';
import { ArrowLeft, BookOpen, Play } from 'lucide-react';
import type { IbadahReaderPrefs } from '../../storage/ibadahDb';
import type {
  GuideRecord,
  GuideVariantKey,
  GuideVariantPayload,
} from '../../types/ibadah.types';
import {
  filterStepsForVariant,
  formatSeconds,
  useTimestampVideoEngine,
} from '../../media/useTimestampVideoEngine';
import type { LoadYouTubeApiOptions, YTNamespace } from '../../media/youtubeApiLoader';
import { getVariantOptionsForType } from './VariantSelectorSheet';
import { StickyVideoDock } from './StickyVideoDock';
import { GuideStepCard } from './GuideStepCard';

export function resolveGuideVariantKey(
  guide: GuideRecord,
  requested?: GuideVariantKey
): GuideVariantKey {
  if (requested && guide.variants[requested]) {
    return requested;
  }
  if (guide.variantType === 'gender') {
    if (guide.variants.men) return 'men';
    if (guide.variants.women) return 'women';
  }
  if (guide.variantType === 'janazah_deceased') {
    if (guide.variants.adult_male) return 'adult_male';
    if (guide.variants.adult_female) return 'adult_female';
    if (guide.variants.minor_boy) return 'minor_boy';
    if (guide.variants.minor_girl) return 'minor_girl';
  }
  if (guide.variants.default) return 'default';
  const firstKey = Object.keys(guide.variants)[0] as GuideVariantKey | undefined;
  return firstKey ?? 'default';
}

export interface QuickDecisionMatrixProps {
  items: NonNullable<GuideRecord['quickMatrix']>;
  showUrdu: boolean;
  showEnglish: boolean;
}

export const QuickDecisionMatrix: React.FC<QuickDecisionMatrixProps> = ({
  items,
  showUrdu,
  showEnglish,
}) => {
  if (items.length === 0) return null;
  const displayEn = showEnglish || !showUrdu;

  return (
    <section
      aria-label="Hanafi Quick Decision Matrix"
      data-testid="ibadah-quick-matrix"
      className="ibadah-matrix-card"
    >
      <div className="ibadah-matrix-header">
        <span className="ibadah-matrix-col-label">Condition</span>
        <span className="ibadah-matrix-col-label">Hanafi Ruling</span>
      </div>

      <div className="ibadah-matrix-rows">
        {items.map((row, idx) => (
          <div key={idx} className="ibadah-matrix-row">
            <div className="ibadah-matrix-cell">
              {displayEn ? (
                <span className="ibadah-matrix-en">{row.condition.en}</span>
              ) : null}
              {showUrdu ? (
                <span dir="rtl" lang="ur" className="ibadah-matrix-ur">
                  {row.condition.ur}
                </span>
              ) : null}
            </div>
            <div className="ibadah-matrix-cell ibadah-matrix-ruling">
              {displayEn ? (
                <span className="ibadah-matrix-en">{row.ruling.en}</span>
              ) : null}
              {showUrdu ? (
                <span dir="rtl" lang="ur" className="ibadah-matrix-ur">
                  {row.ruling.ur}
                </span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

export interface GuideDetailViewProps {
  guide: GuideRecord;
  selectedVariant: GuideVariantKey;
  prefs: IbadahReaderPrefs;
  onBack: () => void;
  onSelectVariant: (variantKey: GuideVariantKey) => void;
  onIncreaseFont: () => void;
  onDecreaseFont: () => void;
  onToggleUrdu: () => void;
  onToggleEnglish: () => void;
  onTogglePhonetics: () => void;
  loadApi?: (opts?: LoadYouTubeApiOptions) => Promise<YTNamespace>;
  isOnline?: () => boolean;
}

export const GuideDetailView: React.FC<GuideDetailViewProps> = ({
  guide,
  selectedVariant,
  prefs,
  onBack,
  onSelectVariant,
  onIncreaseFont,
  onDecreaseFont,
  onToggleUrdu,
  onToggleEnglish,
  onTogglePhonetics,
  loadApi,
  isOnline,
}) => {
  const activeVariantKey = resolveGuideVariantKey(guide, selectedVariant);
  const variantPayload: GuideVariantPayload | undefined =
    guide.variants[activeVariantKey] ?? Object.values(guide.variants)[0];

  const visibleSteps = useMemo(() => {
    if (!variantPayload) return [];
    return filterStepsForVariant(variantPayload.steps, activeVariantKey);
  }, [variantPayload, activeVariantKey]);

  const fallbackVideo = variantPayload?.video ?? {
    youtubeId: '',
    durationSec: 0,
    lang: 'ur' as const,
    scholar: '',
    channel: '',
  };

  const engine = useTimestampVideoEngine({
    video: fallbackVideo,
    steps: visibleSteps,
    loadApi,
    isOnline,
  });

  const activeStep = useMemo(() => {
    if (engine.activeStepNo === null) return null;
    return visibleSteps.find((s) => s.stepNo === engine.activeStepNo) ?? null;
  }, [visibleSteps, engine.activeStepNo]);

  const variantOptions = getVariantOptionsForType(guide.variantType);

  if (!variantPayload) {
    return null;
  }

  const { fard, wajib, sunnah } = variantPayload.summaryCounts;

  return (
    <section
      aria-label={guide.title.en}
      data-testid={`ibadah-guide-detail-${guide.id}`}
      data-variant={activeVariantKey}
      className="ibadah-guide-detail"
    >
      <div className="ibadah-guide-topbar">
        <div className="ibadah-guide-topbar-main">
          <button
            type="button"
            data-testid="ibadah-guide-back"
            aria-label="Back to Ibadah Guides"
            onClick={onBack}
            className="ibadah-back-btn"
          >
            <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>Guides</span>
          </button>

          <div className="ibadah-guide-title-group">
            <h2 className="ibadah-guide-detail-title">{guide.title.en}</h2>
            <span dir="rtl" lang="ur" className="ibadah-guide-detail-title-ur">
              {guide.title.ur}
            </span>
          </div>
        </div>

        <div className="ibadah-guide-topbar-controls">
          {variantOptions.length > 0 ? (
            <div
              role="group"
              aria-label="Guide Variant"
              data-testid="ibadah-inline-variant-switcher"
              className="ibadah-variant-switcher"
            >
              {variantOptions.map((opt) => {
                const isSelected = opt.key === activeVariantKey;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    data-testid={`ibadah-inline-variant-${opt.key}`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectVariant(opt.key)}
                    className={
                      isSelected
                        ? 'ibadah-variant-switch-btn ibadah-variant-switch-btn-active'
                        : 'ibadah-variant-switch-btn'
                    }
                  >
                    {opt.labelEn}
                  </button>
                );
              })}
            </div>
          ) : null}

          <div className="ibadah-guide-prefs" role="group" aria-label="Reading Preferences">
            <button
              type="button"
              aria-pressed={prefs.showUrdu}
              onClick={onToggleUrdu}
              className={
                prefs.showUrdu ? 'ibadah-pref-btn ibadah-pref-btn-active' : 'ibadah-pref-btn'
              }
            >
              Urdu
            </button>
            <button
              type="button"
              aria-pressed={prefs.showEnglish}
              onClick={onToggleEnglish}
              className={
                prefs.showEnglish ? 'ibadah-pref-btn ibadah-pref-btn-active' : 'ibadah-pref-btn'
              }
            >
              Eng
            </button>
            <button
              type="button"
              aria-pressed={prefs.showPhonetics}
              onClick={onTogglePhonetics}
              className={
                prefs.showPhonetics
                  ? 'ibadah-pref-btn ibadah-pref-btn-active'
                  : 'ibadah-pref-btn'
              }
            >
              Phonetics
            </button>
            <button
              type="button"
              aria-label="Decrease Arabic font size"
              onClick={onDecreaseFont}
              className="ibadah-pref-btn"
            >
              A-
            </button>
            <button
              type="button"
              aria-label="Increase Arabic font size"
              onClick={onIncreaseFont}
              className="ibadah-pref-btn"
            >
              A+
            </button>
          </div>
        </div>
      </div>

      <div data-testid="ibadah-guide-summary-strip" className="ibadah-summary-strip">
        <div className="ibadah-summary-counts">
          {typeof fard === 'number' && fard > 0 ? (
            <span className="ibadah-summary-item ibadah-summary-fard">
              <strong className="ibadah-summary-num">{fard}</strong> Fard
            </span>
          ) : null}
          {typeof wajib === 'number' && wajib > 0 ? (
            <span className="ibadah-summary-item">
              <strong className="ibadah-summary-num">{wajib}</strong> Wajib
            </span>
          ) : null}
          {typeof sunnah === 'number' && sunnah > 0 ? (
            <span className="ibadah-summary-item">
              <strong className="ibadah-summary-num">{sunnah}</strong> Sunnah
            </span>
          ) : null}
        </div>

        <div className="ibadah-summary-right">
          {variantPayload.video.scholar ? (
            <span className="ibadah-summary-scholar">
              {variantPayload.video.scholar}
            </span>
          ) : null}

          {engine.state === 'COLLAPSED' && variantPayload.video.youtubeId ? (
            <button
              type="button"
              data-testid="ibadah-watch-full-btn"
              disabled={!engine.isOnline}
              onClick={engine.toggleFullPlayback}
              className="ibadah-watch-full-btn"
            >
              <Play size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>
                {engine.isOnline
                  ? `Watch Full · ${formatSeconds(variantPayload.video.durationSec)}`
                  : 'Offline'}
              </span>
            </button>
          ) : null}
        </div>
      </div>

      {guide.quickMatrix && guide.quickMatrix.length > 0 ? (
        <QuickDecisionMatrix
          items={guide.quickMatrix}
          showUrdu={prefs.showUrdu}
          showEnglish={prefs.showEnglish}
        />
      ) : null}

      <StickyVideoDock
        state={engine.state}
        video={variantPayload.video}
        activeYoutubeId={engine.activeYoutubeId}
        activeLanguage={engine.activeLanguage}
        hasAltLanguage={engine.hasAltLanguage}
        activeStep={activeStep}
        clipProgressPct={engine.clipProgressPct}
        errorMessage={engine.errorMessage}
        playerContainerRef={engine.playerContainerRef}
        onToggleFullPlayback={engine.toggleFullPlayback}
        onReplayActiveStep={engine.replayActiveStep}
        onRetryLoad={engine.retryLoad}
        onSwitchLanguage={engine.switchVideoLanguage}
        onCollapse={engine.collapsePlayer}
      />

      {visibleSteps.length > 0 ? (
        <div data-testid="ibadah-steps-list" className="ibadah-steps-list">
          {visibleSteps.map((step) => (
            <GuideStepCard
              key={`${activeVariantKey}-${step.stepNo}`}
              step={step}
              prefs={prefs}
              engineState={engine.state}
              isActive={engine.activeStepNo === step.stepNo}
              clipProgressPct={
                engine.activeStepNo === step.stepNo ? engine.clipProgressPct : 0
              }
              isOnline={engine.isOnline}
              onToggleClip={engine.toggleStepClip}
            />
          ))}
        </div>
      ) : (
        <div
          data-testid="ibadah-guide-pending-pack"
          className="ibadah-guide-pending-card"
        >
          <BookOpen size={20} strokeWidth={1.5} aria-hidden="true" className="ibadah-placeholder-icon" />
          <p className="ibadah-guide-pending-title">
            Official demonstration ready ({formatSeconds(variantPayload.video.durationSec)})
          </p>
          <p className="ibadah-guide-pending-meta">
            {variantPayload.video.scholar} · {variantPayload.video.channel} — timestamped step
            cards sync automatically with the full offline Ibadah pack.
          </p>
        </div>
      )}
    </section>
  );
};
