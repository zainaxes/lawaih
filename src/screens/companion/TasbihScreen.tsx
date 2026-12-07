import React, { useEffect, useState } from 'react';
import {
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../constants';
import { ENCORE } from '../../constants/encoreTheme';
import { TasbihState } from '../../types/catalog';
import { getTasbihState, saveTasbihState } from '../../services/localUserData';
import { LAWAIH_TOKENS } from '../../theme/tokens';

interface TasbihScreenProps {
  onBack: () => void;
}

const PRESET_AZKAR = [
  'Durood-e-Ibrahim',
  'SubhanAllah',
  'Alhamdulillah',
  'Allahu Akbar',
  'Astaghfirullah',
  'Ya Hayyu Ya Qayyum',
];

const TARGETS = [33, 100, 313, 1000, 0];

const RING_SIZE = 260;
const STROKE_WIDTH = 12;
const RADIUS = (RING_SIZE - STROKE_WIDTH) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export const TasbihScreen: React.FC<TasbihScreenProps> = ({ onBack }) => {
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

  const persist = (next: TasbihState) => {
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

    persist({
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
    persist({ ...state, count: 0 });
  };

  const progress =
    state.target > 0 ? Math.min(1, state.count / state.target) : 0.25;
  const strokeDashoffset = CIRCUMFERENCE * (1 - progress);

  return (
    <SafeAreaView style={styles.root}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Digital Tasbih</Text>
          <Text style={styles.headerSub}>Today: {state.dailyTotal} total</Text>
        </View>
        <TouchableOpacity
          style={[styles.resetBtn, confirmReset && styles.resetBtnConfirm]}
          onPress={handleReset}
        >
          <Text
            style={[
              styles.resetText,
              confirmReset && { color: '#000', fontWeight: '800' },
            ]}
          >
            {confirmReset ? 'Confirm Reset' : 'Reset'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Top Zikr Selector Pills — clean multi-row wrap inside drawer */}
      <View style={styles.zikrRow}>
        {PRESET_AZKAR.map((z) => {
          const active = state.zikr === z;
          return (
            <TouchableOpacity
              key={z}
              style={[styles.pill, active && styles.pillActive]}
              onPress={() => persist({ ...state, zikr: z, count: 0 })}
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
      </View>

      {showCustom ? (
        <View style={styles.customRow}>
          <TextInput
            style={styles.customInput}
            placeholder="Custom Wazifa..."
            placeholderTextColor={ENCORE.textSubdued}
            value={customInput}
            onChangeText={setCustomInput}
          />
          <TouchableOpacity
            style={styles.saveCustomBtn}
            onPress={() => {
              if (customInput.trim()) {
                persist({ ...state, zikr: customInput.trim(), count: 0 });
                setCustomInput('');
                setShowCustom(false);
              }
            }}
          >
            <Text style={styles.saveCustomText}>Set</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Centerpiece: 260px Tactile Circular Progress Ring */}
      <View style={styles.center}>
        <TouchableOpacity
          style={styles.ringTouch}
          onPress={handleTap}
          activeOpacity={0.85}
        >
          <Svg width={RING_SIZE} height={RING_SIZE}>
            <Circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RADIUS}
              stroke={LAWAIH_TOKENS.bgCharcoal}
              strokeWidth={STROKE_WIDTH}
              fill={LAWAIH_TOKENS.bgEditorial}
            />
            <Circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RADIUS}
              stroke={colors.brandPrimary}
              strokeWidth={STROKE_WIDTH}
              fill="none"
              strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
              strokeDashoffset={strokeDashoffset}
              strokeLinecap="round"
              transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
            />
          </Svg>

          <View style={styles.ringInner}>
            <Text style={styles.zikrActive} numberOfLines={2}>
              {state.zikr}
            </Text>
            <Text style={styles.countNum}>{state.count}</Text>
            <Text style={styles.targetDenom}>
              {state.target > 0 ? `/ ${state.target}` : '∞'}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Bottom Target Selector */}
      <View style={styles.bottomBar}>
        {TARGETS.map((t) => {
          const active = state.target === t;
          return (
            <TouchableOpacity
              key={t}
              style={[styles.targetChip, active && styles.targetChipActive]}
              onPress={() => persist({ ...state, target: t })}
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
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: ENCORE.bgBase,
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
    fontVariant: ['tabular-nums'],
  },
  resetBtn: {
    backgroundColor: LAWAIH_TOKENS.bgCharcoal,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
  },
  resetBtnConfirm: {
    backgroundColor: colors.goldAccent,
  },
  resetText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  zikrRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    gap: 8,
    paddingBottom: 10,
  },
  pill: {
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 18,
  },
  pillActive: {
    backgroundColor: colors.brandPrimary,
  },
  pillText: {
    color: colors.greyLight,
    fontSize: 13,
    fontWeight: '600',
  },
  pillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  customRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    marginTop: 6,
  },
  customInput: {
    flex: 1,
    backgroundColor: ENCORE.bgCharcoal,
    color: colors.white,
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 40,
    fontSize: 13.5,
  },
  saveCustomBtn: {
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 16,
    borderRadius: 8,
    justifyContent: 'center',
  },
  saveCustomText: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringTouch: {
    width: RING_SIZE,
    height: RING_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  ringInner: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  zikrActive: {
    color: colors.brandPrimary,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 4,
  },
  countNum: {
    color: colors.white,
    fontSize: 56,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  targetDenom: {
    color: colors.greyInactive,
    fontSize: 16,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  bottomBar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 24,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  targetChip: {
    flex: 1,
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  targetChipActive: {
    backgroundColor: LAWAIH_TOKENS.bgCharcoal,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  targetChipText: {
    color: colors.greyInactive,
    fontSize: 13.5,
    fontWeight: '700',
  },
  targetChipTextActive: {
    color: colors.white,
  },
});
