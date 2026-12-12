/**
 * Taffarus Tadabbur — Feature #4: Canonical Dual-Script Alphabets (`alphabets.ts`)
 *
 * Exact ordered arrays for:
 *  - `EN_ALPHABET`: 26 English letters (`A` – `Z`, LTR)
 *  - `UR_ALPHABET`: 36 canonical Urdu letters (`آ` – `ی`, RTL)
 */

export type AlphabetScript = 'en' | 'ur';

export const EN_ALPHABET = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
  'I',
  'J',
  'K',
  'L',
  'M',
  'N',
  'O',
  'P',
  'Q',
  'R',
  'S',
  'T',
  'U',
  'V',
  'W',
  'X',
  'Y',
  'Z',
] as const;

export type EnAlphabetLetter = (typeof EN_ALPHABET)[number];

export const UR_ALPHABET = [
  'آ',
  'ا',
  'ب',
  'پ',
  'ت',
  'ٹ',
  'ث',
  'ج',
  'چ',
  'ح',
  'خ',
  'د',
  'ڈ',
  'ذ',
  'ر',
  'ڑ',
  'ز',
  'ژ',
  'س',
  'ش',
  'ص',
  'ض',
  'ط',
  'ظ',
  'ع',
  'غ',
  'ف',
  'ق',
  'ک',
  'گ',
  'ل',
  'م',
  'ن',
  'و',
  'ہ',
  'ی',
] as const;

export type UrAlphabetLetter = (typeof UR_ALPHABET)[number];

export function getAlphabetForScript(script: AlphabetScript): readonly string[] {
  return script === 'ur' ? UR_ALPHABET : EN_ALPHABET;
}

export function getDefaultLetterForScript(script: AlphabetScript): string {
  return script === 'ur' ? UR_ALPHABET[1] /* ا */ : EN_ALPHABET[0] /* A */;
}
