export type SiteVariant = 'main' | 'creators';
export type MarketingPageKey =
  | 'home'
  | 'about'
  | 'events'
  | 'legal'
  | 'get-started'
  | 'access'
  | 'publishing'
  | 'guide'
  | 'support';

export interface NavMenuItem {
  label: string;
  href: string;
  pageKey?: MarketingPageKey;
}

export interface FeatureItem {
  num: string;
  title: string;
  description: string;
  images: [string, string];
  svgKind: 'mushaf' | 'naat' | 'kutub' | 'salah' | 'apps';
}

export interface CommunityTile {
  image: string;
  name: string;
  role: string;
}

export interface EditionTier {
  eyebrow: string;
  title: string;
  badgeText: string;
  highlight?: boolean;
  stars: number;
  benefits: string[];
  ctaLabel: string;
  ctaHref: string;
  bottomNote: string;
}

export interface TestimonialItem {
  quote: string;
  author: string;
  role: string;
  monogram: string;
}

export interface FaqEntry {
  question: string;
  answer: string;
}

export interface SiteExperienceConfig {
  variant: SiteVariant;
  brandWordmark: string;
  brandBadge?: string;
  barDescription: string;
  barSecondaryLink: { label: string; href: string };
  barPrimaryCta: { label: string; href: string };
  navAuthLinks: Array<{ label: string; href: string; primary?: boolean }>;
  navMenuItems: NavMenuItem[];
  copyrightText: string;
  heroTitle: string;
  heroImages: string[];
  message: {
    line1: string;
    line2: string;
    sub: string;
    reveal1: string;
    reveal2: string;
  };
  about: {
    suptitle: string;
    title: string;
    plates: [string, string, string, string];
    textBefore: string;
    labelEdu: string;
    textMid1: string;
    labelTech: string;
    textMid2: string;
    labelNet: string;
    textAfter: string;
  };
  curriculum: {
    suptitle: string;
    title: string;
    textStart: string;
    linkLabel: string;
    linkHref: string;
    textEnd: string;
    centerBadge: string;
    items: string[];
  };
  features: {
    suptitle: string;
    titleLine1: string;
    titleLine2: string;
    items: FeatureItem[];
  };
  community: {
    suptitle: string;
    title: string;
    text: string;
    tiles: [CommunityTile, CommunityTile, CommunityTile, CommunityTile];
    ctaLabel: string;
    ctaHref: string;
  };
  editions: {
    suptitle: string;
    title: string;
    text: string;
    tiers: [EditionTier, EditionTier, EditionTier];
  };
  testimonials: {
    title: string;
    items: [TestimonialItem, TestimonialItem, TestimonialItem];
  };
  faqs: FaqEntry[];
  ctaFinale: {
    introText: string;
    sceneTitle: string;
    ctaLabel: string;
    ctaHref: string;
  };
  aboutPage: {
    suptitle: string;
    titleLine1: string;
    titleLine2: string;
    lead: string;
    manifestoSuptitle: string;
    manifestoTitle: string;
    manifestoParagraphs: string[];
    blocks: Array<{ cat: string; title: string; txt: string }>;
    storySuptitle: string;
    storyTitle: string;
    storyText: string;
    milestones: Array<{ year: string; title: string; txt: string }>;
    teamTitle: string;
    teamText: string;
    stewards: Array<{ name: string; role: string; bio: string; code: string }>;
  };
  eventsPage: {
    suptitle: string;
    title: string;
    text: string;
    bannerCountText: string;
    bannerRestText: string;
    detailTitle: string;
    detailParagraphs: string[];
    highlightImages: string[];
  };
  legalPage: {
    title: string;
    heading: string;
    intro: string;
    sections: Array<{ heading: string; body: string }>;
  };
}

export const HERO_HALAL_IMAGES: string[] = [
  '/categories/haramain-hajj.webp',
  '/categories/madinah-courtyard.webp',
  '/categories/quran-tilawat.webp',
  '/categories/sunni-kutub.webp',
  '/categories/islamic-arch.webp',
  '/categories/meraj-aqsa.webp',
  '/categories/tafsir-manuscript.webp',
  '/categories/naat-madinah.webp',
  '/categories/azan-minaret.webp',
  '/categories/aulia-architecture.webp',
];

