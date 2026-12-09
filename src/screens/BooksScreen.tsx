import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import {
  deduplicateBooksList,
  getCachedBooksSearch,
  searchBooksPaginated,
} from '../services/catalogService';
import { getAllBookProgress } from '../services/bookStorage';
import { Book, BookProgress } from '../types/catalog';
import { EncoreCard } from '../components/encore/EncoreCard';
import { SmartArtwork } from '../components/SmartArtwork';
import { normalizeAuthorName, normalizeBookTitle } from '../utils/catalogHygiene';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface BooksScreenProps {
  initialSubject?: string;
  onNavigate: (path: string) => void;
}

const PAGE_SIZE = 48;

const SUBJECT_FILTERS = [
  'All',
  'Tafsir',
  'Hadith',
  'Fiqh',
  'Aqeedah',
  'Seerah',
  'Tasawwuf',
];

export const BooksScreen: React.FC<BooksScreenProps> = ({
  initialSubject,
  onNavigate,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const { catalog, isCatalogLoading, offlineBooks } = useLawaih();

  const initialSubjectValue = initialSubject
    ? SUBJECT_FILTERS.find(
        (s) => s.toLowerCase() === initialSubject.toLowerCase()
      ) || 'All'
    : 'All';
  const initialCachedBooks = useMemo(
    () =>
      getCachedBooksSearch({
        query: '',
        subject: initialSubjectValue,
        language: 'All',
        limit: PAGE_SIZE,
        offset: 0,
      }),
    [initialSubjectValue]
  );

  const [subject, setSubject] = useState<string>(initialSubjectValue);
  const [language, setLanguage] = useState<string>('All');
  const [query, setQuery] = useState<string>('');
  const [remoteBooks, setRemoteBooks] = useState<Book[]>(() => initialCachedBooks?.books || []);
  const [exactTotalCount, setExactTotalCount] = useState<number | null>(() =>
    typeof initialCachedBooks?.totalCount === 'number' ? initialCachedBooks.totalCount : null
  );
  const [hasMore, setHasMore] = useState<boolean>(() => Boolean(initialCachedBooks?.hasMore));
  const [isFetchingBooks, setIsFetchingBooks] = useState<boolean>(() => !initialCachedBooks);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [offset, setOffset] = useState<number>(() => initialCachedBooks?.books.length || 0);
  const [progressMap, setProgressMap] = useState<Record<string, BookProgress>>({});
  const inputRef = useRef<HTMLInputElement | null>(null);
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;

  useEffect(() => {
    let active = true;
    getAllBookProgress()
      .then((map) => {
        if (active) setProgressMap(map);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (initialSubject) {
      const matched = SUBJECT_FILTERS.find(
        (s) => s.toLowerCase() === initialSubject.toLowerCase()
      );
      setSubject(matched || 'All');
    } else {
      setSubject('All');
    }
  }, [initialSubject]);

  const books = catalog?.books || [];

  useEffect(() => {
    let cancelled = false;
    const cachedHit = getCachedBooksSearch({
      query: query.trim(),
      subject,
      language,
      limit: PAGE_SIZE,
      offset: 0,
    });
    if (cachedHit) {
      setRemoteBooks(cachedHit.books);
      setHasMore(cachedHit.hasMore);
      setOffset(cachedHit.books.length);
      setExactTotalCount(typeof cachedHit.totalCount === 'number' ? cachedHit.totalCount : null);
      setIsFetchingBooks(false);
      return;
    }

    setIsFetchingBooks(true);
    setRemoteBooks([]);
    setExactTotalCount(null);
    setHasMore(false);
    setOffset(0);

    const timer = setTimeout(() => {
      searchBooksPaginated({
        query: query.trim(),
        subject,
        language,
        limit: PAGE_SIZE,
        offset: 0,
        snapshot: catalogRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          setRemoteBooks(res.books);
          setHasMore(res.hasMore);
          setOffset(res.books.length);
          setExactTotalCount(typeof res.totalCount === 'number' ? res.totalCount : null);
        })
        .catch(() => {
          if (!cancelled) {
            setRemoteBooks([]);
            setHasMore(false);
            setOffset(0);
            setExactTotalCount(null);
          }
        })
        .finally(() => {
          if (!cancelled) setIsFetchingBooks(false);
        });
    }, query.trim() ? 220 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, subject, language]);

  const handleLoadMore = async () => {
    if (isLoadingMore || !hasMore) return;
    setIsLoadingMore(true);
    try {
      const res = await searchBooksPaginated({
        query: query.trim(),
        subject,
        language,
        limit: PAGE_SIZE,
        offset,
        snapshot: catalog,
      });
      setRemoteBooks((prev) => deduplicateBooksList([...prev, ...res.books]));
      setHasMore(res.hasMore);
      setOffset((prev) => prev + res.books.length);
    } finally {
      setIsLoadingMore(false);
    }
  };

  // Standardized canonical language pills (zero ad-hoc "Urdu/Arabic" pills)
  const languages = ['All', 'Arabic', 'Urdu', 'English'] as const;

  const filteredBooks = useMemo(() => {
    const matchesLang = (book: Book) =>
      language === 'All' || (book.language || '').trim().toLowerCase() === language.toLowerCase();

    if (isFetchingBooks) {
      return [];
    }
    if (remoteBooks.length > 0 || !isFetchingBooks) {
      return remoteBooks.filter(matchesLang);
    }
    const q = query.trim().toLowerCase();
    return books.filter((book) => {
      if (subject !== 'All') {
        const hay = `${book.category || ''} ${book.title} ${book.description || ''}`.toLowerCase();
        if (!hay.includes(subject.toLowerCase())) return false;
      }
      if (!matchesLang(book)) {
        return false;
      }
      if (q) {
        const match =
          book.title.toLowerCase().includes(q) ||
          (book.author?.name || '').toLowerCase().includes(q) ||
          (book.category || '').toLowerCase().includes(q) ||
          (book.language || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [remoteBooks, isFetchingBooks, books, subject, language, query]);

  const continueReading = useMemo(() => {
    const entries = Object.values(progressMap).filter((p) => p.lastPage >= 1);
    if (entries.length === 0) return [];
    const byId = new Map<string, Book>();
    books.forEach((b) => byId.set(b.id, b));
    remoteBooks.forEach((b) => byId.set(b.id, b));
    offlineBooks.forEach((ob) => byId.set(ob.bookId, ob.book));
    return entries
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .map((prog) => {
        const found = byId.get(prog.bookId);
        return found ? { book: found, progress: prog } : null;
      })
      .filter((x): x is { book: Book; progress: BookProgress } => Boolean(x))
      .slice(0, 8);
  }, [progressMap, books, remoteBooks, offlineBooks]);

  const isUnfiltered = subject === 'All' && language === 'All' && query.trim().length === 0;

  if (Platform.OS === 'web') {
    return (
      <div
        onScroll={() => {
          if (!isDesktop && inputRef.current) inputRef.current.blur();
        }}
        style={{ minHeight: '100%', backgroundColor: LAWAIH_TOKENS.bgCanvas }}
      >
        {/* Header */}
        <div
          style={{
            padding: isDesktop ? '36px 24px 20px' : '16px 16px 16px',
            background: 'linear-gradient(180deg, rgba(22, 36, 36, 0.22) 0%, #141416 140px)',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'flex-end',
              justifyContent: 'space-between',
              gap: 16,
            }}
          >
            <div>
              <div
                style={{
                  color: ENCORE.textSecondary,
                  fontSize: 12,
                  fontWeight: 700,
                  letterSpacing: 0.8,
                  textTransform: 'uppercase',
                  marginBottom: 6,
                }}
              >
                Classical Islamic Library
              </div>
              <h1
                style={{
                  margin: 0,
                  color: ENCORE.textPrimary,
                  fontSize: isDesktop ? 40 : 26,
                  fontWeight: 800,
                  letterSpacing: -0.8,
                }}
              >
                Books
              </h1>
              <div style={{ color: ENCORE.textSecondary, fontSize: 13.5, marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>
                {isFetchingBooks || (isCatalogLoading && filteredBooks.length === 0) ? (
                  <span
                    className="encore-skeleton"
                    style={{
                      display: 'inline-block',
                      width: 156,
                      height: 14,
                      borderRadius: 9999,
                      verticalAlign: 'middle',
                    }}
                  />
                ) : (
                  <>
                    {typeof exactTotalCount === 'number'
                      ? `${exactTotalCount.toLocaleString()} verified books`
                      : `${filteredBooks.length}${hasMore ? '+' : ''} verified books`}{' '}
                    · {offlineBooks.length} saved offline
                  </>
                )}
              </div>
            </div>

            <div
              style={{
                height: 38,
                borderRadius: 9999,
                backgroundColor: ENCORE.bgElevated,
                padding: '0 14px',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                width: isDesktop ? 280 : '100%',
              }}
            >
              <Ionicons name="search" size={16} color={ENCORE.textSecondary} />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title, author, subject..."
                style={{
                  flex: 1,
                  minWidth: 0,
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  color: ENCORE.textPrimary,
                  fontSize: isDesktop ? 13.5 : 16,
                }}
              />
              {query.length > 0 ? (
                <button
                  type="button"
                  aria-label="Clear filter"
                  onClick={() => setQuery('')}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    display: 'flex',
                  }}
                >
                  <Ionicons name="close" size={16} color={ENCORE.textSecondary} />
                </button>
              ) : null}
            </div>
          </div>

          {/* Subject Pills */}
          <div
            className="encore-no-scrollbar"
            style={{
              display: 'flex',
              gap: 8,
              overflowX: 'auto',
              marginTop: 18,
            }}
          >
            {SUBJECT_FILTERS.map((item) => {
              const active = subject === item;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setSubject(item);
                    onNavigate(item === 'All' ? '/books' : `/books/${encodeURIComponent(item.toLowerCase())}`);
                  }}
                  style={{
                    height: 32,
                    padding: '0 14px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: active ? ENCORE.textPrimary : ENCORE.bgChip,
                    color: active ? ENCORE.bgBlack : ENCORE.textPrimary,
                    fontSize: 13,
                    fontWeight: 500,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  {item}
                </button>
              );
            })}
          </div>

          {/* Language Pills */}
          {languages.length > 2 ? (
            <div
              className="encore-no-scrollbar"
              style={{
                display: 'flex',
                gap: 6,
                overflowX: 'auto',
                marginTop: 10,
              }}
            >
              {languages.map((lang) => {
                const active = language === lang;
                return (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setLanguage(lang)}
                    style={{
                      height: 26,
                      padding: '0 11px',
                      borderRadius: 9999,
                      border: `1px solid ${active ? ENCORE.textPrimary : ENCORE.borderSubtle}`,
                      backgroundColor: active ? 'rgba(255,255,255,0.14)' : 'transparent',
                      color: active ? ENCORE.textPrimary : ENCORE.textSecondary,
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    {lang}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Continue Reading Shelf */}
        {isUnfiltered && continueReading.length > 0 ? (
          <div style={{ padding: isDesktop ? '12px 24px 8px' : '8px 16px 4px' }}>
            <h2
              style={{
                margin: '0 0 12px',
                color: ENCORE.textPrimary,
                fontSize: isDesktop ? 20 : 17,
                fontWeight: 700,
                letterSpacing: -0.3,
              }}
            >
              Continue Reading
            </h2>
            <div
              className="encore-no-scrollbar"
              style={{
                display: 'flex',
                gap: 12,
                overflowX: 'auto',
                paddingBottom: 6,
              }}
            >
              {continueReading.map(({ book, progress }) => {
                const total = Math.max(1, progress.totalPages || book.page_count || 1);
                const pct = Math.min(100, Math.round((progress.lastPage / total) * 100));
                return (
                  <button
                    key={book.id}
                    type="button"
                    onClick={() => onNavigate(`/book/${encodeURIComponent(book.id)}`)}
                    className="encore-card"
                    style={{
                      width: isDesktop ? 260 : 228,
                      flexShrink: 0,
                      padding: 10,
                      borderRadius: 6,
                      border: `1px solid ${ENCORE.borderSubtle}`,
                      backgroundColor: ENCORE.bgCardSolid,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <SmartArtwork
                      uri={book.cover_url}
                      title={normalizeBookTitle(book.title)}
                      subtitle={book.author?.name}
                      subject={book.category}
                      seedId={book.id}
                      variant="book"
                      size={52}
                      height={74}
                      borderRadius={4}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        dir="auto"
                        style={{
                          color: ENCORE.textPrimary,
                          fontSize: 13.5,
                          fontWeight: 700,
                          unicodeBidi: 'plaintext',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {normalizeBookTitle(book.title)}
                      </div>
                      <div
                        style={{
                          color: ENCORE.textSecondary,
                          fontSize: 12,
                          marginTop: 3,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        Page {progress.lastPage} of {total}
                        {progress.bookmarks?.length ? ` · ${progress.bookmarks.length} saved` : ''}
                      </div>
                      <div
                        style={{
                          marginTop: 8,
                          height: 3,
                          borderRadius: 9999,
                          backgroundColor: 'rgba(255,255,255,0.14)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${pct}%`,
                            height: '100%',
                            backgroundColor: ENCORE.accentGreen,
                          }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* 2:3 Portrait Book Grid */}
        <div
          style={{
            padding: isDesktop ? '12px 24px 48px' : '8px 16px 144px',
          }}
        >
          {(isCatalogLoading || isFetchingBooks) && filteredBooks.length === 0 ? (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop
                  ? 'repeat(auto-fill, minmax(174px, 1fr))'
                  : 'repeat(2, minmax(0, 1fr))',
                gap: 12,
              }}
            >
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="encore-skeleton"
                  style={{ height: 260, borderRadius: 6 }}
                />
              ))}
            </div>
          ) : filteredBooks.length === 0 ? (
            <div
              style={{
                padding: '48px 16px',
                textAlign: 'center',
                color: ENCORE.textSecondary,
                fontSize: 14,
              }}
            >
              No books match your current subject or language filter.
            </div>
          ) : (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isDesktop
                    ? 'repeat(auto-fill, minmax(174px, 1fr))'
                    : 'repeat(2, minmax(0, 1fr))',
                  gap: isDesktop ? 12 : 8,
                  justifyItems: 'center',
                }}
              >
                {filteredBooks.map((book) => (
                  <EncoreCard
                    key={book.id}
                    seedId={book.id}
                    variant="book"
                    shape="portrait"
                    title={normalizeBookTitle(book.title)}
                    subtitle={`${normalizeAuthorName(book.author?.name, 'Sunni Scholar')} · ${book.language}${
                      book.page_count && book.page_count > 0 && book.page_count !== 120 && book.page_count !== 100 ? ` · ${book.page_count}p` : ''
                    }`}
                    subject={book.category}
                    imageUri={book.cover_url}
                    compact={!isDesktop}
                    onPress={() => onNavigate(`/book/${encodeURIComponent(book.id)}`)}
                  />
                ))}
              </div>
              {hasMore ? (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 28 }}>
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={handleLoadMore}
                    style={{
                      height: 40,
                      padding: '0 24px',
                      borderRadius: 9999,
                      border: `1px solid ${ENCORE.borderSubtle}`,
                      backgroundColor: ENCORE.bgElevated,
                      color: ENCORE.textPrimary,
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: isLoadingMore ? 'wait' : 'pointer',
                      opacity: isLoadingMore ? 0.65 : 1,
                    }}
                  >
                    {isLoadingMore ? 'Loading more books...' : 'Load more books'}
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <ScrollView
      style={styles.nativeContainer}
      contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 140 }}
      keyboardDismissMode="on-drag"
    >
      <Text style={styles.nativeTitle}>Books</Text>
      <TextInput
        style={styles.nativeSearch}
        value={query}
        onChangeText={setQuery}
        placeholder="Search books..."
        placeholderTextColor={ENCORE.textSecondary}
      />
      <View style={styles.nativeGrid}>
        {filteredBooks.map((book) => (
          <EncoreCard
            key={book.id}
            compact
            shape="portrait"
            title={normalizeBookTitle(book.title)}
            subtitle={book.author?.name || book.language}
            imageUri={book.cover_url}
            onPress={() => onNavigate(`/book/${encodeURIComponent(book.id)}`)}
          />
        ))}
      </View>
      {hasMore ? (
        <TouchableOpacity
          style={{
            alignSelf: 'center',
            paddingHorizontal: 22,
            paddingVertical: 10,
            borderRadius: 9999,
            backgroundColor: ENCORE.bgElevated,
          }}
          onPress={handleLoadMore}
          disabled={isLoadingMore}
        >
          <Text style={{ color: LAWAIH_TOKENS.textPrimary, fontWeight: '700', fontSize: 13 }}>
            {isLoadingMore ? 'Loading...' : 'Load more books'}
          </Text>
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  nativeContainer: {
    flex: 1,
    backgroundColor: LAWAIH_TOKENS.bgCanvas,
  },
  nativeTitle: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 24,
    fontWeight: '800',
  },
  nativeSearch: {
    height: 44,
    borderRadius: 6,
    backgroundColor: ENCORE.bgElevated,
    color: LAWAIH_TOKENS.textPrimary,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  nativeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
});
