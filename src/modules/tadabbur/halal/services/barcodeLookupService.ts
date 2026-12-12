/**
 * Taffarus Tadabbur — Feature #3: Offline-First Barcode & OpenFoodFacts Lookup Service
 *
 * Resolution Order:
 * 1. Validate GS1 barcode check digit (EAN-8, UPC-A, EAN-13, GTIN-14).
 * 2. Check local IndexedDB `scan_history` cache FIRST (instant Airplane-Mode hit).
 * 3. When online, query OpenFoodFacts v2 product API with clean timeout & minimal fields.
 * 4. Run pure Hanafi `analyzeIngredientsText()` + `detectCertifiersFromLabels()` locally.
 * 5. Persist result to offline `scan_history` so subsequent lookups work 100% offline.
 * 6. Never throws on network/offline failure — returns a structured `BarcodeLookupResponse`.
 */

import {
  analyzeIngredientsText,
  detectCertifiersFromLabels,
  validateBarcode,
} from '../engine/ingredientAnalyzer';
import { HalalStorageAdapter } from '../storage/halalDb';
import {
  AdditiveRecord,
  HalalCertifierRecord,
  ScannedProductRecord,
} from '../types/halal.types';

export const DEFAULT_OPENFOODFACTS_API_BASE = 'https://world.openfoodfacts.org/api/v2/product';

export interface OpenFoodFactsProductPayload {
  status?: number;
  code?: string;
  product?: {
    product_name?: string;
    product_name_en?: string;
    brands?: string;
    ingredients_text?: string;
    ingredients_text_en?: string;
    additives_tags?: string[];
    labels_tags?: string[];
    labels?: string;
    image_front_small_url?: string;
  };
}

export type BarcodeLookupStatus =
  | 'found_local_cache'
  | 'found_remote'
  | 'not_found'
  | 'invalid_barcode'
  | 'offline_cache_miss'
  | 'remote_error';

export interface BarcodeLookupResponse {
  status: BarcodeLookupStatus;
  barcode: string;
  record: ScannedProductRecord | null;
  errorMessage?: string;
}

