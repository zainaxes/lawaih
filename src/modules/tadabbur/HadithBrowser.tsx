import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { READER_LAYOUT, TADABBUR_THEMES } from './theme';
import type { TadabburThemeMode } from './types';
import {
  loadHadithBook,
  SIHAH_SITTAH_BOOKS,
  type HadithBookMeta,
  type LoadedHadithBook,
} from './realCorpusService';

export interface HadithBrowserProps {
  theme: TadabburThemeMode;
  arabicFontSize?: number;
}

const ARABIC_FONT =
  Platform.OS === 'web'
    ? "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif"
    : undefined;

const PAGE_SIZE = 25;

export const HadithBrowser: React.FC<HadithBrowserProps> = ({
  theme,
  arabicFontSize = 24,
}) => {
  const palette = TADABBUR_THEMES[theme];
  const [selectedSlug, setSelectedSlug] = useState<HadithBookMeta['slug']>('bukhari');
  const [book, setBook] = useState<LoadedHadithBook | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedChapterId, setSelectedChapterId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setSelectedChapterId(null);
    setVisibleCount(PAGE_SIZE);
    loadHadithBook(selectedSlug)
      .then((loaded) => {
        if (active) {
          setBook(loaded);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load Hadith collection');
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [selectedSlug]);

  const chapterMap = useMemo(() => {
    const map = new Map<number, { arabic: string; english: string }>();
    for (const ch of book?.chapters || []) {
      map.set(ch.id, { arabic: ch.arabic, english: ch.english });
    }
    return map;
  }, [book]);

  const filteredHadiths = useMemo(() => {
    if (!book) return [];
    const q = searchQuery.trim().toLowerCase();
    return book.hadiths.filter((h) => {
      if (selectedChapterId !== null && h.chapterId !== selectedChapterId) return false;
      if (!q) return true;
      if (String(h.idInBook) === q || String(h.id) === q) return true;
      if (h.arabic.includes(searchQuery.trim())) return true;
      if (h.englishText && h.englishText.toLowerCase().includes(q)) return true;
      if (h.englishNarrator && h.englishNarrator.toLowerCase().includes(q)) return true;
      return false;
    });
  }, [book, selectedChapterId, searchQuery]);

  const displayedHadiths = useMemo(
    () => filteredHadiths.slice(0, visibleCount),
    [filteredHadiths, visibleCount]
  );

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{
        maxWidth: READER_LAYOUT.maxColumnWidth,
        width: '100%',
        alignSelf: 'center',
        paddingHorizontal: 16,
        paddingVertical: 20,
        gap: 16,
      }}
    >
      {/* Collection selector — Six Authentic Sunni Books (Sihah Sittah) */}
      <View style={{ gap: 8 }}>
        <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '600' }}>
          Sihah Sittah — Authentic Sunni Hadith Collections (Pinned Arabic Source v1.2.0)
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {SIHAH_SITTAH_BOOKS.map((item) => {
            const active = selectedSlug === item.slug;
            return (
              <Pressable
                key={item.slug}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setSelectedSlug(item.slug)}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  justifyContent: 'center',
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: active ? palette.accent : palette.border,
                  backgroundColor: active ? palette.selection : palette.elevated,
                }}
              >
                <Text style={{ color: palette.text, fontSize: 13, fontWeight: active ? '600' : '400' }}>
                  {item.title_en}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Honest source attribution note */}
      <View
        style={{
          padding: 12,
          borderRadius: 8,
          backgroundColor: palette.elevated,
          borderWidth: 1,
          borderColor: palette.border,
          gap: 4,
        }}
      >
        <Text style={{ color: palette.text, fontSize: 14, fontWeight: '600' }}>
          {book ? `${book.meta.title_en} · ${book.meta.title_ar}` : 'Loading Collection...'}
        </Text>
        <Text style={{ color: palette.muted, fontSize: 12, lineHeight: 18 }}>
          {book
            ? `${book.meta.author_en} · ${book.totalHadiths.toLocaleString()} narrations (${book.meta.tier}). Primary Arabic text is displayed verbatim; unverified third-party grading labels are excluded.`
            : 'Fetching pinned Arabic collection from verified v1.2.0 repository...'}
        </Text>
      </View>

      {/* Search & Chapter filter */}
      <View style={{ gap: 10 }}>
        <TextInput
          accessibilityLabel="Search Hadith by number, Arabic, or English keyword"
          value={searchQuery}
          onChangeText={(txt) => {
            setSearchQuery(txt);
            setVisibleCount(PAGE_SIZE);
          }}
          placeholder="Search by Hadith number (e.g. 1), Arabic, or keyword..."
          placeholderTextColor={palette.muted}
          style={{
            minHeight: 44,
            paddingHorizontal: 12,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: palette.border,
            backgroundColor: palette.elevated,
            color: palette.text,
            fontSize: 14,
          }}
        />

        {book && book.chapters.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setSelectedChapterId(null);
                setVisibleCount(PAGE_SIZE);
              }}
              style={{
                minHeight: 40,
                paddingHorizontal: 10,
                justifyContent: 'center',
                borderRadius: 6,
                borderWidth: 1,
                borderColor: selectedChapterId === null ? palette.accent : palette.border,
                backgroundColor: selectedChapterId === null ? palette.selection : palette.elevated,
              }}
            >
              <Text style={{ color: palette.text, fontSize: 12 }}>All Books ({book.chapters.length})</Text>
            </Pressable>
            {book.chapters.slice(0, 40).map((ch) => {
              const active = selectedChapterId === ch.id;
              return (
                <Pressable
                  key={ch.id}
                  accessibilityRole="button"
                  onPress={() => {
                    setSelectedChapterId(ch.id);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  style={{
                    minHeight: 40,
                    paddingHorizontal: 10,
                    justifyContent: 'center',
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: active ? palette.accent : palette.border,
                    backgroundColor: active ? palette.selection : palette.elevated,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 12 }}>
                    {ch.id}. {ch.english || ch.arabic}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      {loading ? (
        <View style={{ padding: 24, alignItems: 'center' }}>
          <Text style={{ color: palette.muted, fontSize: 14 }}>Loading authentic Arabic Hadith records...</Text>
        </View>
      ) : error ? (
        <View
          style={{
            padding: 16,
            borderRadius: 8,
            backgroundColor: palette.dangerBg,
            borderWidth: 1,
            borderColor: palette.dangerBorder,
          }}
        >
          <Text style={{ color: palette.dangerText, fontSize: 14 }}>{error}</Text>
        </View>
      ) : (
        <View style={{ gap: 14 }}>
          <Text style={{ color: palette.muted, fontSize: 12 }}>
            Showing {displayedHadiths.length} of {filteredHadiths.length.toLocaleString()} matching narrations
          </Text>

          {displayedHadiths.map((h) => {
            const ch = chapterMap.get(h.chapterId);
            return (
              <View
                key={`${selectedSlug}_${h.id}`}
                style={{
                  padding: 16,
                  borderRadius: 8,
                  backgroundColor: palette.elevated,
                  borderWidth: 1,
                  borderColor: palette.border,
                  gap: 10,
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                  <Text style={{ color: palette.accent, fontSize: 12, fontWeight: '600' }}>
                    {book?.meta.title_en} #{h.idInBook}
                  </Text>
                  {ch ? (
                    <Text style={{ color: palette.muted, fontSize: 12 }}>
                      Book {h.chapterId}: {ch.english}
                    </Text>
                  ) : null}
                </View>

                <Text
                  style={{
                    color: palette.text,
                    fontSize: Math.max(20, Math.min(34, arabicFontSize - 4)),
                    lineHeight: Math.round(Math.max(20, Math.min(34, arabicFontSize - 4)) * 2.0),
                    letterSpacing: 0,
                    textAlign: 'right',
                    fontFamily: ARABIC_FONT,
                  }}
                >
                  {h.arabic}
                </Text>

                {h.englishNarrator || h.englishText ? (
                  <View style={{ gap: 4, borderTopWidth: 1, borderTopColor: palette.border, paddingTop: 10 }}>
                    {h.englishNarrator ? (
                      <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '600' }}>
                        {h.englishNarrator}
                      </Text>
                    ) : null}
                    {h.englishText ? (
                      <Text style={{ color: palette.text, fontSize: 14, lineHeight: 22 }}>
                        {h.englishText}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}

          {visibleCount < filteredHadiths.length ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setVisibleCount((n) => n + PAGE_SIZE)}
              style={{
                minHeight: 44,
                alignSelf: 'center',
                paddingHorizontal: 20,
                justifyContent: 'center',
                borderRadius: 6,
                borderWidth: 1,
                borderColor: palette.accent,
                backgroundColor: palette.selection,
              }}
            >
              <Text style={{ color: palette.text, fontSize: 14, fontWeight: '600' }}>
                Load More ({filteredHadiths.length - visibleCount} remaining)
              </Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </ScrollView>
  );
};

export default HadithBrowser;
