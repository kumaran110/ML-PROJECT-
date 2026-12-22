import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Globe,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';
import { apiRequest } from '../api/client';
import { LoadingSkeleton, MetricCard, SectionHeader, StatusBadge, formatRelativeTime } from '../components/ui';

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [quickUrl, setQuickUrl] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest('/websites/dashboard')
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading && !data) return <LoadingSkeleton rows={3} />;
  const kpis = data?.kpis || {};
  const websites: any[] = data?.websites || [];
  const assessments: any[] = data?.recent_assessments || [];
  const topIssues: any[] = data?.top_issues || [];

  const pieData = [
    { name: 'Healthy', value: kpis.healthy_websites || 0, color: '#17865B' },
    { name: 'Needs Attention', value: kpis.needing_attention || 0, color: '#D99124' },
  ].filter((d) => d.value > 0);

  return (
    <div className="space-y-7">
      <SectionHeader
        title="Dashboard"
        description="Central command view of your connected websites, health scores, critical issues, and verified improvements."
        actions={
          <Link to="/app/resolve" className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs">
            Analyze Website <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        }
      />

      {/* Quick Analyze Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const u = quickUrl.trim();
          navigate(u ? `/app/resolve?url=${encodeURIComponent(u)}` : '/app/resolve');
        }}
        className="panel p-4 flex flex-col gap-3 sm:flex-row sm:items-center"
      >
        <div className="flex flex-1 items-center gap-2.5 rounded-lg border border-[#CBD5E1] bg-[#F6F8FB] px-3.5 py-2.5 focus-within:border-[#1759B6] focus-within:bg-white">
          <Globe className="h-4 w-4 text-[#1759B6]" />
          <input
            type="text"
            value={quickUrl}
            onChange={(e) => setQuickUrl(e.target.value)}
            placeholder="Paste any website URL to launch CASCADEIQ RESOLVE™ analysis..."
            className="flex-1 bg-transparent text-sm text-[#15243A] placeholder:text-[#66758A] focus:outline-none"
          />
        </div>
        <button type="submit" className="btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm whitespace-nowrap">
          Analyze Now <ArrowRight className="h-4 w-4" />
        </button>
      </form>

      {/* 6 Core Dashboard KPIs */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        <MetricCard label="Total Websites" value={kpis.total_websites ?? 0} icon={<Globe className="h-4 w-4" />} />
        <MetricCard label="Healthy" value={kpis.healthy_websites ?? 0} accent="ok" icon={<CheckCircle2 className="h-4 w-4" />} />
        <MetricCard label="Need Attention" value={kpis.needing_attention ?? 0} accent={(kpis.needing_attention ?? 0) > 0 ? 'warn' : 'ok'} icon={<AlertTriangle className="h-4 w-4" />} />
        <MetricCard label="Critical Issues" value={kpis.critical_issues ?? 0} accent={(kpis.critical_issues ?? 0) > 0 ? 'crit' : 'ok'} icon={<ShieldCheck className="h-4 w-4" />} />
        <MetricCard label="Implemented Fixes" value={kpis.implemented_fixes ?? 0} accent="violet" icon={<Wrench className="h-4 w-4" />} />
        <MetricCard label="Avg Health Score" value={`${kpis.avg_health_score ?? 0}`} icon={<Activity className="h-4 w-4" />} />
      </div>

      {/* Websites & Health Distribution */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="panel overflow-hidden lg:col-span-8">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#102746]">Connected Websites</h2>
            <Link to="/app/websites" className="text-xs font-medium text-[#1759B6] hover:underline">View all</Link>
          </div>
          {websites.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#66758A]">No websites added yet. Paste a URL above to analyze your first website.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F6F8FB] text-[11px] font-medium text-[#66758A]">
                  <tr>
                    <th className="px-5 py-2.5">Website</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Health</th>
                    <th className="px-3 py-2.5 text-right">Latency</th>
                    <th className="px-3 py-2.5 text-center">Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {websites.slice(0, 6).map((w) => (
                    <tr key={w.id} onClick={() => navigate(`/app/sentinel`)} className="cursor-pointer hover:bg-[#F6F8FB]">
                      <td className="px-5 py-3 font-medium text-[#102746]">{w.host}</td>
                      <td className="px-3 py-3"><StatusBadge value={w.status} /></td>
                      <td className="px-3 py-3 text-right font-mono">{w.health_score}/100</td>
                      <td className="px-3 py-3 text-right font-mono text-[#66758A]">{w.latest_latency_ms ?? 0}ms</td>
                      <td className="px-3 py-3 text-center font-mono font-semibold text-[#1759B6]">{w.security_grade}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="panel p-5 lg:col-span-4 flex flex-col">
          <h2 className="text-sm font-semibold text-[#102746]">Health Distribution</h2>
          <p className="text-xs text-[#66758A]">Across monitored websites</p>
          <div className="h-[200px] mt-2">
            {pieData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-[#66758A]">No data yet</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={78} paddingAngle={3}>
                    {pieData.map((d) => <Cell key={d.name} fill={d.color} stroke="none" />)}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="mt-auto grid grid-cols-2 gap-2 border-t border-[#E2E8F0] pt-3 text-center text-xs">
            <div><div className="font-semibold text-[#17865B]">{kpis.healthy_websites ?? 0}</div><div className="text-[#66758A]">Healthy</div></div>
            <div><div className="font-semibold text-[#D99124]">{kpis.needing_attention ?? 0}</div><div className="text-[#66758A]">Attention</div></div>
          </div>
        </div>
      </div>

      {/* Recent Assessments & Priority Issues */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="panel p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#102746]">Recent RESOLVE™ Assessments</h2>
            <Link to="/app/reports" className="text-xs font-medium text-[#1759B6] hover:underline">Reports</Link>
          </div>
          {assessments.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#66758A]">No assessments run yet.</div>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {assessments.map((a) => (
                <Link key={a.id} to="/app/resolve" className="flex items-center justify-between gap-3 py-3 hover:bg-[#F6F8FB] px-2 rounded-md">
                  <div>
                    <div className="text-xs font-semibold text-[#102746]">{a.host}</div>
                    <div className="text-[11px] text-[#66758A]">Health {a.health_score} · Security {a.security_score} · Perf {a.performance_score}</div>
                  </div>
                  <span className="font-mono text-[11px] text-[#66758A]">{formatRelativeTime(a.created_at)}</span>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="panel p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#102746]">Top Recommended Actions</h2>
            <Link to="/app/resolve" className="text-xs font-medium text-[#1759B6] hover:underline">Open Engine</Link>
          </div>
          {topIssues.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#66758A]">Run an assessment to generate prioritized recommendations.</div>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {topIssues.slice(0, 5).map((i) => (
                <div key={i.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#102746] truncate">{i.title}</div>
                    <div className="text-[11px] text-[#66758A]">{i.category} · Priority {i.priority_score}</div>
                  </div>
                  <StatusBadge value={i.severity} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
