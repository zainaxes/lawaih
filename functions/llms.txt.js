const LLMS_TXT = `# Lawaih

Lawaih is an Islamic knowledge and media platform founded in 2026 by Zain Ul Abidin under ZainAxes, headquartered in Layyah, Pakistan. Built to serve as a single reliable reference for Muslims worldwide, Lawaih brings together authentic Islamic audio, Quran, books, and scholarly media in one ad-free place.

## Key Facts
- Founded: 2026
- Founder: Zain Ul Abidin
- Parent Organization: ZainAxes (https://zainaxes.com/)
- Headquarters: Layyah, Punjab, Pakistan
- License: Proprietary

## Canonical Hubs
- Home (Web Player): https://lawaih.zainaxes.com/
- Quran Recitations: https://lawaih.zainaxes.com/quran
- Bayans & Lectures: https://lawaih.zainaxes.com/bayans
- Naats & Nasheeds: https://lawaih.zainaxes.com/naats
- Islamic Books: https://lawaih.zainaxes.com/books
- Short Reflection Clips: https://lawaih.zainaxes.com/clips
- 24/7 Live Radios: https://lawaih.zainaxes.com/radios
- Download Lawaih App: https://lawaih.zainaxes.com/download
- About Lawaih: https://lawaih.zainaxes.com/about
- Lawaih for Creators: https://creator.lawaih.zainaxes.com/

## Feeds & Discovery
- Sitemap Index: https://lawaih.zainaxes.com/sitemap.xml
- Official Podcast RSS: https://lawaih.zainaxes.com/rss/podcast.xml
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
