/**
 * Lawaih Tadabbur — Feature #3, Phase 4: TechForPalestine CSV Importer & Normalizer CLI
 *
 * Parses `TechForPalestine/boycott-israeli-consumer-goods-dataset/output/csv/brands.csv`,
 * maps industries deterministically into Lawaih's `BoycottCategoryId` enum, normalizes aliases,
 * and strictly drops any malformed row or row lacking a verified `https://` citation URL.
 *
 * Usage:
 *   npx tsx scripts/halal-scanner/importTechForPalestineCsv.ts <path-to-brands.csv> [--out <out.json>]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  BoycottBrandRecord,
  BoycottMacroCategory,
  BoycottProofSource,
  BoycottTieType,
} from '../../src/modules/tadabbur/halal-scanner/types/scanner.types';

export enum BoycottCategoryId {
  COLA_SODA = 'cola_soda',
  POTATO_CHIPS = 'potato_chips',
  BOTTLED_WATER = 'bottled_water',
  JUICES = 'juices',
  DAIRY_COFFEE = 'dairy_coffee',
  HOUSEHOLD_CARE = 'household_care',
  COSMETICS_CARE = 'cosmetics_care',
  TECH_HARDWARE = 'tech_hardware',
  APPAREL_FASHION = 'apparel_fashion',
  FAST_FOOD = 'fast_food',
  TRAVEL_FINANCE = 'travel_finance',
}

export interface SkippedCsvRow {
  rowNumber: number;
  rawBrand: string;
  reason: string;
}

export interface CsvImportResult {
  records: BoycottBrandRecord[];
  skippedRows: SkippedCsvRow[];
  totalRowsParsed: number;
}

export function isValidHttpsUrl(raw: string): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed.startsWith('https://')) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

export function extractValidHttpsUrls(rawField: string): string[] {
  if (!rawField) return [];
  const candidates = rawField
    .split(/[\s,;|]+/)
    .map((token) => token.trim().replace(/^[([{"']+|[)\]}"'.,;]+$/g, ''))
    .filter(Boolean);

  const unique = new Set<string>();
  for (const url of candidates) {
    if (isValidHttpsUrl(url)) {
      unique.add(url);
    }
  }
  return Array.from(unique);
}

/**
 * Dependency-free RFC-4180 compliant CSV parser handling quoted fields,
 * embedded commas, escaped quotes (""), and CRLF/LF line breaks.
 */
export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const normalized = (csvText || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];

    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (normalized[i + 1] === '\n') i++;
      row.push(field.trim());
      field = '';
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
    } else if (ch === '\n') {
      row.push(field.trim());
      field = '';
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  // Handle unclosed quote gracefully by flushing remaining buffered row
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) {
      rows.push(row);
    }
  }

  return rows;
}

