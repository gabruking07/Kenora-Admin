import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, CircleDashed, LoaderCircle, Minus } from 'lucide-react';

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: string; actions?: ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="heading-actions">{actions}</div>}</div>;
}
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) { return <section className={`panel ${className}`}>{children}</section>; }
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'good'|'warn'|'bad'|'neutral'|'blue' }) { return <span className={`badge badge-${tone}`}>{children}</span>; }
export function Metric({ label, value, detail, icon: Icon, tone = 'violet' }: { label: string; value: ReactNode; detail?: string; icon: typeof CircleDashed; tone?: string }) {
  return <div className="metric-card"><div className={`metric-icon ${tone}`}><Icon size={17} /></div><div className="metric-label">{label}</div><div className="metric-value">{value}</div>{detail && <div className="metric-detail"><Minus size={13} />{detail}</div>}</div>;
}
export function LoadingState({ label = 'Loading data' }: { label?: string }) { return <div className="state-card"><LoaderCircle className="spin" size={20} /><span>{label}</span></div>; }
export function ErrorState({ title = 'Could not load this data', detail }: { title?: string; detail?: string }) { return <div className="state-card error-state"><AlertCircle size={20} /><div><b>{title}</b><span>{detail || 'Check the service connection and try again.'}</span></div></div>; }
export function EmptyState({ title, detail }: { title: string; detail: string }) { return <div className="state-card"><CircleDashed size={20} /><div><b>{title}</b><span>{detail}</span></div></div>; }
export function ServiceState({ title, detail, configured = false }: { title: string; detail: string; configured?: boolean }) { return <div className="service-state"><div className="service-state-icon">{configured ? <CheckCircle2 size={19} /> : <CircleDashed size={19} />}</div><div><strong>{title}</strong><p>{detail}</p></div><Badge tone={configured ? 'good' : 'warn'}>{configured ? 'Connected' : 'Not configured'}</Badge></div>; }
export function Button({ children, variant = 'primary', ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary'|'secondary'|'quiet'|'danger' }) { return <button className={`button button-${variant} ${props.className || ''}`} {...props}>{children}</button>; }
export function Field({ label, hint, error, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }) { return <label className="field"><span>{label}</span><input {...props} />{error ? <small className="field-error">{error}</small> : hint && <small>{hint}</small>}</label>; }
export function TableEmpty({ colSpan, children }: { colSpan: number; children: ReactNode }) { return <tr><td colSpan={colSpan}><div className="table-empty">{children}</div></td></tr>; }
