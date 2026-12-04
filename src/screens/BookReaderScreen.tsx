import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Slider from '@react-native-community/slider';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants';
import { useLawaih } from '../context/LawaihContext';
import { Book } from '../types/catalog';
import {
  getAllBookProgress,
  getOfflineBook,
  saveBookProgress,
} from '../services/bookStorage';
import { ShareCardModal } from '../components/ShareCardModal';
import { NativePdfView } from '../components/NativePdfView';

interface BookReaderScreenProps {
  book: Book;
  onBack: () => void;
}

type ReaderTheme = 'dark' | 'sepia' | 'light';

export const BookReaderScreen: React.FC<BookReaderScreenProps> = ({
  book,
  onBack,
}) => {
  const {
    catalog,
    playTrack,
    offlineBooks,
    bookDownloadProgress,
    startBookDownload,
  } = useLawaih();

  const [theme, setTheme] = useState<ReaderTheme>('dark');
  const [sourceUri, setSourceUri] = useState<string>(book.pdf_url);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(book.page_count || 100);
  const [bookmarks, setBookmarks] = useState<number[]>([]);
  const [quoteInput, setQuoteInput] = useState('');
  const [showShareModal, setShowShareModal] = useState(false);

  const isOffline = offlineBooks.some((d) => d.bookId === book.id);
  const dlProgress = bookDownloadProgress[book.id];

  const companionTrack = book.related_track_id
    ? catalog?.tracks.find((t) => t.id === book.related_track_id)
    : null;

  useEffect(() => {
    let mounted = true;
    Promise.all([getOfflineBook(book.id), getAllBookProgress()]).then(
      ([offline, allProgress]) => {
        if (!mounted) return;
        if (offline?.localUri) {
          setSourceUri(offline.localUri);
        }
        const saved = allProgress[book.id];
        if (saved) {
          setCurrentPage(saved.lastPage || 1);
          setTotalPages(saved.totalPages || book.page_count || 100);
          setBookmarks(saved.bookmarks || []);
        }
      }
    );
    return () => {
      mounted = false;
    };
  }, [book.id, book.page_count]);

  const persistProgress = (page: number, total: number, marks: number[]) => {
    saveBookProgress({
      bookId: book.id,
      lastPage: page,
      totalPages: total,
      bookmarks: marks,
      updatedAt: Date.now(),
    }).catch(() => {});
  };

  const toggleBookmark = () => {
    const exists = bookmarks.includes(currentPage);
    const next = exists
      ? bookmarks.filter((p) => p !== currentPage)
      : [...bookmarks, currentPage].sort((a, b) => a - b);
    setBookmarks(next);
    persistProgress(currentPage, totalPages, next);
  };

  const bgTheme =
    theme === 'dark' ? '#121212' : theme === 'sepia' ? '#F4ECD8' : '#FAFAFA';
  const fgTheme = theme === 'dark' ? '#FFFFFF' : '#181818';

  return (
    <View style={[styles.container, { backgroundColor: bgTheme }]}>
      {/* Reader Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={22} color={fgTheme} />
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: fgTheme }]} numberOfLines={1}>
            {book.title}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {book.author?.name || 'Verified Sunni Scholar'} · Page {currentPage}/{totalPages}
          </Text>
        </View>

        <TouchableOpacity
          onPress={toggleBookmark}
          style={styles.iconBtn}
        >
          <Ionicons
            name={bookmarks.includes(currentPage) ? 'bookmark' : 'bookmark-outline'}
            size={20}
            color={bookmarks.includes(currentPage) ? colors.goldAccent : fgTheme}
          />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setShowShareModal(true)}
          style={styles.iconBtn}
        >
          <Ionicons name="share-social-outline" size={20} color={fgTheme} />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => startBookDownload(book)}
          style={styles.iconBtn}
        >
          {typeof dlProgress === 'number' ? (
            <ActivityIndicator size="small" color={colors.brandPrimary} />
          ) : (
            <Ionicons
              name={isOffline ? 'checkmark-circle' : 'arrow-down-circle-outline'}
              size={22}
              color={isOffline ? colors.brandPrimary : fgTheme}
            />
          )}
        </TouchableOpacity>
      </View>

      {/* Theme Switcher + Companion Audio Dars Pill */}
      <View style={styles.toolbar}>
        <View style={styles.themeRow}>
          {(['dark', 'sepia', 'light'] as const).map((t) => (
            <TouchableOpacity
              key={t}
              style={[styles.themeChip, theme === t && styles.themeChipActive]}
              onPress={() => setTheme(t)}
            >
              <Text
                style={[
                  styles.themeChipText,
                  theme === t && { color: '#000' },
                ]}
              >
                {t.toUpperCase()}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {companionTrack ? (
          <TouchableOpacity
            style={styles.darsPill}
            onPress={() => playTrack(companionTrack, [companionTrack])}
          >
            <Ionicons name="headset" size={14} color="#000" />
            <Text style={styles.darsText}>Play Companion Dars</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Native PDF Canvas */}
      <View style={styles.readerBody}>
        <NativePdfView
          uri={sourceUri}
          page={currentPage}
          theme={theme}
          title={book.title}
          onLoadComplete={(numPages) => {
            setTotalPages(numPages);
            persistProgress(currentPage, numPages, bookmarks);
          }}
          onPageChanged={(page, numPages) => {
            setCurrentPage(page);
            setTotalPages(numPages);
            persistProgress(page, numPages, bookmarks);
          }}
        />
      </View>

      {/* Page Jump & Quote Share Bar */}
      <View style={styles.footerBar}>
        <Slider
          style={{ flex: 1, height: 24 }}
          minimumValue={1}
          maximumValue={Math.max(1, totalPages)}
          step={1}
          value={currentPage}
          onSlidingComplete={(val) => {
            const p = Math.round(val);
            setCurrentPage(p);
            persistProgress(p, totalPages, bookmarks);
          }}
          minimumTrackTintColor={colors.brandPrimary}
          maximumTrackTintColor="#444"
          thumbTintColor={colors.brandPrimary}
        />
        <TextInput
          style={styles.quotePrompt}
          placeholder="Type excerpt to create Quote Card..."
          placeholderTextColor="#777"
          value={quoteInput}
          onChangeText={setQuoteInput}
          onSubmitEditing={() => setShowShareModal(true)}
        />
      </View>

      <ShareCardModal
        visible={showShareModal}
        quoteText={
          quoteInput.trim() ||
          book.description ||
          `${book.title} — Page ${currentPage}`
        }
        attribution={`${book.title} — ${book.author?.name || 'Lawaih Kutub'}`}
        onClose={() => setShowShareModal(false)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
    gap: 6,
  },
  iconBtn: {
    padding: 6,
  },
  title: {
    fontSize: 15,
    fontWeight: '800',
  },
  sub: {
    color: colors.greyInactive,
    fontSize: 11.5,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  themeRow: {
    flexDirection: 'row',
    gap: 6,
  },
  themeChip: {
    backgroundColor: '#262626',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  themeChipActive: {
    backgroundColor: colors.brandPrimary,
  },
  themeChipText: {
    color: colors.white,
    fontSize: 10.5,
    fontWeight: '700',
  },
  darsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.goldAccent,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  darsText: {
    color: '#000',
    fontSize: 11,
    fontWeight: '800',
  },
  readerBody: {
    flex: 1,
  },
  webReaderWrap: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  nativePdf: {
    flex: 1,
    backgroundColor: '#121212',
  },
  footerBar: {
    backgroundColor: '#181818',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#262626',
  },
  quotePrompt: {
    backgroundColor: '#121212',
    color: colors.white,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 34,
    fontSize: 12,
    marginTop: 4,
  },
});
