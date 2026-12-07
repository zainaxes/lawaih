import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CREATORS_EXPERIENCE,
  FeatureItem,
  MAIN_EXPERIENCE,
  MarketingPageKey,
  SiteExperienceConfig,
  SiteVariant,
} from './marketingData';
import { useMarketingAnimations } from './useMarketingAnimations';
import { buildCreatorHref, buildMainSiteHref, getCreatorSession } from '../../services/creatorService';
import { sendContactViaFormSubmit } from '../../services/formSubmitService';

const isCreatorsHost = (): boolean =>
  typeof window !== 'undefined' &&
  window.location.hostname.toLowerCase().startsWith('creators.');

interface LawaihEditorialSiteProps {
  variant: SiteVariant;
  page?: MarketingPageKey;
  isSignedIn?: boolean;
  onNavigateAppPath: (path: string) => void;
}

const CSS_LINK_ID = 'lawaih-marketing-css';
const CSS_HREF = '/marketing/lawaih-marketing.css';

const PlusStarSvg: React.FC<{ green?: boolean }> = ({ green }) => (
  <span className="a-svg a-svg--icon-plus" aria-hidden="true">
    <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 15 15" fill="none">
      <path
        fill={green ? '#10B981' : '#2563EB'}
        d="M8.1.9c.34.16.4.28.83 1.58.22.67.46 1.34.53 1.5a4.56 4.56 0 0 0 2.04 2.1c.18.09.87.34 1.53.56.67.22 1.29.44 1.36.5.33.2.48.63.34.97-.16.4-.25.43-1.63.9a7.59 7.59 0 0 0-2.19.93 4.9 4.9 0 0 0-1.46 1.78c-.06.14-.3.8-.51 1.46-.43 1.29-.52 1.47-.84 1.6-.33.13-.82 0-1-.3-.07-.08-.3-.74-.55-1.47-.48-1.42-.64-1.75-1.1-2.31a4.86 4.86 0 0 0-.56-.55c-.54-.45-.94-.63-2.37-1.12a9.08 9.08 0 0 1-1.46-.55c-.38-.31-.37-1 .02-1.3.07-.06.66-.27 1.32-.5.66-.2 1.35-.45 1.53-.54a4.51 4.51 0 0 0 2.06-1.96c.08-.16.34-.87.57-1.57.24-.7.48-1.34.52-1.43a.97.97 0 0 1 .68-.35.8.8 0 0 1 .34.08Z"
      />
    </svg>
    <span className="a-svg__alt u-sr-only">+</span>
  </span>
);

const FeatureGlyph: React.FC<{ kind: FeatureItem['svgKind'] }> = ({ kind }) => {
  switch (kind) {
    case 'mushaf':
      return (
        <svg width="64" height="64" viewBox="0 0 71 71" fill="none">
          <path d="M62.3323 38.2422L8.66016 38.2422C9.08583 42.1032 10.3256 45.7189 12.204 48.9141L58.7884 48.9141C60.6669 45.7189 61.9066 42.1032 62.3323 38.2422Z" fill="#000000" />
          <path d="M53.9984 54.9141L16.9941 54.9141C21.8266 59.4628 28.3359 62.25 35.4962 62.25C42.6565 62.25 49.1658 59.4628 53.9984 54.9141Z" fill="#2563EB" />
          <path d="M62.3306 32.2422L8.66188 32.2422C9.08952 28.3839 10.3301 24.7709 12.2086 21.5781L58.7838 21.5781C60.6623 24.7709 61.9029 28.3839 62.3306 32.2422Z" fill="#000000" />
          <path d="M53.9901 15.5781C49.1584 11.034 42.6524 8.25 35.4962 8.25C28.34 8.25 21.8341 11.0341 17.0024 15.5781L53.9901 15.5781Z" fill="#10B981" />
        </svg>
      );
    case 'naat':
      return (
        <svg width="64" height="64" viewBox="0 0 71 71" fill="none">
          <path d="M24.4961 7.25H57.4961V63.25H24.4961V7.25Z" fill="#000000" />
          <path fillRule="evenodd" clipRule="evenodd" d="M19.4961 7.25391L19.4961 63.25H13.4961L13.4961 7.25391L19.4961 7.25391Z" fill="#10B981" />
        </svg>
      );
    case 'kutub':
      return (
        <svg width="64" height="64" viewBox="0 0 72 72" fill="none">
          <path d="M9.28076 25.7302H63.2808V65.7302H9.28076V25.7302Z" fill="#000000" />
          <path fillRule="evenodd" clipRule="evenodd" d="M55.2902 11.5272H17.2722V5.52722H55.2902V11.5272ZM59.3442 21.5272H13.2192V15.5272H59.3442V21.5272Z" fill="#2563EB" />
        </svg>
      );
    case 'salah':
      return (
        <svg width="64" height="64" viewBox="0 0 72 72" fill="none">
          <circle cx="36" cy="36" r="26" stroke="#000000" strokeWidth="6" />
          <path d="M36 18V36L48 44" stroke="#10B981" strokeWidth="6" strokeLinecap="square" />
        </svg>
      );
    default:
      return (
        <svg width="64" height="64" viewBox="0 0 72 72" fill="none">
          <rect x="10" y="10" width="22" height="22" fill="#000000" />
          <rect x="40" y="10" width="22" height="22" fill="#2563EB" />
          <rect x="10" y="40" width="22" height="22" fill="#10B981" />
          <rect x="40" y="40" width="22" height="22" fill="#000000" />
        </svg>
      );
  }
};

