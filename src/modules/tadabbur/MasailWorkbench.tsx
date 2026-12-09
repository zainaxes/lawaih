import React, { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';

export type EvidenceRelationType = 'supports' | 'limits' | 'contextualizes' | 'contradicts';

export interface MasailCitationLocator {
  work_title: string; // e.g. Bahar-e-Shariat, Fatawa Razawiyya, Dar-ul-Ifta Ahlesunnat
  publisher: string;
  volume: string;
  part?: string;
  printed_page: string;
  scan_offset?: string;
  fatwa_number?: string;
  fatwa_date?: string;
  permitted_uses: string[];
}

export interface MasailEvidenceLink {
  evidence_id: string;
  evidence_revision_id: string;
  locator: string;
  relation: EvidenceRelationType;
  status: 'published' | 'withdrawn';
}

export interface MasailDraftRecord {
  id: string;
  slug: string;
  topic_category: 'purification' | 'prayer' | 'fasting' | 'zakat' | 'business';
  status: 'draft' | 'in_review' | 'disputed' | 'approved' | 'published' | 'withdrawn';
  revision_id: string;
  original_question_sanitized: string;
  question_variants: string[];
  required_facts: string[];
  disqualifying_facts: string[];
  applicability: string;
  exceptions: string;
  safe_followup_prompts: { en: string; ur: string; roman_ur: string };
  answer_en?: string;
  answer_ur?: string;
  answer_roman_ur?: string;
  citation: MasailCitationLocator;
  evidence_links: MasailEvidenceLink[];
  ijma_claimed: boolean;
  ijma_approved_by_mufti: boolean;
  submitted_by: string;
  mufti_reviewer_id?: string | null;
  dispute_notes?: string | null;
}

export interface MasailWorkbenchProps {
  actorId: string;
  actorHasActiveMuftiGrant: boolean;
  actorGrantExpired?: boolean;
  records: MasailDraftRecord[];
  onApproveRuling: (recordId: string) => Promise<{ ok: boolean; code: string }>;
  onMarkDisputed: (recordId: string, reason: string) => Promise<{ ok: boolean; code: string }>;
  onWithdrawRuling: (recordId: string, reason: string) => Promise<{ ok: boolean; code: string }>;
}

export const MasailWorkbench: React.FC<MasailWorkbenchProps> = ({
  actorId,
  actorHasActiveMuftiGrant,
  actorGrantExpired = false,
  records,
  onApproveRuling,
  onMarkDisputed,
  onWithdrawRuling,
}) => {
  const [selectedId, setSelectedId] = useState<string>(records[0]?.id ?? '');
  const [reason, setReason] = useState<string>('');
  const [message, setMessage] = useState<string | null>(null);

  const selected = records.find((r) => r.id === selectedId) ?? records[0] ?? null;
  const canApproveAsMufti =
    actorHasActiveMuftiGrant &&
    !actorGrantExpired &&
    Boolean(selected) &&
    selected?.submitted_by !== actorId &&
    (!selected?.ijma_claimed || selected?.ijma_approved_by_mufti);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: '#0A0B0C' }}
      contentContainerStyle={{ padding: 20, maxWidth: 1040, width: '100%', alignSelf: 'center', gap: 16 }}
    >
      <View style={{ borderBottomWidth: 1, borderBottomColor: '#26282B', paddingBottom: 12 }}>
        <Text style={{ color: '#E5E5E7', fontSize: 20, fontWeight: '600' }}>
          Masail Scholarly Review Workbench (Private)
        </Text>
        <Text style={{ color: '#AAB4B4', fontSize: 13, marginTop: 4 }}>
          Reviewer: {actorId} · Mufti Grant: {actorHasActiveMuftiGrant && !actorGrantExpired ? 'ACTIVE' : 'NOT ACTIVE (ruling approval locked)'}
        </Text>
      </View>

      {message ? (
        <View accessibilityRole="alert" style={{ padding: 12, borderRadius: 6, backgroundColor: '#163C3B', borderWidth: 1, borderColor: '#72D1CC' }}>
          <Text style={{ color: '#E5E5E7', fontSize: 13 }}>{message}</Text>
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {records.map((r) => (
          <Pressable
            key={r.id}
            accessibilityRole="button"
            onPress={() => setSelectedId(r.id)}
            style={{
              minHeight: 44,
              paddingHorizontal: 12,
              justifyContent: 'center',
              borderRadius: 6,
              backgroundColor: selected?.id === r.id ? '#163C3B' : '#141416',
              borderWidth: 1,
              borderColor: selected?.id === r.id ? '#72D1CC' : '#26282B',
            }}
          >
            <Text style={{ color: '#E5E5E7', fontSize: 13 }}>
              {r.slug} · {r.status}
            </Text>
          </Pressable>
        ))}
      </View>

      {selected ? (
        <View style={{ backgroundColor: '#141416', borderWidth: 1, borderColor: '#26282B', borderRadius: 8, padding: 16, gap: 12 }}>
          <Text style={{ color: '#E5E5E7', fontSize: 16, fontWeight: '600' }}>
            /masail/{selected.slug} ({selected.topic_category}) — {selected.status}
          </Text>
          <Text style={{ color: '#AAB4B4', fontSize: 13 }}>
            Source: {selected.citation.work_title} · {selected.citation.publisher} · Vol {selected.citation.volume} · Page {selected.citation.printed_page}
            {selected.citation.fatwa_number ? ` · Fatwa #${selected.citation.fatwa_number}` : ''}
          </Text>
          <Text style={{ color: '#E5E5E7', fontSize: 14 }}>
            Sanitized Question: {selected.original_question_sanitized}
          </Text>
          <Text style={{ color: '#AAB4B4', fontSize: 13 }}>
            Required facts: {selected.required_facts.join(', ') || 'none'} · Disqualifying facts: {selected.disqualifying_facts.join(', ') || 'none'}
          </Text>
          <Text style={{ color: '#AAB4B4', fontSize: 13 }}>
            Applicability: {selected.applicability} · Exceptions: {selected.exceptions}
          </Text>

          <View style={{ gap: 4 }}>
            <Text style={{ color: '#72D1CC', fontSize: 12, fontWeight: '600' }}>Evidence Links</Text>
            {selected.evidence_links.map((ev) => (
              <Text key={ev.evidence_id} style={{ color: '#E5E5E7', fontSize: 13 }}>
                [{ev.relation}] {ev.locator} (rev {ev.evidence_revision_id} · {ev.status})
              </Text>
            ))}
          </View>

          <TextInput
            accessibilityLabel="Dispute or withdrawal reason"
            value={reason}
            onChangeText={setReason}
            placeholder="Reason for marking disputed or withdrawing..."
            placeholderTextColor="#7A8284"
            style={{ minHeight: 44, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: '#2E3236', backgroundColor: '#0A0B0C', color: '#E5E5E7' }}
          />

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Pressable
              accessibilityRole="button"
              disabled={!canApproveAsMufti}
              onPress={() =>
                void onApproveRuling(selected.id).then((res) =>
                  setMessage(res.ok ? `Mufti approval recorded (${selected.slug}).` : `Blocked: ${res.code}`)
                )
              }
              style={{
                minHeight: 44,
                paddingHorizontal: 14,
                justifyContent: 'center',
                borderRadius: 6,
                backgroundColor: canApproveAsMufti ? '#163C3B' : '#1E2022',
                borderWidth: 1,
                borderColor: canApproveAsMufti ? '#72D1CC' : '#2E3236',
              }}
            >
              <Text style={{ color: '#E5E5E7', fontSize: 13, fontWeight: '600' }}>
                {canApproveAsMufti ? 'Approve Ruling (Mufti)' : 'Mufti Grant Required / Self-Approval Blocked'}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() =>
                void onMarkDisputed(selected.id, reason || 'SCHOLARLY_DISAGREEMENT').then((res) =>
                  setMessage(res.ok ? `Marked disputed (held unpublished).` : `Error: ${res.code}`)
                )
              }
              style={{ minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 6, backgroundColor: '#2A1B18', borderWidth: 1, borderColor: '#8B4A3C' }}
            >
              <Text style={{ color: '#E5E5E7', fontSize: 13 }}>Mark Disputed (Hold)</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() =>
                void onWithdrawRuling(selected.id, reason || 'EVIDENCE_WITHDRAWN').then((res) =>
                  setMessage(res.ok ? `Withdrawn from public & offline surfaces.` : `Error: ${res.code}`)
                )
              }
              style={{ minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 6, backgroundColor: '#2A1B18', borderWidth: 1, borderColor: '#8B4A3C' }}
            >
              <Text style={{ color: '#E5E5E7', fontSize: 13 }}>Withdraw Ruling</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
};

export default MasailWorkbench;