export interface BarcodeLookupServiceOptions {
  storage?: HalalStorageAdapter;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function buildIngredientsPayloadFromOff(
  product: NonNullable<OpenFoodFactsProductPayload['product']>
): string {
  const baseText = (product.ingredients_text_en || product.ingredients_text || '').trim();
  const additiveCodes = (product.additives_tags || [])
    .map((tag) => tag.replace(/^[a-z]{2}:/i, '').toUpperCase())
    .filter((code) => /^E\d{3,4}[A-Z]?$/i.test(code));

  if (!additiveCodes.length) {
    return baseText;
  }

  // Append any structured OpenFoodFacts additive tags not already present in raw ingredients text
  const lowerBase = baseText.toLowerCase();
  const missingCodes = additiveCodes.filter((code) => !lowerBase.includes(code.toLowerCase()));
  if (!missingCodes.length) {
    return baseText;
  }

  return baseText
    ? `${baseText}, Additives (${missingCodes.join(', ')})`
    : `Additives (${missingCodes.join(', ')})`;
}

export class BarcodeLookupService {
  private readonly storage?: HalalStorageAdapter;
  private readonly apiBaseUrl: string;
  private readonly fetchImpl?: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: BarcodeLookupServiceOptions = {}) {
    this.storage = options.storage;
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_OPENFOODFACTS_API_BASE).replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl;
    this.timeoutMs = options.timeoutMs ?? 8_000;
  }

  /**
   * Analyzes manually typed/pasted/OCR ingredients and optionally saves to offline scan history.
   */
  async analyzeManualIngredients(params: {
    ingredientsRaw: string;
    productName?: string;
    brand?: string;
    labels?: string[];
    additives: readonly AdditiveRecord[];
    certifiers: readonly HalalCertifierRecord[];
    saveToHistory?: boolean;
  }): Promise<ScannedProductRecord> {
    const analysis = analyzeIngredientsText(params.ingredientsRaw, params.additives);
    const detectedCertifiers = detectCertifiersFromLabels(
      params.labels ?? [params.ingredientsRaw],
      params.certifiers
    );

    const record: ScannedProductRecord = {
      id: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      barcode: null,
      productName: params.productName?.trim() || 'Manual Ingredient Scan',
      brand: params.brand?.trim() || undefined,
      ingredientsRaw: params.ingredientsRaw,
      detectedCertifiers,
      analysis,
      source: 'manual_ingredients',
      scannedAtIso: new Date().toISOString(),
    };

    if (params.saveToHistory !== false && this.storage) {
      try {
        await this.storage.upsertScanRecord(record);
      } catch {
        // Never fail pure analysis if storage quota is full
      }
    }

    return record;
  }

  /**
   * Offline-first barcode lookup:
   * 1) Validates GS1 check digit.
   * 2) Returns local cached product immediately if present (and optionally re-analyzes against latest pack).
   * 3) Queries OpenFoodFacts v2 API when online, runs local Hanafi analyzer, and caches result.
   */
  async lookupBarcode(params: {
    rawBarcode: string;
    additives: readonly AdditiveRecord[];
    certifiers: readonly HalalCertifierRecord[];
    forceRefresh?: boolean;
  }): Promise<BarcodeLookupResponse> {
    const validation = validateBarcode(params.rawBarcode);
    if (!validation.valid) {
      return {
        status: 'invalid_barcode',
        barcode: validation.normalized,
        record: null,
        errorMessage: validation.errorReason ?? 'Invalid barcode.',
      };
    }

    const barcode = validation.normalized;

    // 1. Check offline local cache first
    if (!params.forceRefresh && this.storage) {
      try {
        const cached = await this.storage.findCachedProductByBarcode(barcode);
        if (cached) {
          // Re-run analysis against the currently active Hanafi pack so upgraded rulings immediately apply
          const refreshedAnalysis = analyzeIngredientsText(cached.ingredientsRaw, params.additives);
          const refreshedRecord: ScannedProductRecord = {
            ...cached,
            analysis: refreshedAnalysis,
            source: 'local_cache',
          };
          return {
            status: 'found_local_cache',
            barcode,
            record: refreshedRecord,
          };
        }
      } catch {
        // Continue to network lookup if cache read fails
      }
    }

    // 2. Online OpenFoodFacts v2 lookup
    const fn = this.fetchImpl ?? globalThis.fetch;
    if (typeof fn !== 'function') {
      return {
        status: 'offline_cache_miss',
        barcode,
        record: null,
        errorMessage: 'Offline — barcode not in local cache and network fetch is unavailable.',
      };
    }

    const fields =
      'product_name,product_name_en,brands,ingredients_text,ingredients_text_en,additives_tags,labels_tags,labels,image_front_small_url';
    const url = `${this.apiBaseUrl}/${encodeURIComponent(barcode)}.json?fields=${encodeURIComponent(fields)}`;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer =
      controller && this.timeoutMs > 0
        ? setTimeout(() => controller.abort(), this.timeoutMs)
        : null;

    let response: Response;
    try {
      response = await fn(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        signal: controller?.signal,
      });
    } catch (err) {
      return {
        status: 'offline_cache_miss',
        barcode,
        record: null,
        errorMessage:
          err instanceof Error
            ? `Offline or network unavailable (${err.message}). Scan ingredients manually instead.`
            : 'Offline or network unavailable.',
      };
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }

    if (response.status === 404) {
      return {
        status: 'not_found',
        barcode,
        record: null,
        errorMessage: 'Product not found in OpenFoodFacts database. Enter ingredients manually.',
      };
    }

    if (!response.ok) {
      return {
        status: 'remote_error',
        barcode,
        record: null,
        errorMessage: `Product lookup failed (HTTP ${response.status}).`,
      };
    }

    let payload: OpenFoodFactsProductPayload;
    try {
      payload = (await response.json()) as OpenFoodFactsProductPayload;
    } catch {
      return {
        status: 'remote_error',
        barcode,
        record: null,
        errorMessage: 'Malformed JSON from product database.',
      };
    }

    if (payload.status === 0 || !payload.product) {
      return {
        status: 'not_found',
        barcode,
        record: null,
        errorMessage: 'Product not found in OpenFoodFacts database.',
      };
    }

    const product = payload.product;
    const ingredientsRaw = buildIngredientsPayloadFromOff(product);
    const analysis = analyzeIngredientsText(ingredientsRaw, params.additives);

    const labelList: string[] = [
      ...(product.labels_tags ?? []),
      ...(product.labels ? product.labels.split(',').map((s) => s.trim()) : []),
    ].filter(Boolean);
    const detectedCertifiers = detectCertifiersFromLabels(labelList, params.certifiers);

    const record: ScannedProductRecord = {
      id: `barcode_${barcode}`,
      barcode,
      productName: (product.product_name_en || product.product_name || `Product ${barcode}`).trim(),
      brand: product.brands?.trim() || undefined,
      ingredientsRaw,
      detectedCertifiers,
      analysis,
      source: 'openfoodfacts',
      scannedAtIso: new Date().toISOString(),
      imageUrl: product.image_front_small_url || undefined,
    };

    if (this.storage) {
      try {
        await this.storage.upsertScanRecord(record);
      } catch {
        // Ignore storage write errors
      }
    }

    return {
      status: 'found_remote',
      barcode,
      record,
    };
  }
}
