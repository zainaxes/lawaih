/**
 * Lawaih Tadabbur — Feature #3, Phase 4: Production R2 Halal & Boycott Pack Compiler CLI
 *
 * Merges modular JSON shards under `src/modules/tadabbur/halal-scanner/data/shards/`:
 *   - ecodes/*.json
 *   - ingredients/*.json
 *   - boycott/*.json
 *   - alternatives/*.json
 * plus optional `--import-tfp-csv <path>` flag.
 *
 * Enforces Darul Ifta Ahlesunnat precedence over generic overrides (e.g. E407 Carrageenan -> HALAL),
 * zero uncited boycott claims, strict E-code regex validation, and <= 1.2 MB gzipped payload cap.
 *
 * Cloudflare R2 Deployment Commands (2-line exact deploy):
 *   wrangler r2 object put ltadabbur-storage/halal-scanner/halal_boycott_pack_v1.json.gz --file=dist/halal-scanner/halal_boycott_pack_v1.json.gz --content-type=application/json --content-encoding=gzip --cache-control="public, max-age=31536000, immutable"
 *   wrangler r2 object put ltadabbur-storage/halal-scanner/halal_boycott_manifest.json --file=dist/halal-scanner/halal_boycott_manifest.json --content-type=application/json --cache-control="public, max-age=300"
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { FIQH_HALAL_GUIDE_REGISTRY } from '../../src/modules/tadabbur/halal-scanner/data/fiqhHalalGuideRegistry';
import {
  GOLDEN_BOYCOTT_BRANDS,
  GOLDEN_ECODE_ENTRIES,
} from '../../src/modules/tadabbur/halal-scanner/data/goldenSeedPack';
import type {
  BoycottAlternative,
  BoycottBrandRecord,
  ECodeEntry,
  ScannerPackV1,
} from '../../src/modules/tadabbur/halal-scanner/types/scanner.types';
import {
  importTechForPalestineCsvFile,
  isValidHttpsUrl,
} from './importTechForPalestineCsv';

export const MAX_PACK_GZIP_BYTES = Math.floor(1.2 * 1024 * 1024); // 1,258,291 bytes (1.2 MB)
export const STRICT_ECODE_REGEX = /^E\d{3,4}[A-Z]?$/;

export interface CompiledScannerPackV1 extends ScannerPackV1 {
  ingredientRules: ECodeEntry[];
  alternatives: Record<string, BoycottAlternative[]>;
}

export interface CompiledScannerManifest {
  schemaVersion: '1.0';
  packVersion: string;
  publishedAtIso: string;
  packFile: string;
  packGzipFile: string;
  sha256: string;
  gzipSha256: string;
  jsonBytes: number;
  gzipBytes: number;
  counts: {
    eCodes: number;
    ingredientRules: number;
    boycottCompanies: number;
    alternativeCategories: number;
  };
}

export interface BuildScannerPackOptions {
  shardsDir?: string;
  outDir?: string;
  packVersion?: string;
  publishedAtIso?: string;
  importTfpCsvPath?: string;
  /** When true, skips bundling GOLDEN_SCANNER_SEED_PACK defaults (useful for isolated shard tests). */
  skipSeedBase?: boolean;
}

export interface BuildScannerPackOutput {
  pack: CompiledScannerPackV1;
  manifest: CompiledScannerManifest;
  jsonPath: string;
  gzipPath: string;
  manifestPath: string;
}

/**
 * Authoritative Darul Ifta Ahlesunnat precedence locks.
 * Regardless of generic third-party shards, these rulings always take precedence.
 */
const DARUL_IFTA_PRECEDENCE_LOCKS: Readonly<Record<string, Partial<ECodeEntry>>> = {
  E407: {
    code: 'E407',
    verdict: 'HALAL',
    hanafiRuling: {
      en: 'Halal. Plant hydrocolloid extracted from edible red seaweed (Darul Ifta Ahlesunnat verified).',
      ur: 'حلال ہے۔ سمندری گھاس سے حاصل شدہ خالص نباتاتی جزو ہے (دارالافتاء اہلسنت)۔',
    },
    citationLabel: 'Darul Ifta Ahlesunnat · SANHA E407',
    citationUrl: 'https://www.daruliftaahlesunnat.net',
  },
};

