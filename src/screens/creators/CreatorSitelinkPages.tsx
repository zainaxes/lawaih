import React, { useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE } from '../../constants/encoreTheme';
import { sendContactViaFormSubmit } from '../../services/formSubmitService';
import { CreatorFooter, CreatorMasthead } from './CreatorChrome';

export type CreatorSitelinkSlug = 'get-started' | 'access' | 'publishing' | 'guide' | 'support';

interface CreatorSitelinkPagesProps {
  page: CreatorSitelinkSlug;
  isSignedIn: boolean;
  onNavigateCreator: (subPath: string) => void;
}

const SUPPORT_FAQS = [
  {
    q: 'Is Lawaih for Creators completely free?',
    a: 'Yes. Uploading Quran Tilawat, Naat Sharif, Bayans, and Sunni PDF Kutub is 100% free forever with zero ads or subscription tiers.',
  },
  {
    q: 'Where are my audio and PDF files stored?',
    a: 'Audio recordings and PDF manuscripts are streamed securely to the Internet Archive (archive.org) for permanent preservation, while avatars and cover artwork are served from Supabase Storage.',
  },
  {
    q: 'How do I receive the Verified Blue Tick?',
    a: 'Complete your profile onboarding with a clear display name, bio, and authentic recordings or books. Lawaih administrators review active profiles and toggle the Verified Blue Tick directly.',
  },
  {
    q: 'Can I upload classical recordings or books on behalf of a renowned scholar?',
    a: 'Yes. Select "Publish on behalf of an existing scholar/author" in the upload form so the release links cleanly to their canonical Lawaih profile rather than creating duplicate names.',
  },
  {
    q: 'What happens when I delete an upload?',
    a: 'Deleting an item immediately removes it from public search and scholar pages on lawaih.zainaxes.com and issues a cascade delete request to the Internet Archive.',
  },
];

