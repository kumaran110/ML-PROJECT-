import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Activity, Pause, Play, RefreshCw, Terminal, Wifi, WifiOff } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { LoadingSkeleton, MetricCard, SectionHeader, StatusBadge } from '../components/ui';

export const LiveMonitoringPage: React.FC = () => {
  const { environment, timeRange, pushToast } = useApp();
  const [services, setServices] = useState<any[]>([]);
  const [selectedSlug, setSelectedSlug] = useState('order-service');
  const [compareSlug, setCompareSlug] = useState<string>('postgres-primary');
  const [telemetry, setTelemetry] = useState<any>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [paused, setPaused] = useState(false);
  const [loading, setLoading] = useState(true);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    apiRequest(`/services?environment=${environment}`)
      .then((res) => setServices(res.services || []))
      .catch(() => {});
  }, [environment]);

  const fetchTelemetry = useCallback(async () => {
    try {
      const qs = `service_slug=${selectedSlug}&environment=${environment}&time_range=${timeRange}${
        compareSlug && compareSlug !== selectedSlug ? `&compare_slug=${compareSlug}` : ''
      }`;
      const [telRes, logRes] = await Promise.all([
        apiRequest(`/telemetry?${qs}`),
        apiRequest(`/logs?environment=${environment}&service_slug=${selectedSlug}&limit=16`),
      ]);
      setTelemetry(telRes);
      setLogs(logRes.logs || []);
    } catch (err: any) {
      pushToast('Failed to fetch telemetry', 'error', err.message);
    } finally {
      setLoading(false);
    }
  }, [selectedSlug, compareSlug, environment, timeRange, pushToast]);

  useEffect(() => {
    setLoading(true);
    fetchTelemetry();
  }, [fetchTelemetry]);

  // Live WebSocket stream subscription
  useEffect(() => {
    if (paused) {
      wsRef.current?.close();
      setWsConnected(false);
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${window.location.host}/api/telemetry/ws`);
    wsRef.current = ws;

    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => setWsConnected(false);
    ws.onerror = () => setWsConnected(false);
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'telemetry_tick' && msg.environment === environment) {
          const match = (msg.services || []).find((s: any) => s.service_slug === selectedSlug);
          const comp = (msg.services || []).find((s: any) => s.service_slug === compareSlug);
          if (match) {
            const nowTime = new Date(msg.timestamp);
            const label = nowTime.toTimeString().slice(0, 5);
            const pt = {
              ...match,
              time: label,
              timestamp: msg.timestamp,
              compare_latency_ms: comp ? comp.response_latency_ms : null,
              compare_cpu_usage: comp ? comp.cpu_usage : null,
            };
            setTelemetry((prev: any) => {
              if (!prev) return prev;
              return {
                ...prev,
                latest: pt,
                series: [...prev.series.slice(-59), pt],
              };
            });
          }
        }
      } catch {
        // ignore malformed frame
      }
    };

    return () => {
      ws.close();
      setWsConnected(false);
    };
  }, [environment, selectedSlug, compareSlug, paused]);

  const handleManualTick = async () => {
    try {
      await apiRequest(`/telemetry/tick?environment=${environment}`, { method: 'POST' });
      fetchTelemetry();
      pushToast('Generated fresh telemetry tick', 'success');
    } catch (err: any) {
      pushToast('Tick error', 'error', err.message);
    }
  };

  if (loading && !telemetry) return <LoadingSkeleton rows={3} height="h-56" />;
  const latest = telemetry?.latest || {};
  const series = telemetry?.series || [];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Live Monitoring"
        badge="Simulated Stream"
        description={`Real-time WebSocket telemetry & service comparison across ${environment}`}
        actions={
          <>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                wsConnected
                  ? 'border-[#17865B]/30 bg-[#17865B]/10 text-[#17865B]'
                  : 'border-[#66758A]/25 bg-[#EAF2FC] text-[#66758A]'
              }`}
            >
              {wsConnected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {wsConnected ? 'WebSocket Live' : paused ? 'Paused' : 'Connecting...'}
            </span>
            <button
              onClick={() => setPaused((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#66758A]/20 bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#102746] hover:border-[#1759B6]/35"
            >
              {paused ? <Play className="h-3.5 w-3.5 text-[#17865B]" /> : <Pause className="h-3.5 w-3.5 text-[#D99124]" />}
              {paused ? 'Resume' : 'Pause'}
            </button>
            <button
              onClick={handleManualTick}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1759B6]/30 bg-[#1759B6]/10 px-3 py-1.5 text-xs font-medium text-[#1759B6] hover:bg-[#1759B6]/20"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Sample Now
            </button>
          </>
        }
      />

      {/* Filters bar */}
      <div className="panel flex flex-wrap items-center gap-4 p-4">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[#66758A]">Primary Service</span>
          <select
            value={selectedSlug}
            onChange={(e) => setSelectedSlug(e.target.value)}
            className="rounded-lg border border-[#66758A]/20 bg-[#F6F8FB] px-3 py-1.5 text-xs text-[#102746] focus:border-[#1759B6] focus:outline-none"
          >
            {services.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-[#66758A]">Compare Overlay</span>
          <select
            value={compareSlug}
            onChange={(e) => setCompareSlug(e.target.value)}
            className="rounded-lg border border-[#66758A]/20 bg-[#F6F8FB] px-3 py-1.5 text-xs text-[#102746] focus:border-[#1759B6] focus:outline-none"
          >
            <option value="">None</option>
            {services
              .filter((s) => s.slug !== selectedSlug)
              .map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name}
                </option>
              ))}
          </select>
        </div>

        {telemetry?.service && (
          <div className="ml-auto flex items-center gap-2.5 text-xs">
            <StatusBadge value={telemetry.service.status || 'healthy'} />
            <span className="font-mono text-[#66758A]">{telemetry.service.version}</span>
            <span className="text-[#66758A]">Owner: {telemetry.service.owner}</span>
          </div>
        )}
      </div>

      {/* Live KPI strip (8 core telemetry dimensions) */}
      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        <MetricCard label="API Response Time" value={`${latest.response_latency_ms ?? 0}ms`} accent="cyan" icon={<Activity className="h-4 w-4" />} />
        <MetricCard label="Request Rate" value={`${latest.request_rate_rps ?? 0} rps`} accent="ok" />
        <MetricCard label="Error Rate" value={`${latest.error_rate_pct ?? 0}%`} accent={(latest.error_rate_pct ?? 0) > 2.5 ? 'crit' : 'ok'} />
        <MetricCard label="DB Query Latency" value={`${latest.db_query_latency_ms ?? 0}ms`} accent={(latest.db_query_latency_ms ?? 0) > 70 ? 'warn' : 'violet'} />
        <MetricCard label="CPU Utilization" value={`${latest.cpu_usage ?? 0}%`} accent={(latest.cpu_usage ?? 0) > 80 ? 'crit' : 'cyan'} />
        <MetricCard label="Memory Utilization" value={`${latest.memory_usage ?? 0}%`} accent={(latest.memory_usage ?? 0) > 82 ? 'warn' : 'violet'} />
        <MetricCard label="Network Throughput" value={`${latest.network_throughput_mbps ?? 0} Mbps`} accent="cyan" />
        <MetricCard label="Service Uptime" value={`${latest.uptime_pct ?? 99.9}%`} accent="ok" />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="panel p-5">
          <h3 className="text-sm font-semibold text-[#102746]">Response Latency Comparison (ms)</h3>
          <p className="mb-3 text-xs text-[#66758A]">
            {selectedSlug} {compareSlug && compareSlug !== selectedSlug ? `vs ${compareSlug}` : ''}
          </p>
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" />
                <XAxis dataKey="time" stroke="#66758A" fontSize={10} />
                <YAxis stroke="#66758A" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: '#EAF2FC', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
                <Line type="monotone" dataKey="response_latency_ms" name={selectedSlug} stroke="#1759B6" strokeWidth={2} dot={false} />
                {compareSlug && compareSlug !== selectedSlug && (
                  <Line type="monotone" dataKey="compare_latency_ms" name={compareSlug} stroke="#1759B6" strokeWidth={2} strokeDasharray="4 4" dot={false} />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel p-5">
          <h3 className="text-sm font-semibold text-[#102746]">CPU &amp; Memory Saturation (%)</h3>
          <p className="mb-3 text-xs text-[#66758A]">Compute resource utilization envelopes</p>
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" />
                <XAxis dataKey="time" stroke="#66758A" fontSize={10} />
                <YAxis domain={[0, 100]} stroke="#66758A" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: '#EAF2FC', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
                <Area type="monotone" dataKey="cpu_usage" name="CPU %" stroke="#1759B6" fill="#1759B6" fillOpacity={0.14} strokeWidth={2} />
                <Area type="monotone" dataKey="memory_usage" name="Memory %" stroke="#1759B6" fill="#1759B6" fillOpacity={0.12} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel p-5">
          <h3 className="text-sm font-semibold text-[#102746]">Error Rate (%) &amp; DB Query Latency</h3>
          <p className="mb-3 text-xs text-[#66758A]">Correlated backend stress indicators</p>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" />
                <XAxis dataKey="time" stroke="#66758A" fontSize={10} />
                <YAxis stroke="#66758A" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: '#EAF2FC', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
                <Line type="monotone" dataKey="error_rate_pct" name="Error Rate %" stroke="#D84B53" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="db_query_latency_ms" name="DB Latency (ms)" stroke="#D99124" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel p-5">
          <h3 className="text-sm font-semibold text-[#102746]">Throughput (RPS) &amp; Network (Mbps)</h3>
          <p className="mb-3 text-xs text-[#66758A]">Service traffic volume profile</p>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" />
                <XAxis dataKey="time" stroke="#66758A" fontSize={10} />
                <YAxis stroke="#66758A" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: '#EAF2FC', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
                <Area type="monotone" dataKey="request_rate_rps" name="RPS" stroke="#17865B" fill="#17865B" fillOpacity={0.14} strokeWidth={2} />
                <Area type="monotone" dataKey="network_throughput_mbps" name="Network Mbps" stroke="#1759B6" fill="#1759B6" fillOpacity={0.08} strokeWidth={1.6} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Live Structured Log Stream */}
      <div className="panel overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#66758A]/10 px-5 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#102746]">
            <Terminal className="h-4 w-4 text-[#1759B6]" /> Structured Log Stream ({selectedSlug})
          </div>
          <span className="font-mono text-[11px] text-[#66758A]">{logs.length} recent entries</span>
        </div>
        <div className="max-h-64 divide-y divide-[#66758A]/8 overflow-y-auto bg-[#0A101D] font-mono text-[11px]">
          {logs.map((l) => (
            <div key={l.id} className="flex items-start gap-3 px-4 py-2 hover:bg-[#FFFFFF]/60">
              <span className="shrink-0 text-[#66758A]/70">{new Date(l.timestamp).toTimeString().slice(0, 8)}</span>
              <span
                className={`shrink-0 w-12 font-semibold ${
                  l.level === 'ERROR' ? 'text-[#D84B53]' : l.level === 'WARN' ? 'text-[#D99124]' : 'text-[#17865B]'
                }`}
              >
                {l.level}
              </span>
              <span className="flex-1 text-[#102746]/90">{l.message}</span>
              <span className="hidden sm:inline shrink-0 text-[#1759B6]">{l.trace_id}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
