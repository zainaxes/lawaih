import React, { useEffect, useRef, useState } from 'react';
import { Platform, View, Text } from 'react-native';
import { useLawaihGuide } from '../../context/LawaihGuideContext';
import { TADABBUR_PALETTE, type TadabburColorScheme } from './tadabburState';

export interface TadabburGuideSpaceProps {
  theme: TadabburColorScheme;
}

const SANS_FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";
const ARABIC_FONT = "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif";

const QUICK_STARTERS = [
  'Explain Surah Al-Fatihah 1:5 per Khazain-ul-Irfan',
  'What are the Faraid of Wudu in Bahar-e-Shariat?',
  'Summarize Ayat-ul-Kursi (2:255) in Urdu',
];

export const TadabburGuideSpace: React.FC<TadabburGuideSpaceProps> = ({ theme }) => {
  const palette = TADABBUR_PALETTE[theme];
  const {
    messages,
    attachedContext,
    clearAttachedContext,
    isStreaming,
    sendMessage,
    stopStreaming,
    clearConversation,
  } = useLawaihGuide();

  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming]);

  const submit = async () => {
    const text = draft.trim();
    if (!text || isStreaming) return;
    setDraft('');
    await sendMessage(text);
  };

  if (Platform.OS !== 'web') {
    return (
      <View style={{ flex: 1, backgroundColor: palette.bg, padding: 20 }}>
        <Text style={{ color: palette.text, fontSize: 16 }}>Taffarus Guide</Text>
      </View>
    );
  }

  return (
    <div
      data-testid="tadabbur-guide-space"
      style={{
        flex: 1,
        height: '100%',
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: SANS_FONT,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        overflow: 'hidden',
      }}
    >
      {/* Messages Scroll Area */}
      <div
        style={{
          flex: 1,
          width: '100%',
          maxWidth: 740,
          overflowY: 'auto',
          padding: '28px 24px 20px',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
        }}
      >
        {messages.length === 0 ? (
          <div
            style={{
              margin: 'auto 0',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 20,
              padding: '32px 0',
            }}
          >
            <div style={{ fontSize: 20, fontWeight: 600, letterSpacing: '-0.02em', color: palette.text }}>
              Taffarus Guide
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
              {QUICK_STARTERS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void sendMessage(q)}
                  style={{
                    padding: '8px 13px',
                    borderRadius: 8,
                    border: `1px solid ${palette.border}`,
                    backgroundColor: palette.surface,
                    color: palette.textSecondary,
                    fontSize: 12.5,
                    cursor: 'pointer',
                  }}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={clearConversation}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: palette.textMuted,
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                Clear
              </button>
            </div>
            {messages.map((m) => {
              const isUser = m.role === 'user';
              return (
                <div
                  key={m.id}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: isUser ? 'flex-end' : 'flex-start',
                    gap: 6,
                  }}
                >
                  {m.context ? (
                    <div
                      style={{
                        maxWidth: '85%',
                        padding: '6px 10px',
                        borderRadius: 6,
                        border: `1px solid ${palette.border}`,
                        backgroundColor: palette.surface,
                        fontSize: 11.5,
                        color: palette.textMuted,
                      }}
                    >
                      {m.context.label}
                    </div>
                  ) : null}
                  <div
                    dir="auto"
                    style={{
                      maxWidth: isUser ? '78%' : '100%',
                      padding: isUser ? '10px 14px' : '4px 0',
                      borderRadius: isUser ? 10 : 0,
                      backgroundColor: isUser ? palette.surface : 'transparent',
                      border: isUser ? `1px solid ${palette.border}` : 'none',
                      color: m.error ? palette.dangerText : palette.text,
                      fontSize: 14.5,
                      lineHeight: 1.75,
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                    }}
                  >
                    {m.text || (isStreaming && !isUser ? '…' : '')}
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </>
        )}
      </div>

      {/* Bottom Composer */}
      <div
        style={{
          width: '100%',
          maxWidth: 740,
          padding: '10px 24px 18px',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        {attachedContext ? (
          <div
            data-testid="guide-space-context-chip"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '7px 12px',
              borderRadius: 8,
              backgroundColor: palette.surface,
              border: `1px solid ${palette.borderStrong}`,
              fontSize: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <span style={{ color: palette.accentText, fontWeight: 600, whiteSpace: 'nowrap' }}>
                {attachedContext.reference}
              </span>
              {attachedContext.arabic ? (
                <span
                  dir="rtl"
                  style={{
                    fontFamily: ARABIC_FONT,
                    fontSize: 16,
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
              onClick={clearAttachedContext}
              aria-label="Remove context"
              style={{
                background: 'transparent',
                border: 'none',
                color: palette.textMuted,
                fontSize: 16,
                cursor: 'pointer',
              }}
            >
              ×
            </button>
          </div>
        ) : null}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 8px 6px 14px',
            borderRadius: 10,
            backgroundColor: palette.surface,
            border: `1px solid ${palette.borderStrong}`,
          }}
        >
          <input
            type="text"
            data-testid="guide-space-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
            }}
            placeholder="Ask in English, Urdu, or Roman Urdu…"
            style={{
              flex: 1,
              height: 36,
              border: 'none',
              background: 'transparent',
              color: palette.text,
              fontSize: 14,
              outline: 'none',
            }}
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={stopStreaming}
              style={{
                height: 32,
                padding: '0 12px',
                borderRadius: 6,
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
              data-testid="guide-space-send"
              disabled={!draft.trim()}
              onClick={() => void submit()}
              style={{
                height: 32,
                padding: '0 14px',
                borderRadius: 6,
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

        <div style={{ fontSize: 11, color: palette.textMuted, textAlign: 'center' }}>
          Verified Sunni sources only · Consult a qualified Mufti for rulings.
        </div>
      </div>
    </div>
  );
};

export default TadabburGuideSpace;
