import React, { useMemo, useRef, useEffect } from 'react';
import { useLawaih } from '../context/LawaihContext';
import { createLawaihTadabburBridge } from './lawaihTadabburBridge';
import { TadabburApp } from '../modules/tadabbur/TadabburApp';
import type { TadabburUserSession } from '../modules/tadabbur/bridge';

export interface LawaihTadabburRouteProps {
  subPath: string;
  onNavigate: (path: string) => void;
  onGoBack: () => void;
}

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
      onNavigateApp={onNavigate}
    />
  );
};

export default LawaihTadabburRoute;
