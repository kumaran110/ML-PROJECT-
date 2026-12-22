import React, { useCallback, useEffect, useState } from 'react';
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
import { BrainCircuit, TrendingUp, Cpu } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { PredictionItem } from '../types';
import { ErrorState, LoadingSkeleton, MetricCard, SectionHeader, StatusBadge } from '../components/ui';

export const FailurePredictionPage: React.FC = () => {
  const { environment } = useApp();
  const [data, setData] = useState<any>(null);
  const [selectedSlug, setSelectedSlug] = useState<string>('');
  const [forecastData, setForecastData] = useState<any>(null);
  const [metric, setMetric] = useState('response_latency_ms');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadPredictions = useCallback(async () => {
    setError('');
    try {
      const res = await apiRequest(`/predictions?environment=${environment}`);
      setData(res);
      if (res.predictions?.length && !selectedSlug) {
        setSelectedSlug(res.predictions[0].service_slug);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load failure predictions.');
    } finally {
      setLoading(false);
    }
  }, [environment, selectedSlug]);

  useEffect(() => {
    loadPredictions();
  }, [loadPredictions]);

  useEffect(() => {
    if (!selectedSlug) return;
    apiRequest(`/predictions/${selectedSlug}/forecast?metric=${metric}&environment=${environment}`)
      .then(setForecastData)
      .catch(() => {});
  }, [selectedSlug, metric, environment]);

  if (loading && !data) return <LoadingSkeleton rows={3} />;
  if (error && !data) return <ErrorState message={error} onRetry={loadPredictions} />;

  const predictions: PredictionItem[] = data?.predictions || [];
  const selected = predictions.find((p) => p.service_slug === selectedSlug) || predictions[0];
  const critCount = predictions.filter((p) => p.failure_probability >= 0.72).length;
  const highCount = predictions.filter((p) => p.failure_probability >= 0.45 && p.failure_probability < 0.72).length;
  const avgProb = predictions.length
    ? Math.round((predictions.reduce((s, p) => s + p.failure_probability, 0) / predictions.length) * 100)
    : 0;

  const combinedForecast = [
    ...(forecastData?.history || []).slice(-14).map((h: any) => ({
      time: h.time,
      actual: h.value,
      predicted: null,
      upper: null,
      lower: null,
    })),
    ...(forecastData?.forecast || []).map((f: any) => ({
      time: f.time,
      actual: null,
      predicted: f.predicted,
      upper: f.upper,
      lower: f.lower,
    })),
  ];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Failure Risk Prediction"
        badge={`Model B · ${data?.model_type || 'XGBoost'}`}
        description={`Active model: ${data?.model_version} · Prediction horizon: next ${data?.horizon_minutes || 30} minutes with feature-level explainability`}
      />

      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        <MetricCard label="Critical Risk Services" value={critCount} accent="crit" icon={<TrendingUp className="h-4 w-4" />} />
        <MetricCard label="Elevated Risk Services" value={highCount} accent="warn" />
        <MetricCard label="Fleet Avg Risk" value={`${avgProb}%`} accent="violet" />
        <MetricCard label="Prediction Horizon" value={`${data?.horizon_minutes || 30}m`} subtext="Temporal feature window" accent="cyan" icon={<BrainCircuit className="h-4 w-4" />} />
      </div>

      {/* Main Ranking + Explainability */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="panel overflow-hidden lg:col-span-5">
          <div className="border-b border-[#91A0B7]/10 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#F3F6FC]">Service Failure Probability Ranking</h2>
            <p className="text-xs text-[#91A0B7]">Select a service to inspect local risk drivers &amp; forecast</p>
          </div>
          <div className="divide-y divide-[#91A0B7]/10 max-h-[420px] overflow-y-auto">
            {predictions.map((p) => {
              const pct = Math.round(p.failure_probability * 100);
              const color = pct >= 72 ? '#F06472' : pct >= 45 ? '#F5B942' : '#20C997';
              const isSelected = selected?.service_slug === p.service_slug;
              return (
                <button
                  key={p.service_slug}
                  onClick={() => setSelectedSlug(p.service_slug)}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                    isSelected ? 'bg-[#182438]' : 'hover:bg-[#182438]/45'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[#F3F6FC] truncate">{p.service_name}</span>
                      <StatusBadge value={p.risk_level} />
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-[#91A0B7]">
                      tier {p.tier} · {p.category} · {p.owner}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono text-base font-bold" style={{ color }}>
                      {pct}%
                    </div>
                    <div className="mt-1 h-1 w-16 overflow-hidden rounded-full bg-[#0D1422]">
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-4 lg:col-span-7">
          {/* Explainability Factors */}
          {selected && (
            <div className="panel p-5">
              <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-sm font-semibold text-[#F3F6FC]">
                    Risk Drivers — {selected.service_name}
                  </h2>
                  <p className="text-xs text-[#91A0B7]">
                    Local feature impact contribution (positive increases incident probability)
                  </p>
                </div>
                <span className="font-mono text-lg font-bold text-[#35C6F4]">
                  {Math.round(selected.failure_probability * 100)}%
                </span>
              </div>
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={selected.explanation?.top_factors || []}
                    layout="vertical"
                    margin={{ left: 20, right: 20 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" horizontal={false} />
                    <XAxis type="number" stroke="#91A0B7" fontSize={10} />
                    <YAxis type="category" dataKey="feature" stroke="#91A0B7" fontSize={10} width={150} />
                    <Tooltip contentStyle={{ backgroundColor: '#182438', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 11 }} />
                    <Bar dataKey="impact" name="Impact Score" radius={[0, 4, 4, 0]}>
                      {(selected.explanation?.top_factors || []).map((f, idx) => (
                        <Cell key={idx} fill={f.impact >= 0 ? '#F06472' : '#20C997'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Model C — Sequential Telemetry Forecast */}
          <div className="panel p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#F3F6FC]">Sequential Telemetry Forecast (Model C)</h2>
                <p className="text-xs text-[#91A0B7]">Autoregressive 30-minute horizon projection with 90% uncertainty band</p>
              </div>
              <select
                value={metric}
                onChange={(e) => setMetric(e.target.value)}
                className="rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-2.5 py-1 text-xs text-[#F3F6FC]"
              >
                <option value="response_latency_ms">Response Latency (ms)</option>
                <option value="cpu_usage">CPU Usage (%)</option>
                <option value="memory_usage">Memory Usage (%)</option>
                <option value="error_rate_pct">Error Rate (%)</option>
                <option value="db_query_latency_ms">DB Query Latency (ms)</option>
              </select>
            </div>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={combinedForecast}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" />
                  <XAxis dataKey="time" stroke="#91A0B7" fontSize={10} />
                  <YAxis stroke="#91A0B7" fontSize={10} />
                  <Tooltip contentStyle={{ backgroundColor: '#182438', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
                  <Area type="monotone" dataKey="actual" name="Observed" stroke="#35C6F4" fill="#35C6F4" fillOpacity={0.14} strokeWidth={2} />
                  <Area type="monotone" dataKey="upper" name="Upper 90%" stroke="#8B7CFF" fill="#8B7CFF" fillOpacity={0.12} strokeDasharray="3 3" strokeWidth={1} />
                  <Area type="monotone" dataKey="predicted" name="Forecast" stroke="#8B7CFF" fill="transparent" strokeWidth={2.2} strokeDasharray="5 3" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Optional LSTM Extension note */}
      {data?.lstm_extension && (
        <div className="panel flex flex-wrap items-center justify-between gap-4 p-4 border-[#8B7CFF]/25">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-[#8B7CFF]/15 p-2 text-[#8B7CFF]">
              <Cpu className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-[#F3F6FC]">Optional LSTM Sequence Forecasting Extension</div>
              <div className="mt-0.5 text-[11px] text-[#91A0B7]">
                Architecture: <span className="font-mono text-[#F3F6FC]">{data.lstm_extension.architecture}</span> · {data.lstm_extension.note}
              </div>
            </div>
          </div>
          <StatusBadge value="optional" />
        </div>
      )}
    </div>
  );
};