export const LawaihEditorialSite: React.FC<LawaihEditorialSiteProps> = ({
  variant,
  page = 'home',
  isSignedIn,
  onNavigateAppPath,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(null);
  const [faqExpanded, setFaqExpanded] = useState(false);
  const [authed, setAuthed] = useState(Boolean(isSignedIn));
  const [supportName, setSupportName] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportTopic, setSupportTopic] = useState('Verification / Profile Inquiry');
  const [supportMsg, setSupportMsg] = useState('');
  const [supportBusy, setSupportBusy] = useState(false);
  const [supportNotice, setSupportNotice] = useState<string | null>(null);

  useEffect(() => {
    setAuthed(Boolean(isSignedIn));
  }, [isSignedIn]);

  useEffect(() => {
    if (isSignedIn !== undefined) return;
    let mounted = true;
    getCreatorSession().then((s) => {
      if (mounted && s) setAuthed(true);
    }).catch(() => {});
    return () => { mounted = false; };
  }, [isSignedIn]);

  const cfg: SiteExperienceConfig =
    variant === 'creators' ? CREATORS_EXPERIENCE : MAIN_EXPERIENCE;

  // Mount marketing stylesheet and mark html.is-marketing-route so window scrolling works freely
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.add('is-marketing-route');
    let link = document.getElementById(CSS_LINK_ID) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.id = CSS_LINK_ID;
      link.rel = 'stylesheet';
      link.href = CSS_HREF;
      document.head.appendChild(link);
    }
    return () => {
      document.documentElement.classList.remove(
        'is-marketing-route',
        'is-nav-opened',
        'is-nav-small',
        'has-scrollbar'
      );
    };
  }, []);

  // Sync nav drawer class + ESC key
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('is-nav-opened', navOpen);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && navOpen) setNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navOpen]);

  // Reset scroll to top cleanly when page changes
  useEffect(() => {
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
    setNavOpen(false);
  }, [variant, page]);

  useMarketingAnimations(rootRef, `${variant}:${page}`);

  const resolveDestination = (href: string): { internal?: string; external?: string } => {
    const onCreatorsSub = isCreatorsHost();
    if (onCreatorsSub) {
      if (href === '/listen' || href === '/download' || href === '/quran' || href === '/') {
        return { external: buildMainSiteHref(href) };
      }
      if (href === '/creators') return { internal: '/' };
      if (href.startsWith('/creators/')) {
        return { internal: href.slice('/creators'.length) || '/' };
      }
      return { internal: href };
    }
    if (href === '/creators' || href.startsWith('/creators/')) {
      return { internal: href };
    }
    return { internal: href };
  };

  const handleLinkClick = (e: React.MouseEvent, href: string) => {
    if (href.startsWith('http') || href.startsWith('mailto:')) return;
    e.preventDefault();
    setNavOpen(false);
    const resolved = resolveDestination(href);
    if (resolved.external) {
      window.location.href = resolved.external;
    } else if (resolved.internal) {
      onNavigateAppPath(resolved.internal);
    }
  };

  const linkHrefAttr = (href: string): string => {
    const r = resolveDestination(href);
    if (r.external) return r.external;
    if (href.startsWith('/creators') && !isCreatorsHost()) {
      return buildCreatorHref(href === '/creators' ? '/' : href.slice('/creators'.length));
    }
    return r.internal || href;
  };

  const dynamicSecondaryLink =
    variant === 'main' && authed
      ? { label: 'Studio', href: '/creators/dashboard' }
      : cfg.barSecondaryLink;

  const homeHref = variant === 'creators' ? '/creators' : '/';
  const legalHref = variant === 'creators' ? '/creators/legal-notice' : '/legal-notice';

  const visibleFaqs = faqExpanded ? cfg.faqs : cfg.faqs.slice(0, 4);

  if (page === 'home') {
    const src =
      variant === 'creators'
        ? '/marketing/site.html?variant=creators'
        : '/marketing/site.html';
    return (
      <iframe
        title={variant === 'creators' ? 'Lawaih for Creators' : 'Lawaih'}
        src={src}
        style={{
          width: '100vw',
          height: '100dvh',
          border: 'none',
          display: 'block',
          backgroundColor: '#000000',
        }}
      />
    );
  }

  return (
    <div ref={rootRef} className="lawaih-marketing">
      <div className="site-container">
        {/* FLOATING HEADER / BOTTOM BAR + FULLSCREEN DRAWER */}
        <header
          className={page === 'home' ? 'site-head-home' : 'site-head'}
          data-plr-component={page === 'home' ? 'site-head-home' : 'site-head'}
        >
          <div className="s__bar">
            <div className="s__logo s__logo--mark">
              <a
                href={linkHrefAttr(homeHref)}
                onClick={(e) => handleLinkClick(e, homeHref)}
                className="s__logo__inner"
                aria-label="Lawaih Home"
              >
                <img src="/logo-mark.png" alt="Lawaih" width={40} height={40} />
              </a>
            </div>

            <div className="s__logo s__logo--wordmark">
              <a
                href={linkHrefAttr(homeHref)}
                onClick={(e) => handleLinkClick(e, homeHref)}
                style={{ display: 'flex', alignItems: 'center', textDecoration: 'none' }}
              >
                <span className="lawaih-wordmark-text">{cfg.brandWordmark}</span>
                {cfg.brandBadge ? (
                  <span className="lawaih-wordmark-badge">{cfg.brandBadge}</span>
                ) : null}
              </a>
            </div>

            {page === 'home' ? (
              <div className="s__description">
                <div className="s__description__inner">{cfg.barDescription}</div>
              </div>
            ) : (
              <nav className="s__nav">
                <ul>
                  <li className="menu-item">
                    <a
                      href={linkHrefAttr(homeHref)}
                      onClick={(e) => handleLinkClick(e, homeHref)}
                      className="menu-link"
                    >
                      Home
                    </a>
                  </li>
                  {cfg.navMenuItems.map((item) => (
                    <li
                      key={item.label}
                      className={`menu-item ${item.pageKey === page ? 'current-menu-item' : ''}`}
                    >
                      <a
                        href={linkHrefAttr(item.href)}
                        onClick={(e) => handleLinkClick(e, item.href)}
                        className="menu-link"
                      >
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            )}

            <div className="s__links">
              <a
                className="btn-simple s__links__btn btn-simple--outline"
                href={linkHrefAttr(dynamicSecondaryLink.href)}
                onClick={(e) => handleLinkClick(e, dynamicSecondaryLink.href)}
              >
                <span className="btn-simple__inner" data-text={dynamicSecondaryLink.label}>
                  {dynamicSecondaryLink.label}
                </span>
              </a>
            </div>

            <div className="s__cta">
              <a
                className="btn-cta s__cta__btn btn-cta--plain btn-cta--primary"
                href={linkHrefAttr(cfg.barPrimaryCta.href)}
                onClick={(e) => handleLinkClick(e, cfg.barPrimaryCta.href)}
              >
                <span className="btn-cta__inner">{cfg.barPrimaryCta.label}</span>
                <span className="btn-cta__ruler js-ruler" />
              </a>
            </div>
          </div>

          {/* HAMBURGER TOGGLE & FULLSCREEN MENU OVERLAY */}
          <div className="b-nav-wrapper" data-plr-component="b-nav-wrapper">
            <button
              type="button"
              aria-label={navOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={navOpen}
              className="b__toggle js-nav-toggle"
              onClick={() => setNavOpen((v) => !v)}
            >
              <div className="b__toggle__line" />
              <div className="b__toggle__line" />
              <div className="b__toggle__line" />
            </button>

            <div className="b__wrapper js-wrapper" aria-hidden={!navOpen} tabIndex={-1}>
              <div className="b__top">
                <div className="b__spacer" />
                <div className="b__top-inner">
                  <div className="b__logo b__logo--mark">
                    <div className="b__logo__inner">
                      <img src="/logo-mark.png" alt="Lawaih" width={56} height={56} />
                    </div>
                  </div>
                  <div className="b__logo b__logo--wordmark">
                    <a
                      href={linkHrefAttr(homeHref)}
                      onClick={(e) => handleLinkClick(e, homeHref)}
                      style={{ display: 'flex', alignItems: 'center' }}
                    >
                      <span className="lawaih-wordmark-text" style={{ color: '#FFFFFF' }}>
                        {cfg.brandWordmark}
                      </span>
                    </a>
                  </div>
                  <div className="b__links">
                    {cfg.navAuthLinks.map((authLink) => (
                      <a
                        key={authLink.label}
                        className={`btn-simple b__linkb__btn btn-simple--plain btn-simple--xl ${
                          authLink.primary ? 'btn-simple--primary' : 'btn-simple--secondary'
                        }`}
                        href={linkHrefAttr(authLink.href)}
                        onClick={(e) => handleLinkClick(e, authLink.href)}
                      >
                        <span className="btn-simple__inner" data-text={authLink.label}>
                          {authLink.label}
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              </div>

              <div className="b__inner">
                <nav className="b__nav">
                  <ul className="b__menu b__menu--main">
                    {cfg.navMenuItems.map((item) => (
                      <li
                        key={item.label}
                        className={`menu-item js-item ${
                          item.pageKey === page ? 'current-menu-item' : ''
                        }`}
                      >
                        <a
                          href={linkHrefAttr(item.href)}
                          onClick={(e) => handleLinkClick(e, item.href)}
                          className="menu-link js-link"
                        >
                          <span className="menu-item__text" data-text={item.label}>
                            {item.label}
                          </span>
                        </a>
                      </li>
                    ))}
                    <li className="b__empty-item">
                      <span className="menu-link" />
                    </li>
                  </ul>
                </nav>
              </div>

              <div className="b__bottom">
                <div className="b__spacer" />
                <div className="b-foot">
                  <div className="b__creds">{cfg.copyrightText}</div>
                  <ul className="b__legals">
                    <li className="menu-item js-item">
                      <a
                        href={linkHrefAttr(legalHref)}
                        onClick={(e) => handleLinkClick(e, legalHref)}
                        className="menu-link js-link t-link"
                      >
                        <span className="menu-item__text">Legal Notice</span>
                      </a>
                    </li>
                  </ul>
                  <div className="b__socials">
                    <ul className="b-socials">
                      <li className="b__link">
                        <a
                          href="https://zainaxes.com"
                          target="_blank"
                          rel="noreferrer noopener"
                          style={{ fontWeight: 600, fontSize: '0.85rem' }}
                        >
                          ZainAxes
                        </a>
                      </li>
                      <li className="b__link">
                        <a
                          href={linkHrefAttr('/download')}
                          onClick={(e) => handleLinkClick(e, '/download')}
                          style={{ fontWeight: 600, fontSize: '0.85rem' }}
                        >
                          Downloads
                        </a>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* ========================= HOME PAGE ========================= */}
        {page === 'home' && (
          <main className="l-front-page" data-plr-layout="front-page">
            {/* 1. HERO */}
            <div
              className="s-hero-home"
              id="hero"
              data-images={JSON.stringify(cfg.heroImages)}
            >
              <div className="s__inner js-inner">
                <h1 className="s__title js-title">{cfg.heroTitle}</h1>
                <canvas className="s__canvas js-canvas" />
              </div>
            </div>

            {/* 2. KINETIC MESSAGE */}
            <div className="s-message-home" id="message">
              <div className="s__inner">
                <div className="s__message s__message--1 t-title js-message-1">
                  <div className="s__message__text s__message__text--big s__message__text--1 js-sentence-1-text-1">
                    {cfg.message.line1}
                  </div>
                  <div className="s__message__text s__message__text--big s__message__text--2 js-sentence-1-text-2">
                    {cfg.message.line2}
                  </div>
                  <div className="s__message__text s__message__text--small s__message__text--3 js-sentence-2">
                    {cfg.message.sub}
                  </div>
                </div>

                <div className="s__message s__message--2 t-title js-message-2">
                  <div className="s__message__text s__message__text--big s__message__text--1">
                    {cfg.message.reveal1}
                  </div>
                  <div className="s__message__text s__message__text--big s__message__text--2">
                    {cfg.message.reveal2}
                  </div>
                </div>

                <canvas className="s__canvas js-canvas" />
              </div>
            </div>

            {/* 3. OVERVIEW / PARALLAX PLATES */}
            <div className="s-about-home" id="overview">
              <div className="u-container">
                <div className="s__header js-header">
                  <h2 className="s__suptitle t-suptitle">{cfg.about.suptitle}</h2>
                  <p className="s__title t-title js-title">{cfg.about.title}</p>
                </div>

                <div className="s__medias js-medias">
                  <div className="s__video s__video--1 js-media">
                    <img src={cfg.about.plates[0]} alt="Synced Mushaf preview" width={720} height={720} />
                  </div>
                  <div className="s__video s__video--2 js-media" data-lg-parallax-amplitude="0.4">
                    <img src={cfg.about.plates[1]} alt="Classical Kutub reader preview" width={720} height={720} />
                  </div>
                  <div className="s__video s__video--3 js-media" data-lg-parallax-amplitude="0.5">
                    <img src={cfg.about.plates[2]} alt="Salah and Qibla preview" width={720} height={720} />
                  </div>
                  <div className="s__video s__video--4 js-media" data-lg-parallax-amplitude="0.6">
                    <img src={cfg.about.plates[3]} alt="Creator Studio Vault preview" width={720} height={720} />
                  </div>
                </div>

                <p className="s__text">
                  {cfg.about.textBefore}
                  <span className="t-label t-label--education">{cfg.about.labelEdu}</span>
                  {cfg.about.textMid1}
                  <span className="t-label t-label--technology">{cfg.about.labelTech}</span>
                  {cfg.about.textMid2}
                  <span className="t-label t-label--network">{cfg.about.labelNet}</span>
                  {cfg.about.textAfter}
                </p>
              </div>
            </div>

            {/* 4. ORBITING CATALOG / CURRICULUM RINGS */}
            <div className="s-education-home" id="catalog">
              <div className="s__inner">
                <div className="u-container">
                  <div className="s__content js-content">
                    <h2 className="s__suptitle t-suptitle">{cfg.curriculum.suptitle}</h2>
                    <p className="s__title t-title">{cfg.curriculum.title}</p>
                    <p className="s__text rte">
                      {cfg.curriculum.textStart}
                      <a
                        href={linkHrefAttr(cfg.curriculum.linkHref)}
                        onClick={(e) => handleLinkClick(e, cfg.curriculum.linkHref)}
                      >
                        {cfg.curriculum.linkLabel}
                      </a>
                      {cfg.curriculum.textEnd}
                    </p>
                    <div className="s__background" />
                  </div>
                </div>

                <div className="s__courses">
                  <h3 className="sb-course sb-course--title js-course">
                    <span className="sb__inner">{cfg.curriculum.centerBadge}</span>
                  </h3>
                  <ul className="s__courses__list">
                    {cfg.curriculum.items.map((topic) => (
                      <li key={topic} className="sb-course js-course">
                        <span className="sb__inner">{topic}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            {/* 5. 3D STACKING FEATURES (01..05) */}
            <div className="s-features-home" id="features">
              <div className="s__inner">
                <div className="s__content js-content">
                  <h2 className="s__suptitle t-suptitle">{cfg.features.suptitle}</h2>
                  <p className="s__title t-title js-title">
                    {cfg.features.titleLine1}
                    <br />
                    {cfg.features.titleLine2}
                  </p>
                </div>

                <div className="s__features js-features">
                  {cfg.features.items.map((feat) => (
                    <div key={feat.num} className="sb-feature js-feature">
                      <div className="sb__inner">
                        <div className="sb__counter">
                          <div className="sb__counter__number sb__counter__number--index">
                            {feat.num}
                          </div>
                          <div className="sb__counter__number sb__counter__number--total">
                            05
                          </div>
                        </div>

                        <div className="sb__icon">
                          <span className="a-svg">
                            <FeatureGlyph kind={feat.svgKind} />
                          </span>
                        </div>

                        <div className="sb__content">
                          <h3 className="sb__title t-title">{feat.title}</h3>
                          <p className="sb__description">{feat.description}</p>
                        </div>

                        <div className="sb__images sb__images--2">
                          <div className="sb__image">
                            <img loading="lazy" src={feat.images[0]} alt={feat.title} width={720} height={720} />
                          </div>
                          <div className="sb__image">
                            <img loading="lazy" src={feat.images[1]} alt={feat.title} width={720} height={720} />
                          </div>
                        </div>
                      </div>

                      <div className="sb__side-counter">{feat.num}</div>
                      <div className="sb__side sb__side--vertical" />
                      <div className="sb__side sb__side--horizontal" />
                    </div>
                  ))}
                </div>

                <div className="s__ruler js-ruler" />
                <canvas className="s__canvas js-canvas" />
              </div>
            </div>

            {/* 6. HALQAH / CLOCK & EXPANDING TILES */}
            <div className="s-community-home" id="halqah">
              <div className="s__inner js-wrapper">
                <div className="s__content js-content">
                  <h2 className="s__title">
                    <small className="s__suptitle t-suptitle">{cfg.community.suptitle}</small>
                    {cfg.community.title}
                  </h2>
                  <div className="s__text rte">{cfg.community.text}</div>
                </div>

                <div className="s__tiles">
                  {cfg.community.tiles.map((tile) => (
                    <figure key={tile.name} className="sb-tile js-tile">
                      <img loading="lazy" className="sb__image" src={tile.image} alt={tile.role} width={720} height={720} />
                      <figcaption className="sb__caption">
                        <h3 className="sb__name js-name">{tile.name}</h3>
                        <p className="sb__role js-role">{tile.role}</p>
                      </figcaption>
                    </figure>
                  ))}
                </div>

                <div className="s__ruler js-ruler" />

                <a
                  className="btn-cta s__cta btn-cta--plain btn-cta--secondary btn-cta--lg"
                  href={linkHrefAttr(cfg.community.ctaHref)}
                  onClick={(e) => handleLinkClick(e, cfg.community.ctaHref)}
                >
                  <span className="btn-cta__inner">{cfg.community.ctaLabel}</span>
                  <span className="btn-cta__ruler js-ruler" />
                </a>

                <div className="s__background">
                  <div className="s__time s__time--top">
                    <div className="s__hours js-hours">00</div>
                    <div className="s__minutes js-minutes">00</div>
                  </div>
                  <div className="s__time s__time--bottom">
                    <div className="s__seconds js-seconds">
                      {['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55',
                        '00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'].map((sec, idx) => (
                        <div key={`${sec}-${idx}`} className="s__second">{sec}</div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="s__canvas-wrapper js-canvas-wrapper">
                  <canvas className="s__canvas js-canvas" />
                </div>
              </div>
            </div>

            {/* 7. EDITIONS / ACCESS CARDS */}
            <div className="s-pricing-home" id="access">
              <div className="u-container">
                <div className="s__content js-content">
                  <h2 className="s__suptitle t-suptitle">{cfg.editions.suptitle}</h2>
                  <p className="s__title t-title">{cfg.editions.title}</p>
                  <p className="s__text rte">{cfg.editions.text}</p>
                </div>

                <div className="s__pricing js-wrapper">
                  {cfg.editions.tiers.map((tier) => (
                    <article
                      key={tier.title}
                      className={`sb-tier js-tier ${tier.highlight ? 'sb-tier--highlight' : ''}`}
                    >
                      <div className="sb__inner">
                        <header className="sb__header">
                          <div className="sb__name js-name">
                            {tier.eyebrow}
                            {tier.stars > 0 && <PlusStarSvg green={tier.stars > 1} />}
                            {tier.stars > 1 && <PlusStarSvg green />}
                          </div>
                          <div className="sb__header__bottom">
                            <h3 className="sb__title t-title">{tier.title}</h3>
                            <div className="sb__price">{tier.badgeText}</div>
                          </div>
                        </header>

                        <div className="sb__content">
                          <ul className="sb__benefits">
                            {tier.benefits.map((b) => (
                              <li key={b} className="sb__benefit">{b}</li>
                            ))}
                          </ul>
                        </div>

                        <footer className="sb__footer">
                          {tier.highlight ? (
                            <a
                              className="btn-cta sb__tier__cta btn-cta--plain btn-cta--secondary btn-cta--lg"
                              href={linkHrefAttr(tier.ctaHref)}
                              onClick={(e) => handleLinkClick(e, tier.ctaHref)}
                            >
                              <span className="btn-cta__inner">{tier.ctaLabel}</span>
                              <span className="btn-cta__ruler js-ruler" />
                            </a>
                          ) : (
                            <a
                              className="btn-simple sb__tier__cta btn-simple--plain btn-simple--lg"
                              href={linkHrefAttr(tier.ctaHref)}
                              onClick={(e) => handleLinkClick(e, tier.ctaHref)}
                            >
                              <span className="btn-simple__inner" data-text={tier.ctaLabel}>
                                {tier.ctaLabel}
                              </span>
                            </a>
                          )}
                          <div className="sb__bottom-text">{tier.bottomNote}</div>
                        </footer>
                      </div>

                      {tier.highlight && (
                        <svg className="sb__background js-background" xmlns="http://www.w3.org/2000/svg">
                          <path d="M0 0 L100 0 L100 100 L0 100 Z" />
                        </svg>
                      )}
                    </article>
                  ))}
                </div>
              </div>
            </div>

            {/* 8. TESTIMONIALS */}
            <div className="s-testimonials-home" id="testimonials">
              <div className="u-container">
                <h2 className="s__title t-title">{cfg.testimonials.title}</h2>
                <div className="s__testimonials js-wrapper">
                  {cfg.testimonials.items.map((item) => (
                    <blockquote
                      key={item.author}
                      className="b-testimonial js-testimonial"
                      data-lg-reveal="true"
                    >
                      <div className="b__text">
                        <p>{item.quote}</p>
                      </div>
                      <footer className="b__footer">
                        <figure
                          className="b__image"
                          style={{
                            width: 56,
                            height: 56,
                            borderRadius: '50%',
                            background: '#2563EB',
                            color: '#FFFFFF',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 700,
                            fontSize: 18,
                          }}
                        >
                          {item.monogram}
                        </figure>
                        <cite className="b__author">
                          {item.author}
                          <span className="b__role">{item.role}</span>
                        </cite>
                      </footer>
                    </blockquote>
                  ))}
                </div>
              </div>
              <svg className="s__svg js-svg">
                <path d="" className="js-path" />
              </svg>
            </div>

            {/* 9. INTERACTIVE FAQ */}
            <div className="s-faq-home is-animated" id="faq">
              <div className="u-container">
                <div className="s__header">
                  <div className="s__ruler js-ruler" />
                  <h2 className="s__title t-title">FAQ</h2>
                </div>

                <dl className="s__faqs js-faqs">
                  {visibleFaqs.map((faq, idx) => {
                    const isOpen = openFaqIdx === idx;
                    return (
                      <div
                        key={faq.question}
                        className={`sb-faq js-faq ${isOpen ? 'is-opened is-active' : ''}`}
                      >
                        <dt
                          className="sb__question js-question"
                          onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                        >
                          <span className="sb__question__inner">{faq.question}</span>
                          <div className="sb__toggle">
                            <div className="sb__toggle__open" />
                            <div className="sb__toggle__close" />
                          </div>
                        </dt>
                        <dd className="sb__answer js-answer">
                          <span className="sb__answer__outer">
                            <span className="sb__answer__inner">{faq.answer}</span>
                          </span>
                        </dd>
                      </div>
                    );
                  })}
                </dl>

                {cfg.faqs.length > 4 && (
                  <button
                    type="button"
                    className="s__more js-more"
                    onClick={() => setFaqExpanded((v) => !v)}
                  >
                    {faqExpanded ? 'Show fewer' : `View more (${cfg.faqs.length - 4})`}
                  </button>
                )}

                <canvas className="s__canvas js-canvas" />
              </div>
            </div>

            {/* 10. CTA FINALE */}
            <div
              className="s-cta-home"
              id="cta"
              data-images={JSON.stringify(cfg.heroImages)}
            >
              <div className="s__inner">
                <div className="s__intro js-intro">
                  <div className="s__intro__text t-title js-intro-title">
                    {cfg.ctaFinale.introText}
                  </div>
                </div>

                <div className="s__scene js-scene">
                  <div className="s__scene__content js-content">
                    <h2 className="s__title t-title">{cfg.ctaFinale.sceneTitle}</h2>
                    <a
                      className="btn-cta s__cta js-cta btn-cta--plain btn-cta--primary btn-cta--2xl"
                      href={linkHrefAttr(cfg.ctaFinale.ctaHref)}
                      onClick={(e) => handleLinkClick(e, cfg.ctaFinale.ctaHref)}
                    >
                      <span className="btn-cta__inner">{cfg.ctaFinale.ctaLabel}</span>
                      <span className="btn-cta__ruler js-ruler" />
                    </a>
                  </div>
                  <canvas className="s__canvas js-canvas" />
                </div>
              </div>
            </div>
          </main>
        )}

        {/* ========================= ABOUT PAGE ========================= */}
        {page === 'about' && (
          <main className="l-flexible-page">
            <div className="s-hero-lp s-hero-lp--no-content s-hero-lp--secondary" data-images={JSON.stringify(cfg.heroImages)}>
              <div className="u-container">
                <div className="s__body">
                  <header className="s__header">
                    <strong className="s__suptitle t-suptitle">{cfg.aboutPage.suptitle}</strong>
                    <h1 className="s__title t-title">
                      {cfg.aboutPage.titleLine1}
                      <br />
                      {cfg.aboutPage.titleLine2}
                    </h1>
                  </header>
                  <p className="s__text">{cfg.aboutPage.lead}</p>
                </div>
              </div>
              <canvas className="s__canvas js-canvas" />
            </div>

            <div className="s-content-blocks-1">
              <div className="u-container">
                <div className="s__content">
                  <h2 className="s__title">
                    <small className="s__suptitle t-suptitle">{cfg.aboutPage.manifestoSuptitle}</small>
                    {cfg.aboutPage.manifestoTitle}
                  </h2>
                  <div className="s__text">
                    <div className="s__text__inner rte">
                      {cfg.aboutPage.manifestoParagraphs.map((p) => (
                        <p key={p}>{p}</p>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="s__blocks">
                  {cfg.aboutPage.blocks.map((b) => (
                    <div key={b.title} className="sb__block">
                      <h3 className="sb__title">{b.title}</h3>
                      <strong className="sb__cat">{b.cat}</strong>
                      <p className="sb__txt">{b.txt}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="s-content-slider">
              <div className="u-container">
                <div className="s__content">
                  <h2 className="s__title">
                    <small className="s__suptitle t-suptitle">{cfg.aboutPage.storySuptitle}</small>
                    {cfg.aboutPage.storyTitle}
                  </h2>
                  <div className="s__text">
                    <p>{cfg.aboutPage.storyText}</p>
                  </div>
                </div>
                <div className="s__blocks js-slides">
                  {cfg.aboutPage.milestones.map((m) => (
                    <div key={m.title} className="sb__block js-slide">
                      <div className="sb__title">
                        <span>{m.year}</span>
                        <h3>{m.title}</h3>
                      </div>
                      <div className="sb__content">
                        <div className="sb__txt rte">
                          <p>{m.txt}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="s-team">
              <div className="u-container">
                <div className="s__header">
                  <h2 className="s__title">{cfg.aboutPage.teamTitle}</h2>
                  <p className="s__text">{cfg.aboutPage.teamText}</p>
                </div>
                <div className="s__items">
                  {cfg.aboutPage.stewards.map((st) => (
                    <div
                      key={st.name}
                      className="sb-member"
                      style={{
                        border: '1px solid rgba(255,255,255,0.2)',
                        padding: '2rem',
                        flex: 1,
                        margin: '0.5rem',
                        background: '#121215',
                      }}
                    >
                      <div
                        style={{
                          width: 52,
                          height: 52,
                          borderRadius: '50%',
                          background: '#2563EB',
                          color: '#FFFFFF',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 700,
                          marginBottom: 16,
                        }}
                      >
                        {st.code}
                      </div>
                      <h3 style={{ fontSize: '1.5rem', color: '#FFFFFF' }}>{st.name}</h3>
                      <p style={{ color: '#10B981', marginTop: 4, fontSize: '0.95rem' }}>{st.role}</p>
                      <p style={{ color: '#A1A1AA', marginTop: 12, fontSize: '0.95rem' }}>{st.bio}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </main>
        )}

        {/* ========================= EVENTS / HALQAH PAGE ========================= */}
        {page === 'events' && (
          <main className="l-flexible-page">
            <div className="s-hero-events s-hero-events--secondary">
              <div className="u-container">
                <div className="s__body">
                  <header className="s__header">
                    <strong className="s__suptitle t-suptitle">{cfg.eventsPage.suptitle}</strong>
                    <h1 className="s__title t-title">{cfg.eventsPage.title}</h1>
                  </header>
                  <p className="s__text">{cfg.eventsPage.text}</p>
                </div>
              </div>
            </div>

            <div className="s-testimonials">
              <div className="u-container">
                <h2 className="s__title">
                  {cfg.eventsPage.bannerCountText} <strong>{cfg.eventsPage.bannerRestText}</strong>
                </h2>
              </div>
            </div>

            <div className="s-content-1 s--primary">
              <div className="u-container">
                <div className="s__content">
                  <h2 className="s__title">{cfg.eventsPage.detailTitle}</h2>
                  <div className="s__text rte">
                    {cfg.eventsPage.detailParagraphs.map((p) => (
                      <p key={p}>{p}</p>
                    ))}
                  </div>
                </div>
                <div className="s__images">
                  {cfg.eventsPage.highlightImages.map((src, i) => (
                    <div key={src} className="s__image">
                      <img loading="lazy" src={src} alt={`Lawaih circle ${i + 1}`} width={720} height={720} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </main>
        )}

        {/* ========================= LEGAL NOTICE PAGE ========================= */}
        {page === 'legal' && (
          <main className="l-page">
            <div className="u-container">
              <div className="l__wrapper">
                <h1 className="l__title t-title">{cfg.legalPage.title}</h1>
                <div className="l__content rte" style={{ marginTop: '3rem', maxWidth: '52rem' }}>
                  <h2>{cfg.legalPage.heading}</h2>
                  <p>{cfg.legalPage.intro}</p>
                  {cfg.legalPage.sections.map((sec) => (
                    <div key={sec.heading} style={{ marginTop: '2rem' }}>
                      <h3>{sec.heading}</h3>
                      <p>{sec.body}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </main>
        )}

        {/* ========================= CREATOR GUIDE / SITELINK PAGES ========================= */}
        {(page === 'get-started' ||
          page === 'access' ||
          page === 'publishing' ||
          page === 'guide' ||
          page === 'support') && (
          <main className="l-page">
            <div className="u-container">
              <div className="l__wrapper" style={{ marginLeft: 0, maxWidth: '62rem' }}>
                {page === 'get-started' && (
                  <>
                    <strong className="s__suptitle t-suptitle">Onboarding</strong>
                    <h1
                      className="l__title t-title"
                      style={{ marginTop: '0.75rem', fontSize: 'clamp(2.4rem, 5.5vw, 4.75rem)', lineHeight: 0.98 }}
                    >
                      Get started with Lawaih Creators
                    </h1>
                    <div className="l__content rte" style={{ margin: '2.5rem 0 0', maxWidth: '52rem' }}>
                      <p>
                        Setting up Creator Studio takes under two minutes for Qaris, Naat Khawans,
                        Sunni scholars, and classical publishers.
                      </p>
                      {[
                        {
                          n: '01',
                          t: 'Sign in with Google or email verification code',
                          d: 'Continue with Google in one click or enter your email for a 6-digit verification code.',
                        },
                        {
                          n: '02',
                          t: 'Claim your public scholar handle',
                          d: 'Choose a permanent URL at lawaih.zainaxes.com/scholar/your-handle with circular portrait & bio.',
                        },
                        {
                          n: '03',
                          t: 'Publish MP3, M4A audio or Sunni Kutub PDFs',
                          d: 'Upload releases directly in Studio with optional Surah numbers (1–114), Urdu Nastaliq kalam, and artwork.',
                        },
                      ].map((step) => (
                        <div
                          key={step.n}
                          style={{
                            marginTop: '1.5rem',
                            padding: '1.5rem',
                            border: '1px solid #000000',
                            background: '#FFFFFF',
                          }}
                        >
                          <div style={{ color: '#2563EB', fontWeight: 700, fontSize: '0.9rem' }}>
                            STEP {step.n}
                          </div>
                          <h3 style={{ marginTop: '0.35rem' }}>{step.t}</h3>
                          <p style={{ marginTop: '0.5rem' }}>{step.d}</p>
                        </div>
                      ))}
                      <div style={{ marginTop: '2.5rem', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                        <a
                          className="btn-cta btn-cta--plain btn-cta--primary"
                          href={linkHrefAttr(authed ? '/creators/dashboard' : '/creators/login')}
                          onClick={(e) => handleLinkClick(e, authed ? '/creators/dashboard' : '/creators/login')}
                        >
                          <span className="btn-cta__inner">
                            {authed ? 'Open Creator Studio' : 'Create Creator Account'}
                          </span>
                        </a>
                      </div>
                    </div>
                  </>
                )}

                {page === 'access' && (
                  <>
                    <strong className="s__suptitle t-suptitle">Verification</strong>
                    <h1
                      className="l__title t-title"
                      style={{ marginTop: '0.75rem', fontSize: 'clamp(2.4rem, 5.5vw, 4.75rem)', lineHeight: 0.98 }}
                    >
                      Verified Scholar Profiles & Blue Tick
                    </h1>
                    <div className="l__content rte" style={{ margin: '2.5rem 0 0', maxWidth: '52rem' }}>
                      <p>
                        Verified profiles render cleanly inside the main Lawaih directory at{' '}
                        <strong>lawaih.zainaxes.com/scholar/your-handle</strong> with zero advertising.
                      </p>
                      {[
                        {
                          title: 'Eligible Publishers',
                          body: 'Qaris, vocal-only Naat Khawans, Sunni scholars, Islamic educational institutes, and archival custodians.',
                        },
                        {
                          title: 'Impersonation Protection',
                          body: 'Canonical classical author handles and reserved paths are protected automatically against lookalikes.',
                        },
                        {
                          title: 'Blue Tick Review',
                          body: 'Complete portrait, clear bio, and compliant Ahl-us-Sunnah releases. Verification is reviewed manually at zero cost.',
                        },
                        {
                          title: 'Publishing Allowance',
                          body: 'Standard Creator accounts publish up to 5 recordings or PDF volumes per 24 hours; verified institutes can request higher limits.',
                        },
                      ].map((card) => (
                        <div
                          key={card.title}
                          style={{
                            marginTop: '1.25rem',
                            padding: '1.5rem',
                            border: '1px solid #000000',
                            background: '#FFFFFF',
                          }}
                        >
                          <h3>{card.title}</h3>
                          <p style={{ marginTop: '0.5rem' }}>{card.body}</p>
                        </div>
                      ))}
                      <div style={{ marginTop: '2.5rem' }}>
                        <a
                          className="btn-cta btn-cta--plain btn-cta--primary"
                          href={linkHrefAttr(authed ? '/creators/profile' : '/creators/login')}
                          onClick={(e) => handleLinkClick(e, authed ? '/creators/profile' : '/creators/login')}
                        >
                          <span className="btn-cta__inner">
                            {authed ? 'Manage Profile' : 'Get Access Now'}
                          </span>
                        </a>
                      </div>
                    </div>
                  </>
                )}

                {page === 'publishing' && (
                  <>
                    <strong className="s__suptitle t-suptitle">Publishing Standards</strong>
                    <h1
                      className="l__title t-title"
                      style={{ marginTop: '0.75rem', fontSize: 'clamp(2.4rem, 5.5vw, 4.75rem)', lineHeight: 0.98 }}
                    >
                      Doctrinal standards & file specs
                    </h1>
                    <div className="l__content rte" style={{ margin: '2.5rem 0 0', maxWidth: '56rem' }}>
                      <h2>Ahl-us-Sunnah wal-Jama’ah Alignment</h2>
                      <p>
                        Lawaih serves mainstream Sunni scholarship across the classical madhahib,
                        Ash’ari and Maturidi creed, and traditional Tasawwuf. Audio releases must remain
                        strictly vocal-only without musical instruments.
                      </p>
                      <div style={{ marginTop: '2rem', overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000000' }}>
                          <thead>
                            <tr style={{ background: '#000000', color: '#FFFFFF', textAlign: 'left' }}>
                              <th style={{ padding: '0.9rem 1rem' }}>Asset</th>
                              <th style={{ padding: '0.9rem 1rem' }}>Formats</th>
                              <th style={{ padding: '0.9rem 1rem' }}>Max Size</th>
                              <th style={{ padding: '0.9rem 1rem' }}>Delivery</th>
                            </tr>
                          </thead>
                          <tbody>
                            {[
                              ['Audio (Tilawat, Naat, Bayan)', 'MP3, M4A (vocal only)', '50 MB / file', 'Internet Archive + HTTP 206'],
                              ['Sunni Kutub Books', 'PDF', '50 MB / file', 'Internet Archive + Range PDF'],
                              ['Portrait Avatar', 'JPG, PNG, WebP (512×512)', '200 KB', 'Supabase Storage CDN'],
                              ['Profile Banner', 'JPG, PNG, WebP (1600×400)', '350 KB', 'Supabase Storage CDN'],
                              ['Release Cover Art', 'JPG, PNG, WebP (800×800)', '250 KB', 'Supabase Storage CDN'],
                            ].map((row) => (
                              <tr key={row[0]} style={{ borderTop: '1px solid rgba(0,0,0,0.2)' }}>
                                <td style={{ padding: '0.85rem 1rem', fontWeight: 600 }}>{row[0]}</td>
                                <td style={{ padding: '0.85rem 1rem' }}>{row[1]}</td>
                                <td style={{ padding: '0.85rem 1rem', fontVariantNumeric: 'tabular-nums' }}>{row[2]}</td>
                                <td style={{ padding: '0.85rem 1rem' }}>{row[3]}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}

                {page === 'guide' && (
                  <>
                    <strong className="s__suptitle t-suptitle">Creator Handbook</strong>
                    <h1
                      className="l__title t-title"
                      style={{ marginTop: '0.75rem', fontSize: 'clamp(2.4rem, 5.5vw, 4.75rem)', lineHeight: 0.98 }}
                    >
                      Metadata, Quran sync & Urdu Kalam
                    </h1>
                    <div className="l__content rte" style={{ margin: '2.5rem 0 0', maxWidth: '52rem' }}>
                      <h2>1. Automatic Quran Mushaf Sync</h2>
                      <p>
                        When uploading Quran Tilawat, assign the Surah number (1–114). Lawaih
                        pairs Uthmani script and Kanz-ul-Iman translations inside Synced Lyrics.
                      </p>
                      <h2 style={{ marginTop: '2rem' }}>2. Urdu Nastaliq Kalam & Optional LRC</h2>
                      <p>
                        Paste verified couplets directly in the Kalam box and provide the poet&apos;s name,
                        or include standard <code>[mm:ss.xx]</code> LRC timestamps for timed scrolling.
                      </p>
                      <div
                        dir="rtl"
                        lang="ur"
                        style={{
                          marginTop: '1rem',
                          padding: '1.25rem 1.5rem',
                          border: '1px solid #000000',
                          fontFamily: "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif",
                          fontSize: '1.35rem',
                          lineHeight: 2.3,
                          textAlign: 'right',
                        }}
                      >
                        وہ کمالِ حسنِ حضور ہے کہ گمانِ نقص جہاں نہیں
                      </div>
                      <h2 style={{ marginTop: '2rem' }}>3. Clean Category & Title Discipline</h2>
                      <p>
                        Keep Quran Tilawat, Naat Sharif, Bayans, and Sunni Kutub in their matching
                        categories with clear English titles and optional Arabic or Urdu script.
                      </p>
                    </div>
                  </>
                )}

                {page === 'support' && (
                  <>
                    <strong className="s__suptitle t-suptitle">Creator Support</strong>
                    <h1
                      className="l__title t-title"
                      style={{ marginTop: '0.75rem', fontSize: 'clamp(2.4rem, 5.5vw, 4.75rem)', lineHeight: 0.98 }}
                    >
                      Support & direct contact
                    </h1>
                    <div className="l__content rte" style={{ margin: '2.5rem 0 0', maxWidth: '52rem' }}>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!supportEmail.trim() || !supportMsg.trim()) {
                            setSupportNotice('Please enter your email and message.');
                            return;
                          }
                          setSupportBusy(true);
                          setSupportNotice(null);
                          try {
                            await sendContactViaFormSubmit({
                              name: supportName.trim() || 'Lawaih Creator',
                              email: supportEmail.trim(),
                              subject: `[Creators Support] ${supportTopic}`,
                              message: supportMsg.trim(),
                            });
                            setSupportNotice('Message submitted cleanly. Our team will respond shortly.');
                            setSupportName('');
                            setSupportMsg('');
                          } catch {
                            setSupportNotice('Could not submit right now. Please try again shortly.');
                          } finally {
                            setSupportBusy(false);
                          }
                        }}
                        style={{
                          padding: '2rem',
                          border: '1px solid #000000',
                          background: '#FFFFFF',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '1.25rem',
                        }}
                      >
                        <h2 style={{ margin: 0 }}>Contact Creator Support</h2>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                          <span style={{ fontWeight: 600 }}>Your Name</span>
                          <input
                            type="text"
                            value={supportName}
                            onChange={(e) => setSupportName(e.target.value)}
                            placeholder="Scholar or Institution Name"
                            style={{ padding: '0.75rem 1rem', border: '1px solid #000000', fontSize: '1rem' }}
                          />
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                          <span style={{ fontWeight: 600 }}>Email Address *</span>
                          <input
                            type="email"
                            required
                            value={supportEmail}
                            onChange={(e) => setSupportEmail(e.target.value)}
                            placeholder="you@example.com"
                            style={{ padding: '0.75rem 1rem', border: '1px solid #000000', fontSize: '1rem' }}
                          />
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                          <span style={{ fontWeight: 600 }}>Topic</span>
                          <select
                            value={supportTopic}
                            onChange={(e) => setSupportTopic(e.target.value)}
                            style={{ padding: '0.75rem 1rem', border: '1px solid #000000', fontSize: '1rem', background: '#FFFFFF' }}
                          >
                            <option value="Verification / Profile Inquiry">Verification / Profile Inquiry</option>
                            <option value="Daily Upload Limit Increase">Daily Upload Limit Increase</option>
                            <option value="Rights / Content Takedown">Rights / Content Takedown</option>
                            <option value="Technical Upload Issue">Technical Upload Issue</option>
                          </select>
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                          <span style={{ fontWeight: 600 }}>Message *</span>
                          <textarea
                            required
                            rows={4}
                            value={supportMsg}
                            onChange={(e) => setSupportMsg(e.target.value)}
                            placeholder="Include your scholar handle or release link if applicable..."
                            style={{ padding: '0.75rem 1rem', border: '1px solid #000000', fontSize: '1rem' }}
                          />
                        </label>
                        {supportNotice ? (
                          <div style={{ color: '#2563EB', fontWeight: 600 }}>{supportNotice}</div>
                        ) : null}
                        <button
                          type="submit"
                          disabled={supportBusy}
                          className="btn-cta btn-cta--plain btn-cta--primary"
                          style={{ alignSelf: 'flex-start', border: 'none', cursor: supportBusy ? 'wait' : 'pointer' }}
                        >
                          <span className="btn-cta__inner">
                            {supportBusy ? 'Submitting...' : 'Send Message'}
                          </span>
                        </button>
                      </form>
                    </div>
                  </>
                )}
              </div>
            </div>
          </main>
        )}

        {/* FOOTER */}
        <footer className="site-foot">
          <div className="u-container">
            <div className="b-foot">
              <div className="b__creds">{cfg.copyrightText}</div>
              <ul className="b__legals">
                {variant === 'creators' ? (
                  <>
                    <li className="menu-item">
                      <a
                        href={linkHrefAttr('/creators/get-started')}
                        onClick={(e) => handleLinkClick(e, '/creators/get-started')}
                        className="menu-link t-link"
                      >
                        Get Started
                      </a>
                    </li>
                    <li className="menu-item">
                      <a
                        href={linkHrefAttr('/creators/publishing')}
                        onClick={(e) => handleLinkClick(e, '/creators/publishing')}
                        className="menu-link t-link"
                      >
                        Publishing
                      </a>
                    </li>
                    <li className="menu-item">
                      <a
                        href={linkHrefAttr('/creators/guide')}
                        onClick={(e) => handleLinkClick(e, '/creators/guide')}
                        className="menu-link t-link"
                      >
                        Guide
                      </a>
                    </li>
                    <li className="menu-item">
                      <a
                        href={linkHrefAttr('/creators/support')}
                        onClick={(e) => handleLinkClick(e, '/creators/support')}
                        className="menu-link t-link"
                      >
                        Support
                      </a>
                    </li>
                  </>
                ) : null}
                <li className="menu-item">
                  <a
                    href={linkHrefAttr(legalHref)}
                    onClick={(e) => handleLinkClick(e, legalHref)}
                    className="menu-link t-link"
                  >
                    Legal Notice
                  </a>
                </li>
              </ul>
              <div className="b__socials">
                <ul className="b-socials">
                  <li className="b__link">
                    <a
                      href={linkHrefAttr('/privacy')}
                      onClick={(e) => handleLinkClick(e, '/privacy')}
                    >
                      Privacy
                    </a>
                  </li>
                  <li className="b__link">
                    <a
                      href={linkHrefAttr('/terms')}
                      onClick={(e) => handleLinkClick(e, '/terms')}
                    >
                      Terms
                    </a>
                  </li>
                  <li className="b__link">
                    <a
                      href={linkHrefAttr('/dmca')}
                      onClick={(e) => handleLinkClick(e, '/dmca')}
                    >
                      DMCA
                    </a>
                  </li>
                  <li className="b__link">
                    <a
                      href={linkHrefAttr('/contact')}
                      onClick={(e) => handleLinkClick(e, '/contact')}
                    >
                      Contact
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </footer>
      </div>

      {/* CUSTOM SCROLLBAR */}
      <div className="site-scrollbar">
        <div className="site-scrollbar__track" />
        <div className="site-scrollbar__thumb js-thumb" />
      </div>
    </div>
  );
};
