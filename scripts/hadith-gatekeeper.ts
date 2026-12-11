#!/usr/bin/env npx tsx
/**
 * Lawaih Tadabbur — Phase 0 TypeScript CLI Validator (`scripts/hadith-gatekeeper.ts`)
 * ===================================================================================
 * Machine-enforces the Mandatory 5-Gate Per-Resource Double-Check Protocol
 * (Pass 1 Pre-Stage + Pass 2 Pre-Live) over staged JSON packs, R2 manifests,
 * and Archive.org / PDF container file lists before anything can promote to
 * `ltadabbur-storage/hadith/v1/live/`.
 *
 * Usage:
 *   npx tsx scripts/hadith-gatekeeper.ts --test-denylist
 *   npx tsx scripts/hadith-gatekeeper.ts --validate-pack ./r2_build/hadith/v1/live/packs/ar/nawawi40.json
 *   npx tsx scripts/hadith-gatekeeper.ts --validate-dir ./r2_build
 *   npx tsx scripts/hadith-gatekeeper.ts --check-filenames "Sahih Al Bukhari (Islamic Foundation Arabic Bengali) Part 09.pdf"
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface HadithDenylist {
  schema_version: string;
  bucket: string;
  r2_key: string;
  policy: string;
  updated_at: string;
  banned_graders: string[];
  optional_strict_quarantine_graders?: string[];
  allowed_classical_sunni_graders: string[];
  banned_domains_and_apis: Array<{ pattern: string; reason: string }>;
  banned_fawazahmed0_editions: {
    prefixes: string[];
    exact: string[];
    reasons: Record<string, string>;
  };
  banned_ahmedbaset_english_books: string[];
  banned_filename_substrings: string[];
}

export interface SourceGateCandidate {
  edition_id: string;
  book_slug: string;
  lang: string;
  provider?: string;
  source_code?: string;
  url?: string;
  translator?: string;
  publisher?: string;
  filename?: string;
  imprint_page_text?: string;
}

export interface StagedHadithRecord {
  canonical_id: string;
  hadith_number: string;
  chapter_id?: number | null;
  chapter_title?: string;
  narrator?: string;
  text_display: string;
  text_search: string;
  grades?: Array<{ name?: string; grade?: string }>;
}

export interface StagedHadithPack {
  schema_version: string;
  edition_id: string;
  book_slug: string;
  lang: string;
  title_native: string;
  title_en: string;
  translator: string;
  publisher: string;
  aqeedah_school: string;
  source_url?: string;
  sunni_grading_lock?: boolean;
  total_records: number;
  non_empty_records: number;
  hadiths: StagedHadithRecord[];
}

export interface GateCheckResult {
  ok: boolean;
  code: string;
  message: string;
  sha256?: string;
  details?: Record<string, unknown>;
}

export const AQEEDAH_SENTINEL_IDS: Record<string, string> = {
  'bukhari:1145': 'Hadith of Nuzul (Bukhari #1145)',
  'bukhari:7494': 'Hadith of Nuzul (Bukhari #7494)',
  'muslim:537': 'Hadith of the Slave Girl (Muslim #537)',
  'tirmidhi:3578': 'Hadith of Tawassul (Tirmidhi #3578)',
};

const SENTINEL_FORBIDDEN_PATTERNS: RegExp[] = [
  /\[[^\]]*(?:literally|in person|physical(?:ly)?|bodily|above the throne in person)[^\]]*\]/i,
  /\([^)]*(?:literally descends|above his throne in essence|bid['’]?ah|shirk to seek tawassul)[^)]*\)/i,
  /\b(?:muhsin khan|al-albani|zubair ali zai|salim al-hilali|darussalam footnote)\b/i,
];

const TURKISH_OCR_PATTERNS: RegExp[] = [
  /\bgb['’]re\b/i,
  /\bküf-fann\b/i,
  /\bSallellahu\s+aleyhi\s+ve\s+seliem\b/i,
];

const CANONICAL_ID_RE = /^[a-z0-9_]{2,48}:[0-9]{1,6}(?:\.[0-9]{1,3}|[a-z])?$/i;

export function getDefaultDenylistPath(): string {
  return path.resolve(__dirname, 'hadith_pipeline', 'rejected_sources_log.json');
}

export function loadDenylist(denylistPath = getDefaultDenylistPath()): HadithDenylist {
  const raw = fs.readFileSync(denylistPath, 'utf8');
  return JSON.parse(raw) as HadithDenylist;
}

function matchesBannedSubstring(haystack: string, banned: string): boolean {
  const hSpaced = haystack.toLowerCase().replace(/[\s_\-.]+/g, ' ').trim();
  const hCompact = hSpaced.replace(/[^a-z0-9]+/g, '');
  const bSpaced = banned.toLowerCase().replace(/[\s_\-.]+/g, ' ').trim();
  const bCompact = bSpaced.replace(/[^a-z0-9]+/g, '');
  return (bSpaced.length > 0 && hSpaced.includes(bSpaced)) || (bCompact.length > 0 && hCompact.includes(bCompact));
}

/**
 * Gate 1 (Pass 1): Imprint, Translator & Container Isolation Lock
 */
