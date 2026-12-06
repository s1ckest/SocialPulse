import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { FORMULAS } from '../shared/metrics.ts';
import { fmtSignedPct } from '../shared/format.ts';

const PATHS = {
  overview: 'M2.5 2.5h4.5v5H2.5zM9 2.5h4.5v3H9zM9 7.5h4.5v6H9zM2.5 9.5h4.5v4H2.5z',
  audience: 'M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM1.5 13.5c.5-2.5 2.2-4 4.5-4s4 1.5 4.5 4M11 3a2.2 2.2 0 0 1 0 4.3M12.5 9.6c1.2.6 1.9 1.9 2 3.9',
  content: 'M2.5 2.5h11v11h-11zM2.5 10l3.5-3.5 3 3 2-2 2.5 2.5M10.5 5.5h.01',
  campaign: 'M2.5 6v4h2l5 3V3l-5 3zM12 5.5a3 3 0 0 1 0 5',
  report: 'M4 1.5h5.5L12.5 4.5v10h-8.5zM9 1.5V5h3.5M6 8.5h4M6 11h4',
  data: 'M8 5c3 0 5.5-.9 5.5-2S11 1 8 1 2.5 1.9 2.5 3 5 5 8 5zM2.5 3v10c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2V3M2.5 8c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2',
  upload: 'M8 10.5V2.5M4.5 6L8 2.5 11.5 6M3 13.5h10',
  download: 'M8 2.5v8M4.5 7.5L8 11l3.5-3.5M3 13.5h10',
  plus: 'M8 3v10M3 8h10',
  chevron: 'M6 3.5L10.5 8 6 12.5',
  check: 'M3 8.5l3 3 7-7',
  x: 'M4 4l8 8M12 4l-8 8',
  trash: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5',
  info: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 7.5V11M8 5h.01',
  warning: 'M8 2.5l6 10.5H2zM8 6.5v3M8 11.5h.01',
  error: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 5v3.5M8 11h.01',
  sun: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1',
  moon: 'M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7z',
  spinner: 'M8 2a6 6 0 1 0 6 6',
  help: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM6.2 6.2a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.4M8 11.3h.01',
  arrowUp: 'M8 12.5v-9M4.5 7L8 3.5 11.5 7',
  arrowDown: 'M8 3.5v9M4.5 9L8 12.5 11.5 9',
  sort: 'M5.5 6L8 3.5 10.5 6M5.5 10L8 12.5 10.5 10',
  insight: 'M6 12.5h4M6.5 14.5h3M8 1.5a4.5 4.5 0 0 0-2.5 8.2V11h5V9.7A4.5 4.5 0 0 0 8 1.5z',
  limit: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM3.8 3.8l8.4 8.4',
  external: 'M9.5 2.5h4v4M13.5 2.5L7.5 8.5M11.5 9.5v4h-9v-9h4',
  tag: 'M2 2h6l6 6-6 6-6-6zM5 5h.01',
  file: 'M4 1.5h5.5L12.5 4.5v10h-8.5zM9 1.5V5h3.5',
  edit: 'M10.5 2.5l3 3L6 13H3v-3z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Accessible tooltip: shown on hover and keyboard focus, described via aria-describedby. */
export function Tooltip({ text, label = 'More information' }: { text: string; label?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className="tip-wrap" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" className="tip-trigger" aria-label={label} aria-describedby={id}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
        <Icon name="help" size={13} />
      </button>
      <span role="tooltip" id={id} className="tip" hidden={!open}>{text}</span>
    </span>
  );
}

/** Signed change with an arrow and text so direction never depends on colour alone. */
export function Delta({ pct, diff, unit, higherIsBetter = true }: { pct?: number | null; diff?: number | null; unit?: 'pts'; higherIsBetter?: boolean }) {
  const v = unit === 'pts' ? diff : pct;
  if (v == null) return <span className="delta delta-flat" title="No comparison value">–</span>;
  const flat = Math.abs(v) < 0.05;
  const good = higherIsBetter ? v > 0 : v < 0;
  const text = unit === 'pts' ? `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(2)} pts` : fmtSignedPct(v);
  return (
    <span className={`delta ${flat ? 'delta-flat' : good ? 'delta-up' : 'delta-down'}`}>
      {!flat && <Icon name={v > 0 ? 'arrowUp' : 'arrowDown'} size={12} />}{text}
    </span>
  );
}

export function Kpi({ label, value, help, delta, foot }: { label: string; value: string | null; help: string; delta?: ReactNode; foot?: ReactNode }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}<Tooltip text={help} label={`How ${label.toLowerCase()} is calculated`} /></div>
      <div className={`kpi-value${value == null ? ' na' : ''}`}>{value ?? 'Not in data'}</div>
      {(delta || foot) && <div className="kpi-foot">{delta}{foot}</div>}
    </div>
  );
}

export function Panel({ title, desc, help, actions, children, foot, flush }: { title: ReactNode; desc?: ReactNode; help?: string; actions?: ReactNode; children: ReactNode; foot?: ReactNode; flush?: boolean }) {
  return (
    <section className="panel">
      <div className={`panel-head${flush ? ' flush' : ''}`}>
        <div>
          <h2 className="panel-title">{title}{help && <Tooltip text={help} />}</h2>
          {desc && <div className="panel-desc">{desc}</div>}
        </div>
        {actions && <div className="actions">{actions}</div>}
      </div>
      {children}
      {foot && <div className="panel-foot">{foot}</div>}
    </section>
  );
}

export function Empty({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="empty" role="status">
      <div className="empty-title">{title}</div>
      {children && <div>{children}</div>}
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export const Loading = ({ label = 'Loading…' }: { label?: string }) => (
  <div className="loading" role="status"><Icon name="spinner" className="spin" />{label}</div>
);

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="alert alert-error" role="alert">
      <Icon name="error" />
      <div style={{ flex: 1 }}>{message}</div>
      {onRetry && <button type="button" className="btn btn-sm" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function FormulaList({ keys = Object.keys(FORMULAS) as (keyof typeof FORMULAS)[] }: { keys?: (keyof typeof FORMULAS)[] }) {
  return (
    <details className="formulas">
      <summary><Icon name="chevron" size={12} />How these numbers are calculated</summary>
      <ul>{keys.map((k) => <li key={k}>{FORMULAS[k]}</li>)}</ul>
    </details>
  );
}

/* Toasts */
type Toast = { id: number; text: string; error?: boolean };
const ToastCtx = createContext<(text: string, error?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, error = false) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, error }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), error ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast${t.error ? ' error' : ''}`}>{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}

/** Modal confirmation built on <dialog>, so focus trapping and Escape come from the browser. */
export function Confirm({ open, title, children, confirmLabel, danger, onConfirm, onClose }: {
  open: boolean; title: string; children: ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="confirm-title">
      <div className="panel-body">
        <h2 id="confirm-title" className="panel-title" style={{ marginBottom: 8 }}>{title}</h2>
        <div className="muted" style={{ fontSize: 13 }}>{children}</div>
      </div>
      <div className="panel-foot">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className={`btn ${danger ? 'btn-primary' : 'btn-primary'}`} style={danger ? { background: 'var(--critical)', borderColor: 'var(--critical)', color: '#fff' } : undefined}
          onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</button>
      </div>
    </dialog>
  );
}

/** Fetches with loading and error state; keeps the previous data while refreshing. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    fn().then((d) => { if (live) { setData(d); setError(null); } })
      .catch((e: Error) => { if (live) setError(e.message); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}
