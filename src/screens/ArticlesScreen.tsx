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
          a.category_names.some((c) => c.toLowerCase().includes(q))
      );
    }
    return list;
  }, [articles, selectedCategory, searchQuery]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#348888" />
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
          placeholderTextColor="#8892A0"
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
              {item.category_names.slice(0, 2).map((name) => (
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
  container: { flex: 1, backgroundColor: '#0A0F14' },
  center: { flex: 1, backgroundColor: '#0A0F14', justifyContent: 'center', alignItems: 'center' },
  header: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },
  title: { color: '#FFFFFF', fontSize: 24, fontWeight: '700' },
  subtitle: { color: '#9BA4B0', fontSize: 13, marginTop: 4, marginBottom: 12 },
  searchInput: {
    backgroundColor: '#161D26',
    color: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
  },
  catScroll: { maxHeight: 46, marginVertical: 6 },
  catRow: { paddingHorizontal: 16, alignItems: 'center', gap: 8 },
  catChip: {
    backgroundColor: '#161D26',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    marginRight: 8,
  },
  catChipActive: { backgroundColor: '#348888' },
  catText: { color: '#C9D1D9', fontSize: 13, fontWeight: '600' },
  catTextActive: { color: '#08120B' },
  listContent: { padding: 16, paddingBottom: 96 },
  card: {
    backgroundColor: '#121921',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#1E2833',
  },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  badge: {
    backgroundColor: '#1B2D24',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginRight: 6,
  },
  badgeText: { color: '#4ADE80', fontSize: 11, fontWeight: '600' },
  cardTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '700', marginBottom: 6 },
  cardExcerpt: { color: '#9BA4B0', fontSize: 13, lineHeight: 19 },
});
