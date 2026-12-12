/**
 * Taffarus Tadabbur — Feature #4: Browse Discovery Rails (`TierDiscoverySection.tsx`)
 *
 * Renders the 4 clean discovery sections when no search query or filter is active:
 *  - Section A: 5 Historical Tiers (Exact Priority Order)
 *  - Section B: Historical Roles (Scholars & Muhaddithin · Commanders & Leaders · Pious Traders)
 *  - Section C: Regional Origins (Arabic · Turkish · Persian / Urdu · Central Asian & Global)
 *  - Section D: Quick Refiners (Quranic · Darul Ifta Verified · Short (≤5) · Muhammad / Abdul)
 */

import React from 'react';
import { ChevronRight } from 'lucide-react';
import type {
  NameHistoricalTier,
  NameRoleTag,
  NamesLang,
  NamesOriginFilter,
} from '../../types/names.types';

export interface TierDiscoverySectionProps {
  lang: NamesLang;
  totalLibraryCount: number;
  countForTier: (tier: NameHistoricalTier) => number;
  onSelectTier: (tier: NameHistoricalTier) => void;
  onJumpToAlphabet: () => void;
  onSelectRole: (role: NameRoleTag) => void;
  onSelectOrigin: (origin: NamesOriginFilter) => void;
  onToggleQuranic: () => void;
  onToggleDarulIftaVerified: () => void;
  onToggleShortNames: () => void;
  onToggleCompoundPrefix: () => void;
}

interface HistoricalTierCardConfig {
  id: NameHistoricalTier | 'complete_library';
  indexLabel: string;
  titleEn: string;
  honorificAr?: string;
  subtitleEn: string;
  subtitleUr: string;
}

export const HISTORICAL_TIER_DISCOVERY_ORDER: readonly HistoricalTierCardConfig[] = [
  {
    id: 'anbiya',
    indexLabel: '01',
    titleEn: 'Anbiya',
    honorificAr: 'عليه السلام',
    subtitleEn: 'Prophets & Wives',
    subtitleUr: 'انبیائے کرام اور ازواجِ مطہرات',
  },
  {
    id: 'righteous_pre_islam',
    indexLabel: '02',
    titleEn: 'Righteous Before Prophet ﷺ',
    subtitleEn: 'Zulqarnain, Luqman, Khizr, Maryam, Asiya',
    subtitleUr: 'ذوالقرنین، لقمان، خضر، مریم، آسیہ',
  },
  {
    id: 'ashab',
    indexLabel: '03',
    titleEn: 'Ashab',
    honorificAr: 'رضي الله عنهم',
    subtitleEn: 'Sahaba, Sahabiyat & Ahl-e-Bayt',
    subtitleUr: 'صحابہ، صحابیات اور اہلِ بیت',
  },
  {
    id: 'awliya',
    indexLabel: '04',
    titleEn: 'Awliya Allah',
    honorificAr: 'رحمهم الله',
    subtitleEn: 'Classical Saints & Pious Scholars',
    subtitleUr: 'اولیاء اللہ، ائمہ اور محدثین',
  },
  {
    id: 'complete_library',
    indexLabel: '05',
    titleEn: 'Complete A–Z & ا–ی Library',
    subtitleEn: 'Full indexed English & Urdu directory',
    subtitleUr: 'مکمل حروفِ تہجی کی فہرست کھولیں',
  },
] as const;

const ROLE_CHIPS: ReadonlyArray<{
  id: NameRoleTag;
  labelEn: string;
  labelUr: string;
}> = [
  { id: 'scholar_muhaddith', labelEn: 'Scholars & Muhaddithin', labelUr: 'علماء و محدثین' },
  { id: 'commander_leader', labelEn: 'Commanders & Leaders', labelUr: 'فاتحین و قائدین' },
  { id: 'pious_trader', labelEn: 'Pious Traders', labelUr: 'نیک تاجر' },
];

const ORIGIN_CHIPS: ReadonlyArray<{
  id: NamesOriginFilter;
  labelEn: string;
  labelUr?: string;
}> = [
  { id: 'arabic', labelEn: 'Arabic', labelUr: 'عربی' },
  { id: 'turkish', labelEn: 'Turkish', labelUr: 'ترکی' },
  { id: 'persian_urdu', labelEn: 'Persian / Urdu', labelUr: 'فارسی/اردو' },
  { id: 'central_asian_global', labelEn: 'Central Asian & Global' },
];

