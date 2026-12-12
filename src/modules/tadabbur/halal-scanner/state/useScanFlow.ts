/**
 * Taffarus Tadabbur — Deterministic Dual-Mode Scan Flow State Machine
 *
 * Orchestrates:
 * 1. Layer 1 GS1 729 offline short-circuit (<1ms, zero network calls)
 * 2. Offline Scan History cache lookup
 * 3. Open Food Facts raw lookup -> Local Hanafi + Boycott evaluation
 * 4. Local-Product Camera OCR / Manual Paste fallback
 * 5. Automatic persistence into 50-item Offline Scan History
 */

import { useCallback, useEffect, useState } from 'react';
import { GOLDEN_SCANNER_SEED_PACK } from '../data/goldenSeedPack';
import { evaluateBoycott, isIsraeliBarcode729 } from '../engines/boycottEngine';
import { evaluateHanafiHalal } from '../engines/hanafiHalalEngine';
import {
  lookupBarcodeOpenFoodFacts,
  type OpenFoodFactsClientOptions,
} from '../services/openFoodFactsClient';
import {
  createDefaultScannerStorage,
  type ScannerStorageAdapter,
} from '../storage/scannerDb';
import type {
  DualScanEvaluation,
  ScanFlowState,
  ScannerPackV1,
} from '../types/scanner.types';

export interface ResolveBarcodeParams {
  barcode: string;
  pack: ScannerPackV1;
  storage: ScannerStorageAdapter;
  offOptions?: OpenFoodFactsClientOptions;
}

export type ResolveBarcodeOutcome =
  | { kind: 'RESULT'; evaluation: DualScanEvaluation; fromHistoryCache: boolean }
  | { kind: 'NOT_FOUND_FALLBACK'; barcode: string; message: string };

function makeScanId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Pure async resolver (independently unit-testable without React DOM).
 */
export async function resolveBarcodeScan({
  barcode,
  pack,
  storage,
  offOptions,
}: ResolveBarcodeParams): Promise<ResolveBarcodeOutcome> {
  const cleanBarcode = barcode.replace(/[\s-]+/g, '').trim();
  const nowIso = new Date().toISOString();

  // Layer 1: GS1 Israel prefix 729 short-circuits offline in <1ms with zero fetch calls
  if (isIsraeliBarcode729(cleanBarcode)) {
    const boycott = evaluateBoycott({ barcode: cleanBarcode }, pack.boycottBrands);
    const halal = evaluateHanafiHalal({ ingredientsText: '' }, pack.eCodes);
    const evaluation: DualScanEvaluation = {
      id: makeScanId('scan729'),
      barcode: cleanBarcode,
      productName: `Barcode ${cleanBarcode}`,
      brand: 'GS1 Israel (729)',
      source: 'barcode_729_offline',
      halal,
      boycott,
      scannedAtIso: nowIso,
    };
    await storage.saveScanHistory(evaluation);
    return { kind: 'RESULT', evaluation, fromHistoryCache: false };
  }

  // Check offline 50-item history cache first
  const cached = await storage.findHistoryByBarcode(cleanBarcode);
  if (cached) {
    return { kind: 'RESULT', evaluation: cached, fromHistoryCache: true };
  }

  // Query raw Open Food Facts v2 metadata
  const offResult = await lookupBarcodeOpenFoodFacts(cleanBarcode, offOptions);
  if (offResult.status === 'FOUND') {
    const { product } = offResult;
    const halal = evaluateHanafiHalal(
      {
        ingredientsText: product.ingredientsText,
        additivesTags: product.additivesTags,
        labelsTags: product.labelsTags,
      },
      pack.eCodes
    );
    const boycott = evaluateBoycott(
      {
        barcode: product.barcode,
        brand: product.brand,
        productName: product.productName,
        categoriesTags: product.categoriesTags,
      },
      pack.boycottBrands
    );

    const evaluation: DualScanEvaluation = {
      id: makeScanId('scan'),
      barcode: product.barcode,
      productName: product.productName,
      brand: product.brand,
      imageUrl: product.imageUrl,
      source: 'barcode_off',
      halal,
      boycott,
      scannedAtIso: nowIso,
    };
    await storage.saveScanHistory(evaluation);
    return { kind: 'RESULT', evaluation, fromHistoryCache: false };
  }

  return {
    kind: 'NOT_FOUND_FALLBACK',
    barcode: cleanBarcode,
    message:
      offResult.status === 'OFFLINE_OR_ERROR'
        ? offResult.message
        : 'Barcode not found in global catalog — scan the back ingredients label or type/paste below.',
  };
}

