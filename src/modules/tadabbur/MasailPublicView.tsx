import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { TADABBUR_THEMES, READER_LAYOUT } from './theme';
import type { TadabburThemeMode } from './types';
import type { MasailDraftRecord } from './MasailWorkbench';

export interface MasailPublicViewProps {
  record: MasailDraftRecord | null;
  theme?: TadabburThemeMode;
  locale?: 'en' | 'ur' | 'roman_ur';
  onOpenEvidenceLocator?: (locator: string) => void;
  onBack?: () => void;
}

/**
 * Public /masail/:slug page:
 * - Renders ONLY when status === 'published' AND zero evidence links are withdrawn
 * - Preserves attached conditions & exceptions (never flattens them away)
 * - Shows exact bibliographic locator & bidirectional proof links
 * - Revoked / withdrawn / disputed slugs are suppressed immediately
 */
export const MasailPublicView: React.FC<MasailPublicViewProps> = ({
  record,
  theme = 'dark',
  locale = 'en',
  onOpenEvidenceLocator,
  onBack,
}) => {
  const palette = TADABBUR_THEMES[theme];
  const hasWithdrawnEvidence = Boolean(record?.evidence_links.some((e) => e.status === 'withdrawn'));
  const isServable = Boolean(record && record.status === 'published' && !hasWithdrawnEvidence);

  if (!isServable || !record) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.surface, padding: 24, justifyContent: 'center', alignItems: 'center', gap: 12 }}>
        <Text style={{ color: palette.text, fontSize: 18, fontWeight: '600' }}>
          This Masail entry is currently unavailable
        </Text>
        <Text style={{ color: palette.muted, fontSize: 14, textAlign: 'center', maxWidth: 520, lineHeight: 22 }}>
          Draft, disputed, withdrawn, or dependency-quarantined rulings are never served publicly. Please consult a qualified Sunni Hanafi Mufti directly for personal guidance.
        </Text>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            onPress={onBack}
            style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border }}
          >
            <Text style={{ color: palette.text, fontSize: 14 }}>Back</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  const answerText =
    locale === 'ur'
      ? record.answer_ur || record.answer_en || ''
      : locale === 'roman_ur'
        ? record.answer_roman_ur || record.answer_en || ''
        : record.answer_en || record.answer_ur || '';

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.surface }}
      contentContainerStyle={{
        maxWidth: READER_LAYOUT.maxColumnWidth,
        width: '100%',
        alignSelf: 'center',
        padding: 20,
        gap: 16,
      }}
    >
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          onPress={onBack}
          style={{ minHeight: 44, alignSelf: 'flex-start', paddingHorizontal: 12, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border }}
        >
          <Text style={{ color: palette.text, fontSize: 14 }}>← Back to Tadabbur</Text>
        </Pressable>
      ) : null}

      <View style={{ gap: 6 }}>
        <Text style={{ color: palette.accent, fontSize: 12, fontWeight: '600' }}>
          VERIFIED SUNNI HANAFI MASALA · {record.topic_category.toUpperCase()}
        </Text>
        <Text style={{ color: palette.text, fontSize: 20, fontWeight: '600', lineHeight: 28 }}>
          {record.original_question_sanitized}
        </Text>
      </View>

      <View style={{ backgroundColor: palette.elevated, borderWidth: 1, borderColor: palette.border, borderRadius: 8, padding: 16, gap: 10 }}>
        <Text style={{ color: palette.accent, fontSize: 12, fontWeight: '600' }}>Reviewed Legal Conclusion</Text>
        <Text style={{ color: palette.text, fontSize: 16, lineHeight: 26 }}>{answerText}</Text>

        <View style={{ borderTopWidth: 1, borderTopColor: palette.border, paddingTop: 10, gap: 4 }}>
          <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '600' }}>Conditions & Exceptions (Attached)</Text>
          <Text style={{ color: palette.text, fontSize: 14, lineHeight: 22 }}>
            Applies when: {record.applicability}
          </Text>
          <Text style={{ color: palette.text, fontSize: 14, lineHeight: 22 }}>
            Exceptions / Disqualifying facts: {record.exceptions}
          </Text>
        </View>
      </View>

      <View style={{ backgroundColor: palette.elevated, borderWidth: 1, borderColor: palette.border, borderRadius: 8, padding: 16, gap: 6 }}>
        <Text style={{ color: palette.accent, fontSize: 12, fontWeight: '600' }}>Exact Source Locator</Text>
        <Text style={{ color: palette.text, fontSize: 14 }}>
          {record.citation.work_title} — {record.citation.publisher}
        </Text>
        <Text style={{ color: palette.muted, fontSize: 13 }}>
          Volume {record.citation.volume}
          {record.citation.part ? `, Part ${record.citation.part}` : ''}, Page {record.citation.printed_page}
          {record.citation.fatwa_number ? ` · Fatwa #${record.citation.fatwa_number}` : ''}
          {record.citation.fatwa_date ? ` (${record.citation.fatwa_date})` : ''}
        </Text>
        <Text style={{ color: palette.muted, fontSize: 12 }}>Revision: {record.revision_id}</Text>
      </View>

      {/* Bidirectional evidence proof links */}
      <View style={{ backgroundColor: palette.elevated, borderWidth: 1, borderColor: palette.border, borderRadius: 8, padding: 16, gap: 8 }}>
        <Text style={{ color: palette.accent, fontSize: 12, fontWeight: '600' }}>Supporting & Contextual Evidence</Text>
        {record.evidence_links.map((ev) => (
          <Pressable
            key={ev.evidence_id}
            accessibilityRole="button"
            onPress={() => onOpenEvidenceLocator?.(ev.locator)}
            style={{
              minHeight: 44,
              paddingHorizontal: 12,
              justifyContent: 'center',
              borderRadius: 6,
              borderWidth: 1,
              borderColor: palette.border,
              backgroundColor: palette.surface,
            }}
          >
            <Text style={{ color: palette.text, fontSize: 13 }}>
              [{ev.relation.toUpperCase()}] {ev.locator} (rev {ev.evidence_revision_id}) → Open proof
            </Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
};

export default MasailPublicView;
