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
import { CheckCircle2, FlaskConical, Play } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { DatasetItem, ModelVersionItem } from '../types';
import { LoadingSkeleton, SectionHeader, StatusBadge, formatRelativeTime } from '../components/ui';

export const ModelLabPage: React.FC = () => {
  const { pushToast } = useApp();
  const [models, setModels] = useState<ModelVersionItem[]>([]);
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [selected, setSelected] = useState<ModelVersionItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [training, setTraining] = useState(false);

  const [modelType, setModelType] = useState<'xgboost' | 'random_forest' | 'isolation_forest'>('xgboost');
  const [datasetId, setDatasetId] = useState<number | ''>('');
  const [horizon, setHorizon] = useState(30);
  const [contamination, setContamination] = useState(0.1);
  const [versionLabel, setVersionLabel] = useState('');

  const load = useCallback(async () => {
    try {
      const [mRes, dRes] = await Promise.all([apiRequest('/models'), apiRequest('/datasets')]);
      const list: ModelVersionItem[] = mRes.models || [];
      setModels(list);
      setDatasets(dRes.datasets || []);
      if (!selected && list.length) {
        setSelected(list.find((m) => m.is_active && m.model_type === 'xgboost') || list[0]);
      }
      if (dRes.datasets?.length && datasetId === '') {
        setDatasetId(dRes.datasets[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [selected, datasetId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleTrain = async (e: React.FormEvent) => {
    e.preventDefault();
    setTraining(true);
    try {
      const created = await apiRequest<ModelVersionItem>('/models/train', {
        method: 'POST',
        body: JSON.stringify({
          model_type: modelType,
          dataset_id: datasetId || undefined,
          horizon_minutes: horizon,
          contamination,
          version_label: versionLabel.trim() || undefined,
        }),
      });
      pushToast(`Trained ${created.version}`, 'success', `F1: ${created.metrics?.f1_score ?? 'n/a'} · PR-AUC: ${created.metrics?.pr_auc ?? 'n/a'}`);
      setVersionLabel('');
      setSelected(created);
      load();
    } catch (err: any) {
      pushToast('Training failed', 'error', err.message);
    } finally {
      setTraining(false);
    }
  };

  const handleActivate = async (id: number) => {
    try {
      const updated = await apiRequest<ModelVersionItem>(`/models/${id}/activate`, { method: 'POST' });
      pushToast(`Activated ${updated.version}`, 'success', 'Now serving live inference traffic.');
      setSelected(updated);
      load();
    } catch (err: any) {
      pushToast('Activation failed', 'error', err.message);
    }
  };

  if (loading && models.length === 0) return <LoadingSkeleton rows={4} />;

  const comparisonData = models
    .filter((m) => m.metrics?.f1_score !== undefined)
    .map((m) => ({
      name: m.version,
      F1: Number(((m.metrics.f1_score || 0) * 100).toFixed(1)),
      'PR-AUC': Number(((m.metrics.pr_auc || 0) * 100).toFixed(1)),
      Precision: Number(((m.metrics.precision || 0) * 100).toFixed(1)),
      Recall: Number(((m.metrics.recall || 0) * 100).toFixed(1)),
    }));

  const cm = selected?.confusion_matrix || {};

  return (
    <div className="space-y-6">
      <SectionHeader
        title="ML Model Laboratory"
        badge="Temporal 60 / 20 / 20 Split"
        description="Train, evaluate, compare, and deploy real Scikit-learn & XGBoost models. Every metric is computed on unseen future holdout observations."
      />

      {/* Train Workflow Panel */}
      <form onSubmit={handleTrain} className="panel p-5">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-[#F3F6FC]">
          <FlaskConical className="h-4 w-4 text-[#8B7CFF]" /> Launch Model Training Run
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
          <div>
            <label className="mb-1 block text-[11px] text-[#91A0B7]">Algorithm</label>
            <select
              value={modelType}
              onChange={(e) => setModelType(e.target.value as any)}
              className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-2 text-xs text-[#F3F6FC]"
            >
              <option value="xgboost">XGBoost (Failure Predictor)</option>
              <option value="random_forest">Random Forest (Failure Predictor)</option>
              <option value="isolation_forest">Isolation Forest (Anomaly Detector)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[#91A0B7]">Dataset</label>
            <select
              value={datasetId}
              onChange={(e) => setDatasetId(Number(e.target.value))}
              className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-2 text-xs text-[#F3F6FC]"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.row_count} rows)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[#91A0B7]">
              {modelType === 'isolation_forest' ? 'Contamination' : 'Horizon (min)'}
            </label>
            {modelType === 'isolation_forest' ? (
              <input
                type="number"
                step="0.01"
                min="0.02"
                max="0.3"
                value={contamination}
                onChange={(e) => setContamination(Number(e.target.value))}
                className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-2 text-xs font-mono text-[#F3F6FC]"
              />
            ) : (
              <input
                type="number"
                min="5"
                max="180"
                value={horizon}
                onChange={(e) => setHorizon(Number(e.target.value))}
                className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-2 text-xs font-mono text-[#F3F6FC]"
              />
            )}
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[#91A0B7]">Version Tag (optional)</label>
            <input
              value={versionLabel}
              onChange={(e) => setVersionLabel(e.target.value)}
              placeholder="e.g. xgb-prod-v1.1"
              className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-2 text-xs font-mono text-[#F3F6FC]"
            />
          </div>
          <button
            type="submit"
            disabled={training}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#35C6F4] px-4 py-2 text-xs font-semibold text-[#080D18] hover:bg-[#5AD2F7] disabled:opacity-60"
          >
            <Play className="h-3.5 w-3.5" /> {training ? 'Training...' : 'Train & Evaluate'}
          </button>
        </div>
      </form>

      {/* Model Comparison Chart */}
      <div className="panel p-5">
        <h2 className="text-sm font-semibold text-[#F3F6FC]">Model Evaluation Comparison (%)</h2>
        <p className="mb-3 text-xs text-[#91A0B7]">Computed strictly on chronological unseen holdout test splits (no data leakage)</p>
        <div className="h-[240px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={comparisonData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" vertical={false} />
              <XAxis dataKey="name" stroke="#91A0B7" fontSize={11} />
              <YAxis domain={[0, 100]} stroke="#91A0B7" fontSize={11} />
              <Tooltip contentStyle={{ backgroundColor: '#182438', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
              <Bar dataKey="PR-AUC" fill="#35C6F4" radius={[3, 3, 0, 0]} />
              <Bar dataKey="F1" fill="#8B7CFF" radius={[3, 3, 0, 0]} />
              <Bar dataKey="Precision" fill="#20C997" radius={[3, 3, 0, 0]} />
              <Bar dataKey="Recall" fill="#F5B942" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Registry Table + Selected Inspector */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="panel overflow-hidden lg:col-span-5">
          <div className="border-b border-[#91A0B7]/10 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#F3F6FC]">Model Version Registry</h2>
          </div>
          <div className="divide-y divide-[#91A0B7]/10 max-h-[420px] overflow-y-auto">
            {models.map((m) => (
              <div
                key={m.id}
                onClick={() => setSelected(m)}
                className={`cursor-pointer px-4 py-3 transition-colors ${
                  selected?.id === m.id ? 'bg-[#182438]' : 'hover:bg-[#182438]/45'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[#35C6F4]">{m.version}</span>
                  <StatusBadge value={m.is_active ? 'active' : 'trained'} />
                </div>
                <div className="mt-1 text-xs font-medium text-[#F3F6FC]">{m.name}</div>
                <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-[#91A0B7]">
                  <span>F1: {m.metrics?.f1_score ?? '—'} · PR-AUC: {m.metrics?.pr_auc ?? '—'}</span>
                  <span>{formatRelativeTime(m.trained_at)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {selected && (
          <div className="space-y-4 lg:col-span-7">
            <div className="panel p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#F3F6FC]">{selected.name}</h2>
                  <p className="mt-0.5 font-mono text-[11px] text-[#91A0B7]">
                    {selected.version} · Dataset: {selected.dataset_name}
                  </p>
                </div>
                {!selected.is_active ? (
                  <button
                    onClick={() => handleActivate(selected.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#20C997] px-3 py-1.5 text-xs font-semibold text-[#080D18] hover:bg-[#3ad7a8]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Promote to Active
                  </button>
                ) : (
                  <StatusBadge value="active" />
                )}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 text-xs">
                {[
                  ['Precision', selected.metrics?.precision],
                  ['Recall', selected.metrics?.recall],
                  ['F1 Score', selected.metrics?.f1_score],
                  ['PR-AUC', selected.metrics?.pr_auc],
                  ['False Positive Rate', selected.metrics?.false_positive_rate],
                  ['Lead Time (min)', selected.metrics?.prediction_lead_time_min !== undefined ? `${selected.metrics.prediction_lead_time_min}m` : 'n/a'],
                ].map(([label, val]) => (
                  <div key={String(label)} className="rounded-lg bg-[#0D1422] p-3">
                    <div className="text-[10px] uppercase tracking-wider text-[#91A0B7]">{label}</div>
                    <div className="mt-1 font-mono text-base font-semibold text-[#F3F6FC]">
                      {val !== undefined && val !== null ? String(val) : '—'}
                    </div>
                  </div>
                ))}
              </div>

              {/* Confusion Matrix */}
              {(cm.tp !== undefined || cm.tn !== undefined) && (
                <div className="mt-5">
                  <div className="mb-2 text-xs font-semibold text-[#F3F6FC]">Holdout Test Confusion Matrix</div>
                  <div className="grid grid-cols-2 gap-2 max-w-sm font-mono text-xs">
                    <div className="rounded-lg border border-[#20C997]/25 bg-[#20C997]/10 p-3 text-center">
                      <div className="text-[10px] text-[#91A0B7]">True Negative (TN)</div>
                      <div className="text-lg font-bold text-[#20C997]">{cm.tn ?? 0}</div>
                    </div>
                    <div className="rounded-lg border border-[#F5B942]/25 bg-[#F5B942]/10 p-3 text-center">
                      <div className="text-[10px] text-[#91A0B7]">False Positive (FP)</div>
                      <div className="text-lg font-bold text-[#F5B942]">{cm.fp ?? 0}</div>
                    </div>
                    <div className="rounded-lg border border-[#F06472]/25 bg-[#F06472]/10 p-3 text-center">
                      <div className="text-[10px] text-[#91A0B7]">False Negative (FN)</div>
                      <div className="text-lg font-bold text-[#F06472]">{cm.fn ?? 0}</div>
                    </div>
                    <div className="rounded-lg border border-[#35C6F4]/25 bg-[#35C6F4]/10 p-3 text-center">
                      <div className="text-[10px] text-[#91A0B7]">True Positive (TP)</div>
                      <div className="text-lg font-bold text-[#35C6F4]">{cm.tp ?? 0}</div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {selected.feature_importance?.length > 0 && (
              <div className="panel p-5">
                <h3 className="text-sm font-semibold text-[#F3F6FC] mb-2">Top Feature Importances</h3>
                <div className="h-[230px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={selected.feature_importance.slice(0, 10)} layout="vertical" margin={{ left: 20, right: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" horizontal={false} />
                      <XAxis type="number" stroke="#91A0B7" fontSize={10} />
                      <YAxis type="category" dataKey="feature" stroke="#91A0B7" fontSize={10} width={155} />
                      <Tooltip contentStyle={{ backgroundColor: '#182438', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 11 }} />
                      <Bar dataKey="importance" fill="#35C6F4" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
