import React from 'react';
import { AlertCircle, CheckCircle2, Info, X, AlertTriangle, RefreshCw } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp } from '../../contexts/AppContext';

export const StatusBadge: React.FC<{ value: string; className?: string }> = ({ value, className = '' }) => {
  const v = value.toLowerCase();
  let styles = 'bg-[#1A2538] text-[#94A3B8] border-[#94A3B8]/20';
  let dot = 'bg-[#94A3B8]';

  if (['healthy', 'ok', 'resolved', 'closed', 'active', 'success', 'low'].includes(v)) {
    styles = 'bg-[#142923] text-[#4ADE80] border-[#4ADE80]/20';
    dot = 'bg-[#4ADE80]';
  } else if (['degraded', 'warn', 'warning', 'medium', 'mitigating', 'acknowledged', 'trained'].includes(v)) {
    styles = 'bg-[#282213] text-[#FACC15] border-[#FACC15]/20';
    dot = 'bg-[#FACC15]';
  } else if (['critical', 'error', 'high', 'open', 'investigating'].includes(v)) {
    styles = 'bg-[#2B171B] text-[#F87171] border-[#F87171]/20';
    dot = 'bg-[#F87171]';
  } else if (['simulated', 'observed_anomaly', 'predicted_risk'].includes(v)) {
    styles = 'bg-[#1A2538] text-[#7DD3FC] border-[#38BDF8]/20';
    dot = 'bg-[#38BDF8]';
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium capitalize whitespace-nowrap ${styles} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {value.replace(/_/g, ' ')}
    </span>
  );
};

export const MetricCard: React.FC<{
  label: string;
  value: string | number;
  subtext?: string;
  accent?: 'cyan' | 'violet' | 'ok' | 'warn' | 'crit';
  icon?: React.ReactNode;
}> = ({ label, value, subtext, accent = 'cyan', icon }) => {
  const valueColorMap: Record<string, string> = {
    cyan: 'text-[#F1F5F9]',
    violet: 'text-[#F1F5F9]',
    ok: 'text-[#4ADE80]',
    warn: 'text-[#FACC15]',
    crit: 'text-[#F87171]',
  };
  return (
    <div className="panel p-5 transition-colors hover:border-[#94A3B8]/28">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#94A3B8]">{label}</span>
        {icon && <span className="text-[#64748B]">{icon}</span>}
      </div>
      <div className={`mt-2.5 font-mono text-2xl font-semibold tracking-tight ${valueColorMap[accent]}`}>
        {value}
      </div>
      {subtext && <div className="mt-1.5 text-xs text-[#64748B]">{subtext}</div>}
    </div>
  );
};

export const SectionHeader: React.FC<{
  title: string;
  description?: string;
  actions?: React.ReactNode;
  badge?: string;
}> = ({ title, description, actions, badge }) => (
  <div className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-[#94A3B8]/12 pb-5">
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="text-2xl font-semibold tracking-tight text-[#F1F5F9]">{title}</h1>
        {badge && (
          <span className="rounded-md border border-[#94A3B8]/20 bg-[#1A2538] px-2 py-0.5 text-[11px] font-medium text-[#CBD5E1]">
            {badge}
          </span>
        )}
      </div>
      {description && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#94A3B8]">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
  </div>
);

export const LoadingSkeleton: React.FC<{ rows?: number; height?: string }> = ({ rows = 3, height = 'h-24' }) => (
  <div className="space-y-4">
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="panel h-24 animate-pulse bg-[#121C2D]" />
      ))}
    </div>
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={`panel ${height} animate-pulse bg-[#121C2D]`} />
      ))}
    </div>
  </div>
);

export const ErrorState: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div className="panel flex flex-col items-center justify-center p-10 text-center">
    <AlertCircle className="h-8 w-8 text-[#F06472]" />
    <h3 className="mt-3 text-sm font-semibold text-[#F3F6FC]">Unable to load data</h3>
    <p className="mt-1 max-w-md text-xs text-[#91A0B7]">{message}</p>
    {onRetry && (
      <button
        onClick={onRetry}
        className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[#35C6F4]/30 bg-[#35C6F4]/10 px-3 py-1.5 text-xs font-medium text-[#35C6F4] hover:bg-[#35C6F4]/20"
      >
        <RefreshCw className="h-3.5 w-3.5" /> Retry
      </button>
    )}
  </div>
);

export const EmptyState: React.FC<{ title: string; description: string; icon?: React.ReactNode }> = ({
  title,
  description,
  icon,
}) => (
  <div className="panel flex flex-col items-center justify-center p-10 text-center">
    <div className="text-[#91A0B7] opacity-70">{icon || <Info className="h-7 w-7" />}</div>
    <h3 className="mt-3 text-sm font-medium text-[#F3F6FC]">{title}</h3>
    <p className="mt-1 max-w-sm text-xs text-[#91A0B7]">{description}</p>
  </div>
);

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
      <AnimatePresence>
        {toasts.map((t) => {
          const Icon =
            t.tone === 'success'
              ? CheckCircle2
              : t.tone === 'error'
              ? AlertCircle
              : t.tone === 'warning'
              ? AlertTriangle
              : Info;
          const color =
            t.tone === 'success'
              ? 'text-[#20C997] border-[#20C997]/30'
              : t.tone === 'error'
              ? 'text-[#F06472] border-[#F06472]/30'
              : t.tone === 'warning'
              ? 'text-[#F5B942] border-[#F5B942]/30'
              : 'text-[#35C6F4] border-[#35C6F4]/30';
          return (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              className={`flex min-w-[260px] max-w-sm items-start gap-2.5 rounded-xl border bg-[#182438] px-3.5 py-3 shadow-xl ${color}`}
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex-1">
                <div className="text-xs font-semibold text-[#F3F6FC]">{t.title}</div>
                {t.description && <div className="mt-0.5 text-[11px] text-[#91A0B7]">{t.description}</div>}
              </div>
              <button onClick={() => dismissToast(t.id)} className="text-[#91A0B7] hover:text-[#F3F6FC]">
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}