export function runGate1SourceCheck(
  candidate: SourceGateCandidate,
  denylist: HadithDenylist
): GateCheckResult {
  const urlLower = String(candidate.url ?? '').toLowerCase();
  const codeLower = String(candidate.source_code ?? '').toLowerCase();
  const provider = String(candidate.provider ?? '').toLowerCase();

  for (const banned of denylist.banned_domains_and_apis) {
    if (urlLower.includes(banned.pattern.toLowerCase())) {
      return {
        ok: false,
        code: 'GATE1_BANNED_DOMAIN',
        message: `Blocked banned domain/API '${banned.pattern}': ${banned.reason}`,
      };
    }
  }

  if (provider === 'fawazahmed0') {
    for (const pref of denylist.banned_fawazahmed0_editions.prefixes) {
      if (codeLower.startsWith(pref.toLowerCase())) {
        return {
          ok: false,
          code: 'GATE1_BANNED_FAWAZ_PREFIX',
          message: `Blocked banned fawazahmed0 prefix '${pref}' for '${codeLower}'`,
        };
      }
    }
    if (denylist.banned_fawazahmed0_editions.exact.map((e) => e.toLowerCase()).includes(codeLower)) {
      return {
        ok: false,
        code: 'GATE1_BANNED_FAWAZ_EXACT',
        message: `Blocked banned fawazahmed0 edition '${codeLower}'`,
      };
    }
  }

  if (provider === 'ahmedbaset_en') {
    const bookName = codeLower.split('/').pop() ?? '';
    if (denylist.banned_ahmedbaset_english_books.map((b) => b.toLowerCase()).includes(bookName)) {
      return {
        ok: false,
        code: 'GATE1_BANNED_AHMEDBASET_EN',
        message: `Blocked banned AhmedBaset English book '${bookName}'`,
      };
    }
  }

  const combinedMeta = [
    candidate.translator ?? '',
    candidate.publisher ?? '',
    candidate.url ?? '',
    candidate.filename ?? '',
    candidate.imprint_page_text ?? '',
  ].join(' ');

  for (const sub of denylist.banned_filename_substrings) {
    if (matchesBannedSubstring(combinedMeta, sub)) {
      return {
        ok: false,
        code: 'GATE1_BANNED_ATTRIBUTION',
        message: `Blocked banned imprint/attribution substring '${sub}'`,
      };
    }
  }

  const translator = String(candidate.translator ?? '').trim();
  const publisher = String(candidate.publisher ?? '').trim();
  if (!translator || ['unknown', 'unattributed', 'n/a'].includes(translator.toLowerCase())) {
    return {
      ok: false,
      code: 'GATE1_UNATTRIBUTED_TRANSLATOR',
      message: 'Unattributed translator is strictly forbidden.',
    };
  }
  if (!publisher || ['unknown', 'unattributed', 'n/a'].includes(publisher.toLowerCase())) {
    return {
      ok: false,
      code: 'GATE1_UNATTRIBUTED_PUBLISHER',
      message: 'Unattributed publisher is strictly forbidden.',
    };
  }

  return {
    ok: true,
    code: 'PASS_1_OK',
    message: `Gate 1 verified clean for ${candidate.edition_id}`,
  };
}

