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
                  ? 'border-[#20C997]/30 bg-[#20C997]/10 text-[#20C997]'
                  : 'border-[#91A0B7]/25 bg-[#182438] text-[#91A0B7]'
              }`}
            >
              {wsConnected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {wsConnected ? 'WebSocket Live' : paused ? 'Paused' : 'Connecting...'}
            </span>
            <button
              onClick={() => setPaused((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#91A0B7]/20 bg-[#121C2D] px-3 py-1.5 text-xs font-medium text-[#F3F6FC] hover:border-[#35C6F4]/35"
            >
              {paused ? <Play className="h-3.5 w-3.5 text-[#20C997]" /> : <Pause className="h-3.5 w-3.5 text-[#F5B942]" />}
              {paused ? 'Resume' : 'Pause'}
            </button>
            <button
              onClick={handleManualTick}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#35C6F4]/30 bg-[#35C6F4]/10 px-3 py-1.5 text-xs font-medium text-[#35C6F4] hover:bg-[#35C6F4]/20"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Sample Now
            </button>
          </>
        }
      />

      {/* Filters bar */}
      <div className="panel flex flex-wrap items-center gap-4 p-4">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[#91A0B7]">Primary Service</span>
          <select
            value={selectedSlug}
            onChange={(e) => setSelectedSlug(e.target.value)}
            className="rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-1.5 text-xs text-[#F3F6FC] focus:border-[#35C6F4] focus:outline-none"
          >
            {services.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-[#91A0B7]">Compare Overlay</span>
          <select
            value={compareSlug}
            onChange={(e) => setCompareSlug(e.target.value)}
            className="rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-1.5 text-xs text-[#F3F6FC] focus:border-[#35C6F4] focus:outline-none"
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
            <span className="font-mono text-[#91A0B7]">{telemetry.service.version}</span>
            <span className="text-[#91A0B7]">Owner: {telemetry.service.owner}</span>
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
          <h3 className="text-sm font-semibold text-[#F3F6FC]">Response Latency Comparison (ms)</h3>
          <p className="mb-3 text-xs text-[#91A0B7]">
            {selectedSlug} {compareSlug && compareSlug !== selectedSlug ? `vs ${compareSlug}` : ''}
          </p>
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" />
                <XAxis dataKey="time" stroke="#91A0B7" fontSize={10} />
                <YAxis stroke="#91A0B7" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: '#182438', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
                <Line type="monotone" dataKey="response_latency_ms" name={selectedSlug} stroke="#35C6F4" strokeWidth={2} dot={false} />
                {compareSlug && compareSlug !== selectedSlug && (
                  <Line type="monotone" dataKey="compare_latency_ms" name={compareSlug} stroke="#8B7CFF" strokeWidth={2} strokeDasharray="4 4" dot={false} />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel p-5">
          <h3 className="text-sm font-semibold text-[#F3F6FC]">CPU &amp; Memory Saturation (%)</h3>
          <p className="mb-3 text-xs text-[#91A0B7]">Compute resource utilization envelopes</p>
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" />
                <XAxis dataKey="time" stroke="#91A0B7" fontSize={10} />
                <YAxis domain={[0, 100]} stroke="#91A0B7" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: '#182438', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
                <Area type="monotone" dataKey="cpu_usage" name="CPU %" stroke="#35C6F4" fill="#35C6F4" fillOpacity={0.14} strokeWidth={2} />
                <Area type="monotone" dataKey="memory_usage" name="Memory %" stroke="#8B7CFF" fill="#8B7CFF" fillOpacity={0.12} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel p-5">
          <h3 className="text-sm font-semibold text-[#F3F6FC]">Error Rate (%) &amp; DB Query Latency</h3>
          <p className="mb-3 text-xs text-[#91A0B7]">Correlated backend stress indicators</p>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" />
                <XAxis dataKey="time" stroke="#91A0B7" fontSize={10} />
                <YAxis stroke="#91A0B7" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: '#182438', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
                <Line type="monotone" dataKey="error_rate_pct" name="Error Rate %" stroke="#F06472" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="db_query_latency_ms" name="DB Latency (ms)" stroke="#F5B942" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel p-5">
          <h3 className="text-sm font-semibold text-[#F3F6FC]">Throughput (RPS) &amp; Network (Mbps)</h3>
          <p className="mb-3 text-xs text-[#91A0B7]">Service traffic volume profile</p>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" />
                <XAxis dataKey="time" stroke="#91A0B7" fontSize={10} />
                <YAxis stroke="#91A0B7" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: '#182438', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
                <Area type="monotone" dataKey="request_rate_rps" name="RPS" stroke="#20C997" fill="#20C997" fillOpacity={0.14} strokeWidth={2} />
                <Area type="monotone" dataKey="network_throughput_mbps" name="Network Mbps" stroke="#35C6F4" fill="#35C6F4" fillOpacity={0.08} strokeWidth={1.6} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Live Structured Log Stream */}
      <div className="panel overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#91A0B7]/10 px-5 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F6FC]">
            <Terminal className="h-4 w-4 text-[#35C6F4]" /> Structured Log Stream ({selectedSlug})
          </div>
          <span className="font-mono text-[11px] text-[#91A0B7]">{logs.length} recent entries</span>
        </div>
        <div className="max-h-64 divide-y divide-[#91A0B7]/8 overflow-y-auto bg-[#0A101D] font-mono text-[11px]">
          {logs.map((l) => (
            <div key={l.id} className="flex items-start gap-3 px-4 py-2 hover:bg-[#121C2D]/60">
              <span className="shrink-0 text-[#91A0B7]/70">{new Date(l.timestamp).toTimeString().slice(0, 8)}</span>
              <span
                className={`shrink-0 w-12 font-semibold ${
                  l.level === 'ERROR' ? 'text-[#F06472]' : l.level === 'WARN' ? 'text-[#F5B942]' : 'text-[#20C997]'
                }`}
              >
                {l.level}
              </span>
              <span className="flex-1 text-[#F3F6FC]/90">{l.message}</span>
              <span className="hidden sm:inline shrink-0 text-[#8B7CFF]">{l.trace_id}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
