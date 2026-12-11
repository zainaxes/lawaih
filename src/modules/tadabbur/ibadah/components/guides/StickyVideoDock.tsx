/**
 * Lawaih Tadabbur — Sticky Single-Video Dock (`StickyVideoDock`)
 */

import React from 'react';
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  WifiOff,
  X,
} from 'lucide-react';
import type { GuideStep, GuideVideoConfig } from '../../types/ibadah.types';
import {
  buildYouTubeWatchUrl,
  formatClipDuration,
  formatSeconds,
  type VideoEngineState,
  type VideoLanguageSelection,
} from '../../media/useTimestampVideoEngine';

export interface StickyVideoDockProps {
  state: VideoEngineState;
  video: GuideVideoConfig;
  activeYoutubeId: string;
  activeLanguage: VideoLanguageSelection;
  hasAltLanguage: boolean;
  activeStep: GuideStep | null;
  clipProgressPct: number;
  errorMessage: string | null;
  playerContainerRef: (node: HTMLElement | null) => void;
  onToggleFullPlayback: () => void;
  onReplayActiveStep: () => void;
  onRetryLoad: () => void;
  onSwitchLanguage: (lang: VideoLanguageSelection) => void;
  onCollapse: () => void;
}

export const StickyVideoDock: React.FC<StickyVideoDockProps> = ({
  state,
  video,
  activeYoutubeId,
  activeLanguage,
  hasAltLanguage,
  activeStep,
  clipProgressPct,
  errorMessage,
  playerContainerRef,
  onToggleFullPlayback,
  onReplayActiveStep,
  onRetryLoad,
  onSwitchLanguage,
  onCollapse,
}) => {
  if (state === 'COLLAPSED') {
    return null;
  }

  const isPlayingFull = state === 'PLAYING_FULL';
  const isClipEnd = state === 'PAUSED_AT_CLIP_END';
  const isOffline = state === 'OFFLINE_UNAVAILABLE';
  const isError = state === 'ERROR_FALLBACK';
  const isLoading = state === 'LOADING_API';

  const statusLabel = isPlayingFull
    ? activeStep
      ? `Full · Step ${activeStep.stepNo}`
      : `Full Video · ${formatSeconds(video.durationSec)}`
    : activeStep
      ? `Step ${activeStep.stepNo} · ${formatClipDuration(
          activeStep.clip.startSec,
          activeStep.clip.endSec
        )}`
      : `Video · ${formatSeconds(video.durationSec)}`;

  const externalWatchUrl = buildYouTubeWatchUrl(
    activeYoutubeId,
    activeStep?.clip.startSec
  );

  return (
    <section
      aria-label="Guide Video Player"
      data-testid="ibadah-sticky-video-dock"
      data-engine-state={state}
      data-youtube-id={activeYoutubeId}
      className="ibadah-video-dock"
    >
      <div className="ibadah-video-frame-shell">
        <div className="ibadah-video-aspect">
          <div
            ref={playerContainerRef}
            data-testid="ibadah-yt-player-host"
            className="ibadah-yt-host"
          />

          {isLoading ? (
            <div
              data-testid="ibadah-video-loading"
              className="ibadah-video-overlay"
              role="status"
              aria-live="polite"
            >
              <Loader2 size={20} strokeWidth={1.75} className="ibadah-spin" aria-hidden="true" />
              <span>Loading demonstration…</span>
            </div>
          ) : null}

          {isOffline ? (
            <div
              data-testid="ibadah-video-offline"
              className="ibadah-video-overlay"
              role="status"
            >
              <WifiOff size={20} strokeWidth={1.5} aria-hidden="true" />
              <span>Offline — step instructions remain available below.</span>
            </div>
          ) : null}

          {isError ? (
            <div
              data-testid="ibadah-video-error"
              className="ibadah-video-overlay ibadah-video-overlay-error"
              role="alert"
            >
              <AlertCircle size={20} strokeWidth={1.5} aria-hidden="true" />
              <span className="ibadah-video-error-text">
                {errorMessage || 'Unable to load video player.'}
              </span>
              <div className="ibadah-video-error-actions">
                <button
                  type="button"
                  data-testid="ibadah-video-retry"
                  onClick={onRetryLoad}
                  className="ibadah-dock-btn ibadah-dock-btn-accent"
                >
                  <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>Retry</span>
                </button>
                <a
                  href={externalWatchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="ibadah-video-fallback-link"
                  className="ibadah-dock-btn"
                >
                  <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>YouTube</span>
                </a>
              </div>
            </div>
          ) : null}
        </div>

        {state === 'PLAYING_CLIP' || state === 'PAUSED_MID_CLIP' || isClipEnd ? (
          <div className="ibadah-dock-progress-track" aria-hidden="true">
            <div
              className="ibadah-dock-progress-fill"
              style={{ transform: `scaleX(${Math.max(0, Math.min(1, clipProgressPct / 100))})` }}
            />
          </div>
        ) : null}
      </div>

      <div className="ibadah-dock-bar">
        <div className="ibadah-dock-status">
          <span data-testid="ibadah-dock-step-label" className="ibadah-dock-step-label">
            {statusLabel}
          </span>
          {isClipEnd && activeStep ? (
            <button
              type="button"
              data-testid="ibadah-dock-replay"
              onClick={onReplayActiveStep}
              className="ibadah-dock-replay-inline"
            >
              <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Replay</span>
            </button>
          ) : null}
        </div>

        <div className="ibadah-dock-controls">
          <button
            type="button"
            data-testid="ibadah-dock-play-full"
            aria-pressed={isPlayingFull}
            onClick={onToggleFullPlayback}
            disabled={isOffline}
            className={
              isPlayingFull
                ? 'ibadah-dock-btn ibadah-dock-btn-accent'
                : 'ibadah-dock-btn'
            }
          >
            {isPlayingFull ? (
              <Pause size={14} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Play size={14} strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{isPlayingFull ? 'Pause Full' : 'Play Full'}</span>
          </button>

          {hasAltLanguage ? (
            <div
              role="group"
              aria-label="Video Language"
              data-testid="ibadah-dock-lang-toggle"
              className="ibadah-dock-lang-group"
            >
              <button
                type="button"
                data-testid="ibadah-dock-lang-ur"
                aria-pressed={activeLanguage === 'ur'}
                onClick={() => onSwitchLanguage('ur')}
                className={
                  activeLanguage === 'ur'
                    ? 'ibadah-dock-lang-btn ibadah-dock-lang-btn-active'
                    : 'ibadah-dock-lang-btn'
                }
              >
                Urdu
              </button>
              <button
                type="button"
                data-testid="ibadah-dock-lang-en"
                aria-pressed={activeLanguage === 'en'}
                onClick={() => onSwitchLanguage('en')}
                className={
                  activeLanguage === 'en'
                    ? 'ibadah-dock-lang-btn ibadah-dock-lang-btn-active'
                    : 'ibadah-dock-lang-btn'
                }
              >
                English
              </button>
            </div>
          ) : null}

          <button
            type="button"
            data-testid="ibadah-dock-close"
            aria-label="Collapse video player"
            onClick={onCollapse}
            className="ibadah-dock-close"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
};
