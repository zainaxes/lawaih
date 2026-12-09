import React, { useMemo, useRef, useEffect } from 'react';
import { useLawaih } from '../context/LawaihContext';
import { createLawaihTadabburBridge } from './lawaihTadabburBridge';
import { TadabburApp } from '../modules/tadabbur/TadabburApp';
import { GuideDrawer } from '../modules/tadabbur/GuideDrawer';
import { MasailPublicView } from '../modules/tadabbur/MasailPublicView';
import type { TadabburUserSession } from '../modules/tadabbur/bridge';
import type { GuideCorpusSnapshot } from '../modules/tadabbur/guideEngine';
import { buildLiveGuideSnapshotForQuery } from '../modules/tadabbur/realCorpusService';

export interface LawaihTadabburRouteProps {
  subPath: string;
  onNavigate: (path: string) => void;
  onGoBack: () => void;
}

const INITIAL_LIVE_CORPUS_SNAPSHOT: GuideCorpusSnapshot = {
  corpus_version: 'lawaih-real-quran-v1 (114 Surahs · 6,236 Ayahs)',
  coverage_summary:
    'Complete Quran (114 Surahs / 6,236 Ayahs): Tanzil Uthmani + Kanzul Iman Urdu & English + Classical Sunni Tafsir (Jalalayn, Nasafi, Qurtubi). Personal Fiqh rulings require a qualified Sunni Hanafi Mufti.',
  offline_freshness_label: 'Verified 114-Surah Quran bundle',
  fiqh_enabled: false,
  hadith_enabled: false,
  evidence: [],
  approved_answers: [],
  queued_topics: ['masail:fasting', 'masail:zakat', 'masail:prayer'],
};

export const LawaihTadabburRoute: React.FC<LawaihTadabburRouteProps> = ({
  subPath,
  onNavigate,
  onGoBack,
}) => {
  const { auth, pausePlayback } = useLawaih() as any;
  const sessionListeners = useRef(new Set<(session: TadabburUserSession | null) => void>());

  const currentSession: TadabburUserSession | null = useMemo(() => {
    const uid = auth?.user?.id || auth?.profile?.id;
    if (!uid) return null;
    return {
      userId: String(uid),
      displayName: auth?.profile?.display_name || auth?.user?.email || undefined,
    };
  }, [auth?.user?.id, auth?.profile?.id, auth?.profile?.display_name, auth?.user?.email]);

  const sessionRef = useRef<TadabburUserSession | null>(currentSession);
  useEffect(() => {
    sessionRef.current = currentSession;
    for (const listener of sessionListeners.current) {
      listener(currentSession);
    }
  }, [currentSession]);

  const bridge = useMemo(
    () =>
      createLawaihTadabburBridge({
        getSession: () => sessionRef.current,
        subscribeSession: (listener) => {
          sessionListeners.current.add(listener);
          return () => {
            sessionListeners.current.delete(listener);
          };
        },
        navigate: onNavigate,
        goBack: onGoBack,
        pauseHostPlayback: async () => {
          if (typeof pausePlayback === 'function') {
            await pausePlayback();
          }
        },
        routeBase: '/tadabbur',
      }),
    [onNavigate, onGoBack, pausePlayback]
  );

  return (
    <TadabburApp
      bridge={bridge}
      subPath={subPath}
      guideEnabled={true}
      renderGuideDrawer={({ open, onClose, initialAyahKey }) => (
        <GuideDrawer
          open={open}
          onClose={onClose}
          initialAyahKey={initialAyahKey}
          corpusSnapshot={INITIAL_LIVE_CORPUS_SNAPSHOT}
          resolveCorpusForQuery={(q, anchor) => buildLiveGuideSnapshotForQuery(q, anchor)}
          onOpenLocator={(locator) => {
            const parts = locator.split(':');
            if (parts.length === 2) {
              onNavigate(`/tadabbur/${parts[0]}/${parts[1]}`);
              onClose();
            }
          }}
        />
      )}
      renderMasailPublic={() => <MasailPublicView record={null} onBack={onGoBack} />}
    />
  );
};

export default LawaihTadabburRoute;