export const CreatorSitelinkPages: React.FC<CreatorSitelinkPagesProps> = ({
  page,
  isSignedIn,
  onNavigateCreator,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 860;

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('Verification / Profile Inquiry');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !message.trim()) {
      setSubmitNotice('Please enter your email and message.');
      return;
    }
    setSubmitting(true);
    setSubmitNotice(null);
    try {
      await sendContactViaFormSubmit({
        name: name.trim() || 'Lawaih Creator',
        email: email.trim(),
        subject: `[Creators Support] ${subject}`,
        message: message.trim(),
      });
      setSubmitNotice('Message sent to contact@zainaxes.com. We will reply shortly.');
      setName('');
      setEmail('');
      setMessage('');
    } catch {
      setSubmitNotice('Could not submit right now. Email contact@zainaxes.com directly.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ minHeight: '100dvh', backgroundColor: '#000000', color: '#FFFFFF' }}>
      <CreatorMasthead
        currentSubPath={`/${page}`}
        isSignedIn={isSignedIn}
        onNavigateCreator={onNavigateCreator}
      />

      <main style={{ maxWidth: 960, margin: '0 auto', padding: isDesktop ? '64px 32px 96px' : '40px 20px 72px' }}>
        {page === 'get-started' ? (
          <div>
            <div style={{ color: ENCORE.accentGreen, fontSize: 12.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              Onboarding
            </div>
            <h1 style={{ margin: '10px 0 0', fontSize: 'clamp(2rem, 4vw, 3.25rem)', fontWeight: 800, letterSpacing: '-0.04em', lineHeight: 1.08 }}>
              Get started with Lawaih for Creators
            </h1>
            <p style={{ margin: '16px 0 0', color: ENCORE.textSecondary, fontSize: 16.5, lineHeight: 1.65, maxWidth: 680 }}>
              Whether you are a Qari, Naat Khawan, Ahl-us-Sunnah scholar, publisher, or community archivist, setting up your studio takes less than two minutes.
            </p>

            <div style={{ marginTop: 40, display: 'flex', flexDirection: 'column', gap: 16 }}>
              {[
                {
                  n: '01',
                  t: 'Sign in with Google or 6-digit email code',
                  d: 'No passwords to memorize. Enter your email to receive a 6-digit verification code via noreply@zainaxes.com or continue with Google in one click.',
                },
                {
                  n: '02',
                  t: 'Claim your scholar URL and upload your portrait',
                  d: 'Pick a permanent handle at lawaih.zainaxes.com/scholar/your-name. Existing verified scholar slugs and reserved paths are automatically protected against impersonation.',
                },
                {
                  n: '03',
                  t: 'Publish MP3/M4A audio or Sunni Kutub PDFs',
                  d: 'Upload files up to 50 MB directly from Creator Studio. Add optional Urdu Nastaliq kalam, Surah numbers (1–114), and WebP cover artwork.',
                },
              ].map((s) => (
                <div
                  key={s.n}
                  style={{
                    backgroundColor: '#121212',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 10,
                    padding: 24,
                    display: 'grid',
                    gridTemplateColumns: '44px minmax(0, 1fr)',
                    gap: 16,
                  }}
                >
                  <span style={{ color: ENCORE.accentGreen, fontSize: 18, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                    {s.n}
                  </span>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>{s.t}</h2>
                    <p style={{ margin: '8px 0 0', color: ENCORE.textSecondary, fontSize: 14.5, lineHeight: 1.65 }}>
                      {s.d}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ marginTop: 32 }}>
              <button
                type="button"
                onClick={() => onNavigateCreator(isSignedIn ? '/dashboard' : '/login')}
                style={{
                  height: 48,
                  padding: '0 28px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: ENCORE.accentGreen,
                  color: '#000000',
                  fontSize: 15,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {isSignedIn ? 'Open Creator Studio' : 'Create your account'}
              </button>
            </div>
          </div>
        ) : null}

        {page === 'access' ? (
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: ENCORE.accentVerified, fontSize: 13, fontWeight: 700 }}>
              <Ionicons name="checkmark-circle" size={16} color={ENCORE.accentVerified} />
              <span>Verified Scholar Profiles</span>
            </div>
            <h1 style={{ margin: '10px 0 0', fontSize: 'clamp(2rem, 4vw, 3.25rem)', fontWeight: 800, letterSpacing: '-0.04em', lineHeight: 1.08 }}>
              Get access & claim your Verified Blue Tick
            </h1>
            <p style={{ margin: '16px 0 0', color: ENCORE.textSecondary, fontSize: 16.5, lineHeight: 1.65, maxWidth: 680 }}>
              Every creator profile renders with 100% parity inside Lawaih&apos;s public scholar directory at <strong style={{ color: '#FFFFFF' }}>lawaih.zainaxes.com/scholar/your-slug</strong>.
            </p>

            <div style={{ marginTop: 36, display: 'grid', gridTemplateColumns: isDesktop ? '1fr 1fr' : '1fr', gap: 16 }}>
              {[
                {
                  title: 'Who can publish',
                  body: 'Qaris, Naat Khawans, Sunni scholars, Islamic educational institutes, madaris, publishers, and dedicated community archivists.',
                },
                {
                  title: 'Impersonation protection',
                  body: 'All existing verified scholar and classical author slugs are locked automatically. Official representatives can request profile linkage via Support.',
                },
                {
                  title: 'Blue Tick review criteria',
                  body: 'Complete portrait, clear bio, and authentic Ahl-us-Sunnah uploads. Verification is granted manually by Lawaih administrators at zero cost.',
                },
                {
                  title: 'Daily publishing allowance',
                  body: 'Standard accounts can publish up to 5 audio recordings or books every 24 hours. Verified libraries can request higher daily quotas.',
                },
              ].map((card) => (
                <div
                  key={card.title}
                  style={{
                    backgroundColor: '#121212',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 10,
                    padding: 24,
                  }}
                >
                  <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>{card.title}</h2>
                  <p style={{ margin: '10px 0 0', color: ENCORE.textSecondary, fontSize: 14.5, lineHeight: 1.65 }}>
                    {card.body}
                  </p>
                </div>
              ))}
            </div>

            <div style={{ marginTop: 32, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => onNavigateCreator(isSignedIn ? '/profile' : '/login')}
                style={{
                  height: 48,
                  padding: '0 28px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: '#FFFFFF',
                  color: '#000000',
                  fontSize: 15,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {isSignedIn ? 'Manage Profile' : 'Get access now'}
              </button>
            </div>
          </div>
        ) : null}

        {page === 'publishing' ? (
          <div>
            <div style={{ color: ENCORE.accentGreen, fontSize: 12.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              Publishing Guidelines
            </div>
            <h1 style={{ margin: '10px 0 0', fontSize: 'clamp(2rem, 4vw, 3.25rem)', fontWeight: 800, letterSpacing: '-0.04em', lineHeight: 1.08 }}>
              Doctrinal standards & file specifications
            </h1>

            <div
              style={{
                marginTop: 32,
                backgroundColor: '#121212',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: 10,
                padding: 24,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Strict Ahl-us-Sunnah wal-Jama&apos;ah Alignment</h2>
              <p style={{ margin: '10px 0 0', color: ENCORE.textSecondary, fontSize: 14.5, lineHeight: 1.7 }}>
                Lawaih strictly serves mainstream Sunni scholarship across the four classical madhahib (Hanafi, Maliki, Shafi&apos;i, Hanbali), Ash&apos;ari and Maturidi creed, and classical Tasawwuf. All audio must be strictly vocal-only with zero musical instruments. Non-compliant uploads are removed promptly.
              </p>
            </div>

            <div style={{ marginTop: 20, overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', backgroundColor: '#121212', borderRadius: 10, overflow: 'hidden' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', textAlign: 'left' }}>
                    <th style={{ padding: '14px 16px', fontSize: 12.5, color: ENCORE.textSecondary }}>Asset Type</th>
                    <th style={{ padding: '14px 16px', fontSize: 12.5, color: ENCORE.textSecondary }}>Accepted Formats</th>
                    <th style={{ padding: '14px 16px', fontSize: 12.5, color: ENCORE.textSecondary }}>Max Size</th>
                    <th style={{ padding: '14px 16px', fontSize: 12.5, color: ENCORE.textSecondary }}>Storage & Delivery</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ['Audio (Tilawat, Naat, Bayan)', 'MP3, M4A (vocal only)', '50 MB / file', 'Internet Archive IAS3 + HTTP 206 Proxy'],
                    ['Sunni Kutub Books', 'PDF (valid %PDF- header)', '50 MB / file', 'Internet Archive IAS3 + PDF.js Streaming'],
                    ['Profile Avatar', 'JPG, PNG, WebP -> 512×512 WebP', '200 KB', 'Supabase Storage CDN'],
                    ['Profile Banner', 'JPG, PNG, WebP -> 1600×400 WebP', '350 KB', 'Supabase Storage CDN'],
                    ['Release Cover Art', 'JPG, PNG, WebP -> 800×800 WebP', '250 KB', 'Supabase Storage CDN'],
                  ].map((row) => (
                    <tr key={row[0]} style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                      <td style={{ padding: '14px 16px', fontSize: 14, fontWeight: 700 }}>{row[0]}</td>
                      <td style={{ padding: '14px 16px', fontSize: 13.5, color: ENCORE.textSecondary }}>{row[1]}</td>
                      <td style={{ padding: '14px 16px', fontSize: 13.5, fontVariantNumeric: 'tabular-nums' }}>{row[2]}</td>
                      <td style={{ padding: '14px 16px', fontSize: 13.5, color: ENCORE.textSecondary }}>{row[3]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {page === 'guide' ? (
          <div>
            <div style={{ color: ENCORE.accentGreen, fontSize: 12.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              Creator Handbook
            </div>
            <h1 style={{ margin: '10px 0 0', fontSize: 'clamp(2rem, 4vw, 3.25rem)', fontWeight: 800, letterSpacing: '-0.04em', lineHeight: 1.08 }}>
              Metadata, Quran sync & Urdu Kalam formatting
            </h1>

            <div style={{ marginTop: 32, display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ backgroundColor: '#121212', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10, padding: 24 }}>
                <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>1. Automatic Quran Mushaf Sync</h2>
                <p style={{ margin: '10px 0 0', color: ENCORE.textSecondary, fontSize: 14.5, lineHeight: 1.65 }}>
                  When uploading Quran Tilawat, select the Surah number (1–114). Lawaih automatically pairs the Uthmani Mushaf text and Kanz-ul-Iman Urdu/English translations in the full-screen Synced Lyrics view.
                </p>
              </div>

              <div style={{ backgroundColor: '#121212', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10, padding: 24 }}>
                <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>2. Urdu Nastaliq Naat Kalam & Optional LRC</h2>
                <p style={{ margin: '10px 0 0', color: ENCORE.textSecondary, fontSize: 14.5, lineHeight: 1.65 }}>
                  For Naat Sharif uploads, paste the verified Urdu or Arabic couplets directly in the Kalam box and enter the poet&apos;s name (e.g., Imam Ahmad Raza Khan). You can paste plain stanzas or standard <code style={{ color: '#FFFFFF' }}>[mm:ss.xx]</code> LRC lines for live timed scrolling.
                </p>
                <div
                  dir="rtl"
                  lang="ur"
                  style={{
                    marginTop: 16,
                    padding: 16,
                    borderRadius: 8,
                    backgroundColor: '#181818',
                    fontFamily: "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif",
                    fontSize: 19,
                    lineHeight: 2.3,
                    textAlign: 'right',
                  }}
                >
                  وہ کمالِ حسنِ حضور ہے کہ گمانِ نقص جہاں نہیں
                </div>
              </div>

              <div style={{ backgroundColor: '#121212', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10, padding: 24 }}>
                <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>3. Category Isolation & Clean Titles</h2>
                <p style={{ margin: '10px 0 0', color: ENCORE.textSecondary, fontSize: 14.5, lineHeight: 1.65 }}>
                  Keep Quran Tilawat, Bayans, Naats, and Sunni Kutub strictly in their respective categories. Avoid filenames like <code style={{ color: ENCORE.textSecondary }}>track_01_final.mp3</code>—provide a clean English title plus optional native Arabic/Urdu title.
                </p>
              </div>
            </div>
          </div>
        ) : null}

        {page === 'support' ? (
          <div>
            <div style={{ color: ENCORE.accentGreen, fontSize: 12.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              Creator Support
            </div>
            <h1 style={{ margin: '10px 0 0', fontSize: 'clamp(2rem, 4vw, 3.25rem)', fontWeight: 800, letterSpacing: '-0.04em', lineHeight: 1.08 }}>
              Frequently asked questions & contact
            </h1>

            <div style={{ marginTop: 32, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {SUPPORT_FAQS.map((item) => (
                <div
                  key={item.q}
                  style={{
                    backgroundColor: '#121212',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 10,
                    padding: 20,
                  }}
                >
                  <h2 style={{ margin: 0, fontSize: 16.5, fontWeight: 700 }}>{item.q}</h2>
                  <p style={{ margin: '8px 0 0', color: ENCORE.textSecondary, fontSize: 14.5, lineHeight: 1.65 }}>
                    {item.a}
                  </p>
                </div>
              ))}
            </div>

            <form
              onSubmit={handleSupportSubmit}
              style={{
                marginTop: 40,
                backgroundColor: '#121212',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: 12,
                padding: isDesktop ? 32 : 20,
                display: 'flex',
                flexDirection: 'column',
                gap: 16,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>Contact Creator Support</h2>
              <p style={{ margin: 0, color: ENCORE.textSecondary, fontSize: 14 }}>
                Need verification review, institutional upload limits, or a rights takedown? Send us a direct note.
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: isDesktop ? '1fr 1fr' : '1fr', gap: 14 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: 13, fontWeight: 700 }}>Your Name</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Scholar or Institution Name"
                    style={{
                      height: 44,
                      borderRadius: 6,
                      border: '1px solid #727272',
                      backgroundColor: '#181818',
                      color: '#FFFFFF',
                      padding: '0 12px',
                      fontSize: 14,
                    }}
                  />
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: 13, fontWeight: 700 }}>Email Address *</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    style={{
                      height: 44,
                      borderRadius: 6,
                      border: '1px solid #727272',
                      backgroundColor: '#181818',
                      color: '#FFFFFF',
                      padding: '0 12px',
                      fontSize: 14,
                    }}
                  />
                </label>
              </div>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>Topic</span>
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  style={{
                    height: 44,
                    borderRadius: 6,
                    border: '1px solid #727272',
                    backgroundColor: '#181818',
                    color: '#FFFFFF',
                    padding: '0 12px',
                    fontSize: 14,
                  }}
                >
                  <option value="Verification / Profile Inquiry">Verification / Profile Inquiry</option>
                  <option value="Daily Upload Limit Increase">Daily Upload Limit Increase</option>
                  <option value="Rights / Content Takedown">Rights / Content Takedown</option>
                  <option value="Technical Upload Issue">Technical Upload Issue</option>
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>Message *</span>
                <textarea
                  required
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Include your scholar slug or track/book link if applicable..."
                  style={{
                    borderRadius: 6,
                    border: '1px solid #727272',
                    backgroundColor: '#181818',
                    color: '#FFFFFF',
                    padding: 12,
                    fontSize: 14,
                    resize: 'vertical',
                  }}
                />
              </label>

              {submitNotice ? (
                <div style={{ color: ENCORE.accentGreen, fontSize: 13.5, fontWeight: 600 }}>
                  {submitNotice}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={submitting}
                style={{
                  alignSelf: 'flex-start',
                  height: 46,
                  padding: '0 28px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: ENCORE.accentGreen,
                  color: '#000000',
                  fontSize: 14.5,
                  fontWeight: 800,
                  cursor: submitting ? 'wait' : 'pointer',
                  opacity: submitting ? 0.7 : 1,
                }}
              >
                {submitting ? 'Sending...' : 'Send message'}
              </button>
            </form>
          </div>
        ) : null}
      </main>

      <CreatorFooter onNavigateCreator={onNavigateCreator} />
    </div>
  );
};
