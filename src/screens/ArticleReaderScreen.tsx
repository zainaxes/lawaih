import React, { useMemo } from 'react';
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Article } from '../types/catalog';
import { LAWAIH_TOKENS } from '../theme/tokens';

function htmlToReadableText(html: string): string {
  return (html || '')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<li>/gi, '• ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#8217;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export default function ArticleReaderScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const article: Article = route.params?.article;

  const bodyText = useMemo(
    () => htmlToReadableText(article?.content || article?.excerpt || ''),
    [article]
  );

  if (!article) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>Article not found.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        {!!article.source_url && (
          <TouchableOpacity onPress={() => Linking.openURL(article.source_url as string)} style={styles.sourceBtn}>
            <Text style={styles.sourceText}>Open Source</Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.badgeRow}>
          {article.category_names.map((name) => (
            <View key={name} style={styles.badge}>
              <Text style={styles.badgeText}>{name}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.title}>{article.title}</Text>
        <Text style={styles.body}>{bodyText}</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0F14' },
  center: { flex: 1, backgroundColor: '#0A0F14', justifyContent: 'center', alignItems: 'center' },
  errorText: { color: LAWAIH_TOKENS.textPrimary, fontSize: 16 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1A222C',
  },
  backBtn: { paddingVertical: 6, paddingHorizontal: 4 },
  backText: { color: '#4ADE80', fontSize: 15, fontWeight: '600' },
  sourceBtn: { backgroundColor: '#161D26', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  sourceText: { color: '#C9D1D9', fontSize: 12, fontWeight: '600' },
  scrollContent: { padding: 18, paddingBottom: 80 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 },
  badge: {
    backgroundColor: '#1B2D24',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginRight: 6,
    marginBottom: 6,
  },
  badgeText: { color: '#4ADE80', fontSize: 11, fontWeight: '600' },
  title: { color: LAWAIH_TOKENS.textPrimary, fontSize: 22, fontWeight: '700', lineHeight: 30, marginBottom: 16 },
  body: { color: '#D6DCE5', fontSize: 16, lineHeight: 26 },
});
