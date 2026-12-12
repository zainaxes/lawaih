/**
 * Taffarus Tadabbur — Open Food Facts Raw v2 Lookup Client
 *
 * Fetches raw product metadata (name, brand, ingredients_text, additives_tags, labels_tags)
 * and NEVER trusts third-party Halal verdicts — all rulings pass through Taffarus's local Hanafi engine.
 */

import type {
  OpenFoodFactsLookupResult,
  OpenFoodFactsProduct,
} from '../types/scanner.types';

const OFF_API_BASE = 'https://world.openfoodfacts.org/api/v2/product';
const DEFAULT_TIMEOUT_MS = 6500;

export interface OpenFoodFactsClientOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export async function lookupBarcodeOpenFoodFacts(
  rawBarcode: string,
  options: OpenFoodFactsClientOptions = {}
): Promise<OpenFoodFactsLookupResult> {
  const barcode = rawBarcode.replace(/\D+/g, '').trim();
  if (!barcode) {
    return { status: 'NOT_FOUND', barcode: rawBarcode };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      status: 'OFFLINE_OR_ERROR',
      barcode,
      message: 'Offline mode — scan ingredients directly with Camera OCR or paste manually.',
    };
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return {
      status: 'OFFLINE_OR_ERROR',
      barcode,
      message: 'Network fetch unavailable.',
    };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId =
    controller &&
    setTimeout(() => {
      controller.abort();
    }, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  try {
    const fields = [
      'product_name',
      'product_name_en',
      'brands',
      'ingredients_text',
      'ingredients_text_en',
      'additives_tags',
      'labels_tags',
      'categories_tags',
      'image_front_small_url',
    ].join(',');

    const url = `${OFF_API_BASE}/${encodeURIComponent(barcode)}.json?fields=${fields}`;
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });

    if (res.status === 404) {
      return { status: 'NOT_FOUND', barcode };
    }

    if (!res.ok) {
      return {
        status: 'OFFLINE_OR_ERROR',
        barcode,
        message: `Lookup failed (${res.status})`,
      };
    }

    const payload = (await res.json()) as {
      status?: number;
      product?: Record<string, unknown>;
    };

    if (payload.status !== 1 || !payload.product) {
      return { status: 'NOT_FOUND', barcode };
    }

    const p = payload.product;
    const product: OpenFoodFactsProduct = {
      barcode,
      productName: String(p.product_name_en || p.product_name || `Product ${barcode}`).trim(),
      brand: String(p.brands || '').split(',')[0].trim(),
      ingredientsText: String(p.ingredients_text_en || p.ingredients_text || '').trim(),
      additivesTags: Array.isArray(p.additives_tags)
        ? p.additives_tags.map((t) => String(t))
        : [],
      labelsTags: Array.isArray(p.labels_tags)
        ? p.labels_tags.map((t) => String(t))
        : [],
      categoriesTags: Array.isArray(p.categories_tags)
        ? p.categories_tags.map((t) => String(t))
        : [],
      imageUrl:
        typeof p.image_front_small_url === 'string' && p.image_front_small_url.startsWith('https://')
          ? p.image_front_small_url
          : undefined,
    };

    return { status: 'FOUND', product };
  } catch (err) {
    return {
      status: 'OFFLINE_OR_ERROR',
      barcode,
      message: err instanceof Error ? err.message : 'Network error',
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}
