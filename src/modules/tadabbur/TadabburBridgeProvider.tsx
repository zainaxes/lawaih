import React, { createContext, useContext, useEffect, useState } from 'react';
import { TadabburBridge, TadabburUserSession } from './bridge';

interface TadabburBridgeContextValue {
  bridge: TadabburBridge;
  session: TadabburUserSession | null;
}

const TadabburBridgeContext = createContext<TadabburBridgeContextValue | null>(null);

export const TadabburBridgeProvider: React.FC<{
  bridge: TadabburBridge;
  children: React.ReactNode;
}> = ({ bridge, children }) => {
  const [session, setSession] = useState<TadabburUserSession | null>(() => bridge.getUser());

  useEffect(() => {
    setSession(bridge.getUser());
    const unsub = bridge.onSessionChange((next) => {
      setSession(next);
    });
    return () => {
      unsub();
    };
  }, [bridge]);

  return (
    <TadabburBridgeContext.Provider value={{ bridge, session }}>
      {children}
    </TadabburBridgeContext.Provider>
  );
};

export function useTadabburBridge(): TadabburBridgeContextValue {
  const ctx = useContext(TadabburBridgeContext);
  if (!ctx) {
    throw new Error('useTadabburBridge must be used inside TadabburBridgeProvider');
  }
  return ctx;
}
