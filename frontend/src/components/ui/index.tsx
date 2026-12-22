import React from 'react';
import { AlertCircle, CheckCircle2, Info, X, AlertTriangle, RefreshCw } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp } from '../../contexts/AppContext';

export const StatusBadge: React.FC<{ value: string; className?: string }> = ({ value, className = '' }) => {
  const v = value.toLowerCase();
  let styles = 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]';
  let dot = 'bg-[#64748B]';

  if (['healthy', 'ok', 'resolved', 'closed', 'active', 'success', 'low', 'verified', 'verification_passed'].includes(v)) {
    styles = 'bg-[#ECFDF5] text-[#17865B] border-[#A7F3D0]';
    dot = 'bg-[#17865B]';
  } else if (['degraded', 'warn', 'warning', 'medium', 'mitigating', 'acknowledged', 'trained', 'pending', 'partially_resolved', 'awaiting_implementation'].includes(v)) {
    styles = 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
    dot = 'bg-[#D99124]';
  } else if (['critical', 'error', 'high', 'open', 'investigating', 'verification_failed', 'failed'].includes(v)) {
    styles = 'bg-[#FEF2F2] text-[#D84B53] border-[#FECACA]';
    dot = 'bg-[#D84B53]';
  } else if (['simulated', 'observed_anomaly', 'predicted_risk', 'recommended', 'implemented', 'confirmed'].includes(v)) {
    styles = 'bg-[#EAF2FC] text-[#1759B6] border-[#BFDBFE]';
    dot = 'bg-[#1759B6]';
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
    cyan: 'text-[#102746]',
    violet: 'text-[#1759B6]',
    ok: 'text-[#17865B]',
    warn: 'text-[#D99124]',
    crit: 'text-[#D84B53]',
  };
  return (
    <div className="panel p-5 transition-shadow hover:shadow-md">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#66758A]">{label}</span>
        {icon && <span className="text-[#1759B6] opacity-80">{icon}</span>}
      </div>
      <div className={`mt-2.5 text-2xl font-semibold tracking-tight ${valueColorMap[accent]}`}>
        {value}
      </div>
      {subtext && <div className="mt-1.5 text-xs text-[#66758A]">{subtext}</div>}
    </div>
  );
};

export const SectionHeader: React.FC<{
  title: string;
  description?: string;
  actions?: React.ReactNode;
  badge?: string;
}> = ({ title, description, actions, badge }) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E8F0] pb-5">
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="text-2xl font-semibold tracking-tight text-[#102746]">{title}</h1>
        {badge && (
          <span className="rounded-md border border-[#BFDBFE] bg-[#EAF2FC] px-2.5 py-0.5 text-[11px] font-medium text-[#1759B6]">
            {badge}
          </span>
        )}
      </div>
      {description && <p className="mt-1.5 max-w-2xl text-sm text-[#66758A]">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
  </div>
);

export const LoadingSkeleton: React.FC<{ rows?: number; height?: string }> = ({ rows = 3, height = 'h-24' }) => (
  <div className="space-y-4">
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="panel h-24 animate-pulse bg-[#E2E8F0]/50" />
      ))}
    </div>
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={`panel ${height} animate-pulse bg-[#E2E8F0]/50`} />
      ))}
    </div>
  </div>
);

export const ErrorState: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div className="panel flex flex-col items-center justify-center p-10 text-center">
    <AlertCircle className="h-8 w-8 text-[#D84B53]" />
    <h3 className="mt-3 text-sm font-semibold text-[#102746]">Unable to load data</h3>
    <p className="mt-1 max-w-md text-xs text-[#66758A]">{message}</p>
    {onRetry && (
      <button onClick={onRetry} className="btn-secondary mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs">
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
  <div className="panel flex flex-col items-center justify-center p-12 text-center">
    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#EAF2FC] text-[#1759B6]">
      {icon || <Info className="h-6 w-6" />}
    </div>
    <h3 className="text-sm font-semibold text-[#102746]">{title}</h3>
    <p className="mt-1 max-w-md text-xs leading-relaxed text-[#66758A]">{description}</p>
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
          const border =
            t.tone === 'success'
              ? 'border-[#17865B]/30 text-[#17865B]'
              : t.tone === 'error'
              ? 'border-[#D84B53]/30 text-[#D84B53]'
              : t.tone === 'warning'
              ? 'border-[#D99124]/30 text-[#D99124]'
              : 'border-[#1759B6]/30 text-[#1759B6]';
          return (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              className={`flex min-w-[260px] max-w-sm items-start gap-2.5 rounded-lg border bg-white px-4 py-3 shadow-lg ${border}`}
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex-1">
                <div className="text-xs font-semibold text-[#102746]">{t.title}</div>
                {t.description && <div className="mt-0.5 text-[11px] text-[#66758A]">{t.description}</div>}
              </div>
              <button onClick={() => dismissToast(t.id)} className="text-[#94A3B8] hover:text-[#15243A]">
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
