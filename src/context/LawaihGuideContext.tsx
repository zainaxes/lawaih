import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import {
  streamGuideReply,
  type GuideAttachedContext,
  type GuideChatTurn,
} from '../modules/tadabbur/guideStreamClient';

export interface LawaihGuideContextValue {
  isFloatingOpen: boolean;
  setFloatingOpen: (open: boolean) => void;
  toggleFloatingOpen: () => void;
  openFloatingWithContext: (ctx?: GuideAttachedContext | null) => void;
  messages: GuideChatTurn[];
  attachedContext: GuideAttachedContext | null;
  setAttachedContext: (ctx: GuideAttachedContext | null) => void;
  clearAttachedContext: () => void;
  isStreaming: boolean;
  error: string | null;
  sendMessage: (rawText: string) => Promise<void>;
  stopStreaming: () => void;
  clearConversation: () => void;
}

const LawaihGuideContext = createContext<LawaihGuideContextValue | null>(null);

let turnSeq = 0;
function nextTurnId(prefix: string): string {
  turnSeq += 1;
  return `${prefix}_${Date.now()}_${turnSeq}`;
}

export const LawaihGuideProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isFloatingOpen, setIsFloatingOpen] = useState(false);
  const [messages, setMessages] = useState<GuideChatTurn[]>([]);
  const [attachedContext, setAttachedContext] = useState<GuideAttachedContext | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<GuideChatTurn[]>(messages);
  messagesRef.current = messages;
  const contextRef = useRef<GuideAttachedContext | null>(attachedContext);
  contextRef.current = attachedContext;

  const stopStreaming = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsStreaming(false);
  }, []);

  const clearAttachedContext = useCallback(() => {
    setAttachedContext(null);
  }, []);

  const toggleFloatingOpen = useCallback(() => {
    setIsFloatingOpen((prev) => !prev);
  }, []);

  const openFloatingWithContext = useCallback((ctx?: GuideAttachedContext | null) => {
    if (ctx) {
      setAttachedContext(ctx);
    }
    setIsFloatingOpen(true);
  }, []);

  const clearConversation = useCallback(() => {
    stopStreaming();
    setMessages([]);
    setError(null);
  }, [stopStreaming]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || isStreaming) return;

      setError(null);
      const ctxToSend = contextRef.current;
      const historyBefore = messagesRef.current
        .filter((m) => !m.error && m.text.trim().length > 0)
        .map((m) => ({ role: m.role, text: m.text }));

      const userTurn: GuideChatTurn = {
        id: nextTurnId('u'),
        role: 'user',
        text: trimmed,
        context: ctxToSend,
        createdAt: Date.now(),
      };
      const assistantId = nextTurnId('a');
      const assistantPlaceholder: GuideChatTurn = {
        id: assistantId,
        role: 'assistant',
        text: '',
        createdAt: Date.now(),
      };

      setMessages((prev) => [...prev, userTurn, assistantPlaceholder]);
      setAttachedContext(null);
      setIsStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const finalReply = await streamGuideReply({
          message: trimmed,
          history: historyBefore,
          context: ctxToSend,
          signal: controller.signal,
          onDelta: (chunkText) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, text: m.text + chunkText } : m
              )
            );
          },
        });

        if (!finalReply.trim()) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    text: 'No response was returned. Please try again.',
                    error: true,
                  }
                : m
            )
          );
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          setMessages((prev) =>
            prev.filter((m) => !(m.id === assistantId && !m.text.trim()))
          );
        } else {
          const msg =
            err instanceof Error && err.message
              ? err.message
              : 'Unable to reach Taffarus Guide. Please try again.';
          setError(msg);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    text: msg,
                    error: true,
                  }
                : m
            )
          );
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setIsStreaming(false);
      }
    },
    [isStreaming]
  );

  const value = useMemo<LawaihGuideContextValue>(
    () => ({
      isFloatingOpen,
      setFloatingOpen: setIsFloatingOpen,
      toggleFloatingOpen,
      openFloatingWithContext,
      messages,
      attachedContext,
      setAttachedContext,
      clearAttachedContext,
      isStreaming,
      error,
      sendMessage,
      stopStreaming,
      clearConversation,
    }),
    [
      isFloatingOpen,
      toggleFloatingOpen,
      openFloatingWithContext,
      messages,
      attachedContext,
      clearAttachedContext,
      isStreaming,
      error,
      sendMessage,
      stopStreaming,
      clearConversation,
    ]
  );

  return <LawaihGuideContext.Provider value={value}>{children}</LawaihGuideContext.Provider>;
};

export function useLawaihGuide(): LawaihGuideContextValue {
  const ctx = useContext(LawaihGuideContext);
  if (!ctx) {
    throw new Error('useLawaihGuide must be used inside LawaihGuideProvider');
  }
  return ctx;
}