/**
 * Gate 1 Container Isolation check for multi-file Archive.org PDF bundles.
 */
export function validateContainerFilename(filename: string, denylist: HadithDenylist): GateCheckResult {
  for (const banned of denylist.banned_filename_substrings) {
    if (matchesBannedSubstring(filename, banned)) {
      return {
        ok: false,
        code: 'GATE1_CONTAINER_REJECT',
        message: `Rejected file '${filename}' due to banned imprint '${banned}'`,
      };
    }
  }
  return {
    ok: true,
    code: 'CONTAINER_FILE_OK',
    message: `Allowed file '${filename}'`,
  };
}

/**
 * Gates 2, 3, 4, 5 (Pass 2): Independent Verification of a Staged/Live JSON Pack
 */
export function verifyStagedPackFile(
  filePath: string,
  denylist: HadithDenylist,
  options: { strictGraders?: boolean } = {}
): GateCheckResult {
  const buf = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  let pack: StagedHadithPack;
  try {
    pack = JSON.parse(buf.toString('utf8')) as StagedHadithPack;
  } catch (err) {
    return {
      ok: false,
      code: 'PASS_2_INVALID_JSON',
      message: `Invalid UTF-8 JSON pack: ${err instanceof Error ? err.message : String(err)}`,
      sha256,
    };
  }

  // Gate 1 re-check on pack metadata
  const g1 = runGate1SourceCheck(
    {
      edition_id: pack.edition_id,
      book_slug: pack.book_slug,
      lang: pack.lang,
      url: pack.source_url,
      translator: pack.translator,
      publisher: pack.publisher,
    },
    denylist
  );
  if (!g1.ok) {
    return { ...g1, sha256 };
  }

  if (!Array.isArray(pack.hadiths) || pack.hadiths.length === 0 || pack.non_empty_records <= 0) {
    return {
      ok: false,
      code: 'PASS_2_EMPTY_PACK',
      message: `Pack '${pack.edition_id}' contains 0 non-empty hadith records.`,
      sha256,
    };
  }

  const bannedGraders = new Set(denylist.banned_graders.map((g) => g.toLowerCase()));
  if (options.strictGraders) {
    for (const q of denylist.optional_strict_quarantine_graders ?? []) {
      bannedGraders.add(q.toLowerCase());
    }
  }

  const seenCanonical = new Set<string>();
  const sentinelsChecked: string[] = [];
  let ocrArtifactCount = 0;

  for (const h of pack.hadiths) {
    const cid = String(h.canonical_id ?? '').trim();
    const display = String(h.text_display ?? '').trim();
    const search = String(h.text_search ?? '').trim();

    // Gate 3: Canonical Arabic Anchor Alignment
    if (!cid || !CANONICAL_ID_RE.test(cid) || !cid.startsWith(`${pack.book_slug}:`)) {
      return {
        ok: false,
        code: 'GATE3_BAD_CANONICAL_ID',
        message: `Malformed canonical_id '${cid}' in pack '${pack.edition_id}'.`,
        sha256,
      };
    }
    if (seenCanonical.has(cid)) {
      return {
        ok: false,
        code: 'GATE3_DUPLICATE_CANONICAL_ID',
        message: `Duplicate canonical_id '${cid}' in pack '${pack.edition_id}'.`,
        sha256,
      };
    }
    seenCanonical.add(cid);

    if (!display || !search) {
      return {
        ok: false,
        code: 'GATE3_EMPTY_TEXT',
        message: `Empty text_display or text_search at '${cid}'.`,
        sha256,
      };
    }

    // Gate 4: UTF-8 NFC & OCR Hygiene
    if (display.normalize('NFC') !== display) {
      return {
        ok: false,
        code: 'GATE4_NON_NFC_TEXT',
        message: `Text at '${cid}' is not UTF-8 NFC normalized.`,
        sha256,
      };
    }
    if (display.includes('\ufffd')) {
      ocrArtifactCount += 1;
    }
    if (pack.lang === 'tr') {
      for (const pat of TURKISH_OCR_PATTERNS) {
        if (pat.test(display)) {
          ocrArtifactCount += 1;
        }
      }
    }

    // Gate 2: sunni_grading_lock
    for (const gradeObj of h.grades ?? []) {
      const gname = String(gradeObj?.name ?? '').trim().toLowerCase();
      if (!gname) continue;
      for (const bg of bannedGraders) {
        if (gname === bg || gname.includes(bg)) {
          return {
            ok: false,
            code: 'GATE2_BANNED_GRADER_LEAK',
            message: `Banned grader '${gradeObj.name}' leaked at '${cid}'.`,
            sha256,
          };
        }
      }
    }

    // Gate 2: Aqeedah Sentinel Spot-Check
    if (cid in AQEEDAH_SENTINEL_IDS) {
      sentinelsChecked.push(cid);
      for (const pat of SENTINEL_FORBIDDEN_PATTERNS) {
        if (pat.test(display)) {
          return {
            ok: false,
            code: 'GATE2_SENTINEL_VIOLATION',
            message: `Aqeedah sentinel violation at '${cid}' (${AQEEDAH_SENTINEL_IDS[cid]}).`,
            sha256,
          };
        }
      }
    }
  }

  return {
    ok: true,
    code: 'PASS_2_VERIFIED_CLEAN',
    message: `Pack '${pack.edition_id}' passed all 5 Gates (records=${pack.hadiths.length}, sha256=${sha256.slice(0, 12)})`,
    sha256,
    details: {
      edition_id: pack.edition_id,
      book_slug: pack.book_slug,
      lang: pack.lang,
      records: pack.hadiths.length,
      sentinels_checked: sentinelsChecked,
      ocr_artifact_count: ocrArtifactCount,
      audit_pass: '2/2',
    },
  };
}