export function mapIndustryToBoycottCategory(rawCategoryText: string): {
  categoryId: BoycottCategoryId;
  macroCategory: BoycottMacroCategory;
  categoryLabel: string;
} {
  const norm = (rawCategoryText || '').toLowerCase();

  if (/\b(chip|snack|crisp|biscuit|cracker|savory)\b/.test(norm)) {
    return {
      categoryId: BoycottCategoryId.POTATO_CHIPS,
      macroCategory: 'Food & Drinks',
      categoryLabel: 'Snacks & Chips',
    };
  }
  if (/\b(water|mineral water|spring water)\b/.test(norm)) {
    return {
      categoryId: BoycottCategoryId.BOTTLED_WATER,
      macroCategory: 'Food & Drinks',
      categoryLabel: 'Bottled Water',
    };
  }
  if (/\b(juice|nectar|fruit drink)\b/.test(norm)) {
    return {
      categoryId: BoycottCategoryId.JUICES,
      macroCategory: 'Food & Drinks',
      categoryLabel: 'Juices & Drinks',
    };
  }
  if (/\b(soda|cola|soft drink|beverage|drink|energy drink)\b/.test(norm)) {
    return {
      categoryId: BoycottCategoryId.COLA_SODA,
      macroCategory: 'Food & Drinks',
      categoryLabel: 'Soft Drinks & Beverages',
    };
  }
  if (/\b(fast food|restaurant|cafe|coffee shop|burger|pizza|chicken|qsr)\b/.test(norm)) {
    return {
      categoryId: BoycottCategoryId.FAST_FOOD,
      macroCategory: 'Fast Food',
      categoryLabel: 'Fast Food & Cafés',
    };
  }
  if (/\b(cosmetic|beauty|skincare|makeup|perfume|fragrance|shampoo|personal care)\b/.test(norm)) {
    return {
      categoryId: BoycottCategoryId.COSMETICS_CARE,
      macroCategory: 'Household',
      categoryLabel: 'Beauty & Personal Care',
    };
  }
  if (/\b(household|cleaning|detergent|soap|hygiene|fmcg|consumer goods)\b/.test(norm)) {
    return {
      categoryId: BoycottCategoryId.HOUSEHOLD_CARE,
      macroCategory: 'Household',
      categoryLabel: 'Household & Personal Care',
    };
  }
  if (/\b(tech|software|hardware|semiconductor|chip|electronics|cloud|computer|ai|phone|cyber)\b/.test(norm)) {
    return {
      categoryId: BoycottCategoryId.TECH_HARDWARE,
      macroCategory: 'Tech',
      categoryLabel: 'Technology & Hardware',
    };
  }
  if (/\b(apparel|fashion|clothing|footwear|sportswear|shoes|retail|garment)\b/.test(norm)) {
    return {
      categoryId: BoycottCategoryId.APPAREL_FASHION,
      macroCategory: 'Apparel',
      categoryLabel: 'Fashion & Sportswear',
    };
  }
  if (/\b(travel|hotel|booking|airline|finance|bank|insurance|payment|tourism)\b/.test(norm)) {
    return {
      categoryId: BoycottCategoryId.TRAVEL_FINANCE,
      macroCategory: 'Travel & Finance',
      categoryLabel: 'Travel & Financial Services',
    };
  }

  return {
    categoryId: BoycottCategoryId.DAIRY_COFFEE,
    macroCategory: 'Food & Drinks',
    categoryLabel: 'Food, Dairy & Consumer Goods',
  };
}

function inferTieType(reasonText: string, tagsText: string): BoycottTieType {
  const combined = `${reasonText} ${tagsText}`.toLowerCase();
  if (/\b(bds|priority|targeted)\b/.test(combined)) return 'BDS Priority';
  if (/\b(headquarter|israeli company|founded in israel|tel aviv|jerusalem)\b/.test(combined)) {
    return 'Israeli HQ';
  }
  if (/\b(factory|plant|settlement|atarot|migdal|manufacturing)\b/.test(combined)) {
    return 'Direct Factory';
  }
  if (/\b(r&d|research|acquir|acquisition|invest|startup|lab)\b/.test(combined)) {
    return 'R&D / Acquisition';
  }
  return 'Supply Chain';
}