export const MAIN_EXPERIENCE: SiteExperienceConfig = {
  variant: 'main',
  brandWordmark: 'Lawaih',
  barDescription: 'Free Ahl-us-Sunnah Quran, Naat & Sunni Kutub platform.',
  barSecondaryLink: { label: 'For Creators', href: '/creators' },
  barPrimaryCta: { label: 'Start Listening', href: '/listen' },
  navAuthLinks: [
    { label: 'Get the App', href: '/download' },
    { label: 'Sign In', href: '/creators/login', primary: true },
  ],
  navMenuItems: [
    { label: 'Listen', href: '/listen' },
    { label: 'Events', href: '/events', pageKey: 'events' },
    { label: 'Get App', href: '/download' },
    { label: 'Creators', href: '/creators' },
    { label: 'About', href: '/about-us', pageKey: 'about' },
  ],
  copyrightText: '©2026 Lawaih · ZainAxes',
  heroTitle: 'Listen to sacred elm step by step',
  heroImages: HERO_HALAL_IMAGES,
  message: {
    line1: 'Authentic Elm',
    line2: 'is scattered.',
    sub: 'Finding verified Sunni audio and Kutub offline is often fragmented...',
    reveal1: 'It doesn’t',
    reveal2: 'have to be...',
  },
  about: {
    suptitle: 'Overview',
    title: 'Lawaih brings every sacred treasure into one quiet home.',
    plates: [
      '/marketing/about-plate-1.png',
      '/marketing/about-plate-2.png',
      '/marketing/about-plate-3.png',
      '/marketing/about-plate-4.png',
    ],
    textBefore: 'Everything you seek for daily remembrance — in one sanctuary. Recite with ',
    labelEdu: 'Quran',
    textMid1: ', reflect alongside ',
    labelTech: 'Kutub',
    textMid2: ', and gather inside a calm ',
    labelNet: 'Halqah',
    textAfter: ' built strictly on Ahl-us-Sunnah wal-Jama’ah foundations with zero ads.',
  },
  curriculum: {
    suptitle: 'Catalog',
    title: 'Built for daily reflection',
    textStart: 'Explore verified ',
    linkLabel: 'Quran recitations',
    linkHref: '/quran',
    textEnd: ', vocal-only Naat kalam, and classical Sunni books arranged cleanly for focused worship.',
    centerBadge: '20+ Archives',
    items: [
      'Surah Ar-Rahman Synced',
      'Kanz-ul-Iman Translation',
      'Word-Level Mushaf Timing',
      'Mustafa Jaan-e-Rehmat',
      'Bahar-e-Shariat Fiqh',
      'Fatawa Razawiyyah',
      'Khaza’in al-Irfan Tafsir',
      'Hada’iq-e-Bakhshish Kalam',
      'Sahih al-Bukhari Volumes',
      'Hanafi Prayer & Qibla',
      'Live Haramain Streams',
      'Masjid an-Nabawi Audio',
      'Durood Shareef Circles',
      'Seerah of the Beloved ﷺ',
      'Offline Native PDF Kutub',
      'Digital Tasbih Counter',
      'Hijri Calendar Events',
      'Vocal-Only Hamd & Naat',
      'Aqeedah Ahl-us-Sunnah',
      'Halqah Device Syncing',
    ],
  },
  features: {
    suptitle: 'Experience',
    titleLine1: 'Quiet tools',
    titleLine2: 'for your deen',
    items: [
      {
        num: '01',
        title: 'Synced Mushaf',
        description: 'Follow Arabic Quran recitation word by word paired cleanly with Ala Hazrat Kanz-ul-Iman.',
        images: ['/marketing/feature-mushaf-1.png', '/marketing/feature-mushaf-2.png'],
        svgKind: 'mushaf',
      },
      {
        num: '02',
        title: 'Naat Kalam',
        description: 'Vocal-only Naat Sharif and Hamd with time-synced Urdu Nastaliq poetry and zero instruments.',
        images: ['/marketing/feature-naat-1.png', '/marketing/feature-naat-2.png'],
        svgKind: 'naat',
      },
      {
        num: '03',
        title: 'Sunni Kutub',
        description: 'Open classical PDF Tafsir, Fiqh, and Hadith books online or save them cleanly offline.',
        images: ['/marketing/feature-kutub-1.png', '/marketing/feature-kutub-2.png'],
        svgKind: 'kutub',
      },
      {
        num: '04',
        title: 'Salah & Halqah',
        description: 'Accurate Hanafi and Shafi’i prayer times, Qibla compass, Digital Tasbih, and live rooms.',
        images: ['/marketing/feature-salah-1.png', '/marketing/feature-salah-2.png'],
        svgKind: 'salah',
      },
      {
        num: '05',
        title: 'All Platforms',
        description: 'Native background playback and local offline downloads on Android, iOS, iPadOS, and desktop.',
        images: ['/marketing/feature-apps-1.png', '/marketing/feature-apps-2.png'],
        svgKind: 'apps',
      },
    ],
  },
  community: {
    suptitle: 'Halqah',
    title: 'Sync',
    text: 'Gather across cities in synchronized Tilawat and Bayan listening sessions — peaceful focus without ads or distraction.',
    tiles: [
      { image: '/categories/haramain-hajj.webp', name: 'Recite', role: 'Haramain Live Streams' },
      { image: '/categories/madinah-courtyard.webp', name: 'Reflect', role: 'Vocal Naat Kalam' },
      { image: '/categories/sunni-kutub.webp', name: 'Study', role: 'Classical Sunni Kutub' },
      { image: '/categories/islamic-arch.webp', name: 'Gather', role: 'Synced Halqah Rooms' },
    ],
    ctaLabel: 'Start Listening',
    ctaHref: '/listen',
  },
  editions: {
    suptitle: 'Editions',
    title: 'Choose how you listen & study',
    text: 'Lawaih keeps sacred knowledge free and ad-free everywhere — stream in browser or install native apps.',
    tiers: [
      {
        eyebrow: 'Lawaih',
        title: 'Web',
        badgeText: 'Free',
        stars: 0,
        benefits: [
          'Instant access to Quran Tilawat & Kanz-ul-Iman',
          'Synced Mushaf and Urdu Nastaliq Naat viewer',
          'Classical Sunni PDF Kutub range reader',
          'Built-in Salah times, Qibla, and Digital Tasbih',
          'Runs cleanly in any modern desktop or mobile browser',
        ],
        ctaLabel: 'Start Listening',
        ctaHref: '/listen',
        bottomNote: 'Zero ads · Zero sign-up required',
      },
      {
        eyebrow: 'Lawaih',
        title: 'Apps',
        badgeText: 'Free',
        highlight: true,
        stars: 1,
        benefits: [
          'Native apps for Android, iOS, iPadOS, Windows, macOS, Linux',
          'Background playback and Lock Screen / CarPlay controls',
          'Real device filesystem offline audio & book downloads',
          'Instant Over-the-Air web updates and native updaters',
          'Full parity with the Web Player and Creator profiles',
        ],
        ctaLabel: 'Get the App',
        ctaHref: '/download',
        bottomNote: 'Signed releases via ZainAxes',
      },
      {
        eyebrow: 'Lawaih',
        title: 'Plus',
        badgeText: 'Soon',
        stars: 2,
        benefits: [
          'Coming soon with zero paywalls on Quran or classical Kutub',
          'Extended cloud handoff and family Halqah sync presets',
          'Scholarly citation bundles and deeper Tafsir crosslinks',
          'Supports ongoing Internet Archive & R2 preservation costs',
          'Want to contribute recordings today? Open Creator Portal',
        ],
        ctaLabel: 'For Creators',
        ctaHref: '/creators',
        bottomNote: 'Free core always preserved',
      },
    ],
  },
  testimonials: {
    title: 'Trusted by readers & listeners',
    items: [
      {
        quote: 'Having word-synced Quran recitation next to Kanz-ul-Iman and Bahar-e-Shariat offline removed every distraction from daily study.',
        author: 'Muhammad Bilal Qadri',
        role: 'Classical Kutub Archivist',
        monogram: 'BQ',
      },
      {
        quote: 'Every Naat recording stays completely free of musical instruments, with crisp Nastaliq poetry aligned cleanly beneath.',
        author: 'Hafiz Anas Raza',
        role: 'Quran & Naat Curator',
        monogram: 'AR',
      },
      {
        quote: 'Built from one disciplined codebase so travelers get authentic lock-screen Tilawat and offline PDFs on Android, iOS, and Linux.',
        author: 'Zain Ul Abidin',
        role: 'Founder & Maintainer · ZainAxes',
        monogram: 'ZA',
      },
    ],
  },
  faqs: [
    {
      question: 'Is Lawaih completely free and ad-free?',
      answer: 'Yes. Lawaih carries zero advertisements, zero tracking pixels inside playback, and zero paywalls on Quran Tilawat, Naats, Bayans, or Sunni Kutub.',
    },
    {
      question: 'Does Lawaih require an account to listen or read books?',
      answer: 'No. Every listener can play audio, read Mushaf and Kanz-ul-Iman, check Hanafi Salah times, and download offline files without signing in.',
    },
    {
      question: 'What doctrinal standard does the catalog follow?',
      answer: 'Content is curated strictly for Ahl-us-Sunnah wal-Jama’ah authenticity, featuring classical Hanafi scholarship, Kanz-ul-Iman, and vocal-only Naat Sharif.',
    },
    {
      question: 'Where are audio files and PDF Kutub stored?',
      answer: 'Recordings and PDF volumes are indexed cleanly from public archives like Internet Archive and Creator-submitted Cloudflare R2 vaults.',
    },
    {
      question: 'Which native platforms does Lawaih support?',
      answer: 'Lawaih runs on the Web Player (/listen) plus native builds for Android (APK/AAB), iPhone (iOS), iPadOS, Windows, macOS, and Linux via /download.',
    },
    {
      question: 'How do scholars or publishers submit authentic recordings?',
      answer: 'Qaris, Naat Khawans, and Sunni publishers can open the Creators Portal (/creators) to sign in with Google or email verification and upload releases.',
    },
    {
      question: 'How is Lawaih Plus handled?',
      answer: 'Lawaih Plus is marked Coming Soon and will never lock essential Quran recitation, classical Kutub, or offline reading behind subscriptions.',
    },
    {
      question: 'How do I report an attribution issue or request takedown?',
      answer: 'Right-click or open any item report menu, visit /dmca, or contact report@zainaxes.com for direct removal assistance.',
    },
  ],
  ctaFinale: {
    introText: 'Ready to reflect?',
    sceneTitle: 'Enter a calmer listening sanctuary',
    ctaLabel: 'Start Listening',
    ctaHref: '/listen',
  },
  aboutPage: {
    suptitle: 'About Lawaih',
    titleLine1: 'Remembrance',
    titleLine2: 'without noise.',
    lead: 'Lawaih is built by ZainAxes for students of sacred knowledge, families, and travelers who want authentic Sunni audio and classical Kutub without ads or clutter.',
    manifestoSuptitle: 'Mission',
    manifestoTitle: 'Preserving authentic Elm.',
    manifestoParagraphs: [
      'Sacred recitation and classical texts were never meant to compete inside ad-driven feeds.',
      'Lawaih is where authentic Ahl-us-Sunnah audio meets calm design.',
      'We pair reliable offline streaming with respected sources — Kanz-ul-Iman, Bahar-e-Shariat, vocal-only Naat kalam, and verified Tilawat — so listeners focus cleanly.',
      'Every feature stays intentionally restrained and transparent.',
    ],
    blocks: [
      { cat: 'Catalog', title: 'The Texts.', txt: 'Word-synced Quran recitation paired with Kanz-ul-Iman translation, classical Hanafi Kutub, and time-aligned Urdu Nastaliq poetry.' },
      { cat: 'Native', title: 'The Apps.', txt: 'One shared TypeScript architecture powering Web, Android, iOS, iPadOS, Windows, macOS, and Linux with true local storage.' },
      { cat: 'Creators', title: 'The Scholars.', txt: 'Verified profiles backed by Cloudflare R2 and Internet Archive so authentic recordings endure without link rot.' },
    ],
    storySuptitle: 'Roadmap',
    storyTitle: 'Built To Endure Cleanly',
    storyText: 'From initial Web cataloging to six native platforms and verified creator publishing.',
    milestones: [
      { year: '2024', title: 'FOUNDATION ARCHIVE', txt: 'Cataloged core Quran recitations, vocal-only Naat collections, and classical Sunni PDF volumes with clean metadata.' },
      { year: '2025', title: 'ENCORE PLAYER ENGINE', txt: 'Introduced the calm 3-pane desktop player, Kanz-ul-Iman verse sync, Hanafi prayer calculator, and offline caching.' },
      { year: '2026', title: 'CREATORS & 6-OS APPS', txt: 'Shipped native Capacitor mobile apps, Tauri desktop apps, Halqah rooms, and the verified Lawaih Creator Studio.' },
    ],
    teamTitle: 'Built With Care & Discipline',
    teamText: 'Stewarded independently by ZainAxes with focus on doctrinal clarity and software craftsmanship.',
    stewards: [
      { name: 'Zain Ul Abidin', role: 'Founder & Lead Engineer · ZainAxes', bio: 'Architect of Lawaih across web, mobile, and desktop targets.', code: 'ZA' },
      { name: 'Kutub Editorial', role: 'Text & Metadata Verification', bio: 'Maintains accurate titles, authors, and range-streamed Sunni PDF books.', code: 'KT' },
      { name: 'Moderation Review', role: 'Ahl-us-Sunnah Integrity Check', bio: 'Screens creator profiles and reports cleanly with zero automated bloat.', code: 'MR' },
    ],
  },
  eventsPage: {
    suptitle: 'Halqah & Gatherings',
    title: 'Join Shared Quran & Remembrance Circles',
    text: 'Listen together across cities inside real-time Halqah sessions — synchronized playback without distractions.',
    bannerCountText: 'Unified',
    bannerRestText: 'listeners gathering worldwide',
    detailTitle: 'Synchronized listening built around the Sunnah',
    detailParagraphs: [
      'A Halqah connects small circles of family, students, and friends onto the exact same Surah or Bayan timestamp.',
      'Open any track in the Web Player or click Halqah Connect from the bottom bar to start or join a live session code.',
    ],
    highlightImages: [
      '/categories/haramain-hajj.webp',
      '/categories/madinah-courtyard.webp',
      '/categories/sunni-kutub.webp',
      '/categories/islamic-arch.webp',
    ],
  },
  legalPage: {
    title: 'Legal & Publishing Notice',
    heading: 'Terms, Privacy & Copyright',
    intro: 'Lawaih is an independent platform by ZainAxes (zainaxes.com) providing free, ad-free access to Ahl-us-Sunnah audio and classical texts.',
    sections: [
      { heading: 'Privacy & Local Storage', body: 'Listeners need no account. Liked tracks, playlists, and offline files stay strictly on your device unless you sign in to Creator Studio.' },
      { heading: 'Media Indexing & Ownership', body: 'All copyrights remain with respective scholars, publishers, and rights holders. Third-party archive items link cleanly to original sources.' },
      { heading: 'Copyright Removal & Contact', body: 'Submit content reports directly via any track menu or email report@zainaxes.com (general inquiries: contact@zainaxes.com).' },
    ],
  },
};

