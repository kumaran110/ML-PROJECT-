import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
  type Node,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Lock,
  Pause,
  Play,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  Wifi,
  WifiOff,
  Wrench,
  XCircle,
} from 'lucide-react';
import { apiRequest, getToken } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { EmptyState, MetricCard, SectionHeader, StatusBadge, formatRelativeTime } from '../components/ui';

const WebNode: React.FC<{ data: any }> = ({ data }) => {
  const color = data.health === 'critical' ? '#F06472' : data.health === 'degraded' ? '#F5B942' : '#20C997';
  const badgeColor =
    data.kind === 'origin'
      ? '#35C6F4'
      : data.kind === 'security'
      ? '#8B7CFF'
      : data.kind === 'api'
      ? '#20C997'
      : data.kind === 'external'
      ? '#F5B942'
      : '#91A0B7';
  return (
    <div
      className="min-w-[162px] max-w-[205px] rounded-xl bg-[#121C2D] px-3 py-2 shadow-xl"
      style={{ border: `1.5px solid ${color}88` }}
    >
      <Handle type="target" position={Position.Top} className="!bg-[#35C6F4] !w-2 !h-2 !border-0" />
      <div className="flex items-center justify-between gap-2">
        <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
        <span className="text-[11px] font-semibold text-[#F3F6FC] truncate flex-1">{data.name}</span>
        <span className="rounded px-1 py-0.5 font-mono text-[8px] uppercase bg-[#0D1422]" style={{ color: badgeColor }}>
          {data.kind}
        </span>
      </div>
      <div className="mt-1.5 font-mono text-[10px] text-[#91A0B7] truncate">{data.metric}</div>
      <Handle type="source" position={Position.Bottom} className="!bg-[#8B7CFF] !w-2 !h-2 !border-0" />
    </div>
  );
};

const webNodeTypes = { webNode: WebNode };

const SCAN_STAGES = [
  'Resolving DNS & validating SSRF safety...',
  'Inspecting TLS certificate & HTTP security headers...',
  'Probing multi-sample latency, jitter & crawling pages/assets...',
  'Discovering APIs, robots.txt & sitemap.xml...',
  'Running Isolation Forest + XGBoost prediction & generating fixes...',
];

