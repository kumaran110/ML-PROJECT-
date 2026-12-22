import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiRequest, getToken } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { EmptyState, MetricCard, SectionHeader, StatusBadge, formatRelativeTime } from '../components/ui';

type TabKey = 'overview' | 'performance' | 'security' | 'ux_seo' | 'swot' | 'issues' | 'implement' | 'verify' | 'history' | 'report';

export const ResolvePage: React.FC = () => {
  const { pushToast } = useApp();

  const [urlInput, setUrlInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');

  const [assessments, setAssessments] = useState<any[]>([]);
  const [active, setActive] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [selectedIssue, setSelectedIssue] = useState<any>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    try {
      const res = await apiRequest('/resolve/assessments');
      const list = res.assessments || [];
      setAssessments(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const loadAssessment = useCallback(async (id: number) => {
    try {
      const res = await apiRequest(`/resolve/assessments/${id}`);
      setActive(res);
      setError('');
    } catch (err: any) {
      pushToast('Failed to load assessment', 'error', err.message);
    }
  }, [pushToast]);

  useEffect(() => {
    loadList().then((list) => {
      if (list.length > 0 && !active) {
        loadAssessment(list[0].id);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) {
      setError('Enter a public website URL to run CASCADEIQ RESOLVE.');
      return;
    }
    setError('');
    setAnalyzing(true);
    try {
      const res = await apiRequest('/resolve/analyze', {
        method: 'POST',
        body: JSON.stringify({ url: urlInput.trim() }),
      });
      setActive(res);
      setUrlInput('');
      setActiveTab('overview');
      pushToast('Assessment complete', 'success', `${res.issues?.length || 0} prioritized issue(s) generated.`);
      loadList();
    } catch (err: any) {
      setError(err.message || 'Analysis failed.');
      pushToast('Analysis failed', 'error', err.message);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleVerify = async () => {
    if (!active?.assessment?.id) return;
    setVerifying(true);
    try {
      const res = await apiRequest(`/resolve/assessments/${active.assessment.id}/verify`, { method: 'POST' });
      setActive((prev: any) => ({
        ...prev,
        issues: res.issues,
        verifications: [res.verification, ...(prev?.verifications || [])],
      }));
      const s = res.verification?.summary || {};
      pushToast(
        'Verification finished',
        s.passed > 0 ? 'success' : 'info',
        `${s.passed || 0} passed · ${s.partial || 0} partial · ${s.failed || 0} remaining`
      );
      loadList();
    } catch (err: any) {
      pushToast('Verification failed', 'error', err.message);
    } finally {
      setVerifying(false);
    }
  };

  const handleIssueStatus = async (issueId: number, status: string) => {
    try {
      const updated = await apiRequest(`/resolve/issues/${issueId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setActive((prev: any) => ({
        ...prev,
        issues: (prev?.issues || []).map((i: any) => (i.id === issueId ? updated : i)),
      }));
      if (selectedIssue?.id === issueId) setSelectedIssue(updated);
      pushToast('Issue status updated', 'success', status.replace(/_/g, ' '));
    } catch (err: any) {
      pushToast('Update failed', 'error', err.message);
    }
  };

  const handleDownloadReport = async (fmt: 'md' | 'json') => {
    if (!active?.assessment?.id) return;
    const token = getToken();
    try {
      const res = await fetch(`/api/resolve/assessments/${active.assessment.id}/report?format=${fmt}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `cascadeiq_resolve_${active.assessment.host}.${fmt}`;
      a.click();
      pushToast(`Exported ${fmt.toUpperCase()} report`, 'success');
    } catch (err: any) {
      pushToast('Export failed', 'error', err.message);
    }
  };

  const copySnippet = (id: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 1500);
    pushToast('Copied to clipboard', 'success');
  };

  const report = active?.report;
  const issues: any[] = active?.issues || [];
  const verifications: any[] = active?.verifications || [];
  const latestVerif = verifications[0];

  return (
    <div className="space-y-8">
      <SectionHeader
        title="CASCADEIQ RESOLVE"
        badge="Analyze. Understand. Improve. Verify."
        description="Structured website analysis, solution comparison, guided remediation, and before-and-after verification."
      />

      {/* Flat Paste-URL Bar */}
      <form onSubmit={handleAnalyze} className="panel p-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-1 items-center gap-3 rounded-lg border border-[#94A3B8]/20 bg-[#0B111B] px-4 py-2.5 focus-within:border-[#38BDF8]">
          <Globe className="h-4 w-4 shrink-0 text-[#94A3B8]" />
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Paste a website URL to run full RESOLVE assessment..."
            className="flex-1 bg-transparent font-mono text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={analyzing}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#38BDF8] px-5 py-2.5 text-xs font-semibold text-[#0B111B] hover:bg-[#7DD3FC] disabled:opacity-60 whitespace-nowrap"
        >
          {analyzing ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Analyzing...</> : <>Run RESOLVE Analysis <ArrowRight className="h-3.5 w-3.5" /></>}
        </button>
      </form>
      {error && <div className="rounded-lg border border-[#F87171]/30 bg-[#2B171B] px-4 py-2.5 text-xs text-[#F87171]">{error}</div>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Saved Assessments Sidebar */}
        <div className="lg:col-span-3">
          <div className="panel overflow-hidden">
            <div className="border-b border-[#94A3B8]/12 px-4 py-3 text-sm font-semibold text-[#F1F5F9]">
              Assessments ({assessments.length})
            </div>
            <div className="divide-y divide-[#94A3B8]/10 max-h-[620px] overflow-y-auto">
              {assessments.length === 0 && (
                <div className="p-5 text-center text-xs text-[#94A3B8]">Run your first URL assessment above.</div>
              )}
              {assessments.map((a) => (
                <button
                  key={a.id}
                  onClick={() => loadAssessment(a.id)}
                  className={`w-full p-4 text-left transition-colors ${active?.assessment?.id === a.id ? 'bg-[#1A2538]' : 'hover:bg-[#162032]'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[#F1F5F9] truncate">{a.host}</span>
                    <StatusBadge value={a.overall_status} />
                  </div>
                  <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-[#94A3B8]">
                    <span>{a.issues_count} issues</span>
                    <span>{a.verified_fixed_count} verified</span>
                  </div>
                  <div className="mt-1 text-[10px] font-mono text-[#64748B]">{formatRelativeTime(a.created_at)}</div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Main Workspace */}
        <div className="space-y-6 lg:col-span-9">
          {!report && (
            <EmptyState
              title="Run a website assessment to start"
              description="RESOLVE measures baseline performance, passive security, UI/UX, SEO, observable tech, and SWOT — then tracks guided fixes and verifies before-and-after improvements."
              icon={<ShieldCheck className="h-8 w-8 text-[#64748B]" />}
            />
          )}

          {report && (
            <>
              {/* Header Bar */}
              <div className="panel p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-base font-semibold text-[#F1F5F9]">{report.host}</span>
                    <StatusBadge value={report.overall_status} />
                  </div>
                  <div className="mt-1 flex items-center gap-2 font-mono text-xs text-[#64748B] truncate">
                    <span className="truncate">{report.final_url}</span>
                    <a href={report.final_url} target="_blank" rel="noreferrer" className="text-[#38BDF8] inline-flex items-center gap-0.5 shrink-0">
                      Open <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    onClick={handleVerify}
                    disabled={verifying}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#38BDF8] px-4 py-2 text-xs font-semibold text-[#0B111B] hover:bg-[#7DD3FC] disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${verifying ? 'animate-spin' : ''}`} /> Re-Test &amp; Verify
                  </button>
                  <button
                    onClick={() => handleDownloadReport('md')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#94A3B8]/25 bg-[#1A2538] px-3.5 py-2 text-xs font-medium text-[#F1F5F9] hover:border-[#38BDF8]"
                  >
                    <Download className="h-3.5 w-3.5" /> Report (.md)
                  </button>
                </div>
              </div>

              {/* Sub-scores */}
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
                <MetricCard label="Health Score" value={`${report.health_score}/100`} subtext={`Risk: ${report.risk_score}%`} accent={report.health_score >= 78 ? 'ok' : report.health_score >= 50 ? 'warn' : 'crit'} />
                <MetricCard label="Security (Headers)" value={`${report.scores?.security}/100`} subtext={`Grade ${report.security_intelligence?.grade}`} />
                <MetricCard label="Performance (HTTP)" value={`${report.scores?.performance}/100`} subtext={`TTFB ${report.baseline?.latency_ms}ms`} />
                <MetricCard label="SEO / UX Baseline" value={`${report.scores?.seo} / ${report.scores?.ux_accessibility}`} subtext="Observable HTML checks" />
              </div>

              {/* Scope disclaimer */}
              <div className="panel border-l-4 border-l-[#38BDF8] px-5 py-3.5 text-xs leading-relaxed text-[#CBD5E1]">
                {report.disclaimer}
              </div>

              {/* Underline Tabs */}
              <div className="flex flex-wrap gap-5 border-b border-[#94A3B8]/14">
                {[
                  { id: 'overview', label: 'Overview' },
                  { id: 'issues', label: `Issues (${issues.length})` },
                  { id: 'performance', label: 'Performance' },
                  { id: 'security', label: 'Security' },
                  { id: 'ux_seo', label: 'UI/UX, SEO & Tech' },
                  { id: 'swot', label: 'SWOT' },
                  { id: 'implement', label: 'Implementation' },
                  { id: 'verify', label: 'Verification' },
                  { id: 'history', label: `History (${verifications.length})` },
                  { id: 'report', label: 'Report' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setActiveTab(t.id as TabKey)}
                    className={`border-b-2 pb-3 text-sm font-medium transition-colors ${
                      activeTab === t.id ? 'border-[#38BDF8] text-[#F1F5F9]' : 'border-transparent text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Tab: Overview */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                    {[
                      ['Critical Fixes', report.roadmap?.critical?.length || 0, '#F87171'],
                      ['High Priority', report.roadmap?.high?.length || 0, '#FACC15'],
                      ['Medium Priority', report.roadmap?.medium?.length || 0, '#CBD5E1'],
                      ['Long-Term', report.roadmap?.long_term?.length || 0, '#94A3B8'],
                    ].map(([label, val, col]) => (
                      <div key={String(label)} className="panel p-5">
                        <div className="text-xs text-[#94A3B8]">{label}</div>
                        <div className="mt-2 font-mono text-2xl font-semibold" style={{ color: String(col) }}>{val}</div>
                      </div>
                    ))}
                  </div>

                  <div className="panel p-6">
                    <h3 className="text-sm font-semibold text-[#F1F5F9] mb-4">Untested / Inaccessible Controls (Honesty Matrix)</h3>
                    <div className="divide-y divide-[#94A3B8]/10 text-xs">
                      {(report.untested_controls || []).map((u: any, idx: number) => (
                        <div key={idx} className="py-3 flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="font-medium text-[#F1F5F9]">{u.control}</div>
                            <div className="mt-0.5 text-[#94A3B8]">{u.reason}</div>
                          </div>
                          <StatusBadge value="untested" />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Tab: Issues & Solutions */}
              {activeTab === 'issues' && (
                <div className="space-y-3">
                  {issues.map((iss) => (
                    <div
                      key={iss.id}
                      onClick={() => setSelectedIssue(iss)}
                      className="panel cursor-pointer p-5 transition-colors hover:border-[#38BDF8]/40"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="text-sm font-semibold text-[#F1F5F9]">{iss.title}</span>
                            <StatusBadge value={iss.severity} />
                            <StatusBadge value={iss.status} />
                          </div>
                          <div className="text-xs text-[#94A3B8]">
                            {iss.category.toUpperCase()} · Priority {iss.priority_score} · {iss.owasp_ref || iss.observation_scope.replace(/_/g, ' ')}
                          </div>
                          <p className="text-xs text-[#CBD5E1]">{iss.details?.B_evidence}</p>
                        </div>
                        <span className="text-xs font-medium text-[#38BDF8] shrink-0">View A–N Report →</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Tab: Performance */}
              {activeTab === 'performance' && (
                <div className="space-y-6">
                  <div className="panel p-6">
                    <h3 className="text-sm font-semibold text-[#F1F5F9] mb-4">Measured HTTP Performance Baseline</h3>
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 text-xs">
                      {Object.entries(report.performance_intelligence?.measured || {}).map(([k, v]) => (
                        <div key={k} className="border-b border-[#94A3B8]/10 pb-3">
                          <div className="text-[#94A3B8]">{k.replace(/_/g, ' ')}</div>
                          <div className="mt-1 font-mono text-sm font-semibold text-[#F1F5F9]">{String(v ?? '—')}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="panel p-6">
                    <h3 className="text-sm font-semibold text-[#F1F5F9] mb-3">Core Web Vitals Status</h3>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                      {Object.entries(report.performance_intelligence?.core_web_vitals || {}).map(([k, v]) => (
                        <div key={k} className="flex items-center justify-between border-b border-[#94A3B8]/10 pb-2.5">
                          <span className="font-mono font-semibold text-[#F1F5F9]">{k}</span>
                          <span className="text-[#94A3B8]">{String(v)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Tab: Security */}
              {activeTab === 'security' && (
                <div className="space-y-6">
                  <div className="panel p-6">
                    <h3 className="text-sm font-semibold text-[#F1F5F9] mb-4">
                      OWASP-Aligned Passive Security Indicators (Grade {report.security_intelligence?.grade})
                    </h3>
                    <div className="divide-y divide-[#94A3B8]/10 text-xs">
                      {(report.security_intelligence?.headers?.checks || []).map((c: any) => (
                        <div key={c.key} className="py-3 flex items-start justify-between gap-4">
                          <div>
                            <div className="font-medium text-[#F1F5F9]">{c.header}</div>
                            <div className="mt-0.5 text-[#94A3B8]">{c.description}</div>
                            {c.value && <div className="mt-1 font-mono text-[11px] text-[#38BDF8]">{c.value}</div>}
                          </div>
                          <StatusBadge value={c.passed ? 'ok' : 'high'} />
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="panel p-6 grid grid-cols-2 gap-4 sm:grid-cols-4 text-xs">
                    <div><div className="text-[#94A3B8]">Cookies Inspected</div><div className="mt-1 font-mono text-lg text-[#F1F5F9]">{report.security_intelligence?.cookies?.length || 0}</div></div>
                    <div><div className="text-[#94A3B8]">Mixed Content</div><div className="mt-1 font-mono text-lg text-[#F1F5F9]">{report.security_intelligence?.mixed_content?.length || 0}</div></div>
                    <div><div className="text-[#94A3B8]">Missing SRI</div><div className="mt-1 font-mono text-lg text-[#F1F5F9]">{report.security_intelligence?.missing_sri?.length || 0}</div></div>
                    <div><div className="text-[#94A3B8]">Inline Handlers</div><div className="mt-1 font-mono text-lg text-[#F1F5F9]">{report.security_intelligence?.inline_event_handlers || 0}</div></div>
                  </div>
                </div>
              )}

              {/* Tab: UI/UX, SEO & Tech */}
              {activeTab === 'ux_seo' && (
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  <div className="panel p-6 space-y-3 text-xs">
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">UI/UX &amp; SEO Signals</h3>
                    <div><span className="text-[#94A3B8]">Title:</span> <span className="text-[#F1F5F9]">{report.seo_intelligence?.title || 'Missing'}</span></div>
                    <div><span className="text-[#94A3B8]">Description:</span> <span className="text-[#F1F5F9]">{report.seo_intelligence?.meta_description || 'Missing'}</span></div>
                    <div><span className="text-[#94A3B8]">Viewport:</span> <span className="font-mono text-[#F1F5F9]">{report.ui_ux_intelligence?.viewport || 'Missing'}</span></div>
                    <div><span className="text-[#94A3B8]">Language / H1:</span> <span className="font-mono text-[#F1F5F9]">{report.ui_ux_intelligence?.lang || 'missing'} / {report.ui_ux_intelligence?.h1_count}</span></div>
                    <div><span className="text-[#94A3B8]">robots.txt / sitemap.xml:</span> <span className="font-mono text-[#F1F5F9]">{report.seo_intelligence?.robots_txt ? 'yes' : 'no'} / {report.seo_intelligence?.sitemap_xml ? 'yes' : 'no'}</span></div>
                    <p className="pt-2 text-[11px] text-[#64748B]">{report.ui_ux_intelligence?.note}</p>
                  </div>
                  <div className="panel p-6 space-y-3 text-xs">
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">Observable Technology Indicators</h3>
                    {(report.technology_indicators || []).length === 0 ? (
                      <div className="text-[#94A3B8]">No unambiguous stack indicators exposed publicly.</div>
                    ) : (
                      (report.technology_indicators || []).map((t: any, i: number) => (
                        <div key={i} className="border-b border-[#94A3B8]/10 pb-2.5">
                          <div className="font-medium text-[#F1F5F9]">{t.name} <span className="text-[#64748B]">({t.category})</span></div>
                          <div className="text-[11px] font-mono text-[#94A3B8]">{t.evidence}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Tab: SWOT */}
              {activeTab === 'swot' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    {[
                      ['Strengths', report.swot?.strengths, '#4ADE80'],
                      ['Weaknesses', report.swot?.weaknesses, '#FACC15'],
                      ['Opportunities', report.swot?.opportunities, '#38BDF8'],
                      ['Risks', report.swot?.risks, '#F87171'],
                    ].map(([title, items, dotColor]) => (
                      <div key={String(title)} className="panel p-6">
                        <h3 className="text-sm font-semibold text-[#F1F5F9] flex items-center gap-2 mb-3">
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: String(dotColor) }} />
                          {title}
                        </h3>
                        <ul className="space-y-2 text-xs leading-relaxed text-[#CBD5E1] list-disc list-inside">
                          {((items as string[]) || []).map((line, i) => <li key={i}>{line}</li>)}
                        </ul>
                      </div>
                    ))}
                  </div>
                  <div className="text-xs text-[#64748B]">{report.swot?.data_boundary_note}</div>
                </div>
              )}

              {/* Tab: Implementation Centre */}
              {activeTab === 'implement' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                    <div className="panel p-5 space-y-2">
                      <div className="text-xs font-semibold text-[#F1F5F9]">Mode A — Guided Fix</div>
                      <p className="text-xs leading-relaxed text-[#94A3B8]">
                        Step-by-step instructions, Solution A vs B comparison, copyable snippets, and rollback steps for every issue.
                      </p>
                      <StatusBadge value="active" />
                    </div>
                    <div className="panel p-5 space-y-2">
                      <div className="text-xs font-semibold text-[#F1F5F9]">Mode B — Assisted Fix</div>
                      <p className="text-xs leading-relaxed text-[#94A3B8]">
                        Generates reviewable patches and configuration PRs after connecting an authorized source repository. Explicit approval required.
                      </p>
                      <StatusBadge value="trained" />
                    </div>
                    <div className="panel p-5 space-y-2">
                      <div className="text-xs font-semibold text-[#F1F5F9]">Mode C — Automated Fix</div>
                      <p className="text-xs leading-relaxed text-[#94A3B8]">
                        Gated strictly behind verified ownership, backups, automated tests, staged deployment, and explicit user approval. Never touches external sites automatically.
                      </p>
                      <StatusBadge value="untested" />
                    </div>
                  </div>
                  <div className="panel p-5">
                    <h3 className="text-sm font-semibold text-[#F1F5F9] mb-3">Remediation Queue</h3>
                    <div className="divide-y divide-[#94A3B8]/10 text-xs">
                      {issues.map((iss) => (
                        <div key={iss.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-medium text-[#F1F5F9]">{iss.title}</div>
                            <div className="text-[#94A3B8] text-[11px]">
                              Effort: {iss.details?.I_effort} · Difficulty: {iss.details?.H_difficulty}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusBadge value={iss.status} />
                            <button
                              onClick={() => setSelectedIssue(iss)}
                              className="text-xs font-medium text-[#38BDF8] hover:underline"
                            >
                              Open Guide
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Tab: Verification Centre */}
              {activeTab === 'verify' && (
                <div className="space-y-5">
                  <div className="panel p-6 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-semibold text-[#F1F5F9]">Verified Improvement Intelligence</h3>
                      <p className="mt-1 text-xs text-[#94A3B8]">Re-runs equivalent passive HTTP/DNS/TLS/HTML checks and measures real before-and-after deltas.</p>
                    </div>
                    <button
                      onClick={handleVerify}
                      disabled={verifying}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#38BDF8] px-4 py-2 text-xs font-semibold text-[#0B111B] hover:bg-[#7DD3FC] disabled:opacity-60"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${verifying ? 'animate-spin' : ''}`} /> Run Verification Probe
                    </button>
                  </div>

                  {!latestVerif ? (
                    <EmptyState title="No verification runs yet" description="Apply recommended fixes, then click Run Verification Probe to compare before-and-after metrics." />
                  ) : (
                    <>
                      <div className="panel p-5">
                        <h3 className="text-sm font-semibold text-[#F1F5F9] mb-3">Before vs After Score Comparison</h3>
                        <div className="h-[220px]">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart
                              data={['security_header_score_pct', 'performance_score', 'seo_score', 'ux_score'].map((k) => ({
                                metric: k.replace(/_score.*|_pct/g, '').toUpperCase(),
                                Before: latestVerif.deltas?.[k]?.before ?? 0,
                                After: latestVerif.deltas?.[k]?.after ?? 0,
                              }))}
                            >
                              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" vertical={false} />
                              <XAxis dataKey="metric" stroke="#64748B" fontSize={11} />
                              <YAxis domain={[0, 100]} stroke="#64748B" fontSize={11} />
                              <Tooltip contentStyle={{ backgroundColor: '#162032', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 8, fontSize: 12 }} />
                              <Bar dataKey="Before" fill="#64748B" radius={[3, 3, 0, 0]} />
                              <Bar dataKey="After" fill="#38BDF8" radius={[3, 3, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                      <div className="panel overflow-hidden">
                        <div className="border-b border-[#94A3B8]/12 px-5 py-3 flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#F1F5F9]">Latest Comparison ({formatRelativeTime(latestVerif.verified_at)})</span>
                          <span className="font-mono text-[#94A3B8]">
                            {latestVerif.summary?.passed} passed · {latestVerif.summary?.partial} partial · {latestVerif.summary?.failed} remaining
                          </span>
                        </div>
                        <table className="w-full text-left font-mono text-xs">
                          <thead className="bg-[#0E1522] text-[10px] uppercase text-[#94A3B8]">
                            <tr>
                              <th className="px-5 py-2.5">Metric</th>
                              <th className="px-3 py-2.5 text-right">Baseline</th>
                              <th className="px-3 py-2.5 text-right">Verified</th>
                              <th className="px-3 py-2.5 text-right">Delta</th>
                              <th className="px-5 py-2.5 text-right">Outcome</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#94A3B8]/10">
                            {Object.entries(latestVerif.deltas || {}).map(([metric, d]: [string, any]) => (
                              <tr key={metric}>
                                <td className="px-5 py-2.5 text-[#F1F5F9]">{metric}</td>
                                <td className="px-3 py-2.5 text-right text-[#94A3B8]">{String(d.before ?? '—')}</td>
                                <td className="px-3 py-2.5 text-right text-[#F1F5F9]">{String(d.after ?? '—')}</td>
                                <td className="px-3 py-2.5 text-right text-[#94A3B8]">
                                  {d.diff !== null ? `${d.diff > 0 ? '+' : ''}${d.diff}${d.pct_change !== null ? ` (${d.pct_change}%)` : ''}` : '—'}
                                </td>
                                <td className="px-5 py-2.5 text-right">
                                  <StatusBadge value={d.outcome === 'improved' ? 'ok' : d.outcome === 'regressed' ? 'high' : 'low'} />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Tab: Improvement History */}
              {activeTab === 'history' && (
                <div className="panel p-6 space-y-3">
                  <h3 className="text-sm font-semibold text-[#F1F5F9]">Verification &amp; Improvement History</h3>
                  {verifications.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[#94A3B8]">No verification runs recorded yet.</div>
                  ) : (
                    <div className="divide-y divide-[#94A3B8]/10 text-xs">
                      {verifications.map((v) => (
                        <div key={v.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="font-medium text-[#F1F5F9]">Verification Run #{v.id}</div>
                            <div className="text-[#94A3B8] text-[11px]">{v.conditions_note}</div>
                          </div>
                          <div className="flex items-center gap-3 font-mono text-[11px] text-[#94A3B8]">
                            <span>{v.summary?.passed} passed · {v.summary?.partial} partial · {v.summary?.failed} failed</span>
                            <span>{formatRelativeTime(v.verified_at)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Tab: Final Report Export */}
              {activeTab === 'report' && (
                <div className="panel p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[#F1F5F9]">Export Final Website Intelligence Report</h3>
                      <p className="mt-1 text-xs text-[#94A3B8]">Includes findings, Solution A vs B comparisons, expected estimates, SWOT, verification runs, and untested controls.</p>
                    </div>
                    <div className="flex gap-2.5">
                      <button onClick={() => handleDownloadReport('md')} className="inline-flex items-center gap-1.5 rounded-lg bg-[#38BDF8] px-4 py-2 text-xs font-semibold text-[#0B111B]">
                        <Download className="h-3.5 w-3.5" /> Download Markdown
                      </button>
                      <button onClick={() => handleDownloadReport('json')} className="inline-flex items-center gap-1.5 rounded-lg border border-[#94A3B8]/25 bg-[#1A2538] px-4 py-2 text-xs font-medium text-[#F1F5F9]">
                        <Download className="h-3.5 w-3.5" /> Download JSON
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Dedicated Issue A–N Remediation Detail Drawer */}
      {selectedIssue && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/65" onClick={() => setSelectedIssue(null)}>
          <div className="h-full w-full max-w-2xl overflow-y-auto border-l border-[#94A3B8]/18 bg-[#0E1522] p-7 space-y-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <StatusBadge value={selectedIssue.severity} />
                  <StatusBadge value={selectedIssue.status} />
                  <span className="font-mono text-xs text-[#94A3B8]">Priority {selectedIssue.priority_score}</span>
                </div>
                <h2 className="text-lg font-semibold text-[#F1F5F9]">{selectedIssue.title}</h2>
                <div className="mt-1 font-mono text-xs text-[#64748B] break-all">{selectedIssue.location}</div>
              </div>
              <button onClick={() => setSelectedIssue(null)} className="text-[#94A3B8] hover:text-[#F1F5F9]"><X className="h-5 w-5" /></button>
            </div>

            {/* Workflow Status */}
            <div className="flex flex-wrap gap-2">
              {['recommended', 'awaiting_implementation', 'implemented'].map((st) => (
                <button
                  key={st}
                  onClick={() => handleIssueStatus(selectedIssue.id, st)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium capitalize ${
                    selectedIssue.status === st ? 'border-[#38BDF8] bg-[#1A2538] text-[#F1F5F9]' : 'border-[#94A3B8]/20 text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {st.replace(/_/g, ' ')}
                </button>
              ))}
            </div>

            {/* A–F Summary */}
            <div className="space-y-3 text-xs leading-relaxed border-y border-[#94A3B8]/12 py-5">
              <div><strong className="text-[#94A3B8]">Evidence:</strong> <span className="text-[#F1F5F9]">{selectedIssue.details?.B_evidence}</span></div>
              <div><strong className="text-[#94A3B8]">Why it happens:</strong> <span className="text-[#E6EDF7]">{selectedIssue.details?.D_why_it_happens}</span></div>
              <div><strong className="text-[#94A3B8]">Impact:</strong> <span className="text-[#E6EDF7]">{selectedIssue.details?.E_impact}</span></div>
              <div><strong className="text-[#94A3B8]">Recommended fix:</strong> <span className="text-[#4ADE80]">{selectedIssue.details?.F_recommended_fix}</span></div>
            </div>

            {/* Solution A vs Solution B Comparison */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">Solution Comparison</h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
                {['solution_a', 'solution_b'].map((key) => {
                  const s = selectedIssue.details?.G_solution_comparison?.[key];
                  if (!s) return null;
                  return (
                    <div key={key} className="panel p-4 space-y-1.5">
                      <div className="font-semibold text-[#F1F5F9]">{key === 'solution_a' ? 'Solution A' : 'Solution B'}: {s.name}</div>
                      <p className="text-[#CBD5E1]">{s.description}</p>
                      <div className="pt-1 text-[11px] text-[#94A3B8]">Benefit: <span className="text-[#E6EDF7]">{s.benefit}</span></div>
                      <div className="text-[11px] text-[#94A3B8]">Complexity: {s.complexity} · Cost: {s.cost}</div>
                      <div className="text-[11px] text-[#64748B]">Limits: {s.limitations}</div>
                    </div>
                  );
                })}
              </div>
              <div className="text-xs text-[#38BDF8]">
                <CheckCircle2 className="mr-1.5 inline h-3.5 w-3.5" />
                Recommended: {selectedIssue.details?.G_solution_comparison?.recommended}
              </div>
            </div>

            {/* Code Example */}
            {selectedIssue.details?.code_example && (
              <div className="relative rounded-lg border border-[#94A3B8]/18 bg-[#0B111B] p-4 font-mono text-[11px] text-[#7DD3FC] overflow-x-auto">
                <button
                  onClick={() => copySnippet(`iss-${selectedIssue.id}`, selectedIssue.details.code_example)}
                  className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded bg-[#1A2538] px-2 py-1 text-[10px] text-[#F1F5F9]"
                >
                  {copiedKey === `iss-${selectedIssue.id}` ? <Check className="h-3 w-3 text-[#4ADE80]" /> : <Copy className="h-3 w-3" />}
                  {copiedKey === `iss-${selectedIssue.id}` ? 'Copied' : 'Copy'}
                </button>
                <pre className="pr-16 whitespace-pre-wrap">{selectedIssue.details.code_example}</pre>
              </div>
            )}

            {/* H–N Assurance, Verification & Rollback */}
            <div className="space-y-2.5 text-xs border-t border-[#94A3B8]/12 pt-5">
              <div><strong className="text-[#94A3B8]">Difficulty / Effort:</strong> {selectedIssue.details?.H_difficulty} · {selectedIssue.details?.I_effort}</div>
              <div><strong className="text-[#94A3B8]">Expected improvement:</strong> {selectedIssue.details?.J_expected_improvement} (confidence: {selectedIssue.details?.K_confidence})</div>
              <div><strong className="text-[#94A3B8]">Assumptions:</strong> {selectedIssue.details?.L_assumptions}</div>
              <div><strong className="text-[#94A3B8]">Verification steps:</strong> {selectedIssue.details?.M_verification_steps}</div>
              <div><strong className="text-[#94A3B8]">Rollback instructions:</strong> {selectedIssue.details?.N_rollback_instructions}</div>
            </div>

            {/* Implementation Modes */}
            <div className="panel p-4 space-y-1.5 text-[11px] text-[#94A3B8]">
              <div className="text-xs font-semibold text-[#F1F5F9]">Implementation Modes</div>
              <div><strong className="text-[#CBD5E1]">Mode A (Guided):</strong> {selectedIssue.details?.implementation_modes?.guided}</div>
              <div><strong className="text-[#CBD5E1]">Mode B (Assisted):</strong> {selectedIssue.details?.implementation_modes?.assisted}</div>
              <div><strong className="text-[#CBD5E1]">Mode C (Automated):</strong> {selectedIssue.details?.implementation_modes?.automated}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
