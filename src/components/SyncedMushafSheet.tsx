import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../constants';
import { AyahSegment, Track } from '../types/catalog';
import {
  detectSurahNumberFromTitle,
  getSurahWithKanzUlIman,
} from '../services/quranSyncService';

interface SyncedMushafSheetProps {
  track: Track;
  positionMillis: number;
  durationMillis: number;
  onSeekTo: (ms: number) => void;
  onShareAyah: (quoteText: string, attribution: string) => void;
}

export const SyncedMushafSheet: React.FC<SyncedMushafSheetProps> = ({
  track,
  positionMillis,
  durationMillis,
  onSeekTo,
  onShareAyah,
}) => {
  const [ayahs, setAyahs] = useState<AyahSegment[]>([]);
  const [loading, setLoading] = useState(false);
  const [langMode, setLangMode] = useState<'ur' | 'en'>('ur');
  const scrollRef = useRef<any>(null);

  const surahNum = detectSurahNumberFromTitle(track.title);

  useEffect(() => {
    if (!surahNum) {
      setAyahs([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getSurahWithKanzUlIman(surahNum, durationMillis || track.duration_sec * 1000)
      .then((list) => {
        if (!cancelled) setAyahs(list);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [surahNum, durationMillis, track.duration_sec]);

  if (!surahNum) return null;

  const activeIdx = ayahs.findIndex(
    (a) => positionMillis >= a.startMillis && positionMillis <= a.endMillis
  );

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View>
          <Text style={styles.heading}>Synced Mushaf · Kanz-ul-Iman</Text>
          <Text style={styles.sub}>Tap any Ayah to seek · Imam Ahmad Raza Khan</Text>
        </View>
        <TouchableOpacity
          style={styles.langPill}
          onPress={() => setLangMode((m) => (m === 'ur' ? 'en' : 'ur'))}
        >
          <Text style={styles.langText}>
            {langMode === 'ur' ? 'اردو' : 'EN'}
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginVertical: 20 }} />
      ) : (
        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
          {ayahs.map((ayah, idx) => {
            const active = idx === activeIdx;
            const trans = langMode === 'ur' ? ayah.urduKanz : ayah.englishKanz;
            return (
              <TouchableOpacity
                key={ayah.numberInSurah}
                style={[styles.ayahRow, active && styles.ayahRowActive]}
                onPress={() => onSeekTo(ayah.startMillis)}
                activeOpacity={0.8}
              >
                <View style={styles.ayahTop}>
                  <Text style={styles.ayahNum}>Ayah {ayah.numberInSurah}</Text>
                  <TouchableOpacity
                    onPress={() =>
                      onShareAyah(
                        `${ayah.arabic}\n\n${trans}`,
                        `${track.title} (${surahNum}:${ayah.numberInSurah}) — Kanz-ul-Iman`
                      )
                    }
                    style={{ padding: 4 }}
                  >
                    <Ionicons
                      name="share-social-outline"
                      size={16}
                      color={colors.goldAccent}
                    />
                  </TouchableOpacity>
                </View>
                <Text style={[styles.arabicText, active && styles.activeText]}>
                  {ayah.arabic}
                </Text>
                <Text
                  style={[
                    styles.transText,
                    active && styles.activeTransText,
                  ]}
                >
                  {trans}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#172E24',
    borderRadius: 14,
    padding: 16,
    marginTop: 22,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  heading: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '800',
  },
  sub: {
    color: colors.greyLight,
    fontSize: 11.5,
    marginTop: 2,
  },
  langPill: {
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
  },
  langText: {
    color: '#000',
    fontSize: 12,
    fontWeight: '800',
  },
  scroll: {
    maxHeight: 280,
  },
  ayahRow: {
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 8,
    marginBottom: 6,
  },
  ayahRowActive: {
    backgroundColor: 'rgba(212, 175, 55, 0.16)',
    borderLeftWidth: 3,
    borderLeftColor: colors.goldAccent,
  },
  ayahTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  ayahNum: {
    color: colors.goldAccent,
    fontSize: 11,
    fontWeight: '700',
  },
  arabicText: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 19,
    lineHeight: 32,
    textAlign: 'right',
    fontWeight: '600',
  },
  activeText: {
    color: colors.white,
  },
  transText: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 13.5,
    lineHeight: 20,
    marginTop: 6,
  },
  activeTransText: {
    color: colors.greyLight,
    fontWeight: '600',
  },
});
