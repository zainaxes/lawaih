import React, { useEffect, useRef, useState } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { useLawaihGuide } from '../context/LawaihGuideContext';
import {
  LAWAIH_AI_GUIDE_ENABLED,
  TADABBUR_PALETTE,
  loadTadabburTheme,
} from '../modules/tadabbur/tadabburState';

export interface FloatingGuideChatProps {
  /** True when rendered inside the dedicated /tadabbur section (no bottom player bar). */
  isTadabburRoute?: boolean;
  /** True when user is already inside the full /tadabbur/guide workspace. */
  hideLauncher?: boolean;
}

const SANS_FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";
const ARABIC_FONT = "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif";

export const FloatingGuideChat: React.FC<FloatingGuideChatProps> = ({
  isTadabburRoute = false,
  hideLauncher = false,
}) => {
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const {
    isFloatingOpen,
    setFloatingOpen,
    toggleFloatingOpen,
    messages,
    attachedContext,
    clearAttachedContext,
    isStreaming,
    sendMessage,
    stopStreaming,
    clearConversation,
  } = useLawaihGuide();

  const [draft, setDraft] = useState('');
  const [tadabburTheme, setTadabburTheme] = useState<'dark' | 'light'>(() => loadTadabburTheme());
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onTheme = (e: Event) => {
      const next = (e as CustomEvent)?.detail;
      setTadabburTheme(next === 'light' ? 'light' : 'dark');
    };
    window.addEventListener('lawaih-tadabbur-theme', onTheme);
    return () => window.removeEventListener('lawaih-tadabbur-theme', onTheme);
  }, []);

  useEffect(() => {
    if (isFloatingOpen) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isFloatingOpen, messages.length, isStreaming]);

  useEffect(() => {
    if (isFloatingOpen && inputRef.current) {
      const t = setTimeout(() => inputRef.current?.focus(), 60);
      return () => clearTimeout(t);
    }
  }, [isFloatingOpen, attachedContext]);

  if (!LAWAIH_AI_GUIDE_ENABLED) return null;
  if (Platform.OS !== 'web') return null;
  if (hideLauncher && !isFloatingOpen) return null;

  const themeMode = isTadabburRoute ? tadabburTheme : 'dark';
  const palette = TADABBUR_PALETTE[themeMode];

  // Responsive clearance above bottom Audio Player Bar & Mobile Tab Bar
  const bottomOffset = isTadabburRoute
    ? isMobile
      ? 16
      : 20
    : isMobile
      ? 136
      : 102;
  const rightOffset = isMobile ? 14 : 20;

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || isStreaming) return;
    setDraft('');
    await sendMessage(text);
  };

  return (
    <div
      data-testid="floating-guide-root"
      style={{
        position: 'fixed',
        right: rightOffset,
        bottom: bottomOffset,
        zIndex: 92,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
        gap: 10,
        fontFamily: SANS_FONT,
        pointerEvents: 'none',
      }}
    >
      {/* Compact WhatsApp-Style Floating Chat Window */}
      {isFloatingOpen ? (
        <section
          data-testid="floating-guide-panel"
          aria-label="Taffarus Guide Chat"
          style={{
            pointerEvents: 'auto',
            width: isMobile ? 'min(360px, calc(100vw - 24px))' : 'min(372px, calc(100vw - 40px))',
            height: isMobile ? 'min(480px, calc(100dvh - 170px))' : 'min(510px, calc(100dvh - 156px))',
            borderRadius: 14,
            backgroundColor: palette.bg,
            border: `1px solid ${palette.borderStrong}`,
            boxShadow: '0 18px 48px rgba(0, 0, 0, 0.42)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {/* Crisp Header */}
          <div
            style={{
              height: 46,
              flexShrink: 0,
              padding: '0 14px',
              backgroundColor: palette.surface,
              borderBottom: `1px solid ${palette.border}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 99,
                  backgroundColor: palette.accent,
                }}
              />
              <span style={{ fontSize: 13.5, fontWeight: 600, color: palette.text, letterSpacing: '-0.01em' }}>
                Taffarus Guide
              </span>
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
              {messages.length > 0 ? (
                <button
                  type="button"
                  onClick={clearConversation}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: palette.textMuted,
                    fontSize: 11.5,
                    cursor: 'pointer',
                    padding: '2px 4px',
                  }}
                >
                  Clear
                </button>
              ) : null}
              <button
                type="button"
                data-testid="floating-guide-close"
                aria-label="Close Taffarus Guide"
                onClick={() => setFloatingOpen(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: palette.textSecondary,
                  fontSize: 18,
                  lineHeight: 1,
                  cursor: 'pointer',
                  padding: '2px 4px',
                }}
              >
                ×
              </button>
            </div>
          </div>

          {/* Scrollable Message List */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              padding: '14px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            {messages.length === 0 ? (
              <div
                style={{
                  margin: 'auto 0',
                  textAlign: 'center',
                  padding: '0 16px',
                  color: palette.textMuted,
                  fontSize: 12.5,
                  lineHeight: 1.6,
                }}
              >
                Ask about Quran, Hadith, or Masail in English, Urdu, or Roman Urdu.
              </div>
            ) : (
              messages.map((m) => {
                const isUser = m.role === 'user';
                return (
                  <div
                    key={m.id}
                    data-testid={`floating-guide-msg-${m.role}`}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: isUser ? 'flex-end' : 'flex-start',
                      gap: 4,
                    }}
                  >
                    {m.context ? (
                      <div
                        style={{
                          maxWidth: '88%',
                          padding: '4px 8px',
                          borderRadius: 6,
                          backgroundColor: palette.surface,
                          border: `1px solid ${palette.border}`,
                          fontSize: 11,
                          color: palette.accentText,
                        }}
                      >
                        {m.context.label}
                      </div>
                    ) : null}
                    <div
                      dir="auto"
                      style={{
                        maxWidth: '88%',
                        padding: '9px 12px',
                        borderRadius: isUser ? '12px 12px 3px 12px' : '12px 12px 12px 3px',
                        backgroundColor: isUser ? palette.surfaceSubtle : palette.surface,
                        border: `1px solid ${palette.border}`,
                        color: m.error ? palette.dangerText : palette.text,
                        fontSize: 13.5,
                        lineHeight: 1.62,
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word',
                      }}
                    >
                      {m.text || (isStreaming && !isUser ? '…' : '')}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={listEndRef} />
          </div>

          {/* Bottom Composer + Attached Context Chip + Single Subtle Footer */}
          <div
            style={{
              flexShrink: 0,
              padding: '8px 10px 9px',
              backgroundColor: palette.surface,
              borderTop: `1px solid ${palette.border}`,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            {attachedContext ? (
              <div
                data-testid="floating-guide-context-chip"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '5px 9px',
                  borderRadius: 7,
                  backgroundColor: palette.bg,
                  border: `1px solid ${palette.borderStrong}`,
                  fontSize: 11.5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span style={{ color: palette.accentText, fontWeight: 600, whiteSpace: 'nowrap' }}>
                    {attachedContext.reference}
                  </span>
                  {attachedContext.arabic ? (
                    <span
                      dir="rtl"
                      style={{
                        fontFamily: ARABIC_FONT,
                        fontSize: 14,
                        color: palette.textSecondary,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {attachedContext.arabic}
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  data-testid="floating-guide-clear-context"
                  onClick={clearAttachedContext}
                  aria-label="Remove attached context"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: palette.textMuted,
                    fontSize: 14,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  ×
                </button>
              </div>
            ) : null}

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                ref={inputRef}
                type="text"
                data-testid="floating-guide-input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="Ask Taffarus Guide…"
                style={{
                  flex: 1,
                  height: 36,
                  padding: '0 11px',
                  borderRadius: 8,
                  border: `1px solid ${palette.border}`,
                  backgroundColor: palette.bg,
                  color: palette.text,
                  fontSize: 13,
                  outline: 'none',
                }}
              />
              {isStreaming ? (
                <button
                  type="button"
                  onClick={stopStreaming}
                  style={{
                    height: 36,
                    padding: '0 11px',
                    borderRadius: 8,
                    border: `1px solid ${palette.borderStrong}`,
                    backgroundColor: 'transparent',
                    color: palette.text,
                    fontSize: 12,
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="floating-guide-send"
                  disabled={!draft.trim()}
                  onClick={() => void handleSend()}
                  style={{
                    height: 36,
                    padding: '0 12px',
                    borderRadius: 8,
                    border: `1px solid ${palette.borderStrong}`,
                    backgroundColor: draft.trim() ? palette.text : 'transparent',
                    color: draft.trim() ? palette.bg : palette.textMuted,
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: draft.trim() ? 'pointer' : 'default',
                  }}
                >
                  Send
                </button>
              )}
            </div>

            <div
              style={{
                fontSize: 10.5,
                color: palette.textMuted,
                textAlign: 'center',
                lineHeight: 1.3,
              }}
            >
              Verified Sunni sources only · Consult a qualified Mufti for rulings.
            </div>
          </div>
        </section>
      ) : null}

      {/* Tiny, Unobtrusive, Responsive Floating Guide Button */}
      {!hideLauncher ? (
        <button
          type="button"
          data-testid="floating-guide-launcher"
          aria-expanded={isFloatingOpen}
          aria-label="Open Taffarus Guide"
          onClick={toggleFloatingOpen}
          style={{
            pointerEvents: 'auto',
            height: isMobile ? 36 : 38,
            padding: isMobile ? '0 12px' : '0 14px',
            borderRadius: 9999,
            backgroundColor: palette.surface,
            color: palette.text,
            border: `1px solid ${palette.borderStrong}`,
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.34)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            cursor: 'pointer',
            fontSize: isMobile ? 12 : 12.5,
            fontWeight: 600,
            letterSpacing: '-0.01em',
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: 99,
              backgroundColor: palette.accent,
            }}
          />
          <span>{isFloatingOpen ? 'Close' : 'Guide'}</span>
        </button>
      ) : null}
    </div>
  );
};

export default FloatingGuideChat;