function readJsonShards<T>(dirPath: string): T[] {
  if (!fs.existsSync(dirPath)) return [];
  const files = fs
    .readdirSync(dirPath)
    .filter((f) => f.endsWith('.json'))
    .sort();

  const items: T[] = [];
  for (const file of files) {
    const fullPath = path.join(dirPath, file);
    const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as T | T[];
    if (Array.isArray(parsed)) {
      items.push(...parsed);
    } else if (parsed && typeof parsed === 'object') {
      items.push(parsed);
    }
  }
  return items;
}

function readAlternativeShards(dirPath: string): Record<string, BoycottAlternative[]> {
  const merged: Record<string, BoycottAlternative[]> = {};
  if (!fs.existsSync(dirPath)) return merged;

  const files = fs
    .readdirSync(dirPath)
    .filter((f) => f.endsWith('.json'))
    .sort();

  for (const file of files) {
    const fullPath = path.join(dirPath, file);
    const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Record<
      string,
      BoycottAlternative[]
    >;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
    for (const [categoryId, list] of Object.entries(parsed)) {
      if (!Array.isArray(list)) continue;
      merged[categoryId] = dedupeAlternatives([...(merged[categoryId] ?? []), ...list]);
    }
  }

  return merged;
}

function dedupeAlternatives(items: BoycottAlternative[]): BoycottAlternative[] {
  const seen = new Set<string>();
  const out: BoycottAlternative[] = [];
  for (const item of items) {
    const key = `${item.region}:${item.name.trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function canonicalizeECode(code: string): string {
  return (code || '').trim().toUpperCase();
}

function isDarulIftaSource(entry: ECodeEntry): boolean {
  const label = (entry.citationLabel || '').toLowerCase();
  const url = (entry.citationUrl || '').toLowerCase();
  return label.includes('darul ifta') || url.includes('darulifta');
}

function seedAlternativesMap(
  brands: readonly BoycottBrandRecord[]
): Record<string, BoycottAlternative[]> {
  const map: Record<string, BoycottAlternative[]> = {};

  for (const brand of brands) {
    if (brand.alternatives && brand.alternatives.length > 0) {
      map[brand.defaultCategory] = dedupeAlternatives([
        ...(map[brand.defaultCategory] ?? []),
        ...brand.alternatives,
      ]);
    }
    if (brand.alternativesByCategory) {
      for (const [catId, list] of Object.entries(brand.alternativesByCategory)) {
        map[catId] = dedupeAlternatives([...(map[catId] ?? []), ...list]);
      }
    }
  }

  return map;
}

export function buildScannerPack(
  options: BuildScannerPackOptions = {}
): BuildScannerPackOutput {
  const defaultShardsDir = path.resolve(
    'src/modules/tadabbur/halal-scanner/data/shards'
  );
  const shardsDir = path.resolve(options.shardsDir ?? defaultShardsDir);
  const outDir = path.resolve(options.outDir ?? 'dist/halal-scanner');
  const packVersion = options.packVersion ?? '1.2.0';
  const publishedAtIso = options.publishedAtIso ?? new Date().toISOString();

  // 1. Seed base corpus (splitting strict E-codes vs named ingredient rules cleanly)
  const rawBaseECodes: ECodeEntry[] = options.skipSeedBase
    ? []
    : GOLDEN_ECODE_ENTRIES.filter((e) => /^E\d{3,4}[A-Z]?$/i.test(e.code));
  const rawBaseIngredientRules: ECodeEntry[] = options.skipSeedBase
    ? []
    : GOLDEN_ECODE_ENTRIES.filter((e) => !/^E\d{3,4}[A-Z]?$/i.test(e.code));
  const rawBaseBoycott: BoycottBrandRecord[] = options.skipSeedBase
    ? []
    : [...GOLDEN_BOYCOTT_BRANDS];

  // 2. Load modular shards
  const shardECodes = readJsonShards<ECodeEntry>(path.join(shardsDir, 'ecodes'));
  const shardIngredients = readJsonShards<ECodeEntry>(
    path.join(shardsDir, 'ingredients')
  );
  const shardBoycott = readJsonShards<BoycottBrandRecord>(
    path.join(shardsDir, 'boycott')
  );
  const shardAlternatives = readAlternativeShards(
    path.join(shardsDir, 'alternatives')
  );

  // 3. Optional TechForPalestine CSV import
  const csvBoycott = options.importTfpCsvPath
    ? importTechForPalestineCsvFile(options.importTfpCsvPath).records
    : [];

  // 4. Merge E-codes with strict format validation + Darul Ifta Ahlesunnat precedence
  const eCodeMap = new Map<string, ECodeEntry>();
  for (const incoming of [...rawBaseECodes, ...shardECodes]) {
    const canonicalCode = canonicalizeECode(incoming.code);
    if (!STRICT_ECODE_REGEX.test(canonicalCode)) {
      throw new Error(
        `[buildScannerPack] Invalid E-code format "${incoming.code}" (must match /^E\\d{3,4}[A-Z]?$/).`
      );
    }

    const citationUrl = incoming.citationUrl;
    if (!citationUrl || !isValidHttpsUrl(citationUrl)) {
      throw new Error(
        `[buildScannerPack] E-code "${canonicalCode}" is missing a valid https:// citationUrl.`
      );
    }

    const normalized: ECodeEntry = {
      ...incoming,
      code: canonicalCode,
    };

    const existing = eCodeMap.get(canonicalCode);
    if (existing && isDarulIftaSource(existing) && !isDarulIftaSource(normalized)) {
      // Preserve Darul Ifta Ahlesunnat ruling over generic third-party override
      continue;
    }

    eCodeMap.set(canonicalCode, normalized);
  }

  // Enforce immutable Darul Ifta Ahlesunnat precedence locks (e.g. E407 Carrageenan -> HALAL)
  for (const [lockedCode, lockPatch] of Object.entries(DARUL_IFTA_PRECEDENCE_LOCKS)) {
    const existing = eCodeMap.get(lockedCode);
    if (existing) {
      eCodeMap.set(lockedCode, {
        ...existing,
        ...lockPatch,
        code: lockedCode,
      });
    }
  }

  // 5. Merge named ingredient rules (PORK, ALCOHOL, RENNET, etc.)
  const ingredientMap = new Map<string, ECodeEntry>();
  for (const rule of [...rawBaseIngredientRules, ...shardIngredients]) {
    const key = (rule.code || '').trim().toUpperCase();
    if (!key) {
      throw new Error('[buildScannerPack] Ingredient rule is missing a code identifier.');
    }
    ingredientMap.set(key, { ...rule, code: key });
  }

  // 6. Merge alternatives catalog (base + shards)
  const alternativesMap: Record<string, BoycottAlternative[]> = {
    ...seedAlternativesMap(rawBaseBoycott),
  };
  for (const [catId, list] of Object.entries(shardAlternatives)) {
    alternativesMap[catId] = dedupeAlternatives([
      ...(alternativesMap[catId] ?? []),
      ...list,
    ]);
  }

  // 7. Merge boycott companies & enforce ZERO uncited claims
  const boycottMap = new Map<string, BoycottBrandRecord>();
  for (const company of [...rawBaseBoycott, ...shardBoycott, ...csvBoycott]) {
    const proofSources = company.proofSources ?? [];
    if (
      proofSources.length === 0 ||
      proofSources.some((src) => !isValidHttpsUrl(src.url))
    ) {
      throw new Error(
        `[buildScannerPack] Boycott entry "${company.brandName || company.id}" lacks valid https:// proofSources (zero uncited claims gate).`
      );
    }

    // Backfill alternatives from unified category catalog if imported company has empty array
    const resolvedAlts =
      company.alternatives && company.alternatives.length > 0
        ? company.alternatives
        : alternativesMap[company.defaultCategory] ?? [];

    boycottMap.set(company.id, {
      ...company,
      alternatives: resolvedAlts,
    });
  }

  // Deterministic ordering
  const sortedECodes = Array.from(eCodeMap.values()).sort((a, b) =>
    a.code.localeCompare(b.code, 'en', { numeric: true })
  );
  const sortedIngredients = Array.from(ingredientMap.values()).sort((a, b) =>
    a.code.localeCompare(b.code, 'en')
  );
  const sortedBoycott = Array.from(boycottMap.values()).sort((a, b) =>
    a.id.localeCompare(b.id, 'en')
  );
  const sortedAlternatives: Record<string, BoycottAlternative[]> = {};
  for (const key of Object.keys(alternativesMap).sort()) {
    sortedAlternatives[key] = alternativesMap[key];
  }

  const pack: CompiledScannerPackV1 = {
    schemaVersion: '1.0',
    version: packVersion,
    publishedAtIso,
    eCodes: sortedECodes,
    ingredientRules: sortedIngredients,
    boycottBrands: sortedBoycott,
    alternatives: sortedAlternatives,
    fiqhGuides: [...FIQH_HALAL_GUIDE_REGISTRY],
  };

  // Emit deterministic minified JSON + level-9 gzip
  const minifiedJson = JSON.stringify(pack);
  const jsonBuffer = Buffer.from(minifiedJson, 'utf8');
  const gzipBuffer = zlib.gzipSync(jsonBuffer, { level: 9 });

  if (gzipBuffer.byteLength > MAX_PACK_GZIP_BYTES) {
    throw new Error(
      `[buildScannerPack] Gzipped pack size (${gzipBuffer.byteLength} bytes) exceeds 1.2 MB release cap (${MAX_PACK_GZIP_BYTES} bytes).`
    );
  }

  const sha256 = crypto.createHash('sha256').update(jsonBuffer).digest('hex');
  const gzipSha256 = crypto.createHash('sha256').update(gzipBuffer).digest('hex');

  const manifest: CompiledScannerManifest = {
    schemaVersion: '1.0',
    packVersion,
    publishedAtIso,
    packFile: 'halal_boycott_pack_v1.json',
    packGzipFile: 'halal_boycott_pack_v1.json.gz',
    sha256,
    gzipSha256,
    jsonBytes: jsonBuffer.byteLength,
    gzipBytes: gzipBuffer.byteLength,
    counts: {
      eCodes: sortedECodes.length,
      ingredientRules: sortedIngredients.length,
      boycottCompanies: sortedBoycott.length,
      alternativeCategories: Object.keys(sortedAlternatives).length,
    },
  };

  fs.mkdirSync(outDir, { recursive: true });
  const jsonPath = path.join(outDir, 'halal_boycott_pack_v1.json');
  const gzipPath = path.join(outDir, 'halal_boycott_pack_v1.json.gz');
  const manifestPath = path.join(outDir, 'halal_boycott_manifest.json');

  fs.writeFileSync(jsonPath, jsonBuffer);
  fs.writeFileSync(gzipPath, gzipBuffer);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  return {
    pack,
    manifest,
    jsonPath,
    gzipPath,
    manifestPath,
  };
}

function runCli(): void {
  const args = process.argv.slice(2);
  const getArg = (flag: string): string | undefined => {
    const idx = args.indexOf(flag);
    return idx !== -1 ? args[idx + 1] : undefined;
  };

  const result = buildScannerPack({
    shardsDir: getArg('--shards-dir'),
    outDir: getArg('--out-dir'),
    packVersion: getArg('--version'),
    importTfpCsvPath: getArg('--import-tfp-csv'),
  });

  console.log(
    `[buildScannerPack] Built v${result.manifest.packVersion} -> ${result.manifest.counts.eCodes} E-codes, ${result.manifest.counts.ingredientRules} ingredient rules, ${result.manifest.counts.boycottCompanies} boycott companies, ${result.manifest.counts.alternativeCategories} alternative categories.`
  );
  console.log(
    `[buildScannerPack] JSON: ${result.manifest.jsonBytes} B | GZIP: ${result.manifest.gzipBytes} B (cap ${MAX_PACK_GZIP_BYTES} B) | SHA-256: ${result.manifest.sha256}`
  );
}

const isMainModule =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  runCli();
}
