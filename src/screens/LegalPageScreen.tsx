import React, { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { sendContactViaFormSubmit } from '../services/formSubmitService';
import { LAWAIH_TOKENS } from '../theme/tokens';

export type LegalPageKey = 'about' | 'privacy' | 'terms' | 'dmca' | 'contact';

interface LegalPageScreenProps {
  page: LegalPageKey;
  onNavigate: (path: string) => void;
}

const NAV_TABS: Array<{ key: LegalPageKey; label: string; path: string }> = [
  { key: 'about', label: 'About', path: '/about' },
  { key: 'privacy', label: 'Privacy', path: '/privacy' },
  { key: 'terms', label: 'Terms', path: '/terms' },
  { key: 'dmca', label: 'Copyright & DMCA', path: '/dmca' },
  { key: 'contact', label: 'Contact', path: '/contact' },
];

interface SectionBlock {
  heading: string;
  body: string[];
}

const PAGE_DATA: Record<
  LegalPageKey,
  { title: string; updated?: string; lead: string; sections: SectionBlock[] }
> = {
  about: {
    title: 'About Taffarus',
    lead: 'Taffarus is a free, ad-free platform created to spread authentic Ahl-us-Sunnah wal-Jama’ah Islamic knowledge—Quran Tilawat, Bayans, Naat Sharif, and classical Sunni books.',
    sections: [
      {
        heading: 'Purpose',
        body: [
          'Taffarus exists solely to make authentic Islamic audio and classical books freely accessible without ads, paywalls, or account sign-ups.',
        ],
      },
      {
        heading: 'No Media Hosting',
        body: [
          'Taffarus does not host audio files or PDF books on its servers. Content is indexed from and streamed directly through publicly available third-party archives. All rights and licenses remain with their respective owners.',
        ],
      },
      {
        heading: 'Publisher',
        body: [
          'Published by Taffarus (taffarus.com).',
        ],
      },
      {
        heading: 'Credits',
        body: [
          'On-device Quran recitation recognition powered by Tilawa (@tilawa/core, MIT) and Tilawa v2 acoustic models (CC BY 4.0).',
        ],
      },
      {
        heading: 'Contact & Reports',
        body: [
          'General contact: contact@zainaxes.com',
          'Content & copyright reports: report@zainaxes.com',
        ],
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    updated: 'Last updated: December 2026',
    lead: 'Taffarus is built to work without accounts, logins, or personal profiles. Below is how data is handled when you use the web or Android app.',
    sections: [
      {
        heading: 'No Account or Personal Profile',
        body: [
          'You do not need to register or sign in to listen, read, or download content. We do not collect names, phone numbers, or passwords.',
        ],
      },
      {
        heading: 'Data Stored Locally on Your Device',
        body: [
          'Liked items, custom playlists, followed scholars, reading bookmarks, preferences, and offline files are stored only on your own device (browser storage on web, local app storage on Android). You can export or clear this data anytime from Settings or your device settings.',
        ],
      },
      {
        heading: 'Optional Location Access',
        body: [
          'If you open the Salah Times & Qibla tool and grant location access, your coordinates are used only to calculate prayer times and Qibla direction. Location data is not sold or shared for advertising.',
        ],
      },
      {
        heading: 'Reports & Emails',
        body: [
          'If you submit a content report or write to report@zainaxes.com or contact@zainaxes.com, the details and email address you provide are used solely to review and respond to your request.',
        ],
      },
      {
        heading: 'Third-Party Media Sources & Basic Analytics',
        body: [
          'Audio streams and PDF books load from external public archives (such as Internet Archive, MP3Quran, and HuggingFace), which process standard HTTP requests under their own privacy policies.',
          'Basic aggregated web traffic analytics (Google Tag Manager) may be used on the website to monitor performance and usage. Taffarus runs zero advertisements and never sells user data.',
        ],
      },
      {
        heading: 'Privacy Questions',
        body: [
          'Contact contact@zainaxes.com for any privacy questions.',
        ],
      },
    ],
  },
  terms: {
    title: 'Terms & Conditions',
    updated: 'Last updated: December 2026',
    lead: 'By accessing Taffarus (taffarus.com or the Taffarus Android app), you agree to the following terms.',
    sections: [
      {
        heading: 'Purpose & Free Access',
        body: [
          'Taffarus is a free, non-commercial platform dedicated solely to sharing authentic Islamic knowledge.',
        ],
      },
      {
        heading: 'No Hosting of Third-Party Media',
        body: [
          'Taffarus does not upload or host third-party audio recordings or PDF books on its own servers. The app indexes and streams publicly available links from external archives.',
        ],
      },
      {
        heading: 'Ownership & Licenses',
        body: [
          'All audio recordings, recitations, lectures, books, titles, and trademarks belong strictly to their respective authors, scholars, reciters, and publishers. Taffarus claims no ownership over third-party works.',
        ],
      },
      {
        heading: 'Acceptable Use',
        body: [
          'Content accessed through Taffarus is intended for personal listening, study, and educational use. Users must respect the copyrights of original owners and must not abuse, scrape, or disrupt the service.',
        ],
      },
      {
        heading: 'Prompt Content Removal',
        body: [
          'If you own rights to any indexed audio or book and prefer it not to appear on Taffarus, email report@zainaxes.com and the link will be removed promptly.',
        ],
      },
      {
        heading: 'Disclaimer',
        body: [
          'Taffarus is provided "as is" without warranties of uninterrupted availability, as external streams and files depend on third-party hosts.',
        ],
      },
    ],
  },
  dmca: {
    title: 'Copyright, Licensing & Removal',
    updated: 'Last updated: December 2026',
    lead: 'All licenses and copyrights belong to their respective owners. Taffarus does not host third-party audio or book files.',
    sections: [
      {
        heading: 'Respective Owners',
        body: [
          'Every Quran recitation, lecture, naat, and book indexed on Taffarus remains the intellectual property of its original scholar, reciter, author, or publisher. Taffarus only indexes publicly available third-party links for free Islamic education.',
        ],
      },
      {
        heading: 'How to Request Removal',
        body: [
          'Send a removal or content report email to report@zainaxes.com (or use the in-app Report button) containing:',
          '1. The title or link of the item on Taffarus.',
          '2. Your reason for removal (copyright ownership, unauthorized upload, musical instruments, or doctrinal issue).',
          '3. Your contact email for confirmation.',
        ],
      },
      {
        heading: 'Response',
        body: [
          'Valid takedown and content reports are reviewed and delisted promptly from Taffarus.',
        ],
      },
    ],
  },
  contact: {
    title: 'Contact',
    lead: 'Reach the developer of Taffarus for general inquiries, feedback, or content removal requests.',
    sections: [
      {
        heading: 'General Inquiries',
        body: ['Email: contact@zainaxes.com'],
      },
      {
        heading: 'Content & Copyright Reports',
        body: ['Email: report@zainaxes.com'],
      },
      {
        heading: 'Platform',
        body: [
          'Taffarus — https://taffarus.com',
        ],
      },
    ],
  },
};

export const LegalPageScreen: React.FC<LegalPageScreenProps> = ({
  page,
  onNavigate,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const { openReportModal } = useLawaih();
  const content = PAGE_DATA[page];

  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactSubject, setContactSubject] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSending, setContactSending] = useState(false);
  const [contactSent, setContactSent] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);

  const handleContactSubmit = async (e?: any) => {
    if (e?.preventDefault) e.preventDefault();
    setContactSending(true);
    setContactError(null);
    try {
      await sendContactViaFormSubmit({
        name: contactName,
        email: contactEmail,
        subject: contactSubject,
        message: contactMessage,
      });
      setContactSent(true);
      setContactName('');
      setContactEmail('');
      setContactSubject('');
      setContactMessage('');
    } catch (err: any) {
      setContactError(
        err?.message || 'Could not send message. Please email contact@zainaxes.com.'
      );
    } finally {
      setContactSending(false);
    }
  };

  if (Platform.OS === 'web') {
    return (
      <div
        style={{
          minHeight: '100%',
          backgroundColor: ENCORE.bgBase,
          paddingTop: isDesktop ? 28 : 20,
          paddingLeft: isDesktop ? 36 : 16,
          paddingRight: isDesktop ? 36 : 16,
          paddingBottom: isDesktop
            ? 'calc(var(--player-bar-height, 88px) + 48px)'
            : 'calc(var(--player-bar-height, 88px) + 96px)',
          maxWidth: 820,
        }}
      >
        {/* Top Legal Nav */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 24,
            paddingBottom: 16,
            borderBottom: `1px solid ${ENCORE.borderSubtle}`,
          }}
        >
          <button
            type="button"
            onClick={() => onNavigate('/')}
            style={{
              height: 32,
              padding: '0 12px',
              borderRadius: 6,
              border: `1px solid ${ENCORE.borderSubtle}`,
              backgroundColor: 'transparent',
              color: ENCORE.textSecondary,
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              marginRight: 6,
            }}
          >
            <Ionicons name="arrow-back" size={14} color={ENCORE.textSecondary} />
            Home
          </button>

          {NAV_TABS.map((tab) => {
            const active = tab.key === page;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onNavigate(tab.path)}
                style={{
                  height: 32,
                  padding: '0 12px',
                  borderRadius: 6,
                  border: 'none',
                  backgroundColor: active ? '#FFFFFF' : 'transparent',
                  color: active ? LAWAIH_TOKENS.bgVoid : ENCORE.textSecondary,
                  fontSize: 13,
                  fontWeight: active ? 700 : 500,
                  cursor: 'pointer',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Heading */}
        <h1
          style={{
            margin: 0,
            color: ENCORE.textPrimary,
            fontSize: isDesktop ? 34 : 26,
            fontWeight: 800,
            letterSpacing: '-0.03em',
            lineHeight: 1.15,
          }}
        >
          {content.title}
        </h1>

        {content.updated ? (
          <div
            style={{
              color: ENCORE.textSecondary,
              fontSize: 12.5,
              marginTop: 8,
            }}
          >
            {content.updated}
          </div>
        ) : null}

        <p
          style={{
            margin: '16px 0 28px',
            color: '#E5E5E5',
            fontSize: 15,
            lineHeight: 1.65,
          }}
        >
          {content.lead}
        </p>

        {/* Sections */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          {content.sections.map((sec) => (
            <section
              key={sec.heading}
              style={{
                borderTop: `1px solid ${ENCORE.borderSubtle}`,
                paddingTop: 18,
              }}
            >
              <h2
                style={{
                  margin: '0 0 8px',
                  color: ENCORE.textPrimary,
                  fontSize: 16,
                  fontWeight: 700,
                  letterSpacing: '-0.01em',
                }}
              >
                {sec.heading}
              </h2>
              {sec.body.map((para, idx) => (
                <p
                  key={idx}
                  style={{
                    margin: idx === 0 ? 0 : '8px 0 0',
                    color: ENCORE.textSecondary,
                    fontSize: 14,
                    lineHeight: 1.65,
                  }}
                >
                  {para}
                </p>
              ))}
            </section>
          ))}
        </div>

        {/* Contact Form (FormSubmit -> contact@zainaxes.com) */}
        {page === 'contact' ? (
          <section
            style={{
              marginTop: 28,
              paddingTop: 22,
              borderTop: `1px solid ${ENCORE.borderSubtle}`,
            }}
          >
            <h2
              style={{
                margin: '0 0 14px',
                color: ENCORE.textPrimary,
                fontSize: 16,
                fontWeight: 700,
              }}
            >
              Send a Message
            </h2>

            {contactSent ? (
              <div
                style={{
                  padding: '16px 18px',
                  borderRadius: 8,
                  backgroundColor: ENCORE.bgElevated,
                  border: `1px solid ${ENCORE.borderSubtle}`,
                }}
              >
                <div
                  style={{
                    color: ENCORE.accentGreen,
                    fontSize: 14,
                    fontWeight: 700,
                    marginBottom: 4,
                  }}
                >
                  Message Sent
                </div>
                <div style={{ color: ENCORE.textSecondary, fontSize: 13.5 }}>
                  Your message has been delivered to contact@zainaxes.com.
                </div>
                <button
                  type="button"
                  onClick={() => setContactSent(false)}
                  style={{
                    marginTop: 12,
                    height: 32,
                    padding: '0 14px',
                    borderRadius: 6,
                    border: `1px solid ${ENCORE.borderSubtle}`,
                    backgroundColor: 'transparent',
                    color: ENCORE.textPrimary,
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Send Another
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleContactSubmit}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  maxWidth: 520,
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isDesktop ? '1fr 1fr' : '1fr',
                    gap: 12,
                  }}
                >
                  <input
                    type="text"
                    required
                    placeholder="Your name"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    style={{
                      height: 40,
                      padding: '0 12px',
                      borderRadius: 6,
                      border: `1px solid ${ENCORE.borderSubtle}`,
                      backgroundColor: ENCORE.bgElevated,
                      color: ENCORE.textPrimary,
                      fontSize: 13.5,
                      outline: 'none',
                    }}
                  />
                  <input
                    type="email"
                    required
                    placeholder="Your email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    style={{
                      height: 40,
                      padding: '0 12px',
                      borderRadius: 6,
                      border: `1px solid ${ENCORE.borderSubtle}`,
                      backgroundColor: ENCORE.bgElevated,
                      color: ENCORE.textPrimary,
                      fontSize: 13.5,
                      outline: 'none',
                    }}
                  />
                </div>
                <input
                  type="text"
                  placeholder="Subject (optional)"
                  value={contactSubject}
                  onChange={(e) => setContactSubject(e.target.value)}
                  style={{
                    height: 40,
                    padding: '0 12px',
                    borderRadius: 6,
                    border: `1px solid ${ENCORE.borderSubtle}`,
                    backgroundColor: ENCORE.bgElevated,
                    color: ENCORE.textPrimary,
                    fontSize: 13.5,
                    outline: 'none',
                  }}
                />
                <textarea
                  required
                  rows={4}
                  placeholder="Write your message..."
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 6,
                    border: `1px solid ${ENCORE.borderSubtle}`,
                    backgroundColor: ENCORE.bgElevated,
                    color: ENCORE.textPrimary,
                    fontSize: 13.5,
                    fontFamily: 'inherit',
                    resize: 'vertical',
                    outline: 'none',
                  }}
                />
                {contactError ? (
                  <div style={{ color: '#F15E6C', fontSize: 12.5 }}>
                    {contactError}
                  </div>
                ) : null}
                <div>
                  <button
                    type="submit"
                    disabled={contactSending}
                    style={{
                      height: 38,
                      padding: '0 20px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: ENCORE.accentGreen,
                      color: LAWAIH_TOKENS.bgVoid,
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: contactSending ? 'wait' : 'pointer',
                      opacity: contactSending ? 0.7 : 1,
                    }}
                  >
                    {contactSending ? 'Sending...' : 'Send Message'}
                  </button>
                </div>
              </form>
            )}
          </section>
        ) : null}

        {/* Direct Action Links */}
        <div
          style={{
            marginTop: 32,
            paddingTop: 20,
            borderTop: `1px solid ${ENCORE.borderSubtle}`,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <a
            href="mailto:contact@zainaxes.com"
            style={{
              color: ENCORE.accentGreen,
              fontSize: 13.5,
              fontWeight: 600,
              textDecoration: 'none',
            }}
          >
            contact@zainaxes.com
          </a>
          <span style={{ color: ENCORE.textSecondary }}>·</span>
          <a
            href="mailto:report@zainaxes.com"
            style={{
              color: ENCORE.accentGreen,
              fontSize: 13.5,
              fontWeight: 600,
              textDecoration: 'none',
            }}
          >
            report@zainaxes.com
          </a>
          <span style={{ color: ENCORE.textSecondary }}>·</span>
          <a
            href="https://zainaxes.com"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: ENCORE.textPrimary,
              fontSize: 13.5,
              fontWeight: 600,
              textDecoration: 'none',
            }}
          >
            zainaxes.com
          </a>

          {page === 'dmca' || page === 'contact' ? (
            <button
              type="button"
              onClick={() => openReportModal(null)}
              style={{
                marginLeft: 'auto',
                height: 36,
                padding: '0 16px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: LAWAIH_TOKENS.bgVoid,
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Submit Report
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  // Native Android / iOS View
  return (
    <ScrollView
      style={nativeStyles.root}
      contentContainerStyle={nativeStyles.content}
    >
      <View style={nativeStyles.topBar}>
        <TouchableOpacity
          style={nativeStyles.backBtn}
          onPress={() => onNavigate('/')}
        >
          <Ionicons name="arrow-back" size={18} color="#FFFFFF" />
          <Text style={nativeStyles.backText}>Home</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={nativeStyles.tabRow}
      >
        {NAV_TABS.map((tab) => {
          const active = tab.key === page;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[nativeStyles.tabBtn, active && nativeStyles.tabBtnActive]}
              onPress={() => onNavigate(tab.path)}
            >
              <Text
                style={[
                  nativeStyles.tabText,
                  active && nativeStyles.tabTextActive,
                ]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <Text style={nativeStyles.title}>{content.title}</Text>
      {content.updated ? (
        <Text style={nativeStyles.updated}>{content.updated}</Text>
      ) : null}
      <Text style={nativeStyles.lead}>{content.lead}</Text>

      {content.sections.map((sec) => (
        <View key={sec.heading} style={nativeStyles.section}>
          <Text style={nativeStyles.heading}>{sec.heading}</Text>
          {sec.body.map((para, idx) => (
            <Text key={idx} style={nativeStyles.body}>
              {para}
            </Text>
          ))}
        </View>
      ))}

      {page === 'contact' ? (
        <View style={nativeStyles.section}>
          <Text style={nativeStyles.heading}>Send a Message</Text>
          {contactSent ? (
            <View style={nativeStyles.sentBox}>
              <Text style={nativeStyles.sentTitle}>Message Sent</Text>
              <Text style={nativeStyles.body}>
                Your message has been delivered to contact@zainaxes.com.
              </Text>
              <TouchableOpacity
                style={nativeStyles.secondaryBtn}
                onPress={() => setContactSent(false)}
              >
                <Text style={nativeStyles.secondaryBtnText}>Send Another</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={nativeStyles.formBox}>
              <TextInput
                style={nativeStyles.input}
                placeholder="Your name"
                placeholderTextColor={ENCORE.textSubdued}
                value={contactName}
                onChangeText={setContactName}
              />
              <TextInput
                style={nativeStyles.input}
                placeholder="Your email"
                placeholderTextColor={ENCORE.textSubdued}
                keyboardType="email-address"
                autoCapitalize="none"
                value={contactEmail}
                onChangeText={setContactEmail}
              />
              <TextInput
                style={nativeStyles.input}
                placeholder="Subject (optional)"
                placeholderTextColor={ENCORE.textSubdued}
                value={contactSubject}
                onChangeText={setContactSubject}
              />
              <TextInput
                style={nativeStyles.textarea}
                placeholder="Write your message..."
                placeholderTextColor={ENCORE.textSubdued}
                multiline
                value={contactMessage}
                onChangeText={setContactMessage}
              />
              {contactError ? (
                <Text style={nativeStyles.errorText}>{contactError}</Text>
              ) : null}
              <TouchableOpacity
                style={nativeStyles.reportBtn}
                onPress={() => handleContactSubmit()}
                disabled={contactSending}
              >
                {contactSending ? (
                  <ActivityIndicator color="#000" />
                ) : (
                  <Text style={nativeStyles.reportBtnText}>Send Message</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>
      ) : null}

      <View style={nativeStyles.linksBox}>
        <TouchableOpacity
          onPress={() => Linking.openURL('mailto:contact@zainaxes.com')}
        >
          <Text style={nativeStyles.link}>contact@zainaxes.com</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => Linking.openURL('mailto:report@zainaxes.com')}
        >
          <Text style={nativeStyles.link}>report@zainaxes.com</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => Linking.openURL('https://zainaxes.com')}
        >
          <Text style={nativeStyles.linkWhite}>zainaxes.com</Text>
        </TouchableOpacity>
        {page === 'dmca' || page === 'contact' ? (
          <TouchableOpacity
            style={nativeStyles.reportBtn}
            onPress={() => openReportModal(null)}
          >
            <Text style={nativeStyles.reportBtnText}>Submit Report</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </ScrollView>
  );
};

const nativeStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: ENCORE.bgBase,
  },
  content: {
    padding: 20,
    paddingBottom: 120,
  },
  topBar: {
    marginBottom: 14,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
  backText: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  tabRow: {
    gap: 8,
    paddingBottom: 16,
  },
  tabBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 6,
    backgroundColor: ENCORE.bgElevated,
  },
  tabBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  tabText: {
    color: ENCORE.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  tabTextActive: {
    color: LAWAIH_TOKENS.bgVoid,
    fontWeight: '700',
  },
  title: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 26,
    fontWeight: '800',
    marginTop: 6,
  },
  updated: {
    color: ENCORE.textSecondary,
    fontSize: 12,
    marginTop: 6,
  },
  lead: {
    color: '#E5E5E5',
    fontSize: 14.5,
    lineHeight: 22,
    marginTop: 14,
    marginBottom: 20,
  },
  section: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
    paddingTop: 16,
    marginBottom: 18,
  },
  heading: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 15.5,
    fontWeight: '700',
    marginBottom: 6,
  },
  body: {
    color: ENCORE.textSecondary,
    fontSize: 13.5,
    lineHeight: 21,
    marginTop: 4,
  },
  linksBox: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
    paddingTop: 18,
    gap: 10,
  },
  link: {
    color: ENCORE.accentGreen,
    fontSize: 14,
    fontWeight: '600',
  },
  linkWhite: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  reportBtn: {
    marginTop: 8,
    backgroundColor: ENCORE.accentGreen,
    borderRadius: 999,
    paddingVertical: 11,
    alignItems: 'center',
  },
  reportBtnText: {
    color: LAWAIH_TOKENS.bgVoid,
    fontSize: 14,
    fontWeight: '700',
  },
  formBox: {
    gap: 10,
    marginTop: 6,
  },
  input: {
    backgroundColor: ENCORE.bgElevated,
    color: LAWAIH_TOKENS.textPrimary,
    borderRadius: 6,
    paddingHorizontal: 12,
    height: 42,
    fontSize: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  textarea: {
    backgroundColor: ENCORE.bgElevated,
    color: LAWAIH_TOKENS.textPrimary,
    borderRadius: 6,
    padding: 12,
    minHeight: 92,
    textAlignVertical: 'top',
    fontSize: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  errorText: {
    color: '#F15E6C',
    fontSize: 12.5,
  },
  sentBox: {
    backgroundColor: ENCORE.bgElevated,
    borderRadius: 8,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  sentTitle: {
    color: ENCORE.accentGreen,
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 4,
  },
  secondaryBtn: {
    marginTop: 10,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  secondaryBtnText: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 12.5,
    fontWeight: '600',
  },
});
