import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Globe,
  RefreshCw,
  Server,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { OverviewResponse } from '../types';
import {
  ErrorState,
  LoadingSkeleton,
  MetricCard,
  SectionHeader,
  StatusBadge,
  formatRelativeTime,
} from '../components/ui';

export const OverviewPage: React.FC = () => {
  const { environment, timeRange, refreshTick, setSelectedServiceForRCA, pushToast } = useApp();
  const navigate = useNavigate();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [liveSites, setLiveSites] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [quickUrl, setQuickUrl] = useState('');

  const loadOverview = useCallback(async () => {
    setError('');
    try {
      const [ovRes, sitesRes] = await Promise.all([
        apiRequest<OverviewResponse>(`/overview?environment=${environment}&time_range=${timeRange}`),
        apiRequest('/url-analyzer/sites'),
      ]);
      setData(ovRes);
      setLiveSites(sitesRes.sites || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load command center overview.');
    } finally {
      setLoading(false);
    }
  }, [environment, timeRange]);

  useEffect(() => {
    setLoading(true);
    loadOverview();
  }, [loadOverview, refreshTick]);

  const handleInjectTick = async () => {
    try {
      await apiRequest(`/telemetry/tick?environment=${environment}`, { method: 'POST' });
      pushToast('Live telemetry sample scored by ML engine', 'success');
      loadOverview();
    } catch (err: any) {
      pushToast('Failed to collect tick', 'error', err.message);
    }
  };

  if (loading && !data) return <LoadingSkeleton rows={4} height="h-52" />;
  if (error && !data) return <ErrorState message={error} onRetry={loadOverview} />;
  if (!data) return null;

  const { kpis } = data;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Command Center"
        badge="Real-Time Intelligence"
        description={`Live website tracking, ML anomaly scoring & failure prediction across ${liveSites.length} real monitored site${liveSites.length === 1 ? '' : 's'}`}
        actions={
          <>
            <button
              onClick={() => navigate('/url-analyzer')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#35C6F4]/30 bg-[#35C6F4]/10 px-3 py-1.5 text-xs font-medium text-[#35C6F4] hover:bg-[#35C6F4]/20"
            >
              <Globe className="h-3.5 w-3.5" /> Open Live Analyzer
            </button>
            <button
              onClick={() => navigate('/root-cause')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B7CFF]/15 border border-[#8B7CFF]/35 px-3 py-1.5 text-xs font-medium text-[#8B7CFF] hover:bg-[#8B7CFF]/25"
            >
              Investigate Root Cause <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </>
        }
      />

      {/* Quick Paste-URL Bar — flat clean enterprise surface */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const target = quickUrl.trim();
          if (!target) {
            navigate('/url-analyzer');
            return;
          }
          navigate(`/url-analyzer?url=${encodeURIComponent(target)}`);
        }}
        className="panel p-4 flex flex-col gap-3 sm:flex-row sm:items-center"
      >
        <div className="flex flex-1 items-center gap-2.5 rounded-lg border border-[#94A3B8]/20 bg-[#0B111B] px-3.5 py-2.5 focus-within:border-[#38BDF8]">
          <Globe className="h-4 w-4 shrink-0 text-[#94A3B8]" />
          <input
            type="text"
            value={quickUrl}
            onChange={(e) => setQuickUrl(e.target.value)}
            placeholder="Paste any website URL to analyze in real time, predict failures & get solutions..."
            className="flex-1 bg-transparent font-mono text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#38BDF8] px-5 py-2.5 text-xs font-semibold text-[#0B111B] hover:bg-[#7DD3FC] whitespace-nowrap"
        >
          Analyze Website <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </form>

      {/* Live Monitored Websites Strip */}
      {liveSites.length > 0 && (
        <div className="panel p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F3F6FC] flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#20C997] animate-pulse" /> Real-Time Monitored Websites
            </h2>
            <button onClick={() => navigate('/url-analyzer')} className="text-xs font-medium text-[#35C6F4] hover:underline">
              Manage all
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {liveSites.slice(0, 6).map((s) => (
              <button
                key={s.id}
                onClick={() => navigate(`/url-analyzer?site=${s.id}`)}
                className="rounded-xl border border-[#91A0B7]/15 bg-[#0D1422] p-3.5 text-left transition-colors hover:border-[#35C6F4]/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[#F3F6FC] truncate">{s.host}</span>
                  <StatusBadge value={s.status} />
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-[10px]">
                  <div>
                    <div className="text-[#91A0B7]">HEALTH</div>
                    <div className="text-[#20C997] font-semibold">{s.health_score}/100</div>
                  </div>
                  <div>
                    <div className="text-[#91A0B7]">LATENCY</div>
                    <div className="text-[#35C6F4] font-semibold">{s.latest_latency_ms ?? 0}ms</div>
                  </div>
                  <div>
                    <div className="text-[#91A0B7]">30M PRED</div>
                    <div className="text-[#8B7CFF] font-semibold">{s.forecast_latency_30m ?? 0}ms</div>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Top KPI Grid (5 + 5 compact enterprise density) */}
      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
        <MetricCard
          label="Monitored Services"
          value={kpis.total_services}
          subtext={`${kpis.healthy_services} healthy · ${kpis.degraded_services} degraded`}
          icon={<Server className="h-4 w-4" />}
          accent="cyan"
        />
        <MetricCard
          label="Availability SLO"
          value={`${kpis.availability_pct}%`}
          subtext="Rolling service uptime"
          icon={<CheckCircle2 className="h-4 w-4" />}
          accent="ok"
        />
        <MetricCard
          label="Avg Latency"
          value={`${kpis.avg_latency_ms}ms`}
          subtext={`${kpis.request_throughput_rps.toLocaleString()} req/s total`}
          icon={<Activity className="h-4 w-4" />}
          accent="cyan"
        />
        <MetricCard
          label="Open Anomalies"
          value={kpis.anomaly_count}
          subtext={`${kpis.error_rate_pct}% avg error rate`}
          icon={<Sparkles className="h-4 w-4" />}
          accent={kpis.anomaly_count > 10 ? 'warn' : 'violet'}
        />
        <MetricCard
          label="Peak Failure Risk"
          value={`${kpis.predicted_incident_risk}%`}
          subtext={`${kpis.critical_incidents} critical incident${kpis.critical_incidents === 1 ? '' : 's'}`}
          icon={<TrendingUp className="h-4 w-4" />}
          accent={kpis.predicted_incident_risk >= 70 ? 'crit' : kpis.predicted_incident_risk >= 45 ? 'warn' : 'ok'}
        />
      </div>

      {/* Primary Charts Row — flat solid fills, no gradients */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Latency & Failure Risk Trend */}
        <div className="panel p-6 lg:col-span-8">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#F1F5F9]">System Latency &amp; Failure Risk Trend</h2>
              <p className="text-xs text-[#94A3B8]">Fleet-averaged response time (ms) vs composite incident risk score (0–100)</p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-[#94A3B8]">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#38BDF8]" /> Latency (ms)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#94A3B8]" /> Risk Index
              </span>
            </div>
          </div>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.performance_timeline}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" />
                <XAxis dataKey="time" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#162032',
                    border: '1px solid rgba(148,163,184,0.2)',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#F1F5F9',
                  }}
                />
                <Area type="monotone" dataKey="latency_ms" name="Avg Latency (ms)" stroke="#38BDF8" strokeWidth={2} fill="#38BDF8" fillOpacity={0.08} />
                <Area type="monotone" dataKey="risk_score" name="Failure Risk Index" stroke="#94A3B8" strokeWidth={1.8} fill="#94A3B8" fillOpacity={0.05} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Health Distribution Donut */}
        <div className="panel flex flex-col p-5 lg:col-span-4">
          <h2 className="text-sm font-semibold text-[#F3F6FC]">Service Health Distribution</h2>
          <p className="text-xs text-[#91A0B7]">Scored by Isolation Forest &amp; XGBoost</p>
          <div className="relative h-[190px] mt-2">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.health_distribution}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={78}
                  paddingAngle={4}
                >
                  {data.health_distribution.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} stroke="none" />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#182438',
                    border: '1px solid rgba(145,160,183,0.2)',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono text-2xl font-bold text-[#F3F6FC]">{kpis.total_services}</span>
              <span className="text-[10px] uppercase tracking-wider text-[#91A0B7]">Services</span>
            </div>
          </div>
          <div className="mt-auto grid grid-cols-3 gap-2 border-t border-[#91A0B7]/10 pt-3">
            {data.health_distribution.map((item) => (
              <div key={item.name} className="text-center">
                <div className="font-mono text-base font-semibold" style={{ color: item.color }}>
                  {item.value}
                </div>
                <div className="text-[11px] text-[#91A0B7]">{item.name}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Throughput & Active Incidents */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="panel p-5 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#F3F6FC]">Request Throughput &amp; Errors</h2>
              <p className="text-xs text-[#91A0B7]">Aggregate ingress RPS over selected window</p>
            </div>
            <Cpu className="h-4 w-4 text-[#35C6F4]" />
          </div>
          <div className="h-[205px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.performance_timeline.slice(-14)}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" vertical={false} />
                <XAxis dataKey="time" stroke="#91A0B7" fontSize={10} tickLine={false} axisLine={false} />
                <YAxis stroke="#91A0B7" fontSize={10} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#182438',
                    border: '1px solid rgba(145,160,183,0.2)',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="throughput_rps" name="Total RPS" fill="#35C6F4" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel p-5 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#F3F6FC]">Active Critical Alerts &amp; Incidents</h2>
              <p className="text-xs text-[#91A0B7]">Ranked with probable root-cause hypotheses</p>
            </div>
            <button onClick={() => navigate('/incidents')} className="text-xs font-medium text-[#35C6F4] hover:underline">
              View all
            </button>
          </div>
          <div className="space-y-2.5">
            {data.critical_alerts.length === 0 && (
              <div className="rounded-lg border border-[#20C997]/20 bg-[#20C997]/5 p-4 text-xs text-[#20C997]">
                No active critical incidents in {environment}.
              </div>
            )}
            {data.critical_alerts.map((alert) => (
              <button
                key={alert.id}
                onClick={() => navigate('/incidents')}
                className="flex w-full items-start justify-between gap-3 rounded-lg border border-[#91A0B7]/12 bg-[#182438]/55 p-3 text-left transition-colors hover:border-[#35C6F4]/35"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#35C6F4]">{alert.incident_code}</span>
                    <StatusBadge value={alert.severity} />
                    <StatusBadge value={alert.status} />
                  </div>
                  <div className="mt-1 text-xs font-medium text-[#F3F6FC] truncate">{alert.title}</div>
                  <div className="mt-0.5 text-[11px] text-[#91A0B7]">
                    Probable root cause: <span className="text-[#F3F6FC]">{alert.probable_root_cause}</span> ({Math.round(alert.confidence_score * 100)}% score)
                  </div>
                </div>
                <span className="shrink-0 text-[11px] font-mono text-[#91A0B7]">{formatRelativeTime(alert.detected_at)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Service Health Table + Recent Anomalies */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="panel overflow-hidden lg:col-span-8">
          <div className="flex items-center justify-between border-b border-[#91A0B7]/10 px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-[#F3F6FC]">Service Health Matrix</h2>
              <p className="text-xs text-[#91A0B7]">Click any service to launch root-cause investigation</p>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono text-[#91A0B7]">
              <span className="rounded bg-[#182438] px-2 py-0.5">IF: {data.active_models.anomaly_detector}</span>
              <span className="rounded bg-[#182438] px-2 py-0.5">FP: {data.active_models.failure_predictor}</span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0D1422] text-[10px] uppercase tracking-wider text-[#91A0B7]">
                <tr>
                  <th className="px-4 py-2.5">Service</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Latency</th>
                  <th className="px-3 py-2.5 text-right">Error %</th>
                  <th className="px-3 py-2.5 text-right">CPU</th>
                  <th className="px-3 py-2.5 text-right">Risk (30m)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#91A0B7]/10">
                {data.service_health.map((s) => (
                  <tr
                    key={s.slug}
                    onClick={() => {
                      setSelectedServiceForRCA(s.slug);
                      navigate('/root-cause');
                    }}
                    className="cursor-pointer transition-colors hover:bg-[#182438]/60"
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[#F3F6FC]">{s.name}</div>
                      <div className="font-mono text-[10px] text-[#91A0B7]">{s.category} · tier {s.tier}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge value={s.status} />
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#F3F6FC]">{s.response_latency_ms}ms</td>
                    <td className={`px-3 py-2.5 text-right font-mono ${s.error_rate_pct > 2.5 ? 'text-[#F06472]' : 'text-[#91A0B7]'}`}>
                      {s.error_rate_pct}%
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#91A0B7]">{s.cpu_usage}%</td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[#0D1422]">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.round(s.failure_probability * 100)}%`,
                              backgroundColor: s.failure_probability >= 0.72 ? '#F06472' : s.failure_probability >= 0.45 ? '#F5B942' : '#20C997',
                            }}
                          />
                        </div>
                        <span className="font-mono text-[11px] text-[#F3F6FC] w-8 text-right">
                          {Math.round(s.failure_probability * 100)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel p-5 lg:col-span-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F3F6FC]">Recent Anomalies</h2>
            <button onClick={() => navigate('/anomalies')} className="text-xs font-medium text-[#35C6F4] hover:underline">
              Explore
            </button>
          </div>
          <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
            {data.recent_anomalies.map((a) => (
              <div key={a.id} className="rounded-lg border border-[#91A0B7]/10 bg-[#182438]/45 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#F3F6FC] flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-[#F5B942]" />
                    {a.service_name}
                  </span>
                  <span className="font-mono text-[11px] text-[#35C6F4]">{a.anomaly_score.toFixed(2)}</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#91A0B7]">{a.summary}</p>
                <div className="mt-1.5 flex items-center justify-between">
                  <StatusBadge value={a.severity} />
                  <span className="font-mono text-[10px] text-[#91A0B7]">{formatRelativeTime(a.detected_at)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