export function runDenylistSelfTest(denylist: HadithDenylist): void {
  const blockedProbes: SourceGateCandidate[] = [
    {
      edition_id: 'probe_hadeethenc',
      book_slug: 'bukhari',
      lang: 'ur',
      provider: 'external',
      url: 'https://hadeethenc.com/api/v1/hadeeths/list/',
      translator: 'Rabwah',
      publisher: 'Rabwah',
    },
    {
      edition_id: 'probe_ben_tawheed',
      book_slug: 'bukhari',
      lang: 'bn',
      provider: 'fawazahmed0',
      source_code: 'ben-bukhari',
      url: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ben-bukhari.min.json',
      translator: 'Tawheed Publication',
      publisher: 'Tawheed Publication',
    },
    {
      edition_id: 'probe_eng_muhsin',
      book_slug: 'bukhari',
      lang: 'en',
      provider: 'fawazahmed0',
      source_code: 'eng-bukhari',
      url: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-bukhari.min.json',
      translator: 'Dr. Muhsin Khan',
      publisher: 'Darussalam',
    },
    {
      edition_id: 'probe_ind_lidwa',
      book_slug: 'bukhari',
      lang: 'id',
      provider: 'external',
      url: 'https://raw.githubusercontent.com/gadingnst/hadith-api/master/books/bukhari.json',
      translator: 'Lidwa Pusaka',
      publisher: 'LIPIA Jakarta',
    },
    {
      edition_id: 'probe_deobandi_palanpuri',
      book_slug: 'tirmidhi',
      lang: 'ur',
      provider: 'pdf',
      filename: 'Tuhfat_ul_Almaee_Mufti_Saeed_Ahmad_Palanpuri.pdf',
      translator: 'Mufti Saeed Ahmad Palanpuri',
      publisher: 'Maktaba Hijaz',
    },
  ];

  for (const probe of blockedProbes) {
    const res = runGate1SourceCheck(probe, denylist);
    if (res.ok) {
      throw new Error(`CRITICAL: Denylist self-test failed — probe '${probe.edition_id}' was not blocked!`);
    }
  }

  const badPdf = validateContainerFilename(
    'Sahih_Al_Bukhari_Adhunik_Prokashoni_Vol_1.pdf',
    denylist
  );
  if (badPdf.ok) {
    throw new Error('CRITICAL: Banned Adhunik Prokashoni PDF was not blocked!');
  }
  const goodPdf = validateContainerFilename(
    'Sahih Al Bukhari (Islamic Foundation Arabic Bengali) Part 09.pdf',
    denylist
  );
  if (!goodPdf.ok) {
    throw new Error('CRITICAL: Valid Islamic Foundation Bangladesh PDF was wrongly blocked!');
  }
}