export const TierDiscoverySection: React.FC<TierDiscoverySectionProps> = ({
  lang,
  totalLibraryCount,
  countForTier,
  onSelectTier,
  onJumpToAlphabet,
  onSelectRole,
  onSelectOrigin,
  onToggleQuranic,
  onToggleDarulIftaVerified,
  onToggleShortNames,
  onToggleCompoundPrefix,
}) => {
  const isUrdu = lang === 'ur';

  return (
    <div className="nm-discovery-stack" data-testid="tier-discovery-section">
      {/* Section A: 5 Historical Tiers in Exact Priority Order */}
      <section className="nm-section" aria-labelledby="nm-heading-tiers">
        <h2 id="nm-heading-tiers" className="nm-section-heading">
          {isUrdu ? (
            <span dir="rtl" lang="ur">
              تاریخی درجات
            </span>
          ) : (
            'Historical Tiers'
          )}
        </h2>

        <div className="nm-tier-list" data-testid="historical-tiers-list">
          {HISTORICAL_TIER_DISCOVERY_ORDER.map((tier) => {
            const tierCount =
              tier.id === 'complete_library' ? totalLibraryCount : countForTier(tier.id);

            return (
              <button
                key={tier.id}
                type="button"
                className="nm-tier-row"
                onClick={() => {
                  if (tier.id === 'complete_library') {
                    onJumpToAlphabet();
                  } else {
                    onSelectTier(tier.id);
                  }
                }}
                data-testid={`tier-card-${tier.id}`}
              >
                <span className="nm-tier-index" aria-hidden="true">
                  {tier.indexLabel}
                </span>

                <span className="nm-tier-copy">
                  <span className="nm-tier-title">
                    <span dir="ltr">{tier.titleEn}</span>
                    {tier.honorificAr && (
                      <span className="nm-tier-honorific" dir="rtl" lang="ar">
                        {tier.honorificAr}
                      </span>
                    )}
                  </span>
                  <span
                    className="nm-tier-subtitle"
                    dir={isUrdu ? 'rtl' : 'ltr'}
                    lang={lang}
                  >
                    {isUrdu ? tier.subtitleUr : tier.subtitleEn}
                  </span>
                </span>

                <span className="nm-tier-trailing">
                  <span className="nm-tier-count">{tierCount}</span>
                  <ChevronRight size={16} aria-hidden="true" />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Section B: Historical Roles */}
      <section className="nm-section" aria-labelledby="nm-heading-roles">
        <h2 id="nm-heading-roles" className="nm-section-heading">
          {isUrdu ? (
            <span dir="rtl" lang="ur">
              تاریخی شخصیات و کردار
            </span>
          ) : (
            'Historical Roles'
          )}
        </h2>

        <div className="nm-chip-wrap" data-testid="historical-roles-strip">
          {ROLE_CHIPS.map((role) => (
            <button
              key={role.id}
              type="button"
              className="nm-filter-chip"
              onClick={() => onSelectRole(role.id)}
              data-testid={`role-chip-${role.id}`}
            >
              <span dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
                {isUrdu ? role.labelUr : role.labelEn}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Section C: Regional Origins (Horizontal Scroll Rail) */}
      <section className="nm-section" aria-labelledby="nm-heading-origins">
        <h2 id="nm-heading-origins" className="nm-section-heading">
          {isUrdu ? (
            <span dir="rtl" lang="ur">
              علاقائی نسبت
            </span>
          ) : (
            'Regional Origins'
          )}
        </h2>

        <div className="nm-chip-rail" data-testid="regional-origins-strip">
          {ORIGIN_CHIPS.map((origin) => (
            <button
              key={origin.id}
              type="button"
              className="nm-filter-chip"
              onClick={() => onSelectOrigin(origin.id)}
              data-testid={`origin-chip-${origin.id}`}
            >
              <span dir="ltr">{origin.labelEn}</span>
              {origin.labelUr && (
                <span className="nm-chip-ur" dir="rtl" lang="ur">
                  ({origin.labelUr})
                </span>
              )}
            </button>
          ))}
        </div>
      </section>

      {/* Section D: Quick Refiners */}
      <section className="nm-section" aria-labelledby="nm-heading-refiners">
        <h2 id="nm-heading-refiners" className="nm-section-heading">
          {isUrdu ? (
            <span dir="rtl" lang="ur">
              فوری فلٹرز
            </span>
          ) : (
            'Quick Refiners'
          )}
        </h2>

        <div className="nm-chip-wrap" data-testid="quick-refiners-strip">
          <button
            type="button"
            className="nm-filter-chip"
            onClick={onToggleQuranic}
            data-testid="refiner-quranic"
          >
            Quranic
          </button>
          <button
            type="button"
            className="nm-filter-chip"
            onClick={onToggleDarulIftaVerified}
            data-testid="refiner-verified"
          >
            Darul Ifta Verified
          </button>
          <button
            type="button"
            className="nm-filter-chip"
            onClick={onToggleShortNames}
            data-testid="refiner-short"
          >
            Short (≤5)
          </button>
          <button
            type="button"
            className="nm-filter-chip"
            onClick={onToggleCompoundPrefix}
            data-testid="refiner-compound"
          >
            Muhammad / Abdul
          </button>
        </div>
      </section>
    </div>
  );
};
