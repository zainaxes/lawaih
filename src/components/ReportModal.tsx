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
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants';
import { ENCORE } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { submitContentReport } from '../services/catalogService';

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
      await submitContentReport({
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
      });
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
              <Text style={styles.successTitle}>Report Sent</Text>
              <Text style={styles.successText}>
                Your report has been sent to report@zainaxes.com and will be reviewed promptly.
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
                placeholderTextColor="#777"
                multiline
                value={details}
                onChangeText={setDetails}
              />

              <Text style={styles.label}>CONTACT EMAIL (FOR RIGHTS HOLDERS)</Text>
              <TextInput
                style={styles.input}
                placeholder="you@example.com"
                placeholderTextColor="#777"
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
                  <ActivityIndicator color="#000" />
                ) : (
                  <Text style={styles.submitText}>Submit Report</Text>
                )}
              </TouchableOpacity>

              <Text style={styles.directEmailNote}>
                Direct email: report@zainaxes.com
              </Text>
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
    backgroundColor: ENCORE.bgCardSolid,
    borderRadius: 12,
    padding: 20,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  title: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '800',
  },
  trackLabel: {
    color: colors.brandPrimary,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 12,
  },
  label: {
    color: colors.greyInactive,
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
    backgroundColor: '#262626',
    marginBottom: 6,
  },
  reasonActive: {
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  reasonText: {
    color: colors.white,
    fontSize: 13.5,
  },
  textarea: {
    backgroundColor: '#262626',
    color: colors.white,
    borderRadius: 8,
    padding: 10,
    minHeight: 72,
    textAlignVertical: 'top',
    fontSize: 13.5,
  },
  input: {
    backgroundColor: '#262626',
    color: colors.white,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 42,
    fontSize: 13.5,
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
    color: '#000',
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
    color: '#000',
    fontWeight: '700',
  },
  directEmailNote: {
    color: colors.greyInactive,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 10,
  },
});
