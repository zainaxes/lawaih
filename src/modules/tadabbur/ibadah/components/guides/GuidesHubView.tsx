/**
 * Taffarus Tadabbur — Ibadah Guides Hub (`GuidesHubView`)
 */

import React, { useMemo } from 'react';
import {
  BookOpen,
  ChevronRight,
  CircleDot,
  Clock,
  Compass,
  Droplets,
  HeartHandshake,
  Landmark,
  MapPin,
  Moon,
  MoonStar,
  Scale,
  Star,
  Sun,
  Users,
  Waves,
  Wind,
  type LucideIcon,
} from 'lucide-react';
import { CANONICAL_GUIDE_REGISTRY } from '../../data/canonicalGuideRegistry';
import type {
  GuideGroupId,
  GuideRecord,
  GuideVariantKey,
  GuideVariantPayload,
} from '../../types/ibadah.types';

export interface GuideGroupDescriptor {
  id: GuideGroupId;
  titleEn: string;
  titleUr: string;
}

export const GUIDE_GROUPS: readonly GuideGroupDescriptor[] = [
  { id: 'purification', titleEn: 'Purification', titleUr: 'طہارت' },
  { id: 'daily_salah', titleEn: 'Daily Salah', titleUr: 'پنجگانہ نماز اور مسائل' },
  { id: 'special_salah', titleEn: 'Special Salah', titleUr: 'خصوصی نمازیں' },
  { id: 'haramain', titleEn: 'Haramain', titleUr: 'حرمین و مناسک' },
] as const;

const GUIDE_ICON_MAP: Record<string, LucideIcon> = {
  wudu: Droplets,
  ghusl: Waves,
  tayammum: Wind,
  namaz: Compass,
  witr: Moon,
  sajdah_sahw: Scale,
  qaza_salah: Clock,
  jamaat_sunnah: Users,
  janazah: HeartHandshake,
  eidain: Sun,
  tarawih: MoonStar,
  tahajjud: Star,
  istikhara: BookOpen,
  salat_ut_tasbih: CircleDot,
  eclipse_salah: CircleDot,
  umrah: Landmark,
  hajj_5_days: MapPin,
};

export function buildMergedGuideCatalog(
  loadedGuides: readonly GuideRecord[]
): GuideRecord[] {
  const byId = new Map<string, GuideRecord>(loadedGuides.map((g) => [g.id, g]));

  return [...CANONICAL_GUIDE_REGISTRY]
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((entry) => {
      const populated = byId.get(entry.id);
      if (populated) {
        const mergedVariants: typeof populated.variants = { ...populated.variants };
        for (const [variantKey, regMeta] of Object.entries(entry.variants)) {
          const existing = mergedVariants[variantKey];
          if (existing && regMeta?.video?.altLanguageVideo && !existing.video.altLanguageVideo) {
            mergedVariants[variantKey] = {
              ...existing,
              video: {
                ...existing.video,
                altLanguageVideo: regMeta.video.altLanguageVideo,
              },
            };
          }
        }
        return {
          ...populated,
          variants: mergedVariants,
          orderIndex: entry.orderIndex,
        };
      }

      const synthesizedVariants: Partial<Record<GuideVariantKey, GuideVariantPayload>> &
        Record<string, GuideVariantPayload> = {};

      for (const [variantKey, meta] of Object.entries(entry.variants)) {
        if (!meta) continue;
        synthesizedVariants[variantKey] = {
          summaryCounts: meta.summaryCounts,
          video: meta.video,
          steps: [],
        };
      }

      return {
        id: entry.id,
        group: entry.group,
        title: entry.title,
        variantType: entry.variantType,
        variants: synthesizedVariants,
        orderIndex: entry.orderIndex,
      };
    });
}

function getPrimaryVariantPayload(guide: GuideRecord): GuideVariantPayload | undefined {
  if (guide.variants.default) return guide.variants.default;
  if (guide.variants.men) return guide.variants.men;
  if (guide.variants.adult_male) return guide.variants.adult_male;
  const firstKey = Object.keys(guide.variants)[0];
  return firstKey ? guide.variants[firstKey] : undefined;
}

export function formatSummaryMeta(guide: GuideRecord): string {
  const payload = getPrimaryVariantPayload(guide);
  if (!payload) return '';
  const parts: string[] = [];
  const { fard, wajib, sunnah } = payload.summaryCounts;
  if (typeof fard === 'number' && fard > 0) parts.push(`${fard} Fard`);
  if (typeof wajib === 'number' && wajib > 0) parts.push(`${wajib} Wajib`);
  if (typeof sunnah === 'number' && sunnah > 0) parts.push(`${sunnah} Sunnah`);
  if (payload.steps.length > 0) {
    parts.push(`${payload.steps.length} Steps`);
  }
  return parts.join(' · ');
}

export interface GuidesHubViewProps {
  guides: readonly GuideRecord[];
  onSelectGuide: (guide: GuideRecord) => void;
}

export const GuidesHubView: React.FC<GuidesHubViewProps> = ({
  guides,
  onSelectGuide,
}) => {
  const catalog = useMemo(() => buildMergedGuideCatalog(guides), [guides]);

  const grouped = useMemo(() => {
    return GUIDE_GROUPS.map((group) => ({
      group,
      items: catalog.filter((g) => g.group === group.id),
    }));
  }, [catalog]);

  return (
    <section
      aria-label="Ibadah Guides"
      data-testid="ibadah-guides-hub"
      className="ibadah-guides-hub"
    >
      {grouped.map(({ group, items }) => (
        <div
          key={group.id}
          data-testid={`ibadah-guide-group-${group.id}`}
          className="ibadah-guide-section"
        >
          <div className="ibadah-guide-section-header">
            <h2 className="ibadah-guide-section-title">{group.titleEn}</h2>
            <span dir="rtl" lang="ur" className="ibadah-guide-section-ur">
              {group.titleUr}
            </span>
          </div>

          <div className="ibadah-guide-grid">
            {items.map((guide) => {
              const Icon = GUIDE_ICON_MAP[guide.id] ?? BookOpen;
              const summaryLine = formatSummaryMeta(guide);
              const variantHint =
                guide.variantType === 'gender'
                  ? 'Men · Women'
                  : guide.variantType === 'janazah_deceased'
                    ? '4 Variants'
                    : null;

              return (
                <button
                  key={guide.id}
                  type="button"
                  data-testid={`ibadah-guide-card-${guide.id}`}
                  data-variant-type={guide.variantType}
                  onClick={() => onSelectGuide(guide)}
                  className="ibadah-guide-card"
                >
                  <div className="ibadah-guide-card-top">
                    <span className="ibadah-guide-card-icon" aria-hidden="true">
                      <Icon size={18} strokeWidth={1.5} />
                    </span>

                    <div className="ibadah-guide-card-top-right">
                      {variantHint ? (
                        <span className="ibadah-guide-variant-tag">{variantHint}</span>
                      ) : null}
                      <ChevronRight
                        size={16}
                        strokeWidth={1.5}
                        aria-hidden="true"
                        className="ibadah-guide-chevron"
                      />
                    </div>
                  </div>

                  <div className="ibadah-guide-card-body">
                    <span className="ibadah-guide-card-title-en">{guide.title.en}</span>
                    <span dir="rtl" lang="ur" className="ibadah-guide-card-title-ur">
                      {guide.title.ur}
                    </span>
                  </div>

                  {summaryLine ? (
                    <span className="ibadah-guide-card-meta">{summaryLine}</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
};
