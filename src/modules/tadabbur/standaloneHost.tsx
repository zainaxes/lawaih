/**
 * Taffarus Tadabbur — Standalone Host Rehearsal Mount
 *
 * Proves the Tadabbur module can mount cleanly at root `/` in a minimal host using
 * ONLY TadabburBridge + config — with ZERO imports from Taffarus Home, Clips,
 * Creator Studio, or LawaihContext.
 */

import React, { useMemo, useState } from 'react';
import { TadabburApp } from './TadabburApp';
import { createFakeHostAdapter } from './fakeHostAdapter';
import { validateOriginUrl, validateRouteBase, type TadabburBridge } from './bridge';
import type { SurahPackContent } from './types';

export interface StandaloneHostProps {
  initialPath?: string;
  originUrl?: string;
  packContent?: SurahPackContent | null;
  customBridge?: TadabburBridge;
}

export const StandaloneTadabburHost: React.FC<StandaloneHostProps> = ({
  initialPath = '/1/5',
  originUrl = 'http://localhost:3000',
  packContent = null,
  customBridge,
}) => {
  const [currentPath, setCurrentPath] = useState<string>(initialPath);

  const bridge = useMemo(() => {
    if (customBridge) return customBridge;
    const safeOrigin = validateOriginUrl(originUrl, true);
    const safeBase = validateRouteBase('/');
    const fake = createFakeHostAdapter({
      config: {
        routeBase: safeBase,
        apiBaseUrl: safeOrigin,
        packBaseUrl: safeOrigin,
      },
    });
    return {
      ...fake.bridge,
      openReference: (target) => {
        fake.bridge.openReference(target);
        if (target.type === 'offline') setCurrentPath('/offline');
        else if (target.type === 'saved') setCurrentPath('/saved');
        else if (target.type === 'masail' && target.slug) setCurrentPath(`/masail/${target.slug}`);
        else if (target.surahId) setCurrentPath(`/${target.surahId}${target.ayahNumber ? `/${target.ayahNumber}` : ''}`);
      },
    };
  }, [customBridge, originUrl]);

  return <TadabburApp bridge={bridge} subPath={currentPath} packContent={packContent} guideEnabled={false} />;
};

export default StandaloneTadabburHost;