export const UrlAnalyzerPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { pushToast } = useApp();

  const [urlInput, setUrlInput] = useState(searchParams.get('url') || '');
  const [mode, setMode] = useState<'full' | 'quick'>('full');
  const [pollInterval, setPollInterval] = useState(20);
  const [scanning, setScanning] = useState(false);
  const [probing, setProbing] = useState(false);
  const [stageIdx, setStageIdx] = useState(0);
  const [activeTab, setActiveTab] = useState<'predictions' | 'solutions' | 'topology' | 'resources' | 'security' | 'seo'>('predictions');
  const [resourceFilter, setResourceFilter] = useState<'all' | 'page' | 'script' | 'stylesheet' | 'image' | 'broken'>('all');
  const [resourceSearch, setResourceSearch] = useState('');
  const [copiedIdx, setCopiedIdx] = useState<string | null>(null);

  const [sites, setSites] = useState<any[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<number | null>(null);
  const [activeSite, setActiveSite] = useState<any>(null);
  const [samples, setSamples] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [error, setError] = useState('');
  const wsRef = useRef<WebSocket | null>(null);

  const loadSites = useCallback(async () => {
    try {
      const res = await apiRequest('/url-analyzer/sites');
      const list = res.sites || [];
      setSites(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const openSiteLive = useCallback(async (siteId: number) => {
    try {
      const res = await apiRequest(`/url-analyzer/sites/${siteId}/live?limit=40`);
      setSelectedSiteId(siteId);
      setActiveSite(res.site);
      setSamples(res.samples || []);
      setReport(res.report || null);
      setUrlInput(res.site?.url || '');
      setError('');
    } catch (err: any) {
      pushToast('Failed to load site data', 'error', err.message);
    }
  }, [pushToast]);

  const runScan = useCallback(async (targetUrl?: string) => {
    const u = (targetUrl ?? urlInput).trim();
    if (!u) {
      setError('Paste any website URL to analyze in real time.');
      return;
    }
    setError('');
    setScanning(true);
    setStageIdx(0);
    const interval = setInterval(() => {
      setStageIdx((prev) => Math.min(prev + 1, SCAN_STAGES.length - 1));
    }, 1050);

    try {
      const res = await apiRequest('/url-analyzer/scan', {
        method: 'POST',
        body: JSON.stringify({
          url: u,
          mode,
          monitor: true,
          poll_interval_sec: pollInterval,
        }),
      });
      setReport(res.report);
      if (res.site) {
        setActiveSite(res.site);
        setSelectedSiteId(res.site.id);
        await openSiteLive(res.site.id);
      }
      setActiveTab('predictions');
      pushToast(
        `Real-time tracking active: ${res.host}`,
        'success',
        `Health ${res.health_score}/100 · Risk ${res.failure_risk_pct}% · Polling every ${pollInterval}s`
      );
      loadSites();
    } catch (err: any) {
      setError(err.message || 'Unable to analyze URL.');
      pushToast('Analysis failed', 'error', err.message);
    } finally {
      clearInterval(interval);
      setScanning(false);
    }
  }, [urlInput, mode, pollInterval, openSiteLive, loadSites, pushToast]);

  useEffect(() => {
    const initialUrl = searchParams.get('url');
    const siteParam = searchParams.get('site');
    loadSites().then((list) => {
      if (initialUrl) {
        setUrlInput(initialUrl);
        setSearchParams({}, { replace: true });
        runScan(initialUrl);
      } else if (siteParam) {
        const sid = Number(siteParam);
        setSearchParams({}, { replace: true });
        if (!Number.isNaN(sid)) openSiteLive(sid);
      } else if (list.length > 0) {
        openSiteLive(list[0].id);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live WebSocket updates for monitored websites
  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${window.location.host}/api/telemetry/ws`);
    wsRef.current = ws;

    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => setWsConnected(false);
    ws.onerror = () => setWsConnected(false);
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'site_tick') {
          setSites((prev) =>
            prev.map((s) =>
              s.id === msg.site_id
                ? {
                    ...s,
                    status: msg.status || msg.site?.status || s.status,
                    latest_latency_ms: msg.sample?.latency_ms ?? s.latest_latency_ms,
                    latest_http_status: msg.sample?.http_status ?? s.latest_http_status,
                    anomaly_score: msg.sample?.anomaly_score ?? s.anomaly_score,
                    forecast_latency_30m: msg.ml_intelligence?.forecast_latency_30m ?? s.forecast_latency_30m,
                    last_checked_at: msg.sample?.timestamp ?? s.last_checked_at,
                  }
                : s
            )
          );
          if (msg.site_id === selectedSiteId) {
            setSamples((prev) => [...prev.slice(-39), msg.sample]);
            setActiveSite((prev: any) =>
              prev
                ? {
                    ...prev,
                    status: msg.status || msg.site?.status || prev.status,
                    latest_latency_ms: msg.sample?.latency_ms ?? prev.latest_latency_ms,
                    latest_http_status: msg.sample?.http_status ?? prev.latest_http_status,
                    anomaly_score: msg.sample?.anomaly_score ?? prev.anomaly_score,
                    forecast_latency_30m: msg.ml_intelligence?.forecast_latency_30m ?? prev.forecast_latency_30m,
                    last_checked_at: msg.sample?.timestamp ?? prev.last_checked_at,
                  }
                : prev
            );
            setReport((prev: any) =>
              prev ? { ...prev, ml_intelligence: msg.ml_intelligence || prev.ml_intelligence } : prev
            );
          }
        }
      } catch {
        // ignore
      }
    };
    return () => {
      ws.close();
      setWsConnected(false);
    };
  }, [selectedSiteId]);

  const handleProbeNow = async () => {
    if (!selectedSiteId) return;
    setProbing(true);
    try {
      await apiRequest(`/url-analyzer/sites/${selectedSiteId}/probe`, { method: 'POST' });
      pushToast('Live probe complete', 'success', 'Metrics & ML prediction updated.');
    } catch (err: any) {
      pushToast('Probe failed', 'error', err.message);
    } finally {
      setProbing(false);
    }
  };

  const handleToggleMonitor = async (site: any, e?: React.MouseEvent) => {
    e?.stopPropagation();
    try {
      const updated = await apiRequest(`/url-analyzer/sites/${site.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !site.is_active }),
      });
      setSites((prev) => prev.map((s) => (s.id === site.id ? updated : s)));
      if (activeSite?.id === site.id) setActiveSite(updated);
      pushToast(updated.is_active ? 'Live monitoring resumed' : 'Live monitoring paused', 'info', site.host);
    } catch (err: any) {
      pushToast('Update failed', 'error', err.message);
    }
  };

  const handleDeleteSite = async (siteId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await apiRequest(`/url-analyzer/sites/${siteId}`, { method: 'DELETE' });
      const next = sites.filter((s) => s.id !== siteId);
      setSites(next);
      if (selectedSiteId === siteId) {
        if (next.length > 0) {
          openSiteLive(next[0].id);
        } else {
          setSelectedSiteId(null);
          setActiveSite(null);
          setSamples([]);
          setReport(null);
        }
      }
      pushToast('Removed monitored site', 'info');
    } catch (err: any) {
      pushToast('Delete failed', 'error', err.message);
    }
  };

  const handleExportCsv = async () => {
    if (!selectedSiteId) return;
    const token = getToken();
    try {
      const res = await fetch(`/api/url-analyzer/export-csv/${selectedSiteId}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${activeSite?.host || 'site'}_realtime_telemetry.csv`;
      a.click();
      pushToast('Exported real telemetry CSV', 'success');
    } catch (err: any) {
      pushToast('Export failed', 'error', err.message);
    }
  };

  const copySnippet = (id: string, code: string) => {
    navigator.clipboard.writeText(code).catch(() => {});
    setCopiedIdx(id);
    setTimeout(() => setCopiedIdx(null), 1600);
    pushToast('Copied fix snippet to clipboard', 'success');
  };

  const ml = report?.ml_intelligence || {};
  const resources: any[] = report?.resources || [];
  const filteredResources = resources.filter((r) => {
    if (resourceFilter === 'broken' && r.ok) return false;
    if (resourceFilter !== 'all' && resourceFilter !== 'broken' && r.kind !== resourceFilter) return false;
    if (resourceSearch && !r.url.toLowerCase().includes(resourceSearch.toLowerCase())) return false;
    return true;
  });

  const graphNodes: Node[] = (report?.dependency_graph?.nodes || []).map((n: any) => ({
    id: n.id,
    type: 'webNode',
    position: n.position,
    data: n.data,
  }));
  const graphEdges: Edge[] = (report?.dependency_graph?.edges || []).map((e: any) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    animated: Boolean(e.incident),
    label: e.label,
    labelStyle: { fill: '#91A0B7', fontSize: 9, fontFamily: 'JetBrains Mono' },
    labelBgStyle: { fill: '#080D18', fillOpacity: 0.85 },
    markerEnd: { type: MarkerType.ArrowClosed, color: e.incident ? '#F06472' : '#35C6F4', width: 13, height: 13 },
    style: { stroke: e.incident ? '#F06472' : 'rgba(53,198,244,0.4)', strokeWidth: e.incident ? 2.2 : 1.4 },
  }));

  // Combined live telemetry + 30m forecast series
  const liveAndForecast = [
    ...samples.slice(-18).map((s) => ({
      time: s.time,
      observed: s.latency_ms,
      forecast: null,
      upper: null,
    })),
    ...(ml.latency_forecast || []).map((f: any) => ({
      time: `+${f.horizon_min}m`,
      observed: null,
      forecast: f.predicted,
      upper: f.upper,
    })),
  ];

  const timingData = [
    { name: 'DNS', ms: report?.dns?.dns_time_ms ?? 0, color: '#20C997' },
    ...(report?.tls?.handshake_ms ? [{ name: 'TLS', ms: report.tls.handshake_ms, color: '#8B7CFF' }] : []),
    { name: 'Origin Avg', ms: report?.latency_ms ?? 0, color: '#35C6F4' },
    { name: 'Origin P95', ms: report?.p95_latency_ms ?? report?.latency_ms ?? 0, color: '#F5B942' },
    { name: 'Mean Asset', ms: report?.avg_resource_latency_ms ?? 0, color: '#F06472' },
  ];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Real-Time Web Analyzer & Predictor"
        badge="100% Live Data"
        description="Paste any public website URL to continuously monitor real telemetry, predict anomalies & failures with ML, and get exact copyable fixes."
        actions={
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              wsConnected ? 'border-[#20C997]/30 bg-[#20C997]/10 text-[#20C997]' : 'border-[#91A0B7]/25 bg-[#182438] text-[#91A0B7]'
            }`}
          >
            {wsConnected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {wsConnected ? 'Live Stream Connected' : 'Connecting...'}
          </span>
        }
      />

      {/* Paste Any URL Bar — flat clean surface, zero gradient */}
      <div className="panel p-5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runScan();
          }}
          className="flex flex-col gap-3 xl:flex-row xl:items-center"
        >
          <div className="flex flex-1 items-center gap-3 rounded-lg border border-[#94A3B8]/20 bg-[#0B111B] px-4 py-2.5 focus-within:border-[#38BDF8]">
            <Globe className="h-4 w-4 shrink-0 text-[#94A3B8]" />
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Paste any website URL (e.g. https://your-site.com) to analyze, monitor & predict live..."
              className="flex-1 bg-transparent text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none font-mono"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as 'full' | 'quick')}
              className="rounded-lg border border-[#94A3B8]/20 bg-[#0B111B] px-3 py-2.5 text-xs text-[#F1F5F9]"
            >
              <option value="full">Deep Full Crawl</option>
              <option value="quick">Fast Scan</option>
            </select>
            <select
              value={pollInterval}
              onChange={(e) => setPollInterval(Number(e.target.value))}
              className="rounded-lg border border-[#94A3B8]/20 bg-[#0B111B] px-3 py-2.5 text-xs text-[#F1F5F9]"
            >
              <option value={10}>Poll 10s</option>
              <option value={20}>Poll 20s</option>
              <option value={30}>Poll 30s</option>
              <option value={60}>Poll 60s</option>
            </select>
            <button
              type="submit"
              disabled={scanning}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#38BDF8] px-5 py-2.5 text-xs font-semibold text-[#0B111B] hover:bg-[#7DD3FC] disabled:opacity-60 whitespace-nowrap"
            >
              {scanning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Analyzing...
                </>
              ) : (
                <>
                  Analyze &amp; Track Live <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>

        {error && (
          <div className="mt-3 rounded-lg border border-[#F87171]/30 bg-[#2B171B] px-4 py-2 text-xs text-[#F87171]">
            {error}
          </div>
        )}

        {scanning && (
          <div className="mt-4 rounded-lg border border-[#94A3B8]/15 bg-[#0B111B] p-3.5">
            <div className="flex items-center gap-2.5 text-xs font-medium text-[#CBD5E1]">
              <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]" />
              <span>{SCAN_STAGES[stageIdx]}</span>
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1A2538]">
              <div
                className="h-full rounded-full bg-[#38BDF8] transition-all duration-700"
                style={{ width: `${((stageIdx + 1) / SCAN_STAGES.length) * 100}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Tracked Real Websites Sidebar */}
        <div className="lg:col-span-3">
          <div className="panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#91A0B7]/10 px-4 py-3 text-sm font-semibold text-[#F3F6FC]">
              <span className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#20C997]" /> Live Sites ({sites.length})
              </span>
            </div>
            <div className="divide-y divide-[#91A0B7]/10 max-h-[640px] overflow-y-auto">
              {sites.length === 0 && (
                <div className="p-5 text-center text-xs text-[#91A0B7]">
                  Paste your first URL above to start real-time monitoring, predictions &amp; solutions.
                </div>
              )}
              {sites.map((s) => (
                <div
                  key={s.id}
                  onClick={() => openSiteLive(s.id)}
                  className={`cursor-pointer p-3.5 transition-colors ${
                    selectedSiteId === s.id ? 'bg-[#182438]' : 'hover:bg-[#182438]/45'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${s.is_active ? 'bg-[#20C997] animate-pulse' : 'bg-[#91A0B7]'}`} />
                        <span className="font-mono text-xs font-semibold text-[#F3F6FC] truncate">{s.host}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={(e) => handleToggleMonitor(s, e)}
                        className="p-1 text-[#91A0B7] hover:text-[#35C6F4]"
                        title={s.is_active ? 'Pause polling' : 'Resume polling'}
                      >
                        {s.is_active ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      </button>
                      <button
                        onClick={(e) => handleDeleteSite(s.id, e)}
                        className="p-1 text-[#91A0B7] hover:text-[#F06472]"
                        title="Remove site"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <StatusBadge value={s.status} />
                    <span className="font-mono text-xs text-[#35C6F4]">{s.latest_latency_ms ?? 0}ms</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-[#91A0B7]">
                    <span>Health {s.health_score} · {s.security_grade}</span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-2.5 w-2.5" /> {formatRelativeTime(s.last_checked_at)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Active Live Website Intelligence Workspace */}
        <div className="space-y-5 lg:col-span-9">
          {!report && !scanning && (
            <EmptyState
              title="Ready for real-time web intelligence"
              description="Paste any public website URL above. CASCADEIQ AI probes live DNS, TLS, latency, sub-pages, assets, and APIs, streams continuous updates, predicts failures with ML, and generates copyable fixes."
              icon={<Globe className="h-8 w-8 text-[#35C6F4]" />}
            />
          )}

          {report && (
            <>
              {/* Active Site Action Header */}
              <div className="panel p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-[#F3F6FC] truncate">{report.host}</span>
                    <StatusBadge value={activeSite?.status || report.status} />
                    <span className="rounded bg-[#182438] px-2 py-0.5 font-mono text-[10px] text-[#35C6F4]">
                      HTTP {activeSite?.latest_http_status ?? report.http_status}
                    </span>
                    <span className="rounded bg-[#20C997]/12 px-2 py-0.5 font-mono text-[10px] text-[#20C997]">
                      {samples.length} live probes
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-[#91A0B7] truncate">
                    <span className="truncate font-mono text-[11px]">{report.final_url}</span>
                    <a href={report.final_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[#35C6F4] hover:underline shrink-0">
                      Open <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={handleProbeNow}
                    disabled={probing}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#35C6F4]/35 bg-[#35C6F4]/10 px-3 py-1.5 text-xs font-medium text-[#35C6F4] hover:bg-[#35C6F4]/20 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${probing ? 'animate-spin' : ''}`} /> Probe Now
                  </button>
                  <button
                    onClick={() => runScan(report.url)}
                    disabled={scanning}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#8B7CFF]/35 bg-[#8B7CFF]/12 px-3 py-1.5 text-xs font-medium text-[#8B7CFF] hover:bg-[#8B7CFF]/20"
                  >
                    Full Re-Scan
                  </button>
                  <button
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#91A0B7]/25 bg-[#182438] px-3 py-1.5 text-xs font-medium text-[#F3F6FC] hover:border-[#35C6F4]/40"
                  >
                    <Download className="h-3.5 w-3.5" /> Export CSV
                  </button>
                </div>
              </div>

              {/* Real-Time KPI Row */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <MetricCard
                  label="Health Score"
                  value={`${activeSite?.health_score ?? report.health_score}/100`}
                  subtext={`Failure Risk: ${activeSite?.failure_risk_pct ?? report.failure_risk_pct}%`}
                  accent={(activeSite?.health_score ?? report.health_score) >= 78 ? 'ok' : (activeSite?.health_score ?? report.health_score) >= 50 ? 'warn' : 'crit'}
                />
                <MetricCard
                  label="Live Latency"
                  value={`${activeSite?.latest_latency_ms ?? report.latency_ms}ms`}
                  subtext={`P95: ${report.p95_latency_ms ?? report.latency_ms}ms · Jitter: ±${report.jitter_ms ?? 0}ms`}
                  accent={(activeSite?.latest_latency_ms ?? report.latency_ms) >= 900 ? 'warn' : 'cyan'}
                />
                <MetricCard
                  label="ML Forecast (30m)"
                  value={`${ml.forecast_latency_30m ?? report.latency_ms}ms`}
                  subtext={`Trend: ${ml.trend || 'stable'} · IF Score: ${activeSite?.anomaly_score ?? ml.anomaly_score ?? 0}`}
                  accent={ml.trend === 'degrading' ? 'crit' : ml.trend === 'improving' ? 'ok' : 'violet'}
                  icon={<BrainCircuit className="h-4 w-4" />}
                />
                <MetricCard
                  label="Security & Crawl"
                  value={report.security?.grade || '—'}
                  subtext={`${report.pages_checked}p / ${report.assets_checked}a · ${report.broken_count} broken`}
                  accent={report.broken_count > 0 ? 'crit' : report.security?.grade?.startsWith('A') ? 'ok' : 'warn'}
                />
              </div>

              {/* Workspace Tabs — clean underline navigation */}
              <div className="flex flex-wrap gap-6 border-b border-[#94A3B8]/14">
                {[
                  { id: 'predictions', label: 'Telemetry & Predictions' },
                  { id: 'solutions', label: `Solutions (${report.findings?.length || 0})` },
                  { id: 'topology', label: 'Dependency Map' },
                  { id: 'resources', label: `Pages & Assets (${resources.length})` },
                  { id: 'security', label: 'TLS & Headers' },
                  { id: 'seo', label: 'SEO & APIs' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as any)}
                    className={`border-b-2 pb-3 text-sm font-medium transition-colors ${
                      activeTab === tab.id
                        ? 'border-[#38BDF8] text-[#F1F5F9]'
                        : 'border-transparent text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {activeTab === 'predictions' && (
                <div className="space-y-4">
                  {/* Live Latency + 30m Forecast */}
                  <div className="panel p-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[#F3F6FC]">Real-Time Latency Stream &amp; 30-Minute Forecast</h3>
                        <p className="text-xs text-[#91A0B7]">Solid cyan = live HTTP probes · Dashed violet = autoregressive Ridge prediction + 90% upper bound</p>
                      </div>
                      <StatusBadge value={ml.trend === 'degrading' ? 'high' : 'healthy'} />
                    </div>
                    <div className="h-[250px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={liveAndForecast}>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" />
                          <XAxis dataKey="time" stroke="#91A0B7" fontSize={10} />
                          <YAxis stroke="#91A0B7" fontSize={10} />
                          <Tooltip contentStyle={{ backgroundColor: '#182438', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
                          <Area type="monotone" dataKey="observed" name="Live Latency (ms)" stroke="#35C6F4" fill="#35C6F4" fillOpacity={0.18} strokeWidth={2.2} />
                          <Area type="monotone" dataKey="upper" name="Upper 90%" stroke="#8B7CFF" fill="#8B7CFF" fillOpacity={0.1} strokeDasharray="3 3" strokeWidth={1} />
                          <Area type="monotone" dataKey="forecast" name="Predicted (ms)" stroke="#8B7CFF" fill="transparent" strokeWidth={2.2} strokeDasharray="5 3" />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* ML Models Breakdown + Timing Breakdown */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div className="panel p-5">
                      <h3 className="text-sm font-semibold text-[#F3F6FC] mb-1">Real ML Risk Inference</h3>
                      <p className="text-xs text-[#91A0B7] mb-3">
                        Active models: <span className="font-mono text-[#35C6F4]">{ml.anomaly_model}</span> &amp; <span className="font-mono text-[#8B7CFF]">{ml.predictor_model}</span>
                      </p>
                      <div className="grid grid-cols-2 gap-3 mb-4">
                        <div className="rounded-lg bg-[#0D1422] p-3">
                          <div className="text-[10px] uppercase text-[#91A0B7]">Anomaly Score (IF)</div>
                          <div className="mt-1 font-mono text-2xl font-bold text-[#35C6F4]">
                            {Number(activeSite?.anomaly_score ?? ml.anomaly_score ?? 0).toFixed(3)}
                          </div>
                        </div>
                        <div className="rounded-lg bg-[#0D1422] p-3">
                          <div className="text-[10px] uppercase text-[#91A0B7]">Failure Prob (XGB)</div>
                          <div className="mt-1 font-mono text-2xl font-bold text-[#8B7CFF]">
                            {Math.round(Number(ml.ml_failure_probability ?? 0) * 100)}%
                          </div>
                        </div>
                      </div>
                      <div className="space-y-1.5 text-xs">
                        {(ml.top_risk_factors || []).slice(0, 4).map((f: any, idx: number) => (
                          <div key={idx} className="flex items-center justify-between rounded bg-[#0D1422] px-2.5 py-1.5 font-mono text-[11px]">
                            <span className="text-[#91A0B7] truncate">{f.feature}</span>
                            <span className={f.impact >= 0 ? 'text-[#F06472]' : 'text-[#20C997]'}>
                              {f.impact >= 0 ? '+' : ''}{f.impact}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="panel p-5">
                      <h3 className="text-sm font-semibold text-[#F3F6FC] mb-1">Request Timing Breakdown (ms)</h3>
                      <p className="text-xs text-[#91A0B7] mb-3">Live DNS, TLS, Origin Avg/P95, and Mean Asset latency</p>
                      <div className="h-[220px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={timingData}>
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" vertical={false} />
                            <XAxis dataKey="name" stroke="#91A0B7" fontSize={10} />
                            <YAxis stroke="#91A0B7" fontSize={10} />
                            <Tooltip contentStyle={{ backgroundColor: '#182438', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
                            <Bar dataKey="ms" radius={[4, 4, 0, 0]}>
                              {timingData.map((t, i) => (
                                <Cell key={i} fill={t.color} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'solutions' && (
                <div className="space-y-3">
                  {(report.findings || []).length === 0 ? (
                    <div className="panel flex items-center gap-2.5 p-5 text-xs text-[#20C997] border-[#20C997]/25">
                      <CheckCircle2 className="h-4 w-4" /> All live reliability, performance, TLS, and header checks passed!
                    </div>
                  ) : (
                    (report.findings || []).map((f: any, idx: number) => (
                      <div key={idx} className="panel p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Wrench
                              className="h-4 w-4 shrink-0"
                              style={{ color: f.severity === 'critical' ? '#F06472' : f.severity === 'high' ? '#F5B942' : '#35C6F4' }}
                            />
                            <span className="text-sm font-semibold text-[#F3F6FC]">{f.title}</span>
                            <StatusBadge value={f.severity} />
                            <span className="rounded bg-[#0D1422] px-2 py-0.5 text-[10px] text-[#91A0B7]">{f.category}</span>
                          </div>
                          <span className="font-mono text-xs text-[#8B7CFF]">+{f.risk_impact}% risk</span>
                        </div>
                        <p className="mt-2 text-xs text-[#91A0B7]">{f.evidence}</p>
                        <div className="mt-2.5 rounded-lg border border-[#20C997]/20 bg-[#20C997]/6 px-3 py-2 text-xs text-[#F3F6FC]/90">
                          <strong className="text-[#20C997]">Solution:</strong> {f.recommendation}
                        </div>
                        {f.fix_code && (
                          <div className="mt-2.5 relative rounded-lg border border-[#91A0B7]/15 bg-[#080D18] p-3 font-mono text-[11px] text-[#35C6F4] overflow-x-auto">
                            <button
                              onClick={() => copySnippet(`fix-${idx}`, f.fix_code)}
                              className="absolute right-2 top-2 inline-flex items-center gap-1 rounded bg-[#182438] px-2 py-1 text-[10px] text-[#F3F6FC] hover:text-[#35C6F4]"
                            >
                              {copiedIdx === `fix-${idx}` ? <Check className="h-3 w-3 text-[#20C997]" /> : <Copy className="h-3 w-3" />}
                              {copiedIdx === `fix-${idx}` ? 'Copied' : 'Copy'}
                            </button>
                            <pre className="pr-16 whitespace-pre-wrap">{f.fix_code}</pre>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'topology' && (
                <div className="panel h-[520px] overflow-hidden bg-[#080D18]">
                  <ReactFlow nodes={graphNodes} edges={graphEdges} nodeTypes={webNodeTypes} fitView fitViewOptions={{ padding: 0.2 }} proOptions={{ hideAttribution: true }}>
                    <Background color="rgba(145,160,183,0.08)" gap={24} />
                    <Controls />
                  </ReactFlow>
                </div>
              )}

              {activeTab === 'resources' && (
                <div className="panel overflow-hidden">
                  <div className="flex flex-wrap items-center gap-3 border-b border-[#91A0B7]/10 p-3.5">
                    <div className="flex flex-1 min-w-[180px] items-center gap-2 rounded-lg border border-[#91A0B7]/15 bg-[#0D1422] px-3 py-1.5">
                      <Search className="h-3.5 w-3.5 text-[#91A0B7]" />
                      <input value={resourceSearch} onChange={(e) => setResourceSearch(e.target.value)} placeholder="Filter URL..." className="flex-1 bg-transparent text-xs text-[#F3F6FC] focus:outline-none" />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(['all', 'page', 'script', 'stylesheet', 'image', 'broken'] as const).map((f) => (
                        <button
                          key={f}
                          onClick={() => setResourceFilter(f)}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-medium capitalize ${
                            resourceFilter === f ? 'border-[#35C6F4]/40 bg-[#35C6F4]/12 text-[#35C6F4]' : 'border-[#91A0B7]/15 text-[#91A0B7] hover:text-[#F3F6FC]'
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="overflow-x-auto max-h-[420px]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#0D1422] text-[10px] uppercase tracking-wider text-[#91A0B7]">
                        <tr>
                          <th className="px-4 py-2.5">Type</th>
                          <th className="px-3 py-2.5">Resource URL</th>
                          <th className="px-3 py-2.5 text-center">Status</th>
                          <th className="px-3 py-2.5 text-right">Latency</th>
                          <th className="px-3 py-2.5 text-right">Size</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#91A0B7]/10 font-mono text-[11px]">
                        {filteredResources.map((r, i) => (
                          <tr key={i} className="hover:bg-[#182438]/40">
                            <td className="px-4 py-2 uppercase text-[10px] text-[#8B7CFF]">{r.kind}</td>
                            <td className="px-3 py-2 max-w-md truncate text-[#F3F6FC]" title={r.url}>
                              {r.url}
                              {r.error && <div className="text-[10px] text-[#F06472]">{r.error}</div>}
                            </td>
                            <td className="px-3 py-2 text-center">
                              <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${r.ok ? 'bg-[#20C997]/15 text-[#20C997]' : 'bg-[#F06472]/15 text-[#F06472]'}`}>
                                {r.status_code ?? 'ERR'}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right text-[#91A0B7]">{r.latency_ms}ms</td>
                            <td className="px-3 py-2 text-right text-[#91A0B7]">{r.size_bytes ? `${(r.size_bytes / 1024).toFixed(1)} KB` : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeTab === 'security' && (
                <div className="space-y-4">
                  <div className="panel p-5">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2"><Lock className="h-4 w-4 text-[#8B7CFF]" /><h3 className="text-sm font-semibold text-[#F3F6FC]">TLS / SSL Certificate</h3></div>
                      <StatusBadge value={report.tls?.valid ? 'healthy' : 'critical'} />
                    </div>
                    {report.tls?.enabled ? (
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 text-xs">
                        {[['Protocol', report.tls.tls_version], ['Issuer CA', report.tls.issuer], ['Common Name', report.tls.common_name], ['Days Remaining', report.tls.days_remaining !== null ? `${report.tls.days_remaining} days` : '—'], ['Handshake', `${report.tls.handshake_ms}ms`], ['Cipher', report.tls.cipher || '—']].map(([k, v]) => (
                          <div key={String(k)} className="rounded-lg bg-[#0D1422] p-3">
                            <div className="text-[10px] text-[#91A0B7]">{k}</div>
                            <div className="mt-1 font-mono text-xs text-[#F3F6FC] truncate">{v}</div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-[#F06472]">{report.tls?.error || 'TLS not enabled.'}</div>
                    )}
                  </div>

                  <div className="panel p-5">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2"><Shield className="h-4 w-4 text-[#35C6F4]" /><h3 className="text-sm font-semibold text-[#F3F6FC]">Security Headers (Grade {report.security?.grade})</h3></div>
                      {report.security?.missing_nginx_block && (
                        <button
                          onClick={() => copySnippet('nginx-all', report.security.missing_nginx_block)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#35C6F4]/35 bg-[#35C6F4]/10 px-2.5 py-1 text-[11px] text-[#35C6F4]"
                        >
                          <Copy className="h-3 w-3" /> Copy Nginx Fix
                        </button>
                      )}
                    </div>
                    <div className="space-y-2.5">
                      {(report.security?.checks || []).map((c: any) => (
                        <div key={c.key} className="flex items-start gap-3 rounded-lg bg-[#0D1422] p-3 border border-[#91A0B7]/10">
                          {c.passed ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#20C997]" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F06472]" />}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#F3F6FC]">{c.header}</span>
                              <span className={`text-[10px] font-mono ${c.passed ? 'text-[#20C997]' : 'text-[#F06472]'}`}>{c.passed ? 'PRESENT' : 'MISSING'}</span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#91A0B7]">{c.description}</div>
                            {c.value && <div className="mt-1 font-mono text-[10px] text-[#35C6F4] truncate">{c.value}</div>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'seo' && (
                <div className="space-y-4">
                  <div className="panel p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#F3F6FC]">SEO, Accessibility &amp; Crawlability</h3>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                      <div className="rounded-lg bg-[#0D1422] p-3"><div className="text-[10px] text-[#91A0B7]">Title</div><div className="mt-1 text-[#F3F6FC]">{report.seo?.title || '— Missing —'}</div></div>
                      <div className="rounded-lg bg-[#0D1422] p-3"><div className="text-[10px] text-[#91A0B7]">Viewport</div><div className="mt-1 font-mono text-[#F3F6FC]">{report.seo?.viewport || '— Missing —'}</div></div>
                      <div className="rounded-lg bg-[#0D1422] p-3 sm:col-span-2"><div className="text-[10px] text-[#91A0B7]">Meta Description</div><div className="mt-1 text-[#F3F6FC]">{report.seo?.meta_description || '— Missing —'}</div></div>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 pt-2 font-mono text-xs">
                      {[['robots.txt', report.seo?.robots_txt ? 'YES' : 'NO'], ['sitemap.xml', report.seo?.sitemap_xml ? 'YES' : 'NO'], ['H1 Count', report.seo?.h1_count], ['Imgs Missing Alt', report.seo?.imgs_missing_alt], ['Scripts', report.seo?.scripts_count], ['Stylesheets', report.seo?.stylesheets_count], ['Images', report.seo?.images_count], ['Inline JS KB', report.seo?.inline_script_kb]].map(([k, v]) => (
                        <div key={String(k)} className="rounded-lg bg-[#182438]/60 p-2.5">
                          <div className="text-[10px] text-[#91A0B7]">{k}</div>
                          <div className="mt-0.5 text-sm font-semibold text-[#35C6F4]">{v ?? 0}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  {(report.api_endpoints_discovered || []).length > 0 && (
                    <div className="panel p-5">
                      <h3 className="text-sm font-semibold text-[#F3F6FC] mb-2">Discovered API Endpoints in JS / HTML</h3>
                      <div className="space-y-1.5 font-mono text-[11px] text-[#35C6F4]">
                        {report.api_endpoints_discovered.map((api: string) => <div key={api} className="truncate">{api}</div>)}
                      </div>
                    </div>
                  )}
                  {(report.external_domains || []).length > 0 && (
                    <div className="panel p-5">
                      <div className="flex items-center gap-2 mb-3"><Link2 className="h-4 w-4 text-[#8B7CFF]" /><h3 className="text-sm font-semibold text-[#F3F6FC]">External Domains &amp; CDNs</h3></div>
                      <div className="flex flex-wrap gap-2">
                        {report.external_domains.map((dom: string) => (
                          <span key={dom} className="rounded-lg border border-[#91A0B7]/15 bg-[#0D1422] px-2.5 py-1 font-mono text-[11px] text-[#F3F6FC]">{dom}</span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