function main(): void {
  const args = process.argv.slice(2);
  const denylistIdx = args.indexOf('--denylist');
  const denylistPath =
    denylistIdx >= 0 && args[denylistIdx + 1]
      ? path.resolve(args[denylistIdx + 1])
      : getDefaultDenylistPath();
  const denylist = loadDenylist(denylistPath);
  const strictGraders = args.includes('--strict-graders');

  if (args.includes('--test-denylist')) {
    runDenylistSelfTest(denylist);
    console.log('[OK] TypeScript 5-Gate Denylist Self-Test passed (all banned sources blocked).');
  }

  const packIdx = args.indexOf('--validate-pack');
  if (packIdx >= 0 && args[packIdx + 1]) {
    const target = path.resolve(args[packIdx + 1]);
    const res = verifyStagedPackFile(target, denylist, { strictGraders });
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exit(2);
  }

  const dirIdx = args.indexOf('--validate-dir');
  if (dirIdx >= 0 && args[dirIdx + 1]) {
    const buildDir = path.resolve(args[dirIdx + 1]);
    const registryPath = path.join(buildDir, 'hadith/v1/manifests/hadith_registry.json');
    if (!fs.existsSync(registryPath)) {
      console.error(`ERROR: Missing hadith_registry.json at ${registryPath}`);
      process.exit(1);
    }
    const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8')) as {
      editions: Array<{ edition_id: string; r2_pack_key: string; sha256: string; audit_pass: string }>;
    };
    let passed = 0;
    for (const ed of registry.editions) {
      if (ed.audit_pass !== '2/2') {
        console.error(`ERROR: Edition ${ed.edition_id} missing audit_pass=2/2`);
        process.exit(3);
      }
      const localPackPath = path.resolve(buildDir, ed.r2_pack_key);
      if (!localPackPath.startsWith(buildDir + path.sep)) {
        console.error(`ERROR: Unsafe r2_pack_key traversal detected: ${ed.r2_pack_key}`);
        process.exit(4);
      }
      const res = verifyStagedPackFile(localPackPath, denylist, { strictGraders });
      if (!res.ok || res.sha256 !== ed.sha256) {
        console.error(`ERROR: Verification failed for ${ed.edition_id}: ${res.message}`);
        process.exit(5);
      }
      passed += 1;
    }
    console.log(`[OK] Verified ${passed}/${registry.editions.length} live packs + SHA-256 receipts in ${buildDir}`);
  }

  const filesIdx = args.indexOf('--check-filenames');
  if (filesIdx >= 0 && args[filesIdx + 1]) {
    const names = args[filesIdx + 1].split(',').map((s) => s.trim()).filter(Boolean);
    let anyRejected = false;
    for (const name of names) {
      const res = validateContainerFilename(name, denylist);
      console.log(`[${res.ok ? 'ALLOW' : 'BLOCK'}] ${res.message}`);
      if (!res.ok) anyRejected = true;
    }
    if (anyRejected) process.exit(6);
  }
}

const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  main();
}
