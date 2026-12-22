export type Environment = 'development' | 'staging' | 'production';
export type TimeRange = '15m' | '1h' | '6h' | '24h' | '7d';
export type Severity = 'critical' | 'high' | 'medium' | 'low';

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: string;
  title: string;
  is_active: boolean;
  last_login_at?: string | null;
}

export interface ServiceHealthRow {
  id: number;
  slug: string;
  name: string;
  category: string;
  tier: number;
  status: 'healthy' | 'degraded' | 'critical';
  cpu_usage: number;
  memory_usage: number;
  response_latency_ms: number;
  request_rate_rps: number;
  error_rate_pct: number;
  uptime_pct: number;
  failure_probability: number;
  anomaly_score: number;
}

export interface OverviewResponse {
  environment: Environment;
  time_range: TimeRange;
  is_simulated: boolean;
  active_scenario: string;
  kpis: {
    total_services: number;
    healthy_services: number;
    degraded_services: number;
    critical_services: number;
    critical_incidents: number;
    active_incidents: number;
    availability_pct: number;
    avg_latency_ms: number;
    request_throughput_rps: number;
    error_rate_pct: number;
    anomaly_count: number;
    predicted_incident_risk: number;
  };
  health_distribution: { name: string; value: number; color: string }[];
  performance_timeline: {
    time: string;
    latency_ms: number;
    throughput_rps: number;
    error_rate_pct: number;
    cpu_usage: number;
    risk_score: number;
  }[];
  service_health: ServiceHealthRow[];
  recent_anomalies: AnomalyItem[];
  critical_alerts: {
    id: number;
    incident_code: string;
    title: string;
    severity: Severity;
    status: string;
    probable_root_cause: string;
    confidence_score: number;
    detected_at: string;
  }[];
  active_models: {
    anomaly_detector: string;
    failure_predictor: string;
  };
}

export interface AnomalyItem {
  id: number;
  service_slug: string;
  service_name: string;
  detected_at: string;
  anomaly_score: number;
  severity: Severity;
  model_version?: string;
  contributing_metrics: Record<
    string,
    { value: number; baseline: number; z_score: number; contribution_pct: number }
  >;
  summary: string;
  status: string;
  is_simulated?: boolean;
}

export interface PredictionItem {
  id: number;
  service_slug: string;
  service_name: string;
  category: string;
  tier: number;
  owner: string;
  predicted_at: string;
  horizon_minutes: number;
  failure_probability: number;
  risk_level: Severity;
  model_version: string;
  explanation: {
    top_factors?: { feature: string; value: number; impact: number; direction: string }[];
    threshold?: number;
    model_type?: string;
  };
  forecast_series: { step: number; horizon_min: number; predicted: number; lower: number; upper: number; method: string }[];
  is_simulated: boolean;
}

export interface IncidentItem {
  id: number;
  incident_code: string;
  title: string;
  description: string;
  severity: Severity;
  status: string;
  environment: Environment;
  affected_service_slug: string;
  affected_service_name: string;
  probable_root_cause: string;
  confidence_score: number;
  detected_at: string;
  resolved_at: string | null;
  resolution_notes: string;
  related_anomalies: string[];
  history: { at: string; actor: string; event: string }[];
  assigned_to: string;
}

export interface ModelVersionItem {
  id: number;
  name: string;
  version: string;
  model_type: string;
  dataset_name: string;
  status: string;
  is_active: boolean;
  hyperparameters: Record<string, any>;
  metrics: Record<string, any>;
  feature_importance: { feature: string; importance: number }[];
  confusion_matrix: { tn?: number; fp?: number; fn?: number; tp?: number };
  trained_at: string;
  notes: string;
}

export interface DatasetItem {
  id: number;
  name: string;
  filename: string;
  version: string;
  source_type: string;
  row_count: number;
  column_count: number;
  schema: { column: string; dtype: string }[];
  stats: Record<string, { mean: number; std: number; min: number; max: number; p95: number }>;
  missing_values: Record<string, { count: number; pct: number }>;
  preprocessing_history: { step: string; details: string }[];
  created_at: string;
}
