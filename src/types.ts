export type MetricKind = 'counter' | 'gauge' | 'trend' | 'rate' | string

export interface MetricDefinition {
  name: string
  type: MetricKind
  contains: 'time' | 'default' | 'data' | string
  thresholds: string[]
  submetrics: Array<Record<string, unknown>> | null
}

export interface K6Line {
  type: 'Metric' | 'Point'
  metric: string
  data: {
    name?: string
    type?: MetricKind
    contains?: string
    thresholds?: string[]
    submetrics?: Array<Record<string, unknown>> | null
    time?: string
    value?: number
    tags?: Record<string, string>
  }
}

export interface FileMeta {
  name: string
  size: number
  estimatedLines: number
}

export interface ProgressState {
  fileName: string
  fileSize: number
  stage: string
  bytesRead: number
  linesProcessed: number
  percentage: number
  etaSeconds: number | null
}

export interface StatSummary {
  avg: number
  min: number
  max: number
  median: number
  p90: number
  p95: number
  p99: number
  count: number
}

export interface PhaseSummary {
  avg: number
  p95: number
}

export interface TestSummary {
  fileName: string
  fileSize: number
  startTime: number | null
  endTime: number | null
  durationMs: number
  totalRequests: number
  peakVUs: number
  maxVUs: number
  totalIterations: number
  totalDataReceived: number
  totalDataSent: number
  scenarios: string[]
  endpoints: string[]
  skippedLines: number
  parsedLines: number
  warningCount: number
}

export interface KPIMetrics {
  responseTime: StatSummary
  requestsPerSecond: number
  errorRate: number
  throughputBytesPerSecond: number
  checksPassRate: number
  phases: Record<string, PhaseSummary>
}

export interface TimeSeriesPoint {
  timestamp: number
  avg: number
  min: number
  max: number
  p95: number
  p99: number
  count: number
  sum: number
  rate?: number
}

export interface DurationBreakdownPoint {
  timestamp: number
  blocked: number
  connecting: number
  tls: number
  sending: number
  waiting: number
  receiving: number
}

export interface HistogramBin {
  label: string
  min: number
  max: number
  count: number
}

export interface EndpointStats {
  id: string
  name: string
  method: string
  requestCount: number
  duration: StatSummary
  errorRate: number
  failedRequests: number
  successfulRequests: number
  avgTTFB: number
  statusCodes: Record<string, number>
  scenarios: string[]
  groups: string[]
  timeline: TimeSeriesPoint[]
}

export interface ThresholdResult {
  metric: string
  expression: string
  passed: boolean
  actualValue: number
  thresholdValue: number
  operator: '<' | '<=' | '>' | '>=' | '==' | '!='
  label: string
}

export interface RawRow {
  line: number
  type: string
  metric: string
  time: string
  value: number | null
  tags: Record<string, string>
}

export interface ProcessedReport {
  file: FileMeta
  metrics: Record<string, MetricDefinition>
  summary: TestSummary
  kpis: KPIMetrics
  timeseries: {
    responseTime: TimeSeriesPoint[]
    rps: TimeSeriesPoint[]
    vus: TimeSeriesPoint[]
    errorRate: TimeSeriesPoint[]
    throughput: TimeSeriesPoint[]
    iterationDuration: TimeSeriesPoint[]
    durationBreakdown: DurationBreakdownPoint[]
  }
  histogram: HistogramBin[]
  endpoints: EndpointStats[]
  thresholds: ThresholdResult[]
  statusCodes: Record<string, number>
  rawSample: RawRow[]
  generatedAt: string
}

export type WorkerMessage =
  | { type: 'parse'; file: File }
  | { type: 'cancel' }

export type WorkerResponse =
  | { type: 'progress'; progress: ProgressState }
  | { type: 'partial-summary'; summary: Partial<TestSummary> }
  | { type: 'complete'; report: ProcessedReport }
  | { type: 'error'; message: string }
  | { type: 'cancelled' }
