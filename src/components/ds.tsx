import type { ReactNode } from 'react';
import { stateLabel, stateTone, type ConnectionState } from '../lib/devices';
import { useI18n } from '../i18n';

/**
 * Design System primitives (Phase 4). Small, dependency-free building blocks shared by all
 * pages so buttons/badges/alerts stay consistent. Icons are inline SVGs (no icon font, no
 * extra bundle weight) drawn on a 24px stroke grid.
 */

export type IconName =
  | 'dashboard'
  | 'printer'
  | 'plus'
  | 'queue'
  | 'diagnostics'
  | 'settings'
  | 'bluetooth'
  | 'usb'
  | 'network'
  | 'spooler'
  | 'search'
  | 'check'
  | 'alert'
  | 'refresh'
  | 'trash'
  | 'x'
  | 'moon'
  | 'sun'
  | 'back'
  | 'info';

const PATHS: Record<IconName, ReactNode> = {
  dashboard: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </>
  ),
  printer: (
    <>
      <path d="M6 9V3h12v6" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="8" rx="1" />
    </>
  ),
  plus: <path d="M12 4v16M4 12h16" />,
  queue: (
    <>
      <path d="M8 6h13M8 12h13M8 18h13" />
      <path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
    </>
  ),
  diagnostics: <path d="M3 12h4l2.5-6 4 12L16 12h5" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5 5l2.1 2.1M16.9 16.9L19 19M19 5l-2.1 2.1M7.1 16.9L5 19" />
    </>
  ),
  bluetooth: <path d="M6.5 5.5 17 8l-5 4 5 4L6.5 18.5v-13ZM12 12l5-3.5M12 12l5 3.5" />,
  usb: (
    <>
      <circle cx="12" cy="5" r="2" />
      <circle cx="6" cy="18" r="2" />
      <circle cx="18" cy="18" r="2" />
      <path d="M12 7v4M12 11l-4.5 5M12 11l4.5 5" />
    </>
  ),
  network: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3Z" />
    </>
  ),
  spooler: (
    <>
      <rect x="6" y="3" width="12" height="18" rx="2" />
      <path d="M9 8h6M9 12h6M9 16h4" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </>
  ),
  check: <path d="m4.5 12.5 5 5 10-11" />,
  alert: (
    <>
      <path d="M10.7 4.1 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.3 4.1a2 2 0 0 0-2.6 0Z" />
      <path d="M12 9v4M12 17h.01" />
    </>
  ),
  refresh: (
    <>
      <path d="M21 12a9 9 0 1 1-2.6-6.4" />
      <path d="M21 3v6h-6" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6 6 18" />,
  moon: <path d="M21 13.5A8.5 8.5 0 0 1 10.5 3 8.5 8.5 0 1 0 21 13.5Z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
    </>
  ),
  back: <path d="M19 12H5m0 0 6-6m-6 6 6 6" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
};

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}

export function StatusBadge({ state }: { state: ConnectionState }) {
  const { t } = useI18n();
  const tone = stateTone(state);
  const cls = tone === 'muted' ? 'badge' : `badge badge-${tone}`;
  return (
    <span className={cls}>
      <span className="dot" />
      {stateLabel(state, t)}
    </span>
  );
}

export function Badge({
  tone = 'muted',
  children,
}: {
  tone?: 'ok' | 'warn' | 'error' | 'info' | 'muted';
  children: ReactNode;
}) {
  return <span className={tone === 'muted' ? 'badge' : `badge badge-${tone}`}>{children}</span>;
}

export function PageHead({
  eyebrow,
  title,
  sub,
  actions,
}: {
  eyebrow: string;
  title: string;
  sub?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="page-title">{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {actions && <div className="row-actions">{actions}</div>}
    </div>
  );
}

export function StatCard({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: IconName;
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: 'ok' | 'warn' | 'error';
}) {
  return (
    <div className={`stat-card${tone ? ` tone-${tone}` : ''}`}>
      <span className="stat-label">
        <Icon name={icon} size={16} /> {label}
      </span>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: IconName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <Icon name={icon} size={40} />
      <div className="empty-title">{title}</div>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Alert({
  tone,
  title,
  children,
  onClose,
}: {
  tone: 'error' | 'warn' | 'info' | 'ok';
  title?: string;
  children?: ReactNode;
  onClose?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div role={tone === 'error' ? 'alert' : undefined} className={`alert alert-${tone}`}>
      {title && <strong>{title}</strong>}
      {children}
      {onClose && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onClose}
          aria-label={t('app.closeNotice')}
        >
          <Icon name="x" size={14} />
        </button>
      )}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span>
      <span className="spinner" aria-hidden="true" /> {label}
    </span>
  );
}

export function Field({
  label,
  hint,
  children,
  htmlFor,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <label className="field" htmlFor={htmlFor}>
      {label}
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}
