import { Platform } from 'react-native';

const STYLE_ELEMENT_ID = 'lawaih-encore-global-styles';

export function injectEncoreStyles(): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = `
    * {
      box-sizing: border-box;
    }

    ::-webkit-scrollbar {
      width: 8px;
      height: 8px;
    }
    ::-webkit-scrollbar-track {
      background: transparent;
    }
    ::-webkit-scrollbar-thumb {
      background: rgba(229, 229, 231, 0.16);
      border-radius: 9999px;
    }
    ::-webkit-scrollbar-thumb:hover {
      background: rgba(229, 229, 231, 0.28);
    }

    .encore-card {
      position: relative;
      transition: transform 160ms ease, opacity 160ms ease, background-color 160ms ease;
    }
    .encore-card:hover .encore-play-fab {
      opacity: 1 !important;
      transform: translateY(0) !important;
    }
    .encore-row:hover {
      background-color: rgba(255, 255, 255, 0.06);
    }
    .encore-row:hover .encore-row-play {
      opacity: 1 !important;
    }
    .lawaih-shelf-scroll {
      scrollbar-width: none;
      -ms-overflow-style: none;
    }
    .lawaih-shelf-scroll::-webkit-scrollbar {
      display: none;
    }
    .lawaih-borderless-card:hover {
      opacity: 0.96;
    }
    @keyframes lawaihEqBounce {
      0%, 100% { transform: scaleY(0.35); }
      50% { transform: scaleY(1); }
    }
    @keyframes lawaihPulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.45; }
    }
    @keyframes lawaihSpin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
  `;
  document.head.appendChild(style);
}
