import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../constants';
import { ENCORE } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { submitContentReport } from '../services/catalogService';
import { submitStructuredReport } from '../services/exploreAndPlaylistService';
import { LAWAIH_TOKENS } from '../theme/tokens';

const REASONS = [
  'Contains musical instruments',
  'Non-Sunni / Aqidah governance concern',
  'Rights-holder copyright takedown',
  'Broken stream or incorrect metadata',
];

export const ReportModal: React.FC = () => {
  const { reportModalOpen, reportModalTrack, closeReportModal } = useLawaih();
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState('');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!reportModalOpen || Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSubmitted(false);
        setErrorMsg(null);
        closeReportModal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reportModalOpen, closeReportModal]);

  if (!reportModalOpen) return null;

  const handleSubmit = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await Promise.allSettled([
        submitStructuredReport({
          entityType: 'track',
          entityId: reportModalTrack?.id || null,
          reason,
          notes: [details.trim(), email.trim() ? `Contact: ${email.trim()}` : '']
            .filter(Boolean)
            .join(' | '),
        }),
        submitContentReport({
          trackId: reportModalTrack?.id || null,
          trackTitle: reportModalTrack?.title || 'General / Rights Request',
          itemUrl:
            reportModalTrack?.audio_320k_url ||
            reportModalTrack?.audio_64k_url ||
            reportModalTrack?.video_720p_url ||
            reportModalTrack?.video_480p_url ||
            null,
          reason,
          details: details.trim(),
          reporterEmail: email.trim(),
        }),
      ]);
      setSubmitted(true);
      setDetails('');
    } catch (e: any) {
      setErrorMsg(e?.message || 'Could not submit report right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setSubmitted(false);
    setErrorMsg(null);
    closeReportModal();
  };

  return (
    <Modal
      visible={reportModalOpen}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <Pressable style={styles.backdrop} onPress={handleClose}>
        <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
          <View style={styles.headerRow}>
            <Text style={styles.title}>Report or Rights Removal</Text>
            <TouchableOpacity onPress={handleClose}>
              <Ionicons name="close" size={22} color={colors.greyInactive} />
            </TouchableOpacity>
          </View>

          {reportModalTrack ? (
            <Text style={styles.trackLabel} numberOfLines={1}>
              Item: {reportModalTrack.title}
            </Text>
          ) : null}

          {submitted ? (
            <View style={styles.successBox}>
              <Ionicons
                name="checkmark-circle"
                size={40}
                color={colors.brandPrimary}
              />
              <Text style={styles.successTitle}>Report Submitted</Text>
              <Text style={styles.successText}>
                Report submitted. A community member will contact you soon.
              </Text>
              <TouchableOpacity style={styles.doneBtn} onPress={handleClose}>
                <Text style={styles.doneBtnText}>Close</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <Text style={styles.label}>REASON</Text>
              {REASONS.map((r) => (
                <TouchableOpacity
                  key={r}
                  style={[styles.reasonRow, reason === r && styles.reasonActive]}
                  onPress={() => setReason(r)}
                >
                  <Ionicons
                    name={reason === r ? 'radio-button-on' : 'radio-button-off'}
                    size={18}
                    color={
                      reason === r ? colors.brandPrimary : colors.greyInactive
                    }
                  />
                  <Text style={styles.reasonText}>{r}</Text>
                </TouchableOpacity>
              ))}

              <Text style={styles.label}>DETAILS (OPTIONAL)</Text>
              <TextInput
                style={styles.textarea}
                placeholder="Describe timestamp, speaker, or rights claim..."
                placeholderTextColor={ENCORE.textSubdued}
                multiline
                value={details}
                onChangeText={setDetails}
              />

              <Text style={styles.label}>CONTACT EMAIL (FOR RIGHTS HOLDERS)</Text>
              <TextInput
                style={styles.input}
                placeholder="you@example.com"
                placeholderTextColor={ENCORE.textSubdued}
                keyboardType="email-address"
                autoCapitalize="none"
                value={email}
                onChangeText={setEmail}
              />

              {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}

              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleSubmit}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitText}>Submit Report</Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    padding: 18,
  },
  card: {
    backgroundColor: '#1C1D20',
    borderRadius: 12,
    padding: 20,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
    borderWidth: 1,
    borderColor: 'rgba(229,229,231,0.08)',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  title: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 18,
    fontWeight: '800',
  },
  trackLabel: {
    color: LAWAIH_TOKENS.accentPrimaryHover,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 12,
  },
  label: {
    color: LAWAIH_TOKENS.textSubdued,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginTop: 10,
    marginBottom: 6,
  },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#141416',
    marginBottom: 6,
  },
  reasonActive: {
    borderWidth: 1,
    borderColor: LAWAIH_TOKENS.accentPrimary,
  },
  reasonText: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 13.5,
  },
  textarea: {
    backgroundColor: '#141416',
    color: LAWAIH_TOKENS.textPrimary,
    borderRadius: 8,
    padding: 10,
    minHeight: 72,
    textAlignVertical: 'top',
    fontSize: 13.5,
    borderWidth: 1,
    borderColor: 'rgba(229,229,231,0.08)',
  },
  input: {
    backgroundColor: '#141416',
    color: LAWAIH_TOKENS.textPrimary,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 42,
    fontSize: 13.5,
    borderWidth: 1,
    borderColor: 'rgba(229,229,231,0.08)',
  },
  errorText: {
    color: colors.danger,
    fontSize: 12.5,
    marginTop: 8,
  },
  submitBtn: {
    backgroundColor: colors.brandPrimary,
    borderRadius: 24,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 16,
  },
  submitText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  successBox: {
    alignItems: 'center',
    paddingVertical: 18,
    gap: 10,
  },
  successTitle: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '800',
  },
  successText: {
    color: colors.greyLight,
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
  },
  doneBtn: {
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 26,
    paddingVertical: 10,
    borderRadius: 20,
    marginTop: 8,
  },
  doneBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  directEmailNote: {
    color: colors.greyInactive,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 10,
  },
});
