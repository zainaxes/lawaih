import React from 'react';
import { Platform } from 'react-native';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface AppFooterProps {
  onNavigate: (path: string) => void;
}

const INTERNAL_LINKS: Array<{ label: string; path: string }> = [
  { label: 'About', path: '/about' },
  { label: 'Privacy', path: '/privacy' },
  { label: 'Terms', path: '/terms' },
  { label: 'Copyright', path: '/dmca' },
  { label: 'Contact', path: '/contact' },
];

export const AppFooter: React.FC<AppFooterProps> = ({ onNavigate }) => {
  if (Platform.OS !== 'web') return null;

  return (
    <footer
      aria-label="Lawaih Footer"
      style={{
        backgroundColor: LAWAIH_TOKENS.bgCanvas,
        borderTop: '1px solid rgba(229, 229, 231, 0.06)',
        padding: '24px 24px 36px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 16,
      }}
    >
      <nav
        aria-label="Footer navigation"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '10px 20px',
        }}
      >
        <a
          href="https://creator.lawaih.zainaxes.com/dashboard"
          target="_blank"
          rel="noopener noreferrer"
          className="encore-link-hover"
          style={{
            color: LAWAIH_TOKENS.textSubdued,
            fontSize: 12.5,
            fontWeight: 500,
            textDecoration: 'none',
          }}
        >
          Lawaih for Creators
        </a>

        {INTERNAL_LINKS.map((link) => (
          <a
            key={link.path}
            href={link.path}
            className="encore-link-hover"
            onClick={(e) => {
              e.preventDefault();
              onNavigate(link.path);
            }}
            style={{
              color: LAWAIH_TOKENS.textSubdued,
              fontSize: 12.5,
              fontWeight: 500,
              textDecoration: 'none',
            }}
          >
            {link.label}
          </a>
        ))}
      </nav>

      <span
        style={{
          color: LAWAIH_TOKENS.textSubdued,
          fontSize: 12,
        }}
      >
        © 2026 Lawaih
      </span>
    </footer>
  );
};
