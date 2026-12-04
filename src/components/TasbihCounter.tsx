import React, { useEffect, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants';
import { TasbihState } from '../types/catalog';
import { getTasbihState, saveTasbihState } from '../services/localUserData';

const PRESET_AZKAR = [
  'Durood-e-Ibrahim',
  'SubhanAllah',
  'Alhamdulillah',
  'Allahu Akbar',
  'Astaghfirullah',
  'Ya Hayyu Ya Qayyum',
];

const TARGETS = [33, 100, 313, 1000, 0];

export const TasbihCounter: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const [state, setState] = useState<TasbihState>({
    zikr: 'Durood-e-Ibrahim',
    count: 0,
    target: 100,
    dailyTotal: 0,
    dailyDate: new Date().toISOString().slice(0, 10),
  });
  const [customInput, setCustomInput] = useState('');
  const [showCustom, setShowCustom] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    getTasbihState().then(setState);
  }, []);

  const updateState = (next: TasbihState) => {
    setState(next);
    saveTasbihState(next).catch(() => {});
  };

  const handleTap = () => {
    setConfirmReset(false);
    const nextCount = state.count + 1;
    const hitTarget = state.target > 0 && nextCount === state.target;

    if (Platform.OS !== 'web') {
      if (hitTarget) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } else {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
    }

    updateState({
      ...state,
      count: nextCount,
      dailyTotal: state.dailyTotal + 1,
      dailyDate: new Date().toISOString().slice(0, 10),
    });
  };

  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    updateState({ ...state, count: 0 });
  };

  const progress =
    state.target > 0 ? Math.min(1, state.count / state.target) : 0;

  return (
    <View style={[styles.card, compact && styles.cardCompact]}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>Digital Tasbih</Text>
          <Text style={styles.sub}>Today: {state.dailyTotal} total</Text>
        </View>
        <TouchableOpacity
          style={[styles.resetBtn, confirmReset && styles.resetBtnConfirm]}
          onPress={handleReset}
        >
          <Ionicons
            name="refresh"
            size={14}
            color={confirmReset ? '#000' : colors.greyLight}
          />
          <Text
            style={[
              styles.resetText,
              confirmReset && { color: '#000', fontWeight: '800' },
            ]}
          >
            {confirmReset ? 'Confirm Reset?' : 'Reset'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Preset Azkar */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.pillsRow}
      >
        {PRESET_AZKAR.map((z) => {
          const active = state.zikr === z;
          return (
            <TouchableOpacity
              key={z}
              style={[styles.pill, active && styles.pillActive]}
              onPress={() => updateState({ ...state, zikr: z, count: 0 })}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>
                {z}
              </Text>
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity
          style={styles.pill}
          onPress={() => setShowCustom((v) => !v)}
        >
          <Text style={styles.pillText}>+ Custom</Text>
        </TouchableOpacity>
      </ScrollView>

      {showCustom ? (
        <View style={styles.customRow}>
          <TextInput
            style={styles.customInput}
            placeholder="Enter custom Wazifa..."
            placeholderTextColor="#777"
            value={customInput}
            onChangeText={setCustomInput}
          />
          <TouchableOpacity
            style={styles.saveCustomBtn}
            onPress={() => {
              if (customInput.trim()) {
                updateState({
                  ...state,
                  zikr: customInput.trim(),
                  count: 0,
                });
                setCustomInput('');
                setShowCustom(false);
              }
            }}
          >
            <Text style={styles.saveCustomText}>Set</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Tactile Counter Tap Pad */}
      <TouchableOpacity
        style={styles.counterPad}
        onPress={handleTap}
        activeOpacity={0.78}
      >
        <Text style={styles.zikrLabel} numberOfLines={1}>
          {state.zikr}
        </Text>
        <Text style={styles.countNum}>{state.count}</Text>
        <Text style={styles.targetLabel}>
          {state.target > 0 ? `Target: ${state.target}` : 'Unlimited · Tap to count'}
        </Text>
        {state.target > 0 ? (
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${Math.round(progress * 100)}%` },
              ]}
            />
          </View>
        ) : null}
      </TouchableOpacity>

      {/* Target Pills */}
      <View style={styles.targetsRow}>
        {TARGETS.map((t) => {
          const active = state.target === t;
          return (
            <TouchableOpacity
              key={t}
              style={[styles.targetChip, active && styles.targetChipActive]}
              onPress={() => updateState({ ...state, target: t })}
            >
              <Text
                style={[
                  styles.targetChipText,
                  active && styles.targetChipTextActive,
                ]}
              >
                {t === 0 ? '∞' : t}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surfaceCard,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  cardCompact: {
    padding: 12,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  title: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '800',
  },
  sub: {
    color: colors.greyInactive,
    fontSize: 12,
    marginTop: 2,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#262626',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  resetBtnConfirm: {
    backgroundColor: colors.goldAccent,
  },
  resetText: {
    color: colors.greyLight,
    fontSize: 11.5,
    fontWeight: '600',
  },
  pillsRow: {
    gap: 6,
    marginBottom: 12,
  },
  pill: {
    backgroundColor: '#252525',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 14,
  },
  pillActive: {
    backgroundColor: colors.brandPrimary,
  },
  pillText: {
    color: colors.greyLight,
    fontSize: 12,
    fontWeight: '600',
  },
  pillTextActive: {
    color: '#000',
    fontWeight: '700',
  },
  customRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  customInput: {
    flex: 1,
    backgroundColor: '#121212',
    color: colors.white,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 36,
    fontSize: 12.5,
  },
  saveCustomBtn: {
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 14,
    borderRadius: 8,
    justifyContent: 'center',
  },
  saveCustomText: {
    color: '#000',
    fontWeight: '800',
    fontSize: 12,
  },
  counterPad: {
    backgroundColor: '#121212',
    borderRadius: 12,
    paddingVertical: 18,
    paddingHorizontal: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#252525',
  },
  zikrLabel: {
    color: colors.brandPrimary,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 4,
  },
  countNum: {
    color: colors.white,
    fontSize: 42,
    fontWeight: '800',
    letterSpacing: 1,
  },
  targetLabel: {
    color: colors.greyInactive,
    fontSize: 11.5,
    marginTop: 2,
  },
  progressTrack: {
    width: '100%',
    height: 4,
    backgroundColor: '#262626',
    borderRadius: 2,
    marginTop: 12,
    overflow: 'hidden',
  },
  progressFill: {
    height: 4,
    backgroundColor: colors.brandPrimary,
  },
  targetsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: 10,
  },
  targetChip: {
    flex: 1,
    backgroundColor: '#242424',
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  targetChipActive: {
    backgroundColor: '#2D4F3B',
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  targetChipText: {
    color: colors.greyInactive,
    fontSize: 12,
    fontWeight: '700',
  },
  targetChipTextActive: {
    color: colors.white,
  },
});
