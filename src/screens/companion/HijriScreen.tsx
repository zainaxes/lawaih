import React, { useEffect, useMemo, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../../constants';
import { ENCORE } from '../../constants/encoreTheme';
import { useLawaih } from '../../context/LawaihContext';
import { EncoreTrackRow } from '../../components/encore/EncoreTrackRow';
import {
  getHijriDate,
  getHijriMonthGrid,
  HijriCalendarCell,
} from '../../services/hijriEvents';
import { getSalahSettings, saveSalahSettings } from '../../services/localUserData';

import { HijriOffsetDays, Track } from '../../types/catalog';
import { LAWAIH_TOKENS } from '../../theme/tokens';

interface HijriScreenProps {
  onBack: () => void;
  onNavigate?: (path: string) => void;
  onOpenMenu?: (track: Track, coords?: { x: number; y: number }) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const HijriScreen: React.FC<HijriScreenProps> = ({
  onBack,
  onNavigate,
  onOpenMenu,
}) => {
  const { catalog } = useLawaih();
  const [offsetDays, setOffsetDays] = useState<HijriOffsetDays>(0);
  const [monthOffset, setMonthOffset] = useState(0);
  const [selectedCell, setSelectedCell] = useState<HijriCalendarCell | null>(null);

  useEffect(() => {
    getSalahSettings().then((s) => setOffsetDays((s.hijriOffsetDays ?? 0) as HijriOffsetDays));
  }, []);

  const grid = useMemo(
    () => getHijriMonthGrid(offsetDays, monthOffset),
    [offsetDays, monthOffset]
  );

  const todayHijri = useMemo(() => getHijriDate(offsetDays, new Date()), [offsetDays]);
  const todayGregorianLabel = useMemo(
    () =>
      new Date().toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
    []
  );

  useEffect(() => {
    const active =
      grid.cells.find((c) => c.isToday) ||
      grid.cells.find((c) => Boolean(c.occasion)) ||
      grid.cells[0] ||
      null;
    setSelectedCell(active);
  }, [grid]);

  const changeOffset = (next: HijriOffsetDays) => {
    setOffsetDays(next);
    getSalahSettings().then((s) =>
      saveSalahSettings({ ...s, hijriOffsetDays: next })
    );
  };

  const activeOccasion = selectedCell?.occasion || null;

  const occasionTracks = useMemo(() => {
    if (!catalog || !activeOccasion) return [];
    return catalog.tracks
      .filter((t) => {
        const hay = `${t.title} ${t.album_or_collection} ${(t.genre_tags || []).join(' ')}`.toLowerCase();
        return (
          activeOccasion.matchKeywords.some((k) => hay.includes(k)) ||
          activeOccasion.categorySlugs.includes(t.category?.slug || '')
        );
      })
      .slice(0, 20);
  }, [catalog, activeOccasion]);

  const leadingBlanks = grid.cells.length > 0 ? grid.cells[0].weekday : 0;

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onBack} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.white} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>{todayHijri.formatted}</Text>
            <Text style={styles.headerSub}>
              {todayGregorianLabel} · Moon-Sighting Adjustment
            </Text>
          </View>
          <View style={styles.stepper}>
            {([-2, -1, 0, 1, 2] as const).map((off) => (
              <TouchableOpacity
                key={off}
                style={[styles.stepBtn, offsetDays === off && styles.stepBtnActive]}
                onPress={() => changeOffset(off)}
              >
                <Text
                  style={[
                    styles.stepText,
                    offsetDays === off && { color: '#000' },
                  ]}
                >
                  {off > 0 ? `+${off}` : off}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Month Navigation Bar (< Month Year AH > + Today button) */}
        <View style={styles.monthNavBar}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <TouchableOpacity
              style={styles.monthNavBtn}
              onPress={() => setMonthOffset((m) => m - 1)}
              accessibilityLabel="Previous Hijri month"
            >
              <Ionicons name="chevron-back" size={18} color={colors.white} />
            </TouchableOpacity>
            <Text style={styles.monthNavTitle}>
              {grid.monthName} {grid.year} AH
            </Text>
            <TouchableOpacity
              style={styles.monthNavBtn}
              onPress={() => setMonthOffset((m) => m + 1)}
              accessibilityLabel="Next Hijri month"
            >
              <Ionicons name="chevron-forward" size={18} color={colors.white} />
            </TouchableOpacity>
          </View>
          {monthOffset !== 0 ? (
            <TouchableOpacity
              style={styles.todayBtn}
              onPress={() => setMonthOffset(0)}
              accessibilityLabel="Return to current Hijri month"
            >
              <Text style={styles.todayBtnText}>Today</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* 7-Column Hijri Month Grid */}
        <View style={styles.calendarCard}>
          <View style={styles.weekRow}>
            {WEEKDAYS.map((w) => (
              <Text
                key={w}
                style={[styles.weekLabel, w === 'Fri' && { color: colors.goldAccent }]}
              >
                {w}
              </Text>
            ))}
          </View>

          <View style={styles.daysGrid}>
            {Array.from({ length: leadingBlanks }).map((_, i) => (
              <View key={`blank-${i}`} style={styles.dayCell} />
            ))}
            {grid.cells.map((cell) => {
              const isSelected = selectedCell?.hijriDay === cell.hijriDay;
              const hasOccasion = Boolean(cell.occasion);
              return (
                <TouchableOpacity
                  key={cell.hijriDay}
                  style={[
                    styles.dayCell,
                    cell.isToday && styles.dayToday,
                    isSelected && styles.daySelected,
                  ]}
                  onPress={() => setSelectedCell(cell)}
                >
                  <Text
                    style={[
                      styles.dayNum,
                      cell.isFriday && { color: colors.goldAccent },
                      isSelected && { color: '#000', fontWeight: '800' },
                    ]}
                  >
                    {cell.hijriDay}
                  </Text>
                  {hasOccasion ? (
                    <View
                      style={[
                        styles.goldDot,
                        isSelected && { backgroundColor: '#000' },
                      ]}
                    />
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Occasion Audio & Kalam Shelf */}
        <View style={styles.occasionSection}>
          {activeOccasion ? (
            <>
              <Text style={styles.occTitle}>{activeOccasion.title}</Text>
              <Text style={styles.occSub}>{activeOccasion.subtitle}</Text>
              {occasionTracks.map((t, idx) => (
                <EncoreTrackRow
                  key={t.id}
                  track={t}
                  index={idx}
                  queue={occasionTracks}
                  onScholarPress={
                    onNavigate
                      ? (s) => onNavigate(`/scholar/${encodeURIComponent(s)}`)
                      : undefined
                  }
                  onTrackLinkPress={
                    onNavigate
                      ? (tr) => onNavigate(`/track/${encodeURIComponent(tr.id)}`)
                      : undefined
                  }
                  onOpenMenu={onOpenMenu}
                />
              ))}
            </>
          ) : (
            <Text style={styles.noOcc}>
              Select a Friday or gold-marked date above to view recommended
              recitations and Kalam.
            </Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: ENCORE.bgBase,
  },
  content: {
    paddingBottom: 130,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: colors.white,
    fontSize: 19,
    fontWeight: '800',
  },
  headerSub: {
    color: colors.greyInactive,
    fontSize: 12,
  },
  stepper: {
    flexDirection: 'row',
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
    borderRadius: 14,
    padding: 3,
    gap: 2,
  },
  stepBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 11,
  },
  stepBtnActive: {
    backgroundColor: colors.goldAccent,
  },
  stepText: {
    color: colors.greyLight,
    fontSize: 12,
    fontWeight: '700',
  },
  monthNavBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginBottom: 10,
  },
  monthNavBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthNavTitle: {
    color: colors.white,
    fontSize: 15.5,
    fontWeight: '700',
  },
  todayBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(52, 136, 136, 0.2)',
    borderWidth: 1,
    borderColor: '#348888',
  },
  todayBtnText: {
    color: '#6FB3B3',
    fontSize: 12,
    fontWeight: '700',
  },
  calendarCard: {
    backgroundColor: colors.surfaceCard,
    marginHorizontal: 16,
    borderRadius: 12,
    padding: 14,
    marginBottom: 20,
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 10,
  },
  weekLabel: {
    width: '14.28%',
    textAlign: 'center',
    color: colors.greyInactive,
    fontSize: 12,
    fontWeight: '700',
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.28%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  dayToday: {
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  daySelected: {
    backgroundColor: colors.brandPrimary,
  },
  dayNum: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  goldDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.goldAccent,
    marginTop: 3,
  },
  occasionSection: {
    paddingHorizontal: 16,
  },
  occTitle: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 4,
  },
  occSub: {
    color: colors.greyInactive,
    fontSize: 13,
    marginBottom: 12,
  },
  noOcc: {
    color: colors.greyInactive,
    fontSize: 13.5,
    paddingVertical: 16,
  },
});
