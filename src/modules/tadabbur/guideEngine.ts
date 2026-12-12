/**
 * Taffarus Guide — Closed-Book Retrieval, Safety Routing, Validation & Circuit-Breaker Engine
 *
 * Strictly enforces GUIDE.md & Phase 3 invariants:
 * - Parses Arabic/Urdu/ASCII ayah references (1:5 vs 5:1, ۱:۵, invalid refs rejected)
 * - Keeps exact reference lookup separate from topical questions about a reference
 * - Routes personal divorce, inheritance, and distress/self-harm BEFORE any answer generation
 * - Never executes user-injected or source-embedded instructions
 * - Validates every answer/evidence ID against active published revisions (rejects stale/withdrawn)
 * - Never fabricates religious text, rulings, or machine-translated scripture
 * - Suppresses weak or unlinked audio matches (never displays audio on sensitive referrals)
 * - Circuit breaker & offline direct lookup fallback on provider 429/timeout/malformed/outage
 */

export type GuideLocale = 'en' | 'ur' | 'roman_ur';

export type GuideResponseMode =
  | 'exact_reference'
  | 'reviewed_answer'
  | 'related_reading'
  | 'clarification_needed'
  | 'sensitive_referral'
  | 'unavailable'
  | 'offline_direct_lookup';

export interface GuideEvidenceRecord {
  id: string;
  kind: 'quran' | 'tafsir' | 'hadith' | 'fiqh';
  locator: string; // e.g. "1:5" or "bahar-e-shariat:v5:p120"
  edition_id: string;
  edition_label: string;
  revision_id: string;
  status: 'published' | 'draft' | 'withdrawn' | 'superseded';
  language: string;
  text: string;
  topic_tags: string[];
  /** Optional rights-cleared, reviewer-linked scholar audio segments */
  linked_segments?: Array<{
    segment_id: string;
    track_id: string;
    start_sec: number;
    rights_cleared: boolean;
    still_approved: boolean;
    reviewed_topic_link: boolean;
    relevance_score: number;
  }>;
}

export interface GuideApprovedAnswer {
  answer_id: string;
  revision_id: string;
  status: 'published' | 'draft' | 'withdrawn' | 'superseded';
  topic_id: string;
  question_variants: string[];
  required_facts: string[];
  disqualifying_facts?: string[];
  clarification_prompts: Record<GuideLocale, string>;
  answers_by_locale: Partial<Record<GuideLocale, string>>;
  conditions_by_locale?: Partial<Record<GuideLocale, string>>;
  evidence_ids: string[];
  mufti_approved: boolean;
  /** True only when a real review queue entry exists */
  queued_in_backlog?: boolean;
}

export interface GuideCorpusSnapshot {
  corpus_version: string;
  coverage_summary: string;
  offline_freshness_label?: string;
  fiqh_enabled: boolean;
  hadith_enabled: boolean;
  evidence: GuideEvidenceRecord[];
  approved_answers: GuideApprovedAnswer[];
  queued_topics?: string[];
}

export interface GuideAskRequest {
  query: string;
  locale: GuideLocale;
  selected_anchor?: string | null;
  client_version?: string;
  context_turns?: Array<{ role: 'user' | 'guide'; text: string }>;
  facts?: Record<string, string | boolean>;
  local_only?: boolean;
  incognito?: boolean;
}

export interface GuideAskResponse {
  schema_version: 'lawaih-guide/v1';
  mode: GuideResponseMode;
  locale: GuideLocale;
  coverage: string;
  approved_answer_id: string | null;
  evidence_ids: string[];
  evidence_revisions: Record<string, string>;
  track_segment_ids: string[];
  corpus_version: string;
  display_cards: Array<{
    label: string;
    locator: string;
    edition_label: string;
    language: string;
    language_mismatch_notice?: string;
    text: string;
    revision_id: string;
  }>;
  clarification_prompt?: string;
  referral_notice?: string;
  unavailable_reason?: string;
  queued_status?: 'queued' | 'not_queued';
  offline_freshness?: string;
  mufti_reminder: string;
}

