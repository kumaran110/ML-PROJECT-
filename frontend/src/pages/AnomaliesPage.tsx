import React, { useCallback, useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Check, ScanSearch, Sparkles } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { AnomalyItem } from '../types';
import { EmptyState, ErrorState, LoadingSkeleton, MetricCard, SectionHeader, StatusBadge, formatRelativeTime } from '../components/ui';

export const AnomaliesPage: React.FC = () => {
  const { environment, pushToast } = useApp();
  const [data, setData] = useState<any>(null);
  const [severityFilter, setSeverityFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const qs = `environment=${environment}${severityFilter ? `&severity=${severityFilter}` : ''}&limit=60`;
      const res = await apiRequest(`/anomalies?${qs}`);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load anomalies.');
    } finally {
      setLoading(false);
    }
  }, [environment, severityFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const handleScan = async () => {
    setScanning(true);
    try {
      const res = await apiRequest(`/anomalies/scan?environment=${environment}`, { method: 'POST' });
      pushToast('Isolation Forest scan complete', 'success', `Scanned ${res.scanned} services · flagged ${res.detected} anomalies`);
      load();
    } catch (err: any) {
      pushToast('Scan failed', 'error', err.message);
    } finally {
      setScanning(false);
    }
  };

  const handleStatusUpdate = async (id: number, status: string) => {
    try {
      await apiRequest(`/anomalies/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      pushToast(`Anomaly marked ${status}`, 'success');
      load();
    } catch (err: any) {
      pushToast('Update failed', 'error', err.message);
    }
  };

  if (loading && !data) return <LoadingSkeleton rows={4} />;
  if (error && !data) return <ErrorState message={error} onRetry={load} />;
  const summary = data?.summary || { total: 0, by_severity: {}, by_service: [] };
  const anomalies: AnomalyItem[] = data?.anomalies || [];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="AI Anomaly Detection"
        badge="Model A · Isolation Forest"
        description={`Active detector: ${data?.model_version} · Decision threshold: ${data?.threshold} · Real-time per-metric robust z-score attribution`}
        actions={
          <button
            onClick={handleScan}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#35C6F4] px-3.5 py-2 text-xs font-semibold text-[#080D18] hover:bg-[#5AD2F7] disabled:opacity-60"
          >
            <ScanSearch className="h-3.5 w-3.5" /> {scanning ? 'Scanning Fleet...' : 'Run Isolation Forest Scan'}
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        <MetricCard label="Total Detected" value={summary.total} icon={<Sparkles className="h-4 w-4" />} accent="cyan" />
        <MetricCard label="Critical" value={summary.by_severity?.critical || 0} accent="crit" />
        <MetricCard label="High Severity" value={summary.by_severity?.high || 0} accent="warn" />
        <MetricCard label="Medium / Low" value={(summary.by_severity?.medium || 0) + (summary.by_severity?.low || 0)} accent="violet" />
      </div>

      {/* Distribution chart & Filter */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="panel p-5 lg:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#F3F6FC]">Anomalies by Service</h2>
              <p className="text-xs text-[#91A0B7]">Count of anomalous telemetry windows attributed per component</p>
            </div>
            <div className="flex items-center gap-1.5">
              {['', 'critical', 'high', 'medium'].map((sev) => (
                <button
                  key={sev || 'all'}
                  onClick={() => setSeverityFilter(sev)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium capitalize ${
                    severityFilter === sev
                      ? 'border-[#35C6F4]/40 bg-[#35C6F4]/12 text-[#35C6F4]'
                      : 'border-[#91A0B7]/15 text-[#91A0B7] hover:text-[#F3F6FC]'
                  }`}
                >
                  {sev || 'All'}
                </button>
              ))}
            </div>
          </div>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.by_service || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" vertical={false} />
                <XAxis dataKey="service" stroke="#91A0B7" fontSize={10} tickLine={false} />
                <YAxis stroke="#91A0B7" fontSize={10} tickLine={false} />
                <Tooltip contentStyle={{ backgroundColor: '#182438', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
                <Bar dataKey="count" name="Anomalies" fill="#8B7CFF" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel p-5 lg:col-span-4 flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F6FC]">Detection Methodology</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#91A0B7]">
              CASCADEIQ AI trains Isolation Forest on engineered temporal features (rolling means, rolling std, deltas, lags, and resource interaction ratios) strictly on past telemetry windows.
            </p>
            <ul className="mt-4 space-y-2 text-xs text-[#91A0B7]">
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#35C6F4]" />
                Scores normalized to [0.00, 1.00] from raw tree path lengths.
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#8B7CFF]" />
                Per-service robust z-scores attribute which telemetry metrics triggered each alert.
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#20C997]" />
                Threshold calibrated on validation split to manage false-positive rate.
              </li>
            </ul>
          </div>
          <div className="mt-4 rounded-lg border border-[#8B7CFF]/20 bg-[#8B7CFF]/8 p-3 text-[11px] text-[#91A0B7]">
            Simulated data notice: Telemetry feeding this environment is generated by the built-in multi-service simulator.
          </div>
        </div>
      </div>

      {/* Anomaly list with contributing metric bars */}
      {anomalies.length === 0 ? (
        <EmptyState title="No anomalies match filter" description="Run an Isolation Forest scan or relax your severity filter." />
      ) : (
        <div className="space-y-3">
          {anomalies.map((a) => (
            <div key={a.id} className="panel p-4 transition-colors hover:border-[#35C6F4]/28">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#F3F6FC]">{a.service_name}</span>
                    <StatusBadge value={a.severity} />
                    <StatusBadge value={a.status} />
                    <span className="font-mono text-xs text-[#35C6F4]">score {a.anomaly_score.toFixed(3)}</span>
                  </div>
                  <p className="text-xs text-[#91A0B7]">{a.summary}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-[#91A0B7]">{formatRelativeTime(a.detected_at)}</span>
                  {a.status === 'open' && (
                    <button
                      onClick={() => handleStatusUpdate(a.id, 'acknowledged')}
                      className="inline-flex items-center gap-1 rounded-md border border-[#20C997]/30 bg-[#20C997]/10 px-2 py-1 text-[11px] font-medium text-[#20C997] hover:bg-[#20C997]/20"
                    >
                      <Check className="h-3 w-3" /> Acknowledge
                    </button>
                  )}
                  {a.status !== 'resolved' && (
                    <button
                      onClick={() => handleStatusUpdate(a.id, 'resolved')}
                      className="rounded-md border border-[#91A0B7]/20 px-2 py-1 text-[11px] text-[#91A0B7] hover:bg-[#182438] hover:text-[#F3F6FC]"
                    >
                      Resolve
                    </button>
                  )}
                </div>
              </div>

              {Object.keys(a.contributing_metrics || {}).length > 0 && (
                <div className="mt-3 grid grid-cols-1 gap-2 border-t border-[#91A0B7]/10 pt-3 sm:grid-cols-2 lg:grid-cols-4">
                  {Object.entries(a.contributing_metrics).map(([metric, info]) => (
                    <div key={metric} className="rounded-lg bg-[#0D1422] px-3 py-2">
                      <div className="flex items-center justify-between text-[10px] text-[#91A0B7]">
                        <span className="truncate font-mono">{metric}</span>
                        <span className="font-mono text-[#35C6F4]">{info.contribution_pct}%</span>
                      </div>
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-[#182438]">
                        <div className="h-full rounded-full bg-[#35C6F4]" style={{ width: `${Math.min(100, info.contribution_pct)}%` }} />
                      </div>
                      <div className="mt-1 flex justify-between font-mono text-[10px] text-[#91A0B7]">
                        <span>val: <span className="text-[#F3F6FC]">{info.value}</span></span>
                        <span>z: {info.z_score}σ</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
