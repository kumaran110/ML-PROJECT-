import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Crosshair, Info, Terminal, GitCommitHorizontal } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { ErrorState, LoadingSkeleton, SectionHeader, StatusBadge } from '../components/ui';

export const RootCausePage: React.FC = () => {
  const { environment, selectedServiceForRCA, setSelectedServiceForRCA } = useApp();
  const [services, setServices] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest(`/services?environment=${environment}`)
      .then((res) => setServices(res.services || []))
      .catch(() => {});
  }, [environment]);

  const loadReport = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest(`/root-cause?affected_service=${selectedServiceForRCA}&environment=${environment}`);
      setReport(res);
    } catch (err: any) {
      setError(err.message || 'Failed to compute root-cause ranking.');
    } finally {
      setLoading(false);
    }
  }, [selectedServiceForRCA, environment]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  if (loading && !report) return <LoadingSkeleton rows={4} />;
  if (error && !report) return <ErrorState message={error} onRetry={loadReport} />;

  const candidates = report?.candidates || [];
  const top = report?.top_candidate;
  const trace = report?.trace;
  const maxSpan = trace ? Math.max(...trace.spans.map((s: any) => s.start_ms + s.duration_ms), 1) : 1;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Root Cause Analysis"
        badge="Model D · Graph + Temporal"
        description="Synthesizes directed dependency topology, anomaly onset precedence, Isolation Forest severity, and metric correlation."
        actions={
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#66758A]">Affected Service:</span>
            <select
              value={selectedServiceForRCA}
              onChange={(e) => setSelectedServiceForRCA(e.target.value)}
              className="rounded-lg border border-[#66758A]/20 bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#102746] focus:border-[#1759B6] focus:outline-none"
            >
              {services.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        }
      />

      {/* Epistemic disclaimer */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[#1759B6]/25 bg-[#1759B6]/8 px-4 py-3 text-xs text-[#66758A]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#1759B6]" />
        <span>{report?.disclaimer}</span>
      </div>

      {/* Top Probable Root Cause Banner */}
      {top && (
        <div className="panel border-l-4 border-l-[#1759B6] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#1759B6]">
                <Crosshair className="h-3.5 w-3.5" /> #1 Ranked Root-Cause Candidate
              </div>
              <h2 className="text-xl font-semibold text-[#102746]">{top.service_name}</h2>
              <p className="text-xs text-[#66758A]">
                Owner: {top.owner} · Dependency depth: {top.dependency_depth} hop{top.dependency_depth === 1 ? '' : 's'} from {report.affected_service_name}
              </p>
              <div className="mt-3 space-y-1.5">
                {(top.evidence || []).map((ev: string, i: number) => (
                  <div key={i} className="flex items-start gap-2 text-xs text-[#102746]/90">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#17865B]" />
                    <span>{ev}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col items-end">
              <div className="text-[11px] uppercase tracking-wider text-[#66758A]">Ranking Score</div>
              <div className="font-mono text-4xl font-bold text-[#1759B6]">{Math.round(top.confidence_score * 100)}%</div>
              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] text-[#66758A]">
                <span>Anomaly Peak:</span>
                <span className="text-right text-[#102746]">{top.anomaly_score_peak}</span>
                <span>Temporal Lead:</span>
                <span className="text-right text-[#102746]">{top.temporal_precedence_score}</span>
                <span>Correlation |r|:</span>
                <span className="text-right text-[#102746]">{top.latency_correlation}</span>
                <span>Topo Prior:</span>
                <span className="text-right text-[#102746]">{top.topological_prior}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Ranked Candidates + Distributed Trace Waterfall */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="panel p-5 lg:col-span-6">
          <h3 className="text-sm font-semibold text-[#102746] mb-1">All Ranked Candidate Services</h3>
          <p className="text-xs text-[#66758A] mb-4">Ordered by composite evidence score (anomaly, temporal lead, correlation, topology)</p>
          <div className="space-y-3">
            {candidates.map((c: any) => (
              <div key={c.service_slug} className="rounded-xl border border-[#66758A]/12 bg-[#F6F8FB] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#EAF2FC] font-mono text-[11px] font-bold text-[#1759B6]">
                      {c.rank}
                    </span>
                    <span className="text-xs font-semibold text-[#102746]">{c.service_name}</span>
                    <span className="text-[10px] font-mono text-[#66758A]">depth {c.dependency_depth}</span>
                  </div>
                  <span className="font-mono text-sm font-semibold text-[#1759B6]">{Math.round(c.confidence_score * 100)}%</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#EAF2FC]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.round(c.confidence_score * 100)}%`,
                      backgroundColor: '#1759B6',
                    }}
                  />
                </div>
                <div className="mt-2.5 text-[11px] text-[#66758A]">
                  {(c.evidence || []).slice(0, 2).join(' · ')}
                </div>
                {c.sample_logs?.length > 0 && (
                  <div className="mt-2 rounded-md bg-[#F6F8FB] p-2 font-mono text-[10px] text-[#D99124]">
                    <Terminal className="mr-1 inline h-3 w-3" />
                    [{c.sample_logs[0].level}] {c.sample_logs[0].message}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4 lg:col-span-6">
          {/* Distributed Trace Waterfall */}
          {trace && (
            <div className="panel p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[#102746]">Distributed Trace Waterfall</h3>
                  <p className="font-mono text-[11px] text-[#66758A]">
                    {trace.trace_id} · total {trace.total_duration_ms}ms
                  </p>
                </div>
                <StatusBadge value={trace.status} />
              </div>
              <div className="space-y-2.5">
                {trace.spans.map((sp: any) => {
                  const leftPct = (sp.start_ms / maxSpan) * 100;
                  const widthPct = Math.max((sp.duration_ms / maxSpan) * 100, 3);
                  const barColor =
                    sp.status === 'error' ? '#D84B53' : sp.status === 'warn' ? '#D99124' : '#17865B';
                  return (
                    <div key={sp.span_id} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-[#102746]">
                          {sp.service} <span className="font-mono text-[#66758A] text-[10px]">{sp.operation}</span>
                        </span>
                        <span className="font-mono text-[#66758A]">{sp.duration_ms}ms</span>
                      </div>
                      <div className="relative h-2.5 w-full rounded bg-[#F6F8FB]">
                        <div
                          className="absolute top-0 h-full rounded"
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Investigation Timeline */}
          <div className="panel p-5">
            <div className="mb-3 flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#1759B6]" />
              <h3 className="text-sm font-semibold text-[#102746]">Observed Anomaly Timeline</h3>
            </div>
            <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
              {(report?.timeline || []).map((t: any, idx: number) => (
                <div key={idx} className="flex items-start gap-2.5 rounded-lg border border-[#66758A]/10 bg-[#F6F8FB] p-2.5 text-xs">
                  <GitCommitHorizontal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1759B6]" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#102746]">{t.service_name}</span>
                      <span className="font-mono text-[10px] text-[#66758A]">{new Date(t.timestamp).toTimeString().slice(0, 8)}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#66758A]">{t.summary}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Suggested Investigation Steps */}
          {top?.suggested_steps && (
            <div className="panel p-5">
              <h3 className="text-sm font-semibold text-[#102746] mb-2.5">Recommended Investigation Steps</h3>
              <ol className="space-y-2 text-xs text-[#66758A] list-decimal list-inside">
                {top.suggested_steps.map((step: string, i: number) => (
                  <li key={i} className="leading-relaxed">
                    <span className="text-[#102746]/90">{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
