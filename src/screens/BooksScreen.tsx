import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants';
import { useLawaih } from '../context/LawaihContext';
import { Book } from '../types/catalog';
import { SmartArtwork } from '../components/SmartArtwork';

interface BooksScreenProps {
  onOpenBook: (book: Book) => void;
}

const LANGUAGES = ['All Languages', 'Urdu', 'Arabic', 'English', 'Persian'];

export const BooksScreen: React.FC<BooksScreenProps> = ({ onOpenBook }) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const {
    catalog,
    offlineBooks,
    bookDownloadProgress,
    startBookDownload,
    deleteBookDownload,
  } = useLawaih();

  const [selectedLang, setSelectedLang] = useState('All Languages');
  const [query, setQuery] = useState('');

  const filteredBooks = useMemo(() => {
    const all = catalog?.books || [];
    return all.filter((b) => {
      const langOk =
        selectedLang === 'All Languages' ||
        b.language.toLowerCase() === selectedLang.toLowerCase();
      const q = query.trim().toLowerCase();
      const qOk =
        !q ||
        b.title.toLowerCase().includes(q) ||
        (b.author?.name || '').toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q);
      return langOk && qOk;
    });
  }, [catalog, selectedLang, query]);

  const categories = useMemo(() => {
    const map = new Map<string, Book[]>();
    filteredBooks.forEach((b) => {
      const arr = map.get(b.category) || [];
      arr.push(b);
      map.set(b.category, arr);
    });
    return Array.from(map.entries());
  }, [filteredBooks]);

  const renderBookCard = (book: Book) => {
    const isOffline = offlineBooks.some((d) => d.bookId === book.id);
    const pct = bookDownloadProgress[book.id];

    return (
      <TouchableOpacity
        key={book.id}
        style={[styles.bookCard, { width: isDesktop ? 176 : 152 }]}
        onPress={() => onOpenBook(book)}
        activeOpacity={0.85}
      >
        <View style={styles.coverWrap}>
          {book.cover_url ? (
            <SmartArtwork
              uri={book.cover_url}
              title={book.title}
              subtitle={book.author?.name}
              size={isDesktop ? 156 : 132}
              borderRadius={6}
            />
          ) : (
            <LinearGradient
              colors={['#0D4A34', '#081F17']}
              style={[
                styles.ornateCover,
                { width: isDesktop ? 156 : 132, height: isDesktop ? 200 : 172 },
              ]}
            >
              <View style={styles.spine} />
              <Text style={styles.ornateTitle} numberOfLines={3}>
                {book.title}
              </Text>
              <Text style={styles.ornateAuthor} numberOfLines={1}>
                {book.author?.name || 'Ahl-us-Sunnah'}
              </Text>
            </LinearGradient>
          )}

          <TouchableOpacity
            style={styles.dlBadge}
            onPress={(e) => {
              e.stopPropagation();
              if (isOffline) {
                deleteBookDownload(book.id);
              } else {
                startBookDownload(book);
              }
            }}
          >
            {typeof pct === 'number' ? (
              <ActivityIndicator size="small" color="#000" />
            ) : (
              <Ionicons
                name={isOffline ? 'checkmark' : 'arrow-down'}
                size={15}
                color="#000"
              />
            )}
          </TouchableOpacity>
        </View>

        <Text style={styles.bookTitle} numberOfLines={2}>
          {book.title}
        </Text>
        <Text style={styles.bookAuthor} numberOfLines={1}>
          {book.author?.name || 'Verified Sunni Scholar'}
        </Text>
        <Text style={styles.bookMeta}>
          {book.language} · {book.page_count}p · {book.file_size_mb} MB
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.headerTitle}>Sunni Kutub · Library</Text>
      <Text style={styles.headerSub}>
        Classical & Modern Ahl-us-Sunnah books with built-in offline PDF reader
      </Text>

      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color="#121212" />
        <TextInput
          style={styles.searchInput}
          placeholder="Search Fatawa Razawiyya, Bahar-e-Shariat, Ihya..."
          placeholderTextColor="#555"
          value={query}
          onChangeText={setQuery}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.pillsRow}
      >
        {LANGUAGES.map((lang) => {
          const active = selectedLang === lang;
          return (
            <TouchableOpacity
              key={lang}
              style={[styles.pill, active && styles.pillActive]}
              onPress={() => setSelectedLang(lang)}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>
                {lang}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {offlineBooks.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            Offline Books ({offlineBooks.length})
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.shelfRow}
          >
            {offlineBooks.map((ob) => renderBookCard(ob.book))}
          </ScrollView>
        </View>
      ) : null}

      {categories.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="book-outline" size={36} color={colors.greyInactive} />
          <Text style={styles.emptyText}>
            No verified books found for this filter yet.
          </Text>
        </View>
      ) : (
        categories.map(([catName, items]) => (
          <View key={catName} style={styles.section}>
            <Text style={styles.sectionTitle}>{catName}</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.shelfRow}
            >
              {items.map(renderBookCard)}
            </ScrollView>
          </View>
        ))
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.blackBg,
  },
  content: {
    padding: 16,
    paddingBottom: 130,
  },
  headerTitle: {
    color: colors.white,
    fontSize: 25,
    fontWeight: '800',
  },
  headerSub: {
    color: colors.greyInactive,
    fontSize: 13,
    marginTop: 4,
    marginBottom: 14,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 44,
    gap: 10,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    color: '#121212',
    fontSize: 14,
    fontWeight: '600',
  },
  pillsRow: {
    gap: 8,
    marginBottom: 18,
  },
  pill: {
    backgroundColor: '#242424',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
  },
  pillActive: {
    backgroundColor: colors.brandPrimary,
  },
  pillText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '600',
  },
  pillTextActive: {
    color: '#000',
    fontWeight: '700',
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 12,
  },
  shelfRow: {
    gap: 12,
    paddingRight: 16,
  },
  bookCard: {
    backgroundColor: colors.surfaceCard,
    borderRadius: 10,
    padding: 10,
  },
  coverWrap: {
    position: 'relative',
    marginBottom: 8,
  },
  ornateCover: {
    borderRadius: 6,
    padding: 12,
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: 'rgba(212, 175, 55, 0.35)',
    position: 'relative',
  },
  spine: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 6,
    backgroundColor: colors.goldAccent,
    borderTopLeftRadius: 6,
    borderBottomLeftRadius: 6,
  },
  ornateTitle: {
    color: colors.white,
    fontSize: 13.5,
    fontWeight: '800',
    marginTop: 8,
  },
  ornateAuthor: {
    color: colors.goldAccent,
    fontSize: 11,
    fontWeight: '700',
  },
  dlBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.brandPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookTitle: {
    color: colors.white,
    fontSize: 13.5,
    fontWeight: '700',
  },
  bookAuthor: {
    color: colors.greyLight,
    fontSize: 12,
    marginTop: 3,
  },
  bookMeta: {
    color: colors.greyInactive,
    fontSize: 11,
    marginTop: 2,
  },
  emptyBox: {
    paddingVertical: 60,
    alignItems: 'center',
    gap: 10,
  },
  emptyText: {
    color: colors.greyInactive,
    fontSize: 14,
  },
});