/**
 * Pure manual/OCR evaluation helper (100% offline, <5ms).
 */
export async function resolveManualOrOcrEvaluation(params: {
  barcode?: string | null;
  productName?: string;
  brand?: string;
  ingredientsText: string;
  source: 'ocr_label' | 'manual_entry';
  pack: ScannerPackV1;
  storage: ScannerStorageAdapter;
}): Promise<DualScanEvaluation> {
  const halal = evaluateHanafiHalal(
    { ingredientsText: params.ingredientsText },
    params.pack.eCodes
  );
  const boycott = evaluateBoycott(
    {
      barcode: params.barcode,
      brand: params.brand,
      productName: params.productName,
    },
    params.pack.boycottBrands
  );

  const evaluation: DualScanEvaluation = {
    id: makeScanId(params.source === 'ocr_label' ? 'ocr' : 'manual'),
    barcode: params.barcode ? params.barcode.replace(/[\s-]+/g, '').trim() : null,
    productName:
      params.productName?.trim() ||
      (params.brand?.trim() ? `${params.brand.trim()} Product` : 'Scanned Ingredients'),
    brand: params.brand?.trim() || '',
    source: params.source,
    halal,
    boycott,
    scannedAtIso: new Date().toISOString(),
  };

  await params.storage.saveScanHistory(evaluation);
  return evaluation;
}

export interface UseScanFlowOptions {
  pack?: ScannerPackV1;
  storage?: ScannerStorageAdapter;
  offOptions?: OpenFoodFactsClientOptions;
}

export function useScanFlow(options: UseScanFlowOptions = {}) {
  const pack = options.pack ?? GOLDEN_SCANNER_SEED_PACK;
  const [storage] = useState<ScannerStorageAdapter>(
    () => options.storage ?? createDefaultScannerStorage()
  );

  const [flowState, setFlowState] = useState<ScanFlowState>('SCANNING');
  const [activeResult, setActiveResult] = useState<DualScanEvaluation | null>(null);
  const [fallbackBarcode, setFallbackBarcode] = useState<string>('');
  const [fallbackMessage, setFallbackMessage] = useState<string>('');
  const [history, setHistory] = useState<DualScanEvaluation[]>([]);

  const refreshHistory = useCallback(async () => {
    try {
      const items = await storage.readScanHistory();
      setHistory(items);
    } catch {
      setHistory([]);
    }
  }, [storage]);

  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  const handleBarcodeScanned = useCallback(
    async (barcode: string) => {
      setFlowState('LOOKING_UP');
      const outcome = await resolveBarcodeScan({
        barcode,
        pack,
        storage,
        offOptions: options.offOptions,
      });

      if (outcome.kind === 'RESULT') {
        setActiveResult(outcome.evaluation);
        setFlowState('RESULT_READY');
        await refreshHistory();
      } else {
        setFallbackBarcode(outcome.barcode);
        setFallbackMessage(outcome.message);
        setFlowState('NOT_FOUND_FALLBACK');
      }
    },
    [pack, storage, options.offOptions, refreshHistory]
  );

  const handleManualOrOcrSubmit = useCallback(
    async (params: {
      barcode?: string | null;
      productName?: string;
      brand?: string;
      ingredientsText: string;
      source: 'ocr_label' | 'manual_entry';
    }) => {
      const evaluation = await resolveManualOrOcrEvaluation({
        ...params,
        pack,
        storage,
      });
      setActiveResult(evaluation);
      setFlowState('RESULT_READY');
      await refreshHistory();
      return evaluation;
    },
    [pack, storage, refreshHistory]
  );

  const openHistoryItem = useCallback((item: DualScanEvaluation) => {
    setActiveResult(item);
    setFlowState('RESULT_READY');
  }, []);

  const clearHistory = useCallback(async () => {
    await storage.clearScanHistory();
    setHistory([]);
  }, [storage]);

  const resetToScanner = useCallback(() => {
    setActiveResult(null);
    setFallbackBarcode('');
    setFallbackMessage('');
    setFlowState('SCANNING');
  }, []);

  return {
    flowState,
    setFlowState,
    activeResult,
    fallbackBarcode,
    fallbackMessage,
    history,
    handleBarcodeScanned,
    handleManualOrOcrSubmit,
    openHistoryItem,
    clearHistory,
    resetToScanner,
  };
}