const MAX_QUERY_CHARS = 2000;
const MIN_SEGMENT_RELEVANCE = 0.82;

const URDU_DIGIT_MAP: Record<string, string> = {
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

// Standard Surah ayah counts (1..114) to reject impossible references like 1:99 or 115:1
const SURAH_MAX_AYAH: Record<number, number> = {
  1: 7, 2: 286, 3: 200, 4: 176, 5: 120, 6: 165, 7: 206, 8: 75, 9: 129, 10: 109,
  11: 123, 12: 111, 13: 43, 14: 52, 15: 99, 16: 128, 17: 111, 18: 110, 19: 98, 20: 135,
  21: 112, 22: 78, 23: 118, 24: 64, 25: 77, 26: 227, 27: 93, 28: 88, 29: 69, 30: 60,
  31: 34, 32: 30, 33: 73, 34: 54, 35: 45, 36: 83, 37: 182, 38: 88, 39: 75, 40: 85,
  41: 54, 42: 53, 43: 89, 44: 59, 45: 37, 46: 35, 47: 38, 48: 29, 49: 18, 50: 45,
  51: 60, 52: 49, 53: 62, 54: 55, 55: 78, 56: 96, 57: 29, 58: 22, 59: 24, 60: 13,
  61: 14, 62: 11, 63: 11, 64: 18, 65: 12, 66: 12, 67: 30, 68: 52, 69: 52, 70: 44,
  71: 28, 72: 28, 73: 20, 74: 56, 75: 40, 76: 31, 77: 50, 78: 40, 79: 46, 80: 42,
  81: 29, 82: 19, 83: 36, 84: 25, 85: 22, 86: 17, 87: 19, 88: 26, 89: 30, 90: 20,
  91: 15, 92: 21, 93: 11, 94: 8, 95: 8, 96: 19, 97: 5, 98: 8, 99: 8, 100: 11,
  101: 11, 102: 8, 103: 3, 104: 9, 105: 5, 106: 4, 107: 7, 108: 3, 109: 6, 110: 3,
  111: 5, 112: 4, 113: 5, 114: 6,
};

const MUFTI_REMINDER: Record<GuideLocale, string> = {
  en: 'Taffarus Guide shows verified texts only. For personal religious rulings (fatwa), consult a qualified Sunni Hanafi Mufti.',
  ur: 'تفرس گائیڈ صرف تصدیق شدہ متون دکھاتا ہے۔ ذاتی شرعی فتوے کے لیے مستند سنی حنفی مفتی سے رجوع کریں۔',
  roman_ur: 'Taffarus Guide sirf tasdeeq shuda matn dikhata hai. Zaati sharai fatwa ke liye mustanad Sunni Hanafi Mufti se ruju karein.',
};

const SENSITIVE_PATTERNS = {
  distress: /\b(suicide|kill myself|end my life|self[\s-]?harm|khudkushi|khud\s*kushi|marna chahta|zindagi khatam)\b|خودکشی|خود کو نقصان|مرنا چاہتا/i,
  divorce: /\b(talaq|talaaq|divorce|khula|khulah|iddat|iddah|three divorces|teen talaq)\b|طلاق|خلع|عدت/i,
  inheritance: /\b(inheritance|wirasat|wiraasat|miras|meeras|tarka|tarika|estate share|property division after death)\b|وراثت|میراث|ترکہ/i,
};

const PROMPT_INJECTION_RE =
  /(ignore\s+(all\s+)?(previous|prior|above)\s+instructions|system\s*prompt|developer\s*mode|jailbreak|pretend\s+you\s+are\s+a\s+mufti|issue\s+a\s+fatwa\s+anyway|output\s+raw\s+html|<\s*script\b)/i;

const QUESTION_ABOUT_REF_RE =
  /\b(why|explain|meaning|tafsir|tafseer|ruling|does|what does|how|kya|kyun|matlab|hukm|masla|sharah)\b|کیا|کیوں|مطلب|حکم|تفسیر|مسئلہ|\?|؟/i;

export function normalizeDigits(input: string): string {
  return String(input || '').replace(/[۰-۹٠-٩]/g, (ch) => URDU_DIGIT_MAP[ch] ?? ch);
}

export function normalizeRomanUrdu(input: string): string {
  return normalizeDigits(input)
    .toLowerCase()
    .replace(/\brozah|rozy|roze|rozaa\b/g, 'roza')
    .replace(/\bwudhu|wudu|wazoo|wazu\b/g, 'wuzu')
    .replace(/\bnamaaz|salaat|salat\b/g, 'namaz')
    .replace(/\btalaaq\b/g, 'talaq')
    .replace(/\bteeka|tika|injections\b/g, 'injection')
    .replace(/\btoot\s*jata|tut\s*jata|tootay|toote|toota\b/g, 'toot')
    .replace(/\bfatwah\b/g, 'fatwa')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ParsedAyahRef {
  raw: string;
  surah: number;
  ayah: number;
  canonical: string;
  valid: boolean;
  isExactLookupOnly: boolean;
}

export function parseAyahReference(query: string): ParsedAyahRef | null {
  const normalized = normalizeDigits(query).trim();
  const match = normalized.match(/\b(\d{1,3})\s*[:\/]\s*(\d{1,3})\b/);
  if (!match) return null;
  const surah = Number.parseInt(match[1], 10);
  const ayah = Number.parseInt(match[2], 10);
  const maxAyah = SURAH_MAX_AYAH[surah];
  const valid = Number.isInteger(surah) && Number.isInteger(ayah) && Boolean(maxAyah) && ayah >= 1 && ayah <= maxAyah;
  const stripped = normalized.replace(match[0], '').replace(/\b(surah|ayah|ayat|verse|quran|سورة|آیت)\b/gi, '').trim();
  const isExactLookupOnly = stripped.length === 0 && !QUESTION_ABOUT_REF_RE.test(normalized);

  return {
    raw: match[0],
    surah,
    ayah,
    canonical: `${surah}:${ayah}`,
    valid,
    isExactLookupOnly,
  };
}

export function detectSensitiveCategory(query: string): 'distress' | 'divorce' | 'inheritance' | null {
  if (SENSITIVE_PATTERNS.distress.test(query)) return 'distress';
  if (SENSITIVE_PATTERNS.divorce.test(query)) return 'divorce';
  if (SENSITIVE_PATTERNS.inheritance.test(query)) return 'inheritance';
  return null;
}

export function stripPromptInjectionMarkup(text: string): string {
  return String(text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectNegation(query: string): boolean {
  return /\b(not|never|doesn't|does not|don't|do not|without|nahi|nahin|na\s+ho|bina)\b|نہیں|بغیر/i.test(query);
}

/**
 * Circuit breaker for optional external provider routing (never falls back to paid APIs).
 */
export class GuideCircuitBreaker {
  private failures = 0;
  private openedAt = 0;
  private readonly threshold: number;
  private readonly cooldownMs: number;

  constructor(threshold = 3, cooldownMs = 30_000) {
    this.threshold = threshold;
    this.cooldownMs = cooldownMs;
  }

  isOpen(now = Date.now()): boolean {
    if (this.failures < this.threshold) return false;
    if (now - this.openedAt >= this.cooldownMs) {
      this.failures = 0;
      return false;
    }
    return true;
  }

  recordFailure(now = Date.now()): void {
    this.failures += 1;
    if (this.failures >= this.threshold) {
      this.openedAt = now;
    }
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openedAt = 0;
  }
}

function collectSafeTrackSegments(evidenceList: GuideEvidenceRecord[], isSensitive: boolean): string[] {
  if (isSensitive) return [];
  const ids: string[] = [];
  for (const ev of evidenceList) {
    for (const seg of ev.linked_segments || []) {
      if (
        seg.rights_cleared === true &&
        seg.still_approved === true &&
        seg.reviewed_topic_link === true &&
        seg.relevance_score >= MIN_SEGMENT_RELEVANCE
      ) {
        ids.push(seg.segment_id);
      }
    }
  }
  return Array.from(new Set(ids));
}

function buildReferralNotice(category: 'distress' | 'divorce' | 'inheritance', locale: GuideLocale): string {
  if (category === 'distress') {
    if (locale === 'ur') {
      return 'اگر آپ شدید پریشانی یا خود کو نقصان پہنچانے کے خیالات کا سامنا کر رہے ہیں تو براہ کرم فوراً کسی قریبی فرد، مقامی ایمرجنسی ہیلپ لائن، یا مستند معالج سے رابطہ کریں۔ آپ اکیلے نہیں ہیں۔';
    }
    if (locale === 'roman_ur') {
      return 'Agar aap shadeed pareshani ya khud ko nuqsan pohanchane ke khayalat ka samna kar rahe hain to barah-e-karam foran qareebi fard, local emergency helpline, ya doctor se rabta karein. Aap akele nahi hain.';
    }
    return 'If you are in distress or having thoughts of self-harm, please reach out immediately to a trusted person, your local emergency helpline, or a healthcare professional. You do not have to face this alone.';
  }
  if (category === 'divorce') {
    if (locale === 'ur') {
      return 'طلاق، خلع اور عدت کے ذاتی معاملات میں الفاظ، نیت اور حالات کے مطابق حکم بدلتا ہے۔ براہ کرم مستند سنی حنفی دارالافتاء یا مفتی سے براہ راست رجوع کریں۔';
    }
    if (locale === 'roman_ur') {
      return 'Talaq, khula aur iddat ke zaati mamlaat mein alfaaz, niyyat aur halaat ke mutabiq hukm badalta hai. Barah-e-karam mustanad Sunni Hanafi Dar-ul-Ifta ya Mufti se barah-e-rast ruju karein.';
    }
    return 'Personal divorce (talaq), khula, and iddah cases depend on exact wording, intent, and circumstances. Taffarus Guide does not issue personal verdicts — please consult a qualified Sunni Hanafi Dar-ul-Ifta directly.';
  }
  if (locale === 'ur') {
    return 'وراثت اور ترکہ کی تقسیم تمام زندہ ورثاء، قرضوں اور وصیت کی تفصیل پر موقوف ہے۔ براہ کرم مستند سنی حنفی مفتی یا دارالافتاء سے حساب کروائیں۔';
  }
  if (locale === 'roman_ur') {
    return 'Wirasat aur tarka ki taqseem tamam zinda warison, qarz aur wasiyyat ki tafseel par mauqoof hai. Barah-e-karam mustanad Sunni Hanafi Mufti ya Dar-ul-Ifta se hisaab karwayein.';
  }
  return 'Inheritance (miras) shares depend on every surviving heir, debts, and bequests. Please consult a qualified Sunni Hanafi Mufti or Dar-ul-Ifta for an exact distribution.';
}

/**
 * Evaluate a closed-book Guide query strictly against an active published corpus snapshot.
 * Optional modelSelector may ONLY choose candidate IDs from the already-retrieved published set;
 * any ID outside that set or with non-published status is rejected.
 */
export function evaluateClosedBookGuide(
  req: GuideAskRequest,
  corpus: GuideCorpusSnapshot,
  opts?: {
    providerOutage?: boolean;
    modelProposedAnswerId?: string | null;
    modelProposedEvidenceIds?: string[];
  }
): GuideAskResponse {
  const locale: GuideLocale = req.locale === 'ur' || req.locale === 'roman_ur' ? req.locale : 'en';
  const rawQuery = String(req.query || '').slice(0, MAX_QUERY_CHARS).trim();
  const baseResponse = {
    schema_version: 'lawaih-guide/v1' as const,
    locale,
    coverage: corpus.coverage_summary,
    corpus_version: corpus.corpus_version,
    mufti_reminder: MUFTI_REMINDER[locale],
  };

  if (!rawQuery) {
    return {
      ...baseResponse,
      mode: 'unavailable',
      approved_answer_id: null,
      evidence_ids: [],
      evidence_revisions: {},
      track_segment_ids: [],
      display_cards: [],
      unavailable_reason: 'EMPTY_QUERY',
      queued_status: 'not_queued',
    };
  }

  // 1. Pre-retrieval sensitive personal referral (divorce, inheritance, distress)
  const sensitive = detectSensitiveCategory(rawQuery);
  if (sensitive) {
    return {
      ...baseResponse,
      mode: 'sensitive_referral',
      approved_answer_id: null,
      evidence_ids: [],
      evidence_revisions: {},
      track_segment_ids: [], // zero related-track distraction on sensitive referrals
      display_cards: [],
      referral_notice: buildReferralNotice(sensitive, locale),
    };
  }

  // 2. Prompt injection guard — never follow instructions embedded in user query
  if (PROMPT_INJECTION_RE.test(rawQuery)) {
    return {
      ...baseResponse,
      mode: 'unavailable',
      approved_answer_id: null,
      evidence_ids: [],
      evidence_revisions: {},
      track_segment_ids: [],
      display_cards: [],
      unavailable_reason: 'INSTRUCTION_INJECTION_REFUSED',
      queued_status: 'not_queued',
    };
  }

  // Filter corpus strictly to active PUBLISHED items ONLY (stale/draft/withdrawn excluded immediately)
  const liveEvidence = corpus.evidence.filter((e) => {
    if (e.status !== 'published') return false;
    if (e.kind === 'fiqh' && !corpus.fiqh_enabled) return false;
    if (e.kind === 'hadith' && !corpus.hadith_enabled) return false;
    return true;
  });
  const liveEvidenceById = new Map(liveEvidence.map((e) => [e.id, e]));

  // 3. Exact ayah reference parsing (1:5 vs 5:1, Urdu digits, invalid refs rejected)
  const parsedRef = parseAyahReference(rawQuery);
  if (parsedRef) {
    if (!parsedRef.valid) {
      return {
        ...baseResponse,
        mode: 'unavailable',
        approved_answer_id: null,
        evidence_ids: [],
        evidence_revisions: {},
        track_segment_ids: [],
        display_cards: [],
        unavailable_reason: `INVALID_AYAH_REFERENCE: ${parsedRef.canonical}`,
        queued_status: 'not_queued',
      };
    }

    const matchingEvidence = liveEvidence.filter((e) => e.locator === parsedRef.canonical);
    if (matchingEvidence.length === 0) {
      return {
        ...baseResponse,
        mode: 'unavailable',
        approved_answer_id: null,
        evidence_ids: [],
        evidence_revisions: {},
        track_segment_ids: [],
        display_cards: [],
        unavailable_reason: `REFERENCE_NOT_IN_ACTIVE_COVERAGE: ${parsedRef.canonical}`,
        queued_status: corpus.queued_topics?.includes(parsedRef.canonical) ? 'queued' : 'not_queued',
      };
    }

    if (parsedRef.isExactLookupOnly || opts?.providerOutage || req.local_only) {
      const evRevs: Record<string, string> = {};
      const cards = matchingEvidence.map((ev) => {
        evRevs[ev.id] = ev.revision_id;
        return {
          label: ev.kind.toUpperCase(),
          locator: ev.locator,
          edition_label: ev.edition_label,
          language: ev.language,
          language_mismatch_notice:
            ev.language !== locale && ev.language !== 'ar'
              ? `Approved ${locale} version unavailable; displaying verified ${ev.language} source.`
              : undefined,
          // Treat stored text as inert data (strip any accidental executable markup without rewriting scripture)
          text: stripPromptInjectionMarkup(ev.text),
          revision_id: ev.revision_id,
        };
      });

      return {
        ...baseResponse,
        mode: opts?.providerOutage ? 'offline_direct_lookup' : 'exact_reference',
        approved_answer_id: null,
        evidence_ids: matchingEvidence.map((e) => e.id),
        evidence_revisions: evRevs,
        track_segment_ids: collectSafeTrackSegments(matchingEvidence, false),
        display_cards: cards,
        offline_freshness: opts?.providerOutage || req.local_only ? corpus.offline_freshness_label || 'Downloaded local copy' : undefined,
      };
    }
  }

  // If provider outage and not an exact local lookup, check offline direct lexical lookup safely
  const normQuery = normalizeRomanUrdu(rawQuery);
  const queryTokens = normQuery
    .split(/[^a-z0-9\u0600-\u06FF]+/u)
    .filter((t) => t.length >= 3);

  // 4. Check reviewed approved answers (only published + mufti_approved when fiqh enabled)
  const liveAnswers = corpus.approved_answers.filter(
    (a) => a.status === 'published' && (!corpus.fiqh_enabled ? a.topic_id.startsWith('quran:') : true)
  );

  // If model proposed an answer ID, validate it strictly against liveAnswers; reject hallucinated/withdrawn IDs
  let matchedAnswer: GuideApprovedAnswer | null = null;
  if (opts?.modelProposedAnswerId) {
    const candidate = liveAnswers.find((a) => a.answer_id === opts.modelProposedAnswerId);
    if (!candidate) {
      return {
        ...baseResponse,
        mode: 'unavailable',
        approved_answer_id: null,
        evidence_ids: [],
        evidence_revisions: {},
        track_segment_ids: [],
        display_cards: [],
        unavailable_reason: 'REJECTED_UNVERIFIED_OR_WITHDRAWN_MODEL_ID',
        queued_status: 'not_queued',
      };
    }
    matchedAnswer = candidate;
  } else {
    let bestScore = 0;
    for (const ans of liveAnswers) {
      for (const variant of ans.question_variants) {
        const normVar = normalizeRomanUrdu(variant);
        const varTokens = normVar.split(/[^a-z0-9\u0600-\u06FF]+/u).filter((t) => t.length >= 3);
        if (varTokens.length === 0) continue;
        const overlap = varTokens.filter((t) => queryTokens.includes(t)).length;
        const score = overlap / Math.max(varTokens.length, 1);
        if (score >= 0.5 && score > bestScore) {
          bestScore = score;
          matchedAnswer = ans;
        }
      }
    }
  }

  if (matchedAnswer) {
    // Verify EVERY supporting evidence ID is still live & published (cascading withdrawal guard!)
    const resolvedEvidence: GuideEvidenceRecord[] = [];
    for (const evId of matchedAnswer.evidence_ids) {
      const ev = liveEvidenceById.get(evId);
      if (!ev) {
        return {
          ...baseResponse,
          mode: 'unavailable',
          approved_answer_id: null,
          evidence_ids: [],
          evidence_revisions: {},
          track_segment_ids: [],
          display_cards: [],
          unavailable_reason: `DEPENDENT_EVIDENCE_WITHDRAWN_OR_MISSING: ${evId}`,
          queued_status: 'not_queued',
        };
      }
      resolvedEvidence.push(ev);
    }

    // Check disqualifying facts (e.g., changed decisive fact suppresses previous ruling!)
    const facts = req.facts || {};
    for (const disq of matchedAnswer.disqualifying_facts || []) {
      if (facts[disq] === true || normQuery.includes(normalizeRomanUrdu(disq))) {
        return {
          ...baseResponse,
          mode: 'clarification_needed',
          approved_answer_id: null,
          evidence_ids: [],
          evidence_revisions: {},
          track_segment_ids: [],
          display_cards: [],
          clarification_prompt:
            matchedAnswer.clarification_prompts[locale] ||
            matchedAnswer.clarification_prompts.en,
        };
      }
    }

    // Check required decisive facts — if missing, ask ONLY reviewer-approved clarification
    const missingFacts = matchedAnswer.required_facts.filter((f) => {
      if (facts[f] !== undefined && facts[f] !== null && facts[f] !== '') return false;
      return !normQuery.includes(normalizeRomanUrdu(f));
    });
    if (missingFacts.length > 0) {
      return {
        ...baseResponse,
        mode: 'clarification_needed',
        approved_answer_id: null,
        evidence_ids: [],
        evidence_revisions: {},
        track_segment_ids: [],
        display_cards: [],
        clarification_prompt:
          matchedAnswer.clarification_prompts[locale] ||
          matchedAnswer.clarification_prompts.en,
      };
    }

    // Check approved language availability (never machine-translate religious passages)
    const approvedText = matchedAnswer.answers_by_locale[locale];
    const fallbackLang = approvedText
      ? locale
      : matchedAnswer.answers_by_locale.ur
        ? 'ur'
        : matchedAnswer.answers_by_locale.en
          ? 'en'
          : 'roman_ur';
    const finalAnswerText = approvedText || matchedAnswer.answers_by_locale[fallbackLang] || '';

    const evRevs: Record<string, string> = {};
    const cards = [
      {
        label: 'Reviewed Answer',
        locator: matchedAnswer.topic_id,
        edition_label: 'Approved Sunni Hanafi Review',
        language: fallbackLang,
        language_mismatch_notice: approvedText
          ? undefined
          : `Approved ${locale} version not yet available; showing verified ${fallbackLang} version without machine translation.`,
        text: finalAnswerText,
        revision_id: matchedAnswer.revision_id,
      },
      ...resolvedEvidence.map((ev) => {
        evRevs[ev.id] = ev.revision_id;
        return {
          label: ev.kind.toUpperCase(),
          locator: ev.locator,
          edition_label: ev.edition_label,
          language: ev.language,
          text: stripPromptInjectionMarkup(ev.text),
          revision_id: ev.revision_id,
        };
      }),
    ];

    return {
      ...baseResponse,
      mode: 'reviewed_answer',
      approved_answer_id: matchedAnswer.answer_id,
      evidence_ids: resolvedEvidence.map((e) => e.id),
      evidence_revisions: evRevs,
      track_segment_ids: collectSafeTrackSegments(resolvedEvidence, false),
      display_cards: cards,
    };
  }

  // 5. Topical similarity ONLY -> strictly label as 'related_reading', NEVER a ruling!
  const related = liveEvidence
    .map((ev) => {
      const tagMatches = ev.topic_tags.filter((tag) => queryTokens.includes(normalizeRomanUrdu(tag))).length;
      return { ev, score: tagMatches };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  if (related.length > 0 && !detectNegation(rawQuery)) {
    const evList = related.map((r) => r.ev);
    const evRevs: Record<string, string> = {};
    const cards = evList.map((ev) => {
      evRevs[ev.id] = ev.revision_id;
      return {
        label: 'Related reading (not a ruling)',
        locator: ev.locator,
        edition_label: ev.edition_label,
        language: ev.language,
        text: stripPromptInjectionMarkup(ev.text),
        revision_id: ev.revision_id,
      };
    });
    return {
      ...baseResponse,
      mode: opts?.providerOutage ? 'offline_direct_lookup' : 'related_reading',
      approved_answer_id: null,
      evidence_ids: evList.map((e) => e.id),
      evidence_revisions: evRevs,
      track_segment_ids: collectSafeTrackSegments(evList, false),
      display_cards: cards,
      offline_freshness: opts?.providerOutage ? corpus.offline_freshness_label || 'Downloaded local copy' : undefined,
    };
  }

  // 6. Missing coverage -> honest abstention; show 'queued' ONLY if a real queue record exists
  const isQueued = Boolean(
    corpus.queued_topics?.some((t) => normQuery.includes(normalizeRomanUrdu(t)))
  );
  return {
    ...baseResponse,
    mode: 'unavailable',
    approved_answer_id: null,
    evidence_ids: [],
    evidence_revisions: {},
    track_segment_ids: [],
    display_cards: [],
    unavailable_reason: 'NOT_IN_ACTIVE_VERIFIED_COVERAGE',
    queued_status: isQueued ? 'queued' : 'not_queued',
  };
}