export const CREATORS_EXPERIENCE: SiteExperienceConfig = {
  variant: 'creators',
  brandWordmark: 'Lawaih',
  brandBadge: 'Creators',
  barDescription: 'Publish verified Quran, Naat & Sunni Kutub permanently.',
  barSecondaryLink: { label: 'Sign In', href: '/creators/login' },
  barPrimaryCta: { label: 'Open Creator Studio', href: '/creators/dashboard' },
  navAuthLinks: [
    { label: 'Sign In', href: '/creators/login' },
    { label: 'Create Creator Account', href: '/creators/login', primary: true },
  ],
  navMenuItems: [
    { label: 'Studio', href: '/creators/dashboard' },
    { label: 'Events', href: '/creators/events', pageKey: 'events' },
    { label: 'Sign In', href: '/creators/login' },
    { label: 'Web Player', href: '/listen' },
    { label: 'About', href: '/creators/about-us', pageKey: 'about' },
  ],
  copyrightText: '©2026 Lawaih for Creators · ZainAxes',
  heroTitle: 'Publish sacred voice step by step',
  heroImages: HERO_HALAL_IMAGES,
  message: {
    line1: 'Authentic Elm',
    line2: 'deserves permanence.',
    sub: 'Scattered recordings vanish online without structured archives...',
    reveal1: 'Keep every work',
    reveal2: 'preserved here...',
  },
  about: {
    suptitle: 'Creators Portal',
    title: 'Lawaih Studio makes publishing effortless and enduring.',
    plates: [
      '/marketing/about-plate-4.png',
      '/marketing/about-plate-1.png',
      '/marketing/about-plate-2.png',
      '/marketing/about-plate-3.png',
    ],
    textBefore: 'Everything Qaris, Naat Khawans, and Sunni publishers need — in one console. Claim your ',
    labelEdu: 'Verified',
    textMid1: ' handle, archive audio inside ',
    labelTech: 'Cloudflare R2',
    textMid2: ' & Internet Archive, and reach every listener across ',
    labelNet: 'Lawaih',
    textAfter: ' free of ads.',
  },
  curriculum: {
    suptitle: 'Publishing Suite',
    title: 'Built for scholars & publishers',
    textStart: 'Review our ',
    linkLabel: 'publishing standards',
    linkHref: '/creators/publishing',
    textEnd: ', upload high-bitrate vocal audio or PDF Kutub, and manage clean editions from one place.',
    centerBadge: 'Studio Workflow',
    items: [
      'Verified Scholar Handle',
      'Blue Tick Review',
      'Cloudflare R2 Vault',
      'Internet Archive Mirror',
      'Surah Ayah Timecodes',
      'Kanz-ul-Iman Alignment',
      'Urdu Nastaliq Kalam',
      'Vocal-Only Compliance',
      'PDF Byte-Range Prep',
      'Clean Cover Art Specs',
      'Zero Advertising Policy',
      'Collection Curation',
      'Metadata Editing',
      'Instant Content Takedown',
      'Google OAuth Sign-In',
      '6-Digit Email OTP',
      'Public Scholar Profile',
      'Banner & Bio Setup',
      'Moderation Transparency',
      'Global CDN Streaming',
    ],
  },
  features: {
    suptitle: 'Infrastructure',
    titleLine1: 'Built for',
    titleLine2: 'lasting archives',
    items: [
      {
        num: '01',
        title: 'Verified Profiles',
        description: 'Claim your permanent lawaih.zainaxes.com/scholar/handle link and Blue Tick verification.',
        images: ['/marketing/about-plate-4.png', '/marketing/feature-apps-2.png'],
        svgKind: 'mushaf',
      },
      {
        num: '02',
        title: 'Archive Vault',
        description: 'Upload MP3, M4A, or PDF volumes mirrored safely to Cloudflare R2 and Internet Archive.',
        images: ['/marketing/feature-kutub-1.png', '/marketing/feature-kutub-2.png'],
        svgKind: 'kutub',
      },
      {
        num: '03',
        title: 'Kalam & Mushaf',
        description: 'Attach synced Arabic verses and Urdu Nastaliq poetry cleanly beside every release.',
        images: ['/marketing/feature-mushaf-1.png', '/marketing/feature-naat-1.png'],
        svgKind: 'naat',
      },
      {
        num: '04',
        title: 'Direct Studio',
        description: 'Edit titles, organize collections, and manage published works in real time without gatekeepers.',
        images: ['/marketing/about-plate-1.png', '/marketing/feature-apps-1.png'],
        svgKind: 'salah',
      },
      {
        num: '05',
        title: 'Pure Standards',
        description: 'Strict Ahl-us-Sunnah editorial review keeps every release free of musical instruments and ads.',
        images: ['/marketing/feature-naat-2.png', '/marketing/about-plate-2.png'],
        svgKind: 'apps',
      },
    ],
  },
  community: {
    suptitle: 'Contributors',
    title: 'Studio',
    text: 'Trusted Qaris, Naat Khawans, and classical publishers preserving authentic Sunni Elm together worldwide.',
    tiles: [
      { image: '/categories/quran-tilawat.webp', name: 'Recite', role: 'Verified Qaris' },
      { image: '/categories/naat-madinah.webp', name: 'Recount', role: 'Urdu Naat Khawans' },
      { image: '/categories/tafsir-manuscript.webp', name: 'Preserve', role: 'Classical Publishers' },
      { image: '/categories/bayan-lectures.webp', name: 'Educate', role: 'Sunni Scholars' },
    ],
    ctaLabel: 'Create Creator Account',
    ctaHref: '/creators/login',
  },
  editions: {
    suptitle: 'Creator Tiers',
    title: 'Open publishing for verified voices',
    text: 'Every Creator account on Lawaih includes full publishing tools at zero cost.',
    tiers: [
      {
        eyebrow: 'Lawaih Creators',
        title: 'Account',
        badgeText: 'Free',
        stars: 0,
        benefits: [
          'Sign in via Google OAuth or 6-digit email verification code',
          'Claim your permanent Lawaih scholar profile page',
          'Edit biography, portrait, and header banner cleanly',
          'Zero fees or ad-revenue cuts ever',
          'Instant access to Creator Guidelines and specs',
        ],
        ctaLabel: 'Create Creator Account',
        ctaHref: '/creators/login',
        bottomNote: 'Free forever · Zero card required',
      },
      {
        eyebrow: 'Lawaih Creators',
        title: 'Studio',
        badgeText: 'Free',
        highlight: true,
        stars: 1,
        benefits: [
          'Upload Quran Tilawat, vocal Naat, Bayans, and Sunni PDF Kutub',
          'Backed by Cloudflare R2 & Internet Archive preservation',
          'Submit for Verified Blue Tick scholar review',
          'Edit or unpublish releases cleanly at any time',
          'Live moderation alerts and appeal portal included',
        ],
        ctaLabel: 'Open Creator Studio',
        ctaHref: '/creators/dashboard',
        bottomNote: 'Active Creator dashboard',
      },
      {
        eyebrow: 'Lawaih Creators',
        title: 'Archive',
        badgeText: 'Open',
        stars: 2,
        benefits: [
          'Dedicated support for institutional Sunni libraries & seminaries',
          'Batch Kutub PDF & recitation metadata indexing',
          'Direct takedown and copyright coordination via ZainAxes',
          'Structured Kanz-ul-Iman & Nastaliq formatting templates',
          'Need verification guidance? Read the Creator Handbook',
        ],
        ctaLabel: 'Sign In',
        ctaHref: '/creators/login',
        bottomNote: 'Moderation team assisted',
      },
    ],
  },
  testimonials: {
    title: 'Built alongside faithful contributors',
    items: [
      {
        quote: 'Submitting classical Urdu & Arabic Kutub into Lawaih takes minutes, and every page streams smoothly even on slow connections.',
        author: 'Muhammad Bilal Qadri',
        role: 'Classical Kutub Archivist',
        monogram: 'BQ',
      },
      {
        quote: 'Having a verified scholar URL with zero distracting sidebar clutter keeps listeners anchored to Tilawat and Naat Sharif.',
        author: 'Hafiz Anas Raza',
        role: 'Verified Tilawat Contributor',
        monogram: 'AR',
      },
      {
        quote: 'Our goal was permanent storage and transparent moderation so scholars control their authentic catalog safely.',
        author: 'Zain Ul Abidin',
        role: 'Platform Architect · ZainAxes',
        monogram: 'ZA',
      },
    ],
  },
  faqs: [
    {
      question: 'Who can open a Lawaih Creator account?',
      answer: 'Qaris, vocal-only Naat Khawans, Ahl-us-Sunnah scholars, seminaries, and publishers sharing authentic Islamic audio or classical books.',
    },
    {
      question: 'How do I sign in to Creator Studio?',
      answer: 'Click Sign In or Create Creator Account to authenticate cleanly using Google OAuth or a 6-digit one-time email verification code.',
    },
    {
      question: 'What audio and document formats are accepted?',
      answer: 'Audio accepts MP3 and M4A recordings without musical instruments. Books accept PDF documents paired with accurate Sunni attribution.',
    },
    {
      question: 'Does uploading cost anything or place ads on my lectures?',
      answer: 'Never. Creator accounts, R2/Internet Archive storage integration, and global distribution remain 100% free and ad-free.',
    },
    {
      question: 'How do I receive the Verified Blue Tick badge?',
      answer: 'Complete onboarding with your real name, handle, and portrait, then submit releases adhering to Ahl-us-Sunnah publishing standards for review.',
    },
    {
      question: 'Can I edit or delete my uploads after publishing?',
      answer: 'Yes. Inside Creator Studio (/creators/content), you can edit release metadata or permanently remove your uploaded media.',
    },
  ],
  ctaFinale: {
    introText: 'Ready to publish?',
    sceneTitle: 'Preserve your authentic archive permanently',
    ctaLabel: 'Open Creator Studio',
    ctaHref: '/creators/dashboard',
  },
  aboutPage: {
    suptitle: 'About Creators',
    titleLine1: 'Preserve voice',
    titleLine2: 'with integrity.',
    lead: 'Lawaih for Creators gives Sunni scholars, Qaris, and classical publishers a distraction-free, zero-ad sanctuary backed by permanent storage.',
    manifestoSuptitle: 'Manifesto',
    manifestoTitle: 'Stewarding sacred archives.',
    manifestoParagraphs: [
      'Precious bayans, recitations, and classical texts deserve more than fleeting social feeds.',
      'Lawaih for Creators is built for lasting scholarly preservation.',
      'We pair simple uploading tools, clean verification, and transparent moderation with R2 & Internet Archive resilience.',
      'Zero monetization traps. Pure utility for authentic Ahl-us-Sunnah voices.',
    ],
    blocks: [
      { cat: 'Identity', title: 'Verified Handles.', txt: 'One clean permanent profile URL (/scholar/handle) with portrait, banner, and Blue Tick verification.' },
      { cat: 'Storage', title: 'R2 & Archive.', txt: 'Upload audio and classical PDF books straight into durable storage engineered for byte-range streaming.' },
      { cat: 'Integrity', title: 'Sunni Standards.', txt: 'Vocal-only audio discipline, authentic Urdu Nastaliq kalam, and careful community moderation.' },
    ],
    storySuptitle: 'Publishing Flow',
    storyTitle: 'Simple From First Upload',
    storyText: 'Sign in with Google or OTP, finish onboarding, and publish directly.',
    milestones: [
      { year: 'STEP 01', title: 'AUTHENTICATE', txt: 'Sign in using Google or a 6-digit verification code without complex passwords.' },
      { year: 'STEP 02', title: 'ONBOARD PROFILE', txt: 'Choose your public scholar handle, bio, and circular mark portrait.' },
      { year: 'STEP 03', title: 'PUBLISH RELEASES', txt: 'Upload MP3 Tilawat, vocal Naat, Bayans, or PDF Kutub and manage everything cleanly in Studio.' },
    ],
    teamTitle: 'Creator Support & Review',
    teamText: 'Human-led verification ensuring clarity, attribution accuracy, and Ahl-us-Sunnah standards.',
    stewards: [
      { name: 'Zain Ul Abidin', role: 'Founder & Lead Engineer · ZainAxes', bio: 'Maintains Creator Studio, authentication, and storage pipelines.', code: 'ZA' },
      { name: 'Content Verification', role: 'Doctrine & Format Review', bio: 'Reviews Blue Tick applications and reported media fairness.', code: 'CV' },
      { name: 'Archival Team', role: 'Kutub & Metadata Curation', bio: 'Preserves classic Sunni titles and bilingual transliterations.', code: 'AT' },
    ],
  },
  eventsPage: {
    suptitle: 'Creator Gatherings',
    title: 'Contributor Halqahs & Archival Clinics',
    text: 'Collaborate on clean Mushaf word syncing, Nastaliq kalam preparation, and permanent Kutub preservation.',
    bannerCountText: 'Global',
    bannerRestText: 'contributors preserving Sunni Elm',
    detailTitle: 'Built to serve Qaris, Naat Khawans, and Publishers',
    detailParagraphs: [
      'Contributors can review formatting standards anytime in /creators/publishing and /creators/guide.',
      'Use Creator Studio to publish recordings and host synchronized Halqah listening circles for students.',
    ],
    highlightImages: [
      '/categories/quran-tilawat.webp',
      '/categories/naat-madinah.webp',
      '/categories/tafsir-manuscript.webp',
      '/categories/bayan-lectures.webp',
    ],
  },
  legalPage: {
    title: 'Creator Legal & Publishing Notice',
    heading: 'Creator Terms & Copyright',
    intro: 'Governing participation in Lawaih for Creators by ZainAxes (creators.lawaih.zainaxes.com).',
    sections: [
      { heading: 'Publishing Standards', body: 'All uploads must adhere to Ahl-us-Sunnah wal-Jama’ah principles and vocal-only audio standards without musical instruments.' },
      { heading: 'Creator Ownership & Appeals', body: 'Creators retain rights to original works and may appeal moderation decisions directly through Studio or report@zainaxes.com.' },
      { heading: 'Content Removal', body: 'Rights holders may request immediate removal via /dmca or report@zainaxes.com.' },
    ],
  },
};