function slugifyId(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function buildNormalizedAliases(brand: string, parent: string, rawAliases: string): string[] {
  const set = new Set<string>();
  const add = (val: string) => {
    const clean = val.trim();
    if (!clean) return;
    set.add(clean.toLowerCase());
    const stripped = clean
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    if (stripped) set.add(stripped);
  };

  add(brand);
  if (parent) add(parent);
  if (rawAliases) {
    for (const part of rawAliases.split(/[|;,/]+/)) {
      add(part);
    }
  }

  return Array.from(set).sort();
}

function findColumnIndex(headers: string[], candidates: readonly string[]): number {
  const normalizedHeaders = headers.map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  for (const cand of candidates) {
    const idx = normalizedHeaders.indexOf(cand);
    if (idx !== -1) return idx;
  }
  return -1;
}

export function importTechForPalestineCsvText(csvText: string): CsvImportResult {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return { records: [], skippedRows: [], totalRowsParsed: 0 };
  }

  const headers = rows[0];
  const brandIdx = findColumnIndex(headers, ['name', 'brand', 'brand_name', 'company']);
  const parentIdx = findColumnIndex(headers, ['parent', 'parent_company', 'parent_name', 'owner']);
  const aliasesIdx = findColumnIndex(headers, ['aliases', 'alt_names', 'sub_brands', 'brands']);
  const reasonIdx = findColumnIndex(headers, ['reason', 'description', 'summary', 'why']);
  const proofIdx = findColumnIndex(headers, ['proof', 'proof_url', 'proof_urls', 'source', 'sources', 'link', 'url']);
  const categoryIdx = findColumnIndex(headers, ['category', 'categories', 'industry', 'sector', 'tags']);

  if (brandIdx === -1 || proofIdx === -1) {
    return {
      records: [],
      skippedRows: [
        {
          rowNumber: 1,
          rawBrand: '<HEADER>',
          reason: 'Missing required CSV columns (name/brand and proof/source URL).',
        },
      ],
      totalRowsParsed: 0,
    };
  }

  const records: BoycottBrandRecord[] = [];
  const skippedRows: SkippedCsvRow[] = [];
  const seenIds = new Set<string>();

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const rowNumber = i + 1;

    if (row.length < Math.max(brandIdx, proofIdx) + 1) {
      skippedRows.push({
        rowNumber,
        rawBrand: row[brandIdx] || '',
        reason: 'Malformed CSV row with insufficient columns.',
      });
      continue;
    }

    const brandName = (row[brandIdx] || '').trim();
    if (!brandName) {
      skippedRows.push({
        rowNumber,
        rawBrand: '',
        reason: 'Missing brand name.',
      });
      continue;
    }

    const proofUrls = extractValidHttpsUrls(row[proofIdx] || '');
    if (proofUrls.length === 0) {
      skippedRows.push({
        rowNumber,
        rawBrand: brandName,
        reason: 'Missing or invalid https:// proof citation URL (zero uncited claims policy).',
      });
      continue;
    }

    const reasonEn =
      (reasonIdx >= 0 ? row[reasonIdx] : '').trim() ||
      'Documented commercial or corporate ties listed in verified dataset.';
    const parentName =
      (parentIdx >= 0 ? row[parentIdx] : '').trim() || brandName;
    const rawAliases = aliasesIdx >= 0 ? row[aliasesIdx] : '';
    const rawCategory = categoryIdx >= 0 ? row[categoryIdx] : '';

    const mapped = mapIndustryToBoycottCategory(rawCategory);
    const idBase = slugifyId(brandName);
    if (!idBase) {
      skippedRows.push({
        rowNumber,
        rawBrand: brandName,
        reason: 'Could not derive valid slug ID from brand name.',
      });
      continue;
    }

    if (seenIds.has(idBase)) {
      skippedRows.push({
        rowNumber,
        rawBrand: brandName,
        reason: `Duplicate brand ID "${idBase}".`,
      });
      continue;
    }
    seenIds.add(idBase);

    const proofSources: BoycottProofSource[] = proofUrls.map((url) => {
      let hostLabel = 'Verified Source';
      try {
        hostLabel = new URL(url).hostname.replace(/^www\./, '');
      } catch {
        // Keep default label
      }
      return { label: hostLabel, url };
    });

    records.push({
      id: idBase,
      brandName,
      parentName,
      parentCompany: parentName,
      aliases: buildNormalizedAliases(brandName, parentName, rawAliases),
      category: mapped.categoryLabel,
      macroCategory: mapped.macroCategory,
      defaultCategory: mapped.categoryId,
      tieType: inferTieType(reasonEn, rawCategory),
      reason: {
        en: reasonEn,
        ur: `${brandName} (${parentName}): مصدقہ کارپوریٹ بائیکاٹ ڈیٹابیس میں درج ہے — تفصیل اور حوالہ جات دیکھیں۔`,
      },
      proofSources,
      alternatives: [],
    });
  }

  return {
    records,
    skippedRows,
    totalRowsParsed: rows.length - 1,
  };
}

export function importTechForPalestineCsvFile(filePath: string): CsvImportResult {
  const absPath = path.resolve(filePath);
  const csvText = fs.readFileSync(absPath, 'utf8');
  return importTechForPalestineCsvText(csvText);
}

function runCli(): void {
  const args = process.argv.slice(2);
  const csvPath = args[0];
  if (!csvPath) {
    console.error(
      'Usage: npx tsx scripts/halal-scanner/importTechForPalestineCsv.ts <brands.csv> [--out <out.json>]'
    );
    process.exit(1);
  }

  const outFlagIdx = args.indexOf('--out');
  const outPath = outFlagIdx !== -1 ? args[outFlagIdx + 1] : null;

  const result = importTechForPalestineCsvFile(csvPath);
  console.log(
    `[importTechForPalestineCsv] Parsed ${result.totalRowsParsed} rows -> ${result.records.length} valid cited records, ${result.skippedRows.length} skipped.`
  );

  for (const skipped of result.skippedRows) {
    console.warn(
      `  [SKIP row ${skipped.rowNumber}] ${skipped.rawBrand || '<empty>'}: ${skipped.reason}`
    );
  }

  if (outPath) {
    const absOut = path.resolve(outPath);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, JSON.stringify(result.records, null, 2) + '\n', 'utf8');
    console.log(`[importTechForPalestineCsv] Wrote ${result.records.length} records to ${absOut}`);
  }
}

const isMainModule =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  runCli();
}
