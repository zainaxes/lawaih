import React, { useMemo, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import {
  LAWAIH_AI_GUIDE_ENABLED,
  TADABBUR_PALETTE,
  type TadabburColorScheme,
} from './tadabburState';
import {
  VERIFIED_MASAIL_CORPUS,
  searchMasailEntries,
  type VerifiedMasalaItem,
} from './verifiedSunniCorpus';
import type { GuideAttachedContext } from './guideStreamClient';

export interface TadabburMasailSpaceProps {
  theme: TadabburColorScheme;
  initialSlug?: string;
  onAskGuide: (ctx: GuideAttachedContext) => void;
}

const TOPICS = ['All', 'Taharah', 'Salah', 'Sawm', 'Zakat', 'Muamalat'] as const;
const URDU_FONT = "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif";
const SANS_FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";

export const TadabburMasailSpace: React.FC<TadabburMasailSpaceProps> = ({
  theme,
  initialSlug,
  onAskGuide,
}) => {
  const palette = TADABBUR_PALETTE[theme];
  const [topic, setTopic] = useState<string>('All');
  const [query, setQuery] = useState<string>('');
  const [lang, setLang] = useState<'en' | 'ur'>('en');

  const items = useMemo(() => {
    const base = initialSlug
      ? VERIFIED_MASAIL_CORPUS.filter((m) => m.slug === initialSlug)
      : VERIFIED_MASAIL_CORPUS;
    return searchMasailEntries(base.length > 0 ? base : VERIFIED_MASAIL_CORPUS, query, topic);
  }, [initialSlug, query, topic]);

  if (Platform.OS !== 'web') {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: palette.bg, padding: 20 }}>
        {items.map((m) => (
          <View key={m.id} style={{ paddingVertical: 16 }}>
            <Text style={{ color: palette.text, fontSize: 16, fontWeight: '600' }}>{m.questionEn}</Text>
            <Text style={{ color: palette.textSecondary, fontSize: 14, marginTop: 6 }}>{m.rulingEn}</Text>
          </View>
        ))}
      </ScrollView>
    );
  }

  return (
    <div
      data-testid="tadabbur-masail-space"
      style={{
        flex: 1,
        height: '100%',
        overflowY: 'auto',
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: SANS_FONT,
      }}
    >
      <div
        style={{
          maxWidth: 760,
          margin: '0 auto',
          padding: '28px 24px 80px',
          display: 'flex',
          flexDirection: 'column',
          gap: 22,
        }}
      >
        {/* Topic Filter + Search + UR/EN */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 14,
            borderBottom: `1px solid ${palette.border}`,
            paddingBottom: 14,
          }}
        >
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
            {TOPICS.map((t) => {
              const active = topic === t;
              return (
                <button
                  key={t}
                  type="button"
                  data-testid={`masail-topic-${t.toLowerCase()}`}
                  onClick={() => setTopic(t)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    borderBottom: active ? `2px solid ${palette.accent}` : '2px solid transparent',
                    padding: '6px 0',
                    marginBottom: -15,
                    color: active ? palette.text : palette.textMuted,
                    fontSize: 13,
                    fontWeight: active ? 600 : 500,
                    cursor: 'pointer',
                  }}
                >
                  {t}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <input
              type="search"
              data-testid="masail-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Wudu, Salah, Zakat, Urdu…"
              style={{
                width: 'min(230px, 55vw)',
                height: 34,
                padding: '0 12px',
                borderRadius: 6,
                border: `1px solid ${palette.border}`,
                backgroundColor: palette.surface,
                color: palette.text,
                fontSize: 13,
                outline: 'none',
              }}
            />

            <div
              style={{
                display: 'inline-flex',
                borderRadius: 6,
                border: `1px solid ${palette.border}`,
                backgroundColor: palette.surface,
                padding: 2,
              }}
            >
              {(['en', 'ur'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  style={{
                    height: 28,
                    padding: '0 8px',
                    border: 'none',
                    borderRadius: 4,
                    background: 'transparent',
                    color: lang === code ? palette.accentText : palette.textMuted,
                    fontSize: 11,
                    fontWeight: 600,
                    textTransform: 'uppercase',
                    cursor: 'pointer',
                  }}
                >
                  {code}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Unboxed Editorial Masail Entries with Exact Book / Volume / Part / Page Citations */}
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {items.length === 0 ? (
            <div style={{ padding: '40px 0', color: palette.textMuted, fontSize: 14 }}>
              No matching Masail entry found.
            </div>
          ) : (
            items.map((item: VerifiedMasalaItem) => (
              <article
                key={item.id}
                style={{
                  padding: '24px 0',
                  borderBottom: `1px solid ${palette.border}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    fontSize: 12,
                    color: palette.textMuted,
                  }}
                >
                  <span className="tabular-nums">
                    {item.topic} · {item.bookTitle} · {item.volume}, {item.part}, {item.page}
                  </span>
                  {LAWAIH_AI_GUIDE_ENABLED ? (
                    <button
                      type="button"
                      onClick={() =>
                        onAskGuide({
                          kind: 'masala',
                          label: `${item.bookTitle} (${item.volume}, ${item.page})`,
                          reference: `${item.bookTitle}, ${item.volume}, ${item.part}, ${item.page}`,
                          translation: `${item.questionEn} — ${item.rulingEn}`,
                        })
                      }
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: 0,
                        color: palette.accentText,
                        fontSize: 12,
                        fontWeight: 500,
                        cursor: 'pointer',
                      }}
                    >
                      Ask Guide
                    </button>
                  ) : null}
                </div>

                <h3
                  dir={lang === 'ur' ? 'rtl' : 'ltr'}
                  style={{
                    margin: 0,
                    fontFamily: lang === 'ur' ? URDU_FONT : SANS_FONT,
                    fontSize: lang === 'ur' ? 21 : 17,
                    fontWeight: 600,
                    lineHeight: lang === 'ur' ? 2.2 : 1.45,
                    color: palette.text,
                    textAlign: lang === 'ur' ? 'right' : 'left',
                  }}
                >
                  {lang === 'ur' ? item.questionUr : item.questionEn}
                </h3>

                <p
                  dir={lang === 'ur' ? 'rtl' : 'ltr'}
                  style={{
                    margin: 0,
                    fontFamily: lang === 'ur' ? URDU_FONT : SANS_FONT,
                    fontSize: lang === 'ur' ? 19 : 14.5,
                    lineHeight: lang === 'ur' ? 2.4 : 1.78,
                    color: palette.textSecondary,
                    textAlign: lang === 'ur' ? 'right' : 'left',
                  }}
                >
                  {lang === 'ur' ? item.rulingUr : item.rulingEn}
                </p>

                <div
                  style={{
                    fontSize: 12.5,
                    lineHeight: 1.6,
                    color: palette.textMuted,
                  }}
                >
                  Conditions: {item.conditionsEn}
                </div>
              </article>
            ))
          )}
        </div>

        <div style={{ fontSize: 11.5, color: palette.textMuted, textAlign: 'center', paddingTop: 6 }}>
          Verified Sunni sources only · Consult a qualified Mufti for personal rulings.
        </div>
      </div>
    </div>
  );
};

export default TadabburMasailSpace;
