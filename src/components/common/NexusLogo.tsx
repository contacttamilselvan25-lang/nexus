import React from 'react';

interface NexusLogoProps {
  size?: number;
  showWordmark?: boolean;
  subtitle?: string;
  className?: string;
}

export const NexusLogo: React.FC<NexusLogoProps> = ({
  size = 34,
  showWordmark = true,
  subtitle,
  className = '',
}) => {
  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_0_12px_var(--accent-glow)]"
      >
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="14"
          fill="var(--bg-surface)"
          stroke="var(--border-strong)"
          strokeWidth="2"
        />
        <polygon
          points="32,10 51,21 51,43 32,54 13,43 13,21"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <line x1="32" y1="20" x2="21" y2="39" stroke="var(--accent)" strokeWidth="2" />
        <line x1="32" y1="20" x2="43" y2="39" stroke="var(--accent)" strokeWidth="2" />
        <line x1="21" y1="39" x2="43" y2="39" stroke="var(--accent-dim)" strokeWidth="2" />
        <circle cx="32" cy="20" r="3.6" fill="var(--accent)" />
        <circle cx="21" cy="39" r="3.6" fill="var(--accent)" />
        <circle cx="43" cy="39" r="3.6" fill="var(--accent)" />
        <circle cx="32" cy="32.5" r="3.2" fill="var(--text-primary)" />
      </svg>
      {showWordmark && (
        <div className="min-w-0 leading-none">
          <div className="font-display text-base font-bold tracking-[0.22em] text-text-primary">
            NEXUS
          </div>
          {subtitle && (
            <div className="mt-1 font-mono text-[10px] tracking-[0.14em] text-text-muted">
              {subtitle}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
