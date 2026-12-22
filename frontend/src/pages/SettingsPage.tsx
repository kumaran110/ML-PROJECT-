import React, { useCallback, useEffect, useState } from 'react';
import { Save, Shield, Zap } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { LoadingSkeleton, SectionHeader, StatusBadge, formatRelativeTime } from '../components/ui';

export const SettingsPage: React.FC = () => {
  const { environment, pushToast, triggerRefresh } = useApp();
  const [data, setData] = useState<any>(null);
  const [thresholds, setThresholds] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest('/settings');
      setData(res);
      setThresholds(res.thresholds || {});
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveThresholds = async () => {
    setSaving(true);
    try {
      await apiRequest('/settings/thresholds', {
        method: 'PUT',
        body: JSON.stringify(thresholds),
      });
      pushToast('Thresholds saved', 'success');
      load();
    } catch (err: any) {
      pushToast('Save failed', 'error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleInjectScenario = async (scenarioId: string) => {
    try {
      await apiRequest('/settings/scenario', {
        method: 'POST',
        body: JSON.stringify({ scenario: scenarioId, environment }),
      });
      pushToast(`Scenario injected: ${scenarioId.replace(/_/g, ' ')}`, 'success', `Applied to ${environment} telemetry stream.`);
      triggerRefresh();
      load();
    } catch (err: any) {
      pushToast('Failed to inject scenario', 'error', err.message);
    }
  };

  if (loading && !data) return <LoadingSkeleton rows={3} />;
  const currentScenario = data?.active_scenarios?.[environment] || 'normal';

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Settings & Control Center"
        description="Configure alerting thresholds, retention policies, cascading failure demo scenarios, and review RBAC audit events."
      />

      {/* Cascading Failure Scenario Injector */}
      <div className="panel p-5">
        <div className="flex items-center gap-2 mb-1">
          <Zap className="h-4 w-4 text-[#F5B942]" />
          <h2 className="text-sm font-semibold text-[#F3F6FC]">Live Failure Scenario Simulator ({environment})</h2>
        </div>
        <p className="text-xs text-[#91A0B7] mb-4">
          Inject realistic cascading failure patterns into the live telemetry stream to verify anomaly detection, prediction risk spikes, dependency map highlighting, and root-cause ranking.
        </p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {(data?.available_scenarios || []).map((sc: any) => {
            const active = currentScenario === sc.id;
            return (
              <div
                key={sc.id}
                className={`rounded-xl border p-4 transition-colors ${
                  active ? 'border-[#35C6F4]/50 bg-[#35C6F4]/8' : 'border-[#91A0B7]/12 bg-[#0D1422]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[#F3F6FC]">{sc.label}</div>
                    {sc.root_service && (
                      <div className="font-mono text-[10px] text-[#8B7CFF] mt-0.5">Origin: {sc.root_service}</div>
                    )}
                  </div>
                  {active ? (
                    <StatusBadge value="active" />
                  ) : (
                    <button
                      onClick={() => handleInjectScenario(sc.id)}
                      className="rounded-lg border border-[#35C6F4]/35 bg-[#35C6F4]/10 px-2.5 py-1 text-[11px] font-medium text-[#35C6F4] hover:bg-[#35C6F4]/20"
                    >
                      Activate
                    </button>
                  )}
                </div>
                <p className="mt-2 text-xs text-[#91A0B7]">{sc.description}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Threshold Configuration */}
      <div className="panel p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F6FC]">ML Alerting &amp; Retention Policies</h2>
            <p className="text-xs text-[#91A0B7]">Tune score cutoffs used by real-time anomaly detection and failure alerting</p>
          </div>
          <button
            onClick={handleSaveThresholds}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#35C6F4] px-3.5 py-1.5 text-xs font-semibold text-[#080D18] hover:bg-[#5AD2F7] disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(thresholds).map(([key, val]) => (
            <div key={key} className="rounded-lg bg-[#0D1422] p-3.5 border border-[#91A0B7]/10">
              <label className="block font-mono text-[11px] text-[#91A0B7] mb-1.5">{key}</label>
              <input
                type="number"
                step={key.includes('retention') ? '1' : '0.01'}
                value={val}
                onChange={(e) => setThresholds((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                className="w-full rounded-md border border-[#91A0B7]/20 bg-[#121C2D] px-2.5 py-1.5 font-mono text-xs text-[#F3F6FC]"
              />
            </div>
          ))}
        </div>
      </div>

      {/* Security Audit Log */}
      <div className="panel overflow-hidden">
        <div className="border-b border-[#91A0B7]/10 px-5 py-3.5 flex items-center gap-2 text-sm font-semibold text-[#F3F6FC]">
          <Shield className="h-4 w-4 text-[#20C997]" /> Security &amp; Governance Audit Log
        </div>
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0D1422] text-[10px] uppercase tracking-wider text-[#91A0B7]">
              <tr>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-3 py-2.5">Actor</th>
                <th className="px-3 py-2.5">Resource</th>
                <th className="px-3 py-2.5 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#91A0B7]/10 font-mono text-[11px]">
              {(data?.audit_events || []).map((ev: any) => (
                <tr key={ev.id}>
                  <td className="px-4 py-2 text-[#35C6F4]">{ev.action}</td>
                  <td className="px-3 py-2 text-[#F3F6FC]">{ev.actor_email}</td>
                  <td className="px-3 py-2 text-[#91A0B7]">
                    {ev.resource_type}:{ev.resource_id}
                  </td>
                  <td className="px-3 py-2 text-right text-[#91A0B7]">{formatRelativeTime(ev.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
