import React, { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { TADABBUR_THEMES } from './theme';
import type { TadabburThemeMode } from './types';
import {
  evaluateClosedBookGuide,
  type GuideAskResponse,
  type GuideCorpusSnapshot,
  type GuideLocale,
} from './guideEngine';

export interface GuideDrawerProps {
  open: boolean;
  onClose: () => void;
  theme?: TadabburThemeMode;
  locale?: GuideLocale;
  initialAyahKey?: string;
  corpusSnapshot: GuideCorpusSnapshot;
  resolveCorpusForQuery?: (query: string, selectedAnchor?: string | null) => Promise<GuideCorpusSnapshot>;
  onOpenLocator?: (locator: string) => void;
  onRequestPriority?: (topicId: string) => Promise<void>;
}

const ARABIC_FONT =
  Platform.OS === 'web'
    ? "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif"
    : undefined;
const URDU_FONT =
  Platform.OS === 'web'
    ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif"
    : undefined;

const STARTER_QUESTIONS: Record<GuideLocale, string[]> = {
  en: ['1:5', '2:255', 'mercy', 'patience'],
  ur: ['۱:۵', '۲:۲۵۵', 'رحمت', 'صبر'],
  roman_ur: ['1:5', '2:255', 'mercy', 'patience'],
};

interface ChatEntry {
  id: string;
  query: string;
  response: GuideAskResponse;
}

export const GuideDrawer: React.FC<GuideDrawerProps> = ({
  open,
  onClose,
  theme = 'dark',
  locale = 'en',
  initialAyahKey,
  corpusSnapshot,
  resolveCorpusForQuery,
  onOpenLocator,
  onRequestPriority,
}) => {
  const palette = TADABBUR_THEMES[theme];
  const [query, setQuery] = useState<string>(initialAyahKey || '');
  const [localOnly, setLocalOnly] = useState<boolean>(true);
  const [incognito, setIncognito] = useState<boolean>(true);
  const [externalConsentGranted, setExternalConsentGranted] = useState<boolean>(false);
  const [voiceDraft, setVoiceDraft] = useState<string | null>(null);
  const [history, setHistory] = useState<ChatEntry[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [searching, setSearching] = useState<boolean>(false);

  useEffect(() => {
    if (open && initialAyahKey) {
      setQuery(initialAyahKey);
    }
  }, [open, initialAyahKey]);

  if (!open) return null;

  const submitQuery = async (textToAsk: string) => {
    const clean = textToAsk.trim();
    if (!clean) return;
    if (!localOnly && !externalConsentGranted) {
      setNotice('Please confirm external processing consent before sending queries online, or keep Local-Only mode on.');
      return;
    }

    setSearching(true);
    setNotice(null);
    try {
      const snapshot = resolveCorpusForQuery
        ? await resolveCorpusForQuery(clean, initialAyahKey ?? null)
        : corpusSnapshot;

      const res = evaluateClosedBookGuide(
        {
          query: clean,
          locale,
          selected_anchor: initialAyahKey ?? null,
          context_turns: history.slice(-3).map((h) => ({ role: 'user', text: h.query })),
          local_only: localOnly,
          incognito,
        },
        snapshot
      );
      setHistory((prev) => [...prev.slice(-4), { id: `g_${Date.now()}`, query: clean, response: res }]);
      setQuery('');
      setVoiceDraft(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to search verified corpus.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <View
      accessibilityRole="none"
      style={{
        position: 'absolute',
        right: 0,
        bottom: 0,
        width: '100%',
        maxWidth: 440,
        height: '74%',
        backgroundColor: palette.elevated,
        borderTopWidth: 1,
        borderLeftWidth: 1,
        borderColor: palette.accent,
        padding: 16,
        gap: 12,
        zIndex: 50,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View>
          <Text style={{ color: palette.text, fontSize: 16, fontWeight: '600' }}>Taffarus Guide (Closed-Book)</Text>
          <Text style={{ color: palette.muted, fontSize: 12 }}>
            {localOnly ? 'Local 114-Surah lookup' : 'Online verified lookup'} · {incognito ? 'Incognito' : 'Session memory'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close Taffarus Guide"
          onPress={onClose}
          style={{
            minHeight: 44,
            minWidth: 44,
            justifyContent: 'center',
            alignItems: 'center',
            borderRadius: 6,
            borderWidth: 1,
            borderColor: palette.border,
          }}
        >
          <Text style={{ color: palette.text, fontSize: 14 }}>Close</Text>
        </Pressable>
      </View>

      {/* Permanent visible Mufti disclaimer */}
      <View style={{ padding: 10, borderRadius: 6, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border }}>
        <Text style={{ color: palette.muted, fontSize: 12, lineHeight: 18 }}>
          Verified Quran, Kanzul Iman &amp; Classical Sunni Tafsir only. For personal rulings (fatwa), always consult a qualified Sunni Hanafi Mufti.
        </Text>
      </View>

      {/* Privacy controls */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setLocalOnly((v) => !v)}
          style={{ minHeight: 40, paddingHorizontal: 10, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface }}
        >
          <Text style={{ color: palette.text, fontSize: 12 }}>
            {localOnly ? 'Mode: Local-Only' : 'Mode: Online'}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => setIncognito((v) => !v)}
          style={{ minHeight: 40, paddingHorizontal: 10, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface }}
        >
          <Text style={{ color: palette.text, fontSize: 12 }}>
            {incognito ? 'Incognito: On' : 'Incognito: Off'}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => setHistory([])}
          style={{ minHeight: 40, paddingHorizontal: 10, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface }}
        >
          <Text style={{ color: palette.muted, fontSize: 12 }}>Clear Chat</Text>
        </Pressable>
      </View>

      {!localOnly && !externalConsentGranted ? (
        <View style={{ padding: 10, borderRadius: 6, backgroundColor: palette.selection, borderWidth: 1, borderColor: palette.accent, gap: 8 }}>
          <Text style={{ color: palette.text, fontSize: 12 }}>
            Online mode fetches classical Sunni Tafsir for queried ayahs. Private notes and account history are never sent, and raw prompts are not logged.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setExternalConsentGranted(true)}
            style={{ minHeight: 40, alignSelf: 'flex-start', paddingHorizontal: 12, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.accent }}
          >
            <Text style={{ color: palette.text, fontSize: 12, fontWeight: '600' }}>I Understand — Enable Online Lookup</Text>
          </Pressable>
        </View>
      ) : null}

      {notice ? <Text style={{ color: palette.dangerText, fontSize: 12 }}>{notice}</Text> : null}

      {/* Starter questions */}
      {history.length === 0 ? (
        <View style={{ gap: 6 }}>
          <Text style={{ color: palette.muted, fontSize: 12 }}>Quick Quran lookups (all 114 Surahs / 6,236 Ayahs):</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {STARTER_QUESTIONS[locale].map((q) => (
              <Pressable
                key={q}
                accessibilityRole="button"
                onPress={() => void submitQuery(q)}
                style={{ minHeight: 40, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface }}
              >
                <Text style={{ color: palette.text, fontSize: 13 }}>{q}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {/* Response cards */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12 }}>
        {searching ? (
          <Text style={{ color: palette.muted, fontSize: 13 }}>Searching verified 114-Surah corpus...</Text>
        ) : null}
        {history.map((item) => (
          <View key={item.id} style={{ gap: 8, padding: 10, borderRadius: 6, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border }}>
            <Text style={{ color: palette.accent, fontSize: 12 }}>You: {item.query}</Text>
            <Text style={{ color: palette.muted, fontSize: 11 }}>
              Mode: {item.response.mode} · {item.response.corpus_version}
            </Text>

            {item.response.referral_notice ? (
              <Text style={{ color: palette.text, fontSize: 13, lineHeight: 20 }}>{item.response.referral_notice}</Text>
            ) : null}

            {item.response.clarification_prompt ? (
              <Text style={{ color: palette.text, fontSize: 13, lineHeight: 20 }}>{item.response.clarification_prompt}</Text>
            ) : null}

            {item.response.unavailable_reason ? (
              <View style={{ gap: 6 }}>
                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  Not found in active verified coverage ({item.response.unavailable_reason}).
                  {item.response.queued_status === 'queued' ? ' This topic is queued for scholarly review.' : ''}
                </Text>
                {onRequestPriority ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void onRequestPriority('masail:fasting')}
                    style={{ minHeight: 40, alignSelf: 'flex-start', paddingHorizontal: 10, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border }}
                  >
                    <Text style={{ color: palette.accent, fontSize: 12 }}>Request Topic Priority</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {item.response.display_cards.map((card, idx) => {
              const isAr = card.language === 'ar';
              const isUr = card.language === 'ur';
              return (
                <View key={`${card.revision_id}_${idx}`} style={{ padding: 10, borderRadius: 6, borderWidth: 1, borderColor: palette.border, gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <Text style={{ color: palette.accent, fontSize: 11, fontWeight: '600', flex: 1 }}>
                      {card.label} · {card.edition_label} ({card.locator})
                    </Text>
                    {onOpenLocator && /^\d+:\d+$/.test(card.locator) ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => onOpenLocator(card.locator)}
                        style={{ minHeight: 36, paddingHorizontal: 8, justifyContent: 'center' }}
                      >
                        <Text style={{ color: palette.accent, fontSize: 11, fontWeight: '600' }}>Open →</Text>
                      </Pressable>
                    ) : null}
                  </View>
                  <Text
                    style={{
                      color: palette.text,
                      fontSize: isAr ? 20 : isUr ? 16 : 13,
                      lineHeight: isAr ? 38 : isUr ? 36 : 20,
                      letterSpacing: 0,
                      textAlign: isAr || isUr ? 'right' : 'left',
                      fontFamily: isAr ? ARABIC_FONT : isUr ? URDU_FONT : undefined,
                    }}
                  >
                    {card.text}
                  </Text>
                </View>
              );
            })}
          </View>
        ))}
      </ScrollView>

      {/* Voice editable confirmation step */}
      {voiceDraft !== null ? (
        <View style={{ gap: 6, padding: 8, borderRadius: 6, borderWidth: 1, borderColor: palette.accent }}>
          <Text style={{ color: palette.muted, fontSize: 11 }}>Review & edit transcript before submitting:</Text>
          <TextInput
            value={voiceDraft}
            onChangeText={setVoiceDraft}
            style={{ minHeight: 44, paddingHorizontal: 8, borderWidth: 1, borderColor: palette.border, color: palette.text }}
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => void submitQuery(voiceDraft)}
            style={{ minHeight: 40, alignSelf: 'flex-start', paddingHorizontal: 12, justifyContent: 'center', borderRadius: 6, backgroundColor: palette.selection }}
          >
            <Text style={{ color: palette.text, fontSize: 12 }}>Confirm & Ask</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Input row */}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput
          accessibilityLabel="Ask Taffarus Guide"
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => void submitQuery(query)}
          placeholder="Ayah (e.g. 2:255) or keyword (EN / Urdu / Arabic)..."
          placeholderTextColor={palette.muted}
          style={{
            flex: 1,
            minHeight: 44,
            paddingHorizontal: 10,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: palette.border,
            backgroundColor: palette.surface,
            color: palette.text,
            fontSize: 14,
          }}
        />
        <Pressable
          accessibilityRole="button"
          disabled={searching}
          onPress={() => void submitQuery(query)}
          style={{
            minHeight: 44,
            paddingHorizontal: 14,
            justifyContent: 'center',
            borderRadius: 6,
            backgroundColor: palette.selection,
            borderWidth: 1,
            borderColor: palette.accent,
            opacity: searching ? 0.6 : 1,
          }}
        >
          <Text style={{ color: palette.text, fontSize: 14, fontWeight: '600' }}>Ask</Text>
        </Pressable>
      </View>
    </View>
  );
};

export default GuideDrawer;
