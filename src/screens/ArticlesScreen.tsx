import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { ENCORE } from '../constants/encoreTheme';
import { fetchArticleCategories, fetchArticles } from '../services/catalogService';
import { Article, ArticleCategory } from '../types/catalog';

export default function ArticlesScreen() {
  const navigation = useNavigation<any>();
  const [categories, setCategories] = useState<ArticleCategory[]>([]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [cats, arts] = await Promise.all([fetchArticleCategories(), fetchArticles()]);
        if (!active) return;
        setCategories(cats);
        setArticles(arts);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const filteredArticles = useMemo(() => {
    let list = articles;
    if (selectedCategory !== 'all') {
      list = list.filter((a) => a.category_slugs.includes(selectedCategory));
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          (a.excerpt || '').toLowerCase().includes(q) ||
          a.category_names.some((c: string) => c.toLowerCase().includes(q))
      );
    }
    return list;
  }, [articles, selectedCategory, searchQuery]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={ENCORE.accentPrimary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Sunni Articles</Text>
        <Text style={styles.subtitle}>
          {filteredArticles.length} articles across {categories.length} categories
        </Text>
        <TextInput
          style={styles.searchInput}
          placeholder="Search articles, topics, sisters..."
          placeholderTextColor={ENCORE.textSubdued}
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.catScroll}
        contentContainerStyle={styles.catRow}
      >
        <TouchableOpacity
          style={[styles.catChip, selectedCategory === 'all' && styles.catChipActive]}
          onPress={() => setSelectedCategory('all')}
        >
          <Text style={[styles.catText, selectedCategory === 'all' && styles.catTextActive]}>
            All ({articles.length})
          </Text>
        </TouchableOpacity>
        {categories.map((cat) => {
          const active = selectedCategory === cat.slug;
          return (
            <TouchableOpacity
              key={cat.slug}
              style={[styles.catChip, active && styles.catChipActive]}
              onPress={() => setSelectedCategory(cat.slug)}
            >
              <Text style={[styles.catText, active && styles.catTextActive]}>
                {cat.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <FlatList
        data={filteredArticles}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.card}
            onPress={() => navigation.navigate('ArticleReader', { article: item })}
          >
            <View style={styles.badgeRow}>
              {item.category_names.slice(0, 2).map((name: string) => (
                <View key={name} style={styles.badge}>
                  <Text style={styles.badgeText}>{name}</Text>
                </View>
              ))}
            </View>
            <Text style={styles.cardTitle}>{item.title}</Text>
            {!!item.excerpt && (
              <Text style={styles.cardExcerpt} numberOfLines={3}>
                {item.excerpt}
              </Text>
            )}
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: ENCORE.bgVoid },
  center: { flex: 1, backgroundColor: ENCORE.bgVoid, justifyContent: 'center', alignItems: 'center' },
  header: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },
  title: { color: ENCORE.textPrimary, fontSize: 24, fontWeight: '700' },
  subtitle: { color: ENCORE.textSecondary, fontSize: 13, marginTop: 4, marginBottom: 12 },
  searchInput: {
    backgroundColor: ENCORE.bgCharcoal,
    color: ENCORE.textPrimary,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
  },
  catScroll: { maxHeight: 46, marginVertical: 6 },
  catRow: { paddingHorizontal: 16, alignItems: 'center', gap: 8 },
  catChip: {
    backgroundColor: ENCORE.bgCharcoal,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 9999,
    marginRight: 8,
  },
  catChipActive: { backgroundColor: ENCORE.accentPrimary },
  catText: { color: ENCORE.textSecondary, fontSize: 13, fontWeight: '600' },
  catTextActive: { color: '#FFFFFF' },
  listContent: { padding: 16, paddingBottom: 96 },
  card: {
    backgroundColor: ENCORE.bgBase,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: ENCORE.borderSubtle,
  },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  badge: {
    backgroundColor: ENCORE.bgEditorial,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    marginRight: 6,
  },
  badgeText: { color: ENCORE.accentPrimaryHover, fontSize: 11, fontWeight: '600' },
  cardTitle: { color: ENCORE.textPrimary, fontSize: 16, fontWeight: '700', marginBottom: 6 },
  cardExcerpt: { color: ENCORE.textSecondary, fontSize: 13, lineHeight: 19 },
});
