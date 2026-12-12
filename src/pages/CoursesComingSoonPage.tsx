import React, { useEffect, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { creatorSupabase } from '../services/creatorService';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface CoursesComingSoonPageProps {
  onNavigate: (path: string) => void;
}

const COURSE_PREVIEWS = [
  {
    icon: 'book-outline' as const,
    title: 'Structured Sunni Courses',
    desc: 'Guided curricula across Tafsir, Hanafi Fiqh, Seerah, Hadith, and Aqeedah by verified scholars.',
  },
  {
    icon: 'notifications-outline' as const,
    title: 'Daily Study Reminders',
    desc: 'Choose your daily study window with gentle reminders to stay consistent.',
  },
  {
    icon: 'checkmark-circle-outline' as const,
    title: 'Progress Tracking',
    desc: 'Resume lessons across Android, Desktop, and Web with automatic bookmarking.',
  },
  {
    icon: 'people-outline' as const,
    title: 'Live Synced Classrooms',
    desc: 'Join real-time scholar Q&A sessions and group listening circles.',
  },
];

export const CoursesComingSoonPage: React.FC<CoursesComingSoonPageProps> = ({ onNavigate }) => {
  const [email, setEmail] = useState('');
  const [userId, setUserId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    creatorSupabase.auth.getSession().then(({ data }) => {
      if (data.session?.user) {
        setUserId(data.session.user.id);
        if (data.session.user.email) setEmail(data.session.user.email);
      }
    });
  }, []);

  const handleNotify = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const cleanEmail = email.trim() || null;
      if (!userId && !cleanEmail) {
        setErrorMsg('Enter your email to be notified when Courses launch.');
        return;
      }
      const { error } = await creatorSupabase.from('course_waitlist').insert({
        user_id: userId,
        email: cleanEmail,
      });
      if (error) setErrorMsg(error.message);
      else setSubmitted(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100%',
        backgroundColor: LAWAIH_TOKENS.bgVoid,
        color: '#E5E5E7',
        padding: '32px 20px 120px',
      }}
    >
      <div style={{ maxWidth: 820, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            style={{
              padding: '4px 12px',
              borderRadius: 9999,
              backgroundColor: 'rgba(52, 136, 136, 0.2)',
              border: '1px solid rgba(52, 136, 136, 0.45)',
              color: '#6FB3B3',
              fontSize: 11.5,
              fontWeight: 700,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
            }}
          >
            Coming Soon in v1.1
          </span>
        </div>

        <header style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h1 style={{ margin: 0, fontSize: 32, fontWeight: 800, color: '#FFFFFF', letterSpacing: -0.6 }}>
            Courses &amp; Classrooms
          </h1>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, color: '#8E9696', maxWidth: 640 }}>
            Structured Sunni Islamic learning with daily reminders, progress tracking, and live
            scholar classrooms—free and ad-free inside Taffarus.
          </p>
        </header>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: 14,
          }}
        >
          {COURSE_PREVIEWS.map((item) => (
            <div
              key={item.title}
              style={{
                backgroundColor: '#141416',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: 14,
                padding: 18,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <Ionicons name={item.icon} size={22} color="#348888" />
              <div style={{ fontSize: 15, fontWeight: 700, color: '#FFFFFF' }}>{item.title}</div>
              <div style={{ fontSize: 13, lineHeight: 1.55, color: '#8E9696' }}>{item.desc}</div>
            </div>
          ))}
        </div>

        <form
          onSubmit={handleNotify}
          style={{
            backgroundColor: '#141416',
            border: '1px solid rgba(52,136,136,0.35)',
            borderRadius: 16,
            padding: 22,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ fontSize: 16, fontWeight: 700, color: '#FFFFFF' }}>
            Get Notified on Launch
          </div>
          {submitted ? (
            <div style={{ color: '#6FB3B3', fontSize: 14, fontWeight: 600 }}>
              You are on the Courses waitlist. We will notify you when v1.1 launches.
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <input
                type="email"
                placeholder="Enter your email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required={!userId}
                style={{
                  flex: 1,
                  minWidth: 220,
                  height: 44,
                  borderRadius: 9999,
                  border: '1px solid rgba(255,255,255,0.14)',
                  backgroundColor: '#1C1D20',
                  color: '#FFFFFF',
                  padding: '0 16px',
                  fontSize: 14,
                }}
              />
              <button
                type="submit"
                disabled={submitting}
                style={{
                  height: 44,
                  padding: '0 22px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: '#348888',
                  color: '#FFFFFF',
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {submitting ? 'Saving...' : 'Notify Me When Launched'}
              </button>
            </div>
          )}
          {errorMsg ? <div style={{ color: '#FCA5A5', fontSize: 13 }}>{errorMsg}</div> : null}
        </form>

        <div>
          <button
            type="button"
            onClick={() => onNavigate('/explore')}
            style={{
              height: 38,
              padding: '0 16px',
              borderRadius: 9999,
              border: '1px solid rgba(255,255,255,0.14)',
              backgroundColor: '#141416',
              color: '#E5E5E7',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Back to Explore
          </button>
        </div>
      </div>
    </div>
  );
};
