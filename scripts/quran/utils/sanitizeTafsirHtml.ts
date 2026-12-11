/**
 * Lawaih Tadabbur — Quran Pillar Phase 2
 * Zero-Dependency XSS-Safe & Theme-Safe Semantic HTML Sanitizer for Classical Tafsirs
 * (`scripts/quran/utils/sanitizeTafsirHtml.ts`)
 *
 * Guarantees:
 *  - Strips <script>, <style>, <iframe>, <object>, <embed>, <svg>, <noscript> & their inner content.
 *  - Strips ALL HTML attributes (on*, style="...", class="...", href="javascript:...", etc.).
 *  - Preserves ONLY safe semantic tags: <p>, <b>, <strong>, <i>, <em>, <br>.
 *  - Preserves Arabic Unicode & full tashkeel/diacritics untouched.
 *  - Treats empty or whitespace-only commentary as absent (`""`).
 */

export const ALLOWED_TAFSIR_HTML_TAGS: ReadonlySet<string> = new Set<string>([
  'p',
  'b',
  'strong',
  'i',
  'em',
  'br',
]);

const BLOCK_SEPARATOR_TAGS: ReadonlySet<string> = new Set<string>([
  'div',
  'section',
  'article',
  'header',
  'footer',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'ul',
  'ol',
  'tr',
  'td',
  'th',
  'hr',
]);

const DANGEROUS_BLOCK_RE =
  /<\s*(script|style|iframe|object|embed|svg|noscript|template)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;

const DANGLING_DANGEROUS_TAG_RE =
  /<\s*\/?\s*(script|style|iframe|object|embed|svg|noscript|template)\b[^>]*>/gi;

const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;

/**
 * Sanitizes classical tafsir / Asbab al-Nuzul HTML into clean, XSS-safe,
 * Obsidian-theme-safe semantic HTML. Returns `""` if no visible text remains.
 */
export function sanitizeTafsirHtml(rawInput: string | null | undefined): string {
  if (rawInput === null || rawInput === undefined) return '';
  let text = String(rawInput);
  if (!text.trim()) return '';

  // 1. Remove HTML comments and dangerous tags including inner payloads
  text = text.replace(HTML_COMMENT_RE, '');
  let prev = '';
  while (prev !== text) {
    prev = text;
    text = text.replace(DANGEROUS_BLOCK_RE, ' ');
  }
  text = text.replace(DANGLING_DANGEROUS_TAG_RE, ' ');

  // 2. Filter all remaining tags strictly to the semantic allowlist with ZERO attributes
  text = text.replace(/<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9:-]*)\b[^>]*(\/?)\s*>/g, (_m, slash, rawTag) => {
    const tag = String(rawTag).toLowerCase();
    const isClosing = slash === '/';

    if (tag === 'br') {
      return isClosing ? '' : '<br>';
    }
    if (ALLOWED_TAFSIR_HTML_TAGS.has(tag)) {
      return isClosing ? `</${tag}>` : `<${tag}>`;
    }
    if (BLOCK_SEPARATOR_TAGS.has(tag)) {
      return ' ';
    }
    return '';
  });

  // 3. Remove any stray unclosed dangerous angle fragments (e.g., broken `<script`)
  text = text.replace(/<\s*\/?\s*(script|iframe|object|style)\b[^>]*/gi, '');

  // 4. Normalize whitespace while preserving Arabic diacritics 100% untouched
  text = text
    .replace(/\r\n?/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s*<br>\s*/g, '<br>')
    .replace(/(<br>){3,}/g, '<br><br>')
    .replace(/<p>\s+/g, '<p>')
    .replace(/\s+<\/p>/g, '</p>');

  // 5. Strip empty semantic wrappers repeatedly until stable
  prev = '';
  while (prev !== text) {
    prev = text;
    text = text
      .replace(/<p>(?:\s|<br>|&nbsp;)*<\/p>/gi, '')
      .replace(/<(b|strong|i|em)>(?:\s|<br>|&nbsp;)*<\/\1>/gi, '')
      .trim();
  }

  // 6. Collapse spaces between paragraphs and trim edges
  text = text
    .replace(/<\/p>\s+<p>/g, '</p><p>')
    .replace(/^(?:<br>)+|(?:<br>)+$/g, '')
    .trim();

  // 7. Verify meaningful visible text remains (treat tag/whitespace-only as absent)
  const visibleText = text
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!visibleText) return '';
  return text;
}

/**
 * Audits an emitted `textHtml` string for any XSS vectors, inline styles,
 * class attributes, event handlers, or non-allowlisted HTML tags.
 * Returns an array of violation descriptions (empty array === clean).
 */
export function containsUnsafeTafsirHtml(html: string): string[] {
  const violations: string[] = [];
  const input = String(html ?? '');

  if (/<\s*\/?\s*(script|iframe|object|embed|style|svg)\b/i.test(input)) {
    violations.push('Disallowed dangerous HTML element (<script>/<iframe>/<style>/<object>).');
  }
  if (/\bon[a-z]+\s*=/i.test(input)) {
    violations.push('Inline event handler attribute (on*) detected.');
  }
  if (/\b(style|class)\s*=/i.test(input)) {
    violations.push('Inline style= or class= attribute detected.');
  }
  if (/javascript\s*:/i.test(input)) {
    violations.push('javascript: URI scheme detected.');
  }

  // Inspect every HTML tag to verify strictly allowlisted tags with ZERO attributes
  const tagRe = /<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9:-]*)([^>]*)>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(input)) !== null) {
    const tag = match[2].toLowerCase();
    const attrs = match[3].trim();
    if (!ALLOWED_TAFSIR_HTML_TAGS.has(tag)) {
      violations.push(`Non-allowlisted HTML tag <${tag}> detected.`);
      break;
    }
    if (attrs.length > 0 && attrs !== '/') {
      violations.push(`HTML attribute "${attrs}" detected on <${tag}>.`);
      break;
    }
  }

  return violations;
}
