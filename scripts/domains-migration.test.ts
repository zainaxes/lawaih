import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTypoRedirectResponse,
  DEFAULT_CREATOR_ORIGIN,
  DEFAULT_MEDIA_ORIGIN,
  DEFAULT_SITE_ORIGIN,
  getDomainConfig,
  isAllowedDomainOrigin,
  isAllowedTurnstileHost,
} from '../shared/domains.js';

test('getDomainConfig returns canonical tafarrus.com defaults and respects env overrides', () => {
  const defaults = getDomainConfig();
  assert.equal(defaults.siteOrigin, DEFAULT_SITE_ORIGIN);
  assert.equal(defaults.creatorOrigin, DEFAULT_CREATOR_ORIGIN);
  assert.equal(defaults.mediaOrigin, DEFAULT_MEDIA_ORIGIN);

  const custom = getDomainConfig({
    SITE_ORIGIN: 'https://tafarrus.com/',
    MEDIA_ORIGIN: 'https://media.tafarrus.com/',
    WORKER_ORIGIN: 'https://tafarrus.new-acct.workers.dev/',
    R2_PUBLIC_BASE_URL: 'https://storage.tafarrus.com/',
  });
  assert.equal(custom.siteOrigin, 'https://tafarrus.com');
  assert.equal(custom.mediaOrigin, 'https://media.tafarrus.com');
  assert.equal(custom.workerOrigin, 'https://tafarrus.new-acct.workers.dev');
  assert.equal(custom.storageOrigin, 'https://storage.tafarrus.com');
  assert.equal(custom.allowedOrigins.has('https://tafarrus.new-acct.workers.dev'), true);
});

test('isAllowedDomainOrigin allows tafarrus.com, legacy taffarus.com, native shells, and rejects untrusted origins', () => {
  assert.equal(isAllowedDomainOrigin('https://tafarrus.com'), true);
  assert.equal(isAllowedDomainOrigin('https://creator.tafarrus.com'), true);
  assert.equal(isAllowedDomainOrigin('https://taffarus.com'), true);
  assert.equal(isAllowedDomainOrigin('https://creator.taffarus.com'), true);
  assert.equal(isAllowedDomainOrigin('capacitor://localhost'), true);
  assert.equal(isAllowedDomainOrigin('http://localhost:3000'), true);
  assert.equal(isAllowedDomainOrigin('https://evil-phishing.example'), false);
});

test('isAllowedTurnstileHost accepts canonical tafarrus.com and transition hosts', () => {
  assert.equal(isAllowedTurnstileHost('tafarrus.com'), true);
  assert.equal(isAllowedTurnstileHost('creator.tafarrus.com'), true);
  assert.equal(isAllowedTurnstileHost('taffarus.com'), true);
  assert.equal(isAllowedTurnstileHost('preview.tafarrus.pages.dev'), true);
  assert.equal(isAllowedTurnstileHost('attacker.example'), false);
});

test('buildTypoRedirectResponse is opt-in and issues path/query-preserving 301 from taffarus.com to tafarrus.com', () => {
  const typoReq = new Request('https://taffarus.com/scholar/mishary-rashid-alafasy?lang=en');
  assert.equal(buildTypoRedirectResponse(typoReq, {}), null);

  const res = buildTypoRedirectResponse(typoReq, { ENABLE_TYPO_DOMAIN_REDIRECT: '1' });
  assert.ok(res);
  assert.equal(res.status, 301);
  assert.equal(
    res.headers.get('Location'),
    'https://tafarrus.com/scholar/mishary-rashid-alafasy?lang=en'
  );

  const canonicalReq = new Request('https://tafarrus.com/scholar/mishary-rashid-alafasy');
  assert.equal(buildTypoRedirectResponse(canonicalReq, { ENABLE_TYPO_DOMAIN_REDIRECT: '1' }), null);
});
