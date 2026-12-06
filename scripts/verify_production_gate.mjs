#!/usr/bin/env node
/**
 * Lawaih Production Verification Gate
 * Runs HTTP edge assertions, Playwright E2E across 8 viewports,
 * and axe-core WCAG 2.2 AA scans against a live or local Cloudflare Pages server.
 *
 * Usage:
 *   BASE_URL=http://127.0.0.1:4173 node scripts/verify_production_gate.mjs
 */

import fs from 'fs';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';

const BASE = (process.env.BASE_URL || 'http://127.0.0.1:4173').replace(/\/+$/, '');
const IS_LOCAL = BASE.includes('127.0.0.1') || BASE.includes('localhost');

const VIEWPORTS = [
  { name: 'mobile-360', width: 360, height: 800 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-430', width: 430, height: 932 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'tablet-1024', width: 1024, height: 768 },
  { name: 'laptop-1366', width: 1366, height: 768 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'desktop-1920', width: 1920, height: 1080 },
];

const results = { passed: [], failed: [] };

function check(label, ok, detail = '') {
  if (ok) {
    results.passed.push(label);
    console.log(`  PASS  ${label}${detail ? ` (${detail})` : ''}`);
  } else {
    results.failed.push(`${label}: ${detail}`);
    console.error(`  FAIL  ${label}${detail ? ` -> ${detail}` : ''}`);
  }
}

async function runHttpTests() {
  console.log(`\n=== 1. HTTP EDGE ROUTING, SECURITY & SEO ASSERTIONS (${BASE}) ===`);

  // robots.txt
  {
    const r = await fetch(`${BASE}/robots.txt`);
    const text = await r.text();
    const ct = r.headers.get('content-type') || '';
    check('robots.txt status 200', r.status === 200, `status=${r.status}`);
    check('robots.txt content-type', ct.includes('text/plain'), ct);
    check(
      'robots.txt directives & Sitemap',
      text.includes('Sitemap: https://lawaih.zainaxes.com/sitemap.xml') &&
        text.includes('Disallow: /api/') &&
        text.includes('Allow: /books'),
      `len=${text.length}`
    );
  }

  // sitemap.xml
  {
    const r = await fetch(`${BASE}/sitemap.xml`);
    const xml = await r.text();
    const ct = r.headers.get('content-type') || '';
    check('sitemap.xml status 200', r.status === 200, `status=${r.status}`);
    check('sitemap.xml XML content-type', ct.includes('application/xml'), ct);
    check(
      'sitemap.xml valid XML URLs',
      xml.includes('<?xml') && (xml.includes('<urlset') || xml.includes('<sitemapindex')) && xml.includes('https://lawaih.zainaxes.com/'),
      `len=${xml.length}`
    );
  }

  // Unknown /api/* -> JSON 404 (never HTML)
  {
    const r = await fetch(`${BASE}/api/does-not-exist-xyz`);
    const body = await r.text();
    const ct = r.headers.get('content-type') || '';
    check('unknown /api/* returns HTTP 404', r.status === 404, `status=${r.status}`);
    check('unknown /api/* returns JSON', ct.includes('application/json') && body.includes('Not found'), `${ct} ${body}`);
  }

  // /api/check-update JSON
  {
    const r = await fetch(`${BASE}/api/check-update`);
    const json = await r.json().catch(() => null);
    check('/api/check-update JSON 200', r.status === 200 && Boolean(json?.latestVersionName), JSON.stringify(json));
  }

  // /api/broadcast JSON
  {
    const r = await fetch(`${BASE}/api/broadcast`);
    const ct = r.headers.get('content-type') || '';
    check('/api/broadcast JSON non-HTML', r.status === 200 && ct.includes('application/json'), ct);
  }

  // HEAD /api/img and HEAD /api/book-cover
  {
    const rImg = await fetch(`${BASE}/api/img?url=${encodeURIComponent('https://lawaihmedia.zainaxes.com/covers/marfat/00223f09-8fe2-449b-8203-0b9d12c68f76.jpg')}`, {
      method: 'HEAD',
    });
    const rCov = await fetch(
      `${BASE}/api/book-cover?pdf=${encodeURIComponent('https://archive.org/download/fatawa-razawiyya-jild-1-part-1_202012/fatawa-razawiyya-jild-1-part-1.pdf')}`,
      { method: 'HEAD' }
    );
    check(
      'HEAD /api/img non-HTML image headers',
      rImg.status === 200 &&
        (rImg.headers.get('content-type') || '').startsWith('image/') &&
        !(rImg.headers.get('content-type') || '').includes('text/html'),
      `${rImg.status} ${rImg.headers.get('content-type')}`
    );
    check(
      'HEAD /api/book-cover non-HTML image headers',
      rCov.status === 200 &&
        (rCov.headers.get('content-type') || '').startsWith('image/') &&
        !(rCov.headers.get('content-type') || '').includes('text/html'),
      `${rCov.status} ${rCov.headers.get('content-type')}`
    );
  }

  // 301 Redirects
  {
    const rPriv = await fetch(`${BASE}/privacy-policy`, { redirect: 'manual' });
    const rCat = await fetch(`${BASE}/category/quran-tilawat`, { redirect: 'manual' });
    check('301 /privacy-policy -> /privacy', rPriv.status === 301 && (rPriv.headers.get('location') || '').endsWith('/privacy'), `${rPriv.status} ${rPriv.headers.get('location')}`);
    check('301 /category/quran-tilawat -> /quran', rCat.status === 301 && (rCat.headers.get('location') || '').endsWith('/quran'), `${rCat.status} ${rCat.headers.get('location')}`);
  }

  // Real HTTP 404 on unknown route + noindex + NO canonical
  {
    const r = await fetch(`${BASE}/this-route-definitely-does-not-exist-404`);
    const html = await r.text();
    const ct = r.headers.get('content-type') || '';
    check('Unknown route HTTP 404', r.status === 404 && ct.includes('text/html'), `status=${r.status}`);
    check('Unknown route injects noindex', /meta name="robots" content="noindex/i.test(html));
    check('Unknown route omits canonical link', !/link rel="canonical"/i.test(html));
  }

  // Security headers & caching on Home HTML
  {
    const r = await fetch(`${BASE}/`);
    const h = r.headers;
    const csp = h.get('content-security-policy') || '';
    const pp = h.get('permissions-policy') || '';
    const cc = h.get('cache-control') || '';
    check('Home HTTP 200 HTML', r.status === 200 && (h.get('content-type') || '').includes('text/html'));
    check('X-Frame-Options DENY', (h.get('x-frame-options') || '').toUpperCase() === 'DENY', h.get('x-frame-options') || '');
    check('CSP strict script-src without unsafe-eval', csp.includes("script-src 'self'") && !csp.includes('unsafe-eval'), csp.slice(0, 120));
    check('Permissions-Policy geolocation=(self)', pp.includes('geolocation=(self)'), pp);
    check('HTML no wildcard CORS', !h.get('access-control-allow-origin'));
    check('HTML Cache-Control must-revalidate', cc.includes('max-age=0') && cc.includes('must-revalidate'), cc);
  }
}

async function runPlaywrightSuite() {
  console.log(`\n=== 2. PLAYWRIGHT E2E + 8 VIEWPORTS + AXE-CORE WCAG 2.2 AA ===`);
  const systemChrome = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) =>
    fs.existsSync(p)
  );
  const browser = await chromium.launch({
    headless: true,
    ...(systemChrome ? { executablePath: systemChrome } : {}),
  });

  try {
    // 8-Viewport Layout & Asset Hygiene Matrix
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await context.newPage();
      const consoleErrors = [];
      const pageErrors = [];
      const badAssetRequests = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(String(err)));
      page.on('response', (res) => {
        const u = res.url();
        if (u.includes('/fonts/') && u.endsWith('.ttf')) badAssetRequests.push(u);
        if (u.includes('/api/art/')) badAssetRequests.push(u);
      });

      await page.goto(`${BASE}/`, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(1500);

      const layout = await page.evaluate(() => {
        const doc = document.documentElement;
        return {
          title: document.title,
          scrollWidth: doc.scrollWidth,
          clientWidth: doc.clientWidth,
          overflowPx: doc.scrollWidth - doc.clientWidth,
          hasRoot: Boolean(document.getElementById('root')?.childElementCount),
        };
      });

      check(
        `Viewport ${vp.name} (${vp.width}x${vp.height}) zero horizontal overflow`,
        layout.hasRoot && layout.overflowPx <= 2,
        `overflow=${layout.overflowPx}px, title=${layout.title}`
      );
      check(
        `Viewport ${vp.name} zero .ttf / /api/art/ & zero uncaught errors`,
        badAssetRequests.length === 0 && pageErrors.length === 0,
        `badAssets=${badAssetRequests.length} pageErrors=${pageErrors.join(';')}`
      );
      await context.close();
    }

    // Functional E2E Flows + Axe-Core WCAG 2.2 AA
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    await page.goto(`${BASE}/`, { waitUntil: 'networkidle', timeout: 30000 });
    // Dismiss onboarding if open so Home interacts cleanly
    const skipBtn = page.getByText('Skip for now').or(page.getByText('Skip'));
    if ((await skipBtn.count()) > 0) {
      await skipBtn.first().click().catch(() => {});
      await page.waitForTimeout(400);
    }

    // Check axe-core WCAG 2.2 AA on Home
    const axeHome = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const seriousHome = axeHome.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    check(
      'Axe-Core WCAG 2.2 AA on Home (0 critical/serious)',
      seriousHome.length === 0,
      seriousHome.map((v) => `${v.id}(${v.nodes.length})`).join(', ') || `total=${axeHome.violations.length}`
    );

    // Navigate to Search & confirm 'offline' tile removed
    await page.goto(`${BASE}/search`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(800);
    const hasOfflineTile = await page.getByText('Offline Library').count();
    check('Search Browse removes /offline tile', hasOfflineTile === 0, `found=${hasOfflineTile}`);

    const axeSearch = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const seriousSearch = axeSearch.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    check(
      'Axe-Core WCAG 2.2 AA on Search (0 critical/serious)',
      seriousSearch.length === 0,
      seriousSearch.map((v) => `${v.id}(${v.nodes.length})`).join(', ')
    );

    // Navigate to Books + open Sahih al-Bukhari / first PDF book in PDF.js reader
    await page.goto(`${BASE}/books`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(1000);
    const axeBooks = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const seriousBooks = axeBooks.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    check(
      'Axe-Core WCAG 2.2 AA on Books (0 critical/serious)',
      seriousBooks.length === 0,
      seriousBooks.map((v) => `${v.id}(${v.nodes.length})`).join(', ')
    );

    // Navigate to direct Book Reader for migrated R2 Marfat book (00223f09-8fe2-449b-8203-0b9d12c68f76)
    await page.goto(`${BASE}/book/00223f09-8fe2-449b-8203-0b9d12c68f76`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('canvas[aria-label^="Page "]', { timeout: 25000 }).catch(() => null);
    const pdfCheck = await page.evaluate(() => {
      const canvases = document.querySelectorAll('canvas[aria-label^="Page "]');
      const iframes = document.querySelectorAll('iframe[src*="gview"], iframe[src*="/api/media"]');
      return {
        canvasCount: canvases.length,
        legacyIframeCount: iframes.length,
        hasInvertCss: document.body.innerHTML.includes('invert(0.92)'),
      };
    });
    check(
      'Book Reader renders native PDF.js <canvas> without legacy iframe or invert() CSS hack',
      pdfCheck.canvasCount >= 1 && pdfCheck.legacyIframeCount === 0 && !pdfCheck.hasInvertCss,
      JSON.stringify(pdfCheck)
    );

    // 404 NotFound route E2E check
    await page.goto(`${BASE}/some-invalid-path-check-404`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(800);
    const notFoundText = await page.getByText('Page Not Found').count();
    check('Unknown route renders NotFoundScreen UI cleanly', notFoundText >= 1, `matches=${notFoundText}`);

    await ctx.close();
  } finally {
    await browser.close();
  }
}

async function main() {
  await runHttpTests();
  await runPlaywrightSuite();
  console.log(`\n=== SUMMARY: ${results.passed.length} passed, ${results.failed.length} failed ===`);
  if (results.failed.length > 0) {
    console.error(results.failed.join('\n'));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
