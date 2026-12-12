/**
 * Taffarus Tadabbur — Responsive 9-Category Brand Grid (`DuaCategoryGrid`)
 *
 * 2 columns on mobile, 3 columns on tablet/desktop covering all 9
 * `DuaCategoryId` buckets with 1.5px stroke icons, localized EN/UR titles,
 * and clean unboxed tabular item counts.
 */

import React from 'react';
import {
  BookMarked,
  BookOpen,
  Compass,
  HeartPulse,
  Home,
  Layers,
  Repeat,
  Shield,
  Sun,
} from 'lucide-react';
import {
  DUA_CATEGORY_IDS,
  type DuaCategoryId,
  type LocalizedText,
} from '../../types/ibadah.types';

export interface DuaCategoryMeta {
  id: DuaCategoryId;
  title: LocalizedText;
}

export const DUA_CATEGORY_META: Record<DuaCategoryId, DuaCategoryMeta> = {
  daily_routine: {
    id: 'daily_routine',
    title: { ur: 'روزمرہ کی دعائیں', en: 'Daily Routine' },
  },
  salah_masjid: {
    id: 'salah_masjid',
    title: { ur: 'نماز و مسجد', en: 'Salah & Masjid' },
  },
  morning_evening: {
    id: 'morning_evening',
    title: { ur: 'صبح و شام', en: 'Morning & Evening' },
  },
  wazifah_karimah: {
    id: 'wazifah_karimah',
    title: { ur: 'الوظیفۃ الکریمہ', en: 'Al-Wazifah al-Karimah' },
  },
  manzil_ruqyah: {
    id: 'manzil_ruqyah',
    title: { ur: 'منزل و رقیہ', en: 'Manzil & Ruqyah' },
  },
  rohani_ilaj: {
    id: 'rohani_ilaj',
    title: { ur: 'روحانی علاج', en: 'Rohani Ilaj' },
  },
  durood_istighfar: {
    id: 'durood_istighfar',
    title: { ur: 'درود و استغفار', en: 'Durood & Istighfar' },
  },
  six_kalimas: {
    id: 'six_kalimas',
    title: { ur: '۶ کلمے اور ایمان', en: '6 Kalimas & Iman' },
  },
  distress_travel: {
    id: 'distress_travel',
    title: { ur: 'پریشانی و سفر', en: 'Distress & Travel' },
  },
};

function CategoryIcon({ categoryId }: { categoryId: DuaCategoryId }) {
  const props = { size: 19, strokeWidth: 1.5, 'aria-hidden': true as const };
  switch (categoryId) {
    case 'daily_routine':
      return <Home {...props} />;
    case 'salah_masjid':
      return <BookMarked {...props} />;
    case 'morning_evening':
      return <Sun {...props} />;
    case 'wazifah_karimah':
      return <BookOpen {...props} />;
    case 'manzil_ruqyah':
      return <Shield {...props} />;
    case 'rohani_ilaj':
      return <HeartPulse {...props} />;
    case 'durood_istighfar':
      return <Repeat {...props} />;
    case 'six_kalimas':
      return <Layers {...props} />;
    case 'distress_travel':
      return <Compass {...props} />;
  }
}

export interface DuaCategoryGridProps {
  counts: Record<DuaCategoryId, number>;
  onSelectCategory: (categoryId: DuaCategoryId) => void;
}

export const DuaCategoryGrid: React.FC<DuaCategoryGridProps> = ({
  counts,
  onSelectCategory,
}) => {
  return (
    <section
      aria-label="Dua Categories"
      data-testid="ibadah-category-grid"
      className="ibadah-cat-grid"
    >
      {DUA_CATEGORY_IDS.map((categoryId) => {
        const meta = DUA_CATEGORY_META[categoryId];
        const count = counts[categoryId] ?? 0;

        return (
          <button
            key={categoryId}
            type="button"
            data-testid={`ibadah-category-${categoryId}`}
            aria-label={`${meta.title.en}, ${count} items`}
            onClick={() => onSelectCategory(categoryId)}
            className="ibadah-cat-card"
          >
            <div className="ibadah-cat-top">
              <span className="ibadah-cat-icon">
                <CategoryIcon categoryId={categoryId} />
              </span>
              <span
                data-testid={`ibadah-category-count-${categoryId}`}
                className="ibadah-cat-count"
              >
                {count}
              </span>
            </div>

            <div className="ibadah-cat-copy">
              <span className="ibadah-cat-title-en">{meta.title.en}</span>
              <span
                dir="rtl"
                lang="ur"
                className="ibadah-cat-title-ur"
              >
                {meta.title.ur}
              </span>
            </div>
          </button>
        );
      })}
    </section>
  );
};

export default DuaCategoryGrid;
