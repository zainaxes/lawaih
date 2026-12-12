const LLMS_TXT = `# Taffarus

Taffarus is an Islamic knowledge and media platform founded in 2026 by Zain Ul Abidin under ZainAxes, headquartered in Layyah, Pakistan. Built to serve as a single reliable reference for Muslims worldwide, Taffarus brings together authentic Islamic audio, Quran, books, and scholarly media in one ad-free place.

## Key Facts
- Founded: 2026
- Founder: Zain Ul Abidin
- Parent Organization: ZainAxes (https://zainaxes.com/)
- Headquarters: Layyah, Punjab, Pakistan
- License: Proprietary

## Canonical Hubs
- Home (Web Player): https://taffarus.com/
- Quran Recitations: https://taffarus.com/quran
- Bayans & Lectures: https://taffarus.com/bayans
- Naats & Nasheeds: https://taffarus.com/naats
- Islamic Books: https://taffarus.com/books
- Short Reflection Clips: https://taffarus.com/clips
- 24/7 Live Radios: https://taffarus.com/radios
- Download Taffarus App: https://taffarus.com/download
- About Taffarus: https://taffarus.com/about
- Taffarus for Creators: https://creator.taffarus.com/

## Feeds & Discovery
- Sitemap Index: https://taffarus.com/sitemap.xml
- Official Podcast RSS: https://taffarus.com/rss/podcast.xml
`;

export async function onRequestGet() {
  return new Response(LLMS_TXT, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function onRequestHead() {
  return new Response(null, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
