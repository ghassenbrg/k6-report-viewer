import type {
  DurationBreakdownPoint,
  EndpointStats,
  HistogramBin,
  K6Line,
  MetricDefinition,
  ProcessedReport,
  RawRow,
  StatSummary,
  TestSummary,
  ThresholdResult,
  TimeSeriesPoint,
  WorkerMessage,
  WorkerResponse
} from '../types'
import { endpointGroupId, normalizeEndpointName, normalizeHttpMethod } from '../utils/endpoints'
import { compare, emptyStats, summarize } from '../utils/stats'

type PointTags = Record<string, string>

interface MetricAccumulator {
  definition: MetricDefinition
  values: number[]
  sum: number
  count: number
  min: number
  max: number
  truthy: number
  latest: number
}

interface BucketAccumulator {
  timestamp: number
  values: number[]
  sum: number
  count: number
  min: number
  max: number
  truthy: number
}

interface EndpointAccumulator {
  id: string
  name: string
  method: string
  durationValues: number[]
  ttfbSum: number
  ttfbCount: number
  failed: number
  failedTotal: number
  requestCount: number
  methodCounts: Map<string, number>
  statusCodes: Map<string, number>
  scenarios: Set<string>
  groups: Set<string>
  buckets: Map<number, BucketAccumulator>
}

const ONE_SECOND = 1000
const MAX_RAW_ROWS = 1000
const KEY_TIMESERIES_METRICS = new Set([
  'http_req_duration',
  'http_reqs',
  'vus',
  'http_req_failed',
  'data_received',
  'iteration_duration',
  'http_req_blocked',
  'http_req_connecting',
  'http_req_tls_handshaking',
  'http_req_sending',
  'http_req_waiting',
  'http_req_receiving'
])

let cancelRequested = false

self.onmessage = (event: MessageEvent<WorkerMessage>) => {
  const message = event.data
  if (message.type === 'cancel') {
    cancelRequested = true
    return
  }

  if (message.type === 'parse') {
    cancelRequested = false
    parseFile(message.file).catch((error: unknown) => {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    })
  }
}

function post(message: WorkerResponse): void {
  self.postMessage(message)
}

async function parseFile(file: File): Promise<void> {
  const startedAt = performance.now()
  const decoder = new TextDecoder()
  const reader = file.stream().getReader()
  const metrics = new Map<string, MetricAccumulator>()
  const bucketMaps = new Map<string, Map<number, BucketAccumulator>>()
  const endpoints = new Map<string, EndpointAccumulator>()
  const rawSample: RawRow[] = []
  const scenarios = new Set<string>()
  const endpointNames = new Set<string>()
  const statusCodes = new Map<string, number>()
  let bytesRead = 0
  let linesProcessed = 0
  let skippedLines = 0
  let warningCount = 0
  let buffer = ''
  let startTime: number | null = null
  let endTime: number | null = null
  let firstObjectSeen = false

  while (true) {
    if (cancelRequested) {
      post({ type: 'cancelled' })
      return
    }

    const { value, done } = await reader.read()
    if (done) break

    bytesRead += value.byteLength
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (!line.trim()) continue
      linesProcessed += 1
      const parsed = parseLine(line)

      if (!parsed) {
        skippedLines += 1
        warningCount += 1
        continue
      }

      if (!firstObjectSeen) {
        firstObjectSeen = true
        if (parsed.type !== 'Metric' && parsed.type !== 'Point') {
          throw new Error('Unrecognized JSON structure. This does not appear to be a K6 JSONL output file.')
        }
      }

      if (parsed.type === 'Metric') {
        registerMetric(metrics, parsed)
      } else {
        const timestamp = Date.parse(parsed.data.time ?? '')
        const valueNumber = Number(parsed.data.value)
        if (!Number.isFinite(timestamp) || !Number.isFinite(valueNumber)) {
          warningCount += 1
          continue
        }

        const tags = parsed.data.tags ?? {}
        if (startTime === null || timestamp < startTime) startTime = timestamp
        if (endTime === null || timestamp > endTime) endTime = timestamp
        if (tags.scenario) scenarios.add(tags.scenario)

        registerPoint(metrics, bucketMaps, endpoints, statusCodes, endpointNames, parsed.metric, timestamp, valueNumber, tags)

        if (rawSample.length < MAX_RAW_ROWS) {
          rawSample.push({
            line: linesProcessed,
            type: parsed.type,
            metric: parsed.metric,
            time: parsed.data.time ?? '',
            value: valueNumber,
            tags
          })
        }
      }

      if (linesProcessed % 1000 === 0) {
        postProgress(file, startedAt, bytesRead, linesProcessed)
      }

      if (linesProcessed % 10000 === 0) {
        post({
          type: 'partial-summary',
          summary: buildPartialSummary(file, metrics, startTime, endTime, scenarios, endpointNames, skippedLines, linesProcessed, warningCount)
        })
      }
    }
  }

  const tail = buffer + decoder.decode()
  if (tail.trim()) {
    linesProcessed += 1
    const parsed = parseLine(tail)
    if (!parsed) {
      skippedLines += 1
      warningCount += 1
    } else if (parsed.type === 'Metric') {
      firstObjectSeen = true
      registerMetric(metrics, parsed)
    } else {
      firstObjectSeen = true
      const timestamp = Date.parse(parsed.data.time ?? '')
      const valueNumber = Number(parsed.data.value)
      if (Number.isFinite(timestamp) && Number.isFinite(valueNumber)) {
        const tags = parsed.data.tags ?? {}
        if (startTime === null || timestamp < startTime) startTime = timestamp
        if (endTime === null || timestamp > endTime) endTime = timestamp
        if (tags.scenario) scenarios.add(tags.scenario)
        registerPoint(metrics, bucketMaps, endpoints, statusCodes, endpointNames, parsed.metric, timestamp, valueNumber, tags)
      }
    }
  }

  if (!firstObjectSeen) {
    throw new Error('Invalid file format. Expected K6 JSONL output generated with --out json.')
  }

  const report = buildReport(file, metrics, bucketMaps, endpoints, statusCodes, scenarios, endpointNames, rawSample, startTime, endTime, skippedLines, linesProcessed, warningCount)
  post({ type: 'progress', progress: progressState(file, startedAt, file.size, linesProcessed, 'Finalizing', 100) })
  post({ type: 'complete', report })
}

function parseLine(line: string): K6Line | null {
  try {
    const parsed = JSON.parse(line) as K6Line
    if (!parsed || typeof parsed !== 'object' || !('type' in parsed) || !('metric' in parsed)) return null
    return parsed
  } catch {
    return null
  }
}

function registerMetric(metrics: Map<string, MetricAccumulator>, line: K6Line): void {
  const metric = line.metric || line.data.name || 'unknown'
  const definition: MetricDefinition = {
    name: line.data.name ?? metric,
    type: line.data.type ?? 'trend',
    contains: line.data.contains ?? 'default',
    thresholds: line.data.thresholds ?? [],
    submetrics: line.data.submetrics ?? null
  }

  if (!metrics.has(metric)) {
    metrics.set(metric, createMetricAccumulator(definition))
    return
  }

  const existing = metrics.get(metric)
  if (existing) existing.definition = definition
}

function registerPoint(
  metrics: Map<string, MetricAccumulator>,
  bucketMaps: Map<string, Map<number, BucketAccumulator>>,
  endpoints: Map<string, EndpointAccumulator>,
  statusCodes: Map<string, number>,
  endpointNames: Set<string>,
  metric: string,
  timestamp: number,
  value: number,
  tags: PointTags
): void {
  const accumulator = ensureMetric(metrics, metric)
  accumulator.count += 1
  accumulator.sum += value
  accumulator.min = Math.min(accumulator.min, value)
  accumulator.max = Math.max(accumulator.max, value)
  accumulator.latest = value
  if (value) accumulator.truthy += 1
  if (shouldKeepValues(accumulator.definition.type, metric)) accumulator.values.push(value)

  if (KEY_TIMESERIES_METRICS.has(metric)) {
    addBucketValue(bucketMaps, metric, timestamp, value, accumulator.definition.type)
  }

  const rawEndpointName = tags.name || tags.url
  if (rawEndpointName) {
    const endpointName = normalizeEndpointName(rawEndpointName)
    const method = normalizeHttpMethod(tags.method)
    const endpointId = endpointGroupId(rawEndpointName, method)
    endpointNames.add(`${method} ${endpointName}`)
    const endpoint = ensureEndpoint(endpoints, endpointId, endpointName, method)
    if (tags.scenario) endpoint.scenarios.add(tags.scenario)
    if (tags.group) endpoint.groups.add(tags.group)
    incrementMap(endpoint.methodCounts, method, 1)

    if (metric === 'http_reqs') {
      const increment = value || 1
      endpoint.requestCount += increment
      if (tags.status) {
        incrementMap(endpoint.statusCodes, tags.status, increment)
        incrementMap(statusCodes, tags.status, increment)
      }
    } else if (metric === 'http_req_duration') {
      endpoint.durationValues.push(value)
      addEndpointBucket(endpoint, timestamp, value)
    } else if (metric === 'http_req_waiting') {
      endpoint.ttfbSum += value
      endpoint.ttfbCount += 1
    } else if (metric === 'http_req_failed') {
      endpoint.failed += value ? 1 : 0
      endpoint.failedTotal += 1
    }
  }
}

function createMetricAccumulator(definition: MetricDefinition): MetricAccumulator {
  return {
    definition,
    values: [],
    sum: 0,
    count: 0,
    min: Number.POSITIVE_INFINITY,
    max: Number.NEGATIVE_INFINITY,
    truthy: 0,
    latest: 0
  }
}

function ensureMetric(metrics: Map<string, MetricAccumulator>, metric: string): MetricAccumulator {
  const existing = metrics.get(metric)
  if (existing) return existing
  const inferred: MetricDefinition = {
    name: metric,
    type: inferMetricType(metric),
    contains: metric.includes('duration') || metric.includes('waiting') ? 'time' : 'default',
    thresholds: [],
    submetrics: null
  }
  const accumulator = createMetricAccumulator(inferred)
  metrics.set(metric, accumulator)
  return accumulator
}

function inferMetricType(metric: string): string {
  if (metric === 'vus' || metric === 'vus_max') return 'gauge'
  if (metric === 'http_req_failed' || metric === 'checks') return 'rate'
  if (metric === 'http_reqs' || metric === 'iterations' || metric.startsWith('data_')) return 'counter'
  return 'trend'
}

function shouldKeepValues(type: string, metric: string): boolean {
  return type === 'trend' || metric === 'http_req_duration'
}

function addBucketValue(
  bucketMaps: Map<string, Map<number, BucketAccumulator>>,
  metric: string,
  timestamp: number,
  value: number,
  metricType: string
): void {
  let metricBuckets = bucketMaps.get(metric)
  if (!metricBuckets) {
    metricBuckets = new Map()
    bucketMaps.set(metric, metricBuckets)
  }

  const bucketKey = Math.floor(timestamp / ONE_SECOND) * ONE_SECOND
  let bucket = metricBuckets.get(bucketKey)
  if (!bucket) {
    bucket = createBucket(bucketKey)
    metricBuckets.set(bucketKey, bucket)
  }

  bucket.sum += value
  bucket.count += 1
  bucket.min = Math.min(bucket.min, value)
  bucket.max = Math.max(bucket.max, value)
  if (value) bucket.truthy += 1
  if (metricType === 'trend' || metric === 'vus') bucket.values.push(value)
}

function ensureEndpoint(endpoints: Map<string, EndpointAccumulator>, id: string, name: string, method: string): EndpointAccumulator {
  const existing = endpoints.get(id)
  if (existing) return existing
  const endpoint: EndpointAccumulator = {
    id,
    name,
    method,
    durationValues: [],
    ttfbSum: 0,
    ttfbCount: 0,
    failed: 0,
    failedTotal: 0,
    requestCount: 0,
    methodCounts: new Map(),
    statusCodes: new Map(),
    scenarios: new Set(),
    groups: new Set(),
    buckets: new Map()
  }
  endpoints.set(id, endpoint)
  return endpoint
}

function addEndpointBucket(endpoint: EndpointAccumulator, timestamp: number, value: number): void {
  const bucketKey = Math.floor(timestamp / ONE_SECOND) * ONE_SECOND
  let bucket = endpoint.buckets.get(bucketKey)
  if (!bucket) {
    bucket = createBucket(bucketKey)
    endpoint.buckets.set(bucketKey, bucket)
  }
  bucket.values.push(value)
  bucket.sum += value
  bucket.count += 1
  bucket.min = Math.min(bucket.min, value)
  bucket.max = Math.max(bucket.max, value)
}

function createBucket(timestamp: number): BucketAccumulator {
  return {
    timestamp,
    values: [],
    sum: 0,
    count: 0,
    min: Number.POSITIVE_INFINITY,
    max: Number.NEGATIVE_INFINITY,
    truthy: 0
  }
}

function buildPartialSummary(
  file: File,
  metrics: Map<string, MetricAccumulator>,
  startTime: number | null,
  endTime: number | null,
  scenarios: Set<string>,
  endpoints: Set<string>,
  skippedLines: number,
  parsedLines: number,
  warningCount: number
): Partial<TestSummary> {
  return {
    fileName: file.name,
    fileSize: file.size,
    startTime,
    endTime,
    durationMs: startTime && endTime ? Math.max(0, endTime - startTime) : 0,
    totalRequests: metricSum(metrics, 'http_reqs'),
    peakVUs: metricMax(metrics, 'vus'),
    maxVUs: metricMax(metrics, 'vus_max'),
    totalIterations: metricSum(metrics, 'iterations'),
    scenarios: [...scenarios].sort(),
    endpoints: [...endpoints],
    skippedLines,
    parsedLines,
    warningCount
  }
}

function buildReport(
  file: File,
  metrics: Map<string, MetricAccumulator>,
  bucketMaps: Map<string, Map<number, BucketAccumulator>>,
  endpoints: Map<string, EndpointAccumulator>,
  statusCodes: Map<string, number>,
  scenarios: Set<string>,
  endpointNames: Set<string>,
  rawSample: RawRow[],
  startTime: number | null,
  endTime: number | null,
  skippedLines: number,
  parsedLines: number,
  warningCount: number
): ProcessedReport {
  const durationMs = startTime && endTime ? Math.max(0, endTime - startTime) : 0
  const durationSeconds = Math.max(1, durationMs / 1000)
  const bucketSizeMs = chooseBucketSize(durationMs)
  const responseTimeStats = statsForMetric(metrics, 'http_req_duration')
  const dataReceived = metricSum(metrics, 'data_received')
  const dataSent = metricSum(metrics, 'data_sent')
  const totalRequests = metricSum(metrics, 'http_reqs')
  const thresholdResults = evaluateThresholds(metrics)

  const summary: TestSummary = {
    fileName: file.name,
    fileSize: file.size,
    startTime,
    endTime,
    durationMs,
    totalRequests,
    peakVUs: metricMax(metrics, 'vus'),
    maxVUs: metricMax(metrics, 'vus_max'),
    totalIterations: metricSum(metrics, 'iterations'),
    totalDataReceived: dataReceived,
    totalDataSent: dataSent,
    scenarios: [...scenarios].sort(),
    endpoints: [...endpointNames].sort(),
    skippedLines,
    parsedLines,
    warningCount
  }

  const processedEndpoints = [...endpoints.values()]
    .map((endpoint) => finalizeEndpoint(endpoint, bucketSizeMs))
    .sort((a, b) => b.requestCount - a.requestCount)

  const metricsObject = Object.fromEntries([...metrics.entries()].map(([key, value]) => [key, value.definition]))

  return {
    file: {
      name: file.name,
      size: file.size,
      estimatedLines: parsedLines + skippedLines
    },
    metrics: metricsObject,
    summary,
    kpis: {
      responseTime: responseTimeStats,
      requestsPerSecond: totalRequests / durationSeconds,
      errorRate: rateForMetric(metrics, 'http_req_failed'),
      throughputBytesPerSecond: dataReceived / durationSeconds,
      checksPassRate: rateForMetric(metrics, 'checks'),
      phases: {
        blocked: phaseForMetric(metrics, 'http_req_blocked'),
        connecting: phaseForMetric(metrics, 'http_req_connecting'),
        tlsHandshaking: phaseForMetric(metrics, 'http_req_tls_handshaking'),
        sending: phaseForMetric(metrics, 'http_req_sending'),
        waiting: phaseForMetric(metrics, 'http_req_waiting'),
        receiving: phaseForMetric(metrics, 'http_req_receiving')
      }
    },
    timeseries: {
      responseTime: finalizeBuckets(bucketMaps.get('http_req_duration'), 'trend', bucketSizeMs),
      rps: finalizeBuckets(bucketMaps.get('http_reqs'), 'counter', bucketSizeMs),
      vus: finalizeBuckets(bucketMaps.get('vus'), 'gauge', bucketSizeMs),
      errorRate: finalizeBuckets(bucketMaps.get('http_req_failed'), 'rate', bucketSizeMs),
      throughput: finalizeBuckets(bucketMaps.get('data_received'), 'counter', bucketSizeMs),
      iterationDuration: finalizeBuckets(bucketMaps.get('iteration_duration'), 'trend', bucketSizeMs),
      durationBreakdown: buildDurationBreakdown(bucketMaps, bucketSizeMs)
    },
    histogram: buildHistogram(metrics.get('http_req_duration')?.values ?? []),
    endpoints: processedEndpoints,
    thresholds: thresholdResults,
    statusCodes: Object.fromEntries([...statusCodes.entries()].sort(([a], [b]) => a.localeCompare(b))),
    rawSample,
    generatedAt: new Date().toISOString()
  }
}

function chooseBucketSize(durationMs: number): number {
  if (durationMs < 60_000) return 1000
  if (durationMs < 10 * 60_000) return 5000
  if (durationMs < 60 * 60_000) return 15_000
  if (durationMs < 6 * 60 * 60_000) return 60_000
  return 5 * 60_000
}

function finalizeBuckets(source: Map<number, BucketAccumulator> | undefined, metricType: string, bucketSizeMs: number): TimeSeriesPoint[] {
  if (!source) return []
  const compacted = new Map<number, BucketAccumulator>()
  for (const bucket of source.values()) {
    const key = Math.floor(bucket.timestamp / bucketSizeMs) * bucketSizeMs
    let target = compacted.get(key)
    if (!target) {
      target = createBucket(key)
      compacted.set(key, target)
    }
    target.sum += bucket.sum
    target.count += bucket.count
    target.min = Math.min(target.min, bucket.min)
    target.max = Math.max(target.max, bucket.max)
    target.truthy += bucket.truthy
    if (bucket.values.length) target.values.push(...bucket.values)
  }

  return [...compacted.values()]
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((bucket) => {
      const stats = bucket.values.length ? summarize(bucket.values) : emptyStats()
      const denominator = metricType === 'counter' ? Math.max(1, bucketSizeMs / 1000) : bucket.count || 1
      const avg = metricType === 'gauge' ? bucket.sum / (bucket.count || 1) : metricType === 'counter' ? bucket.sum / denominator : bucket.sum / (bucket.count || 1)
      return {
        timestamp: bucket.timestamp,
        avg,
        min: Number.isFinite(bucket.min) ? bucket.min : 0,
        max: Number.isFinite(bucket.max) ? bucket.max : 0,
        p95: stats.p95 || avg,
        p99: stats.p99 || avg,
        count: bucket.count,
        sum: bucket.sum,
        rate: metricType === 'rate' ? bucket.truthy / (bucket.count || 1) : undefined
      }
    })
}

function buildDurationBreakdown(bucketMaps: Map<string, Map<number, BucketAccumulator>>, bucketSizeMs: number): DurationBreakdownPoint[] {
  const metricMap: Array<[keyof Omit<DurationBreakdownPoint, 'timestamp'>, string]> = [
    ['blocked', 'http_req_blocked'],
    ['connecting', 'http_req_connecting'],
    ['tls', 'http_req_tls_handshaking'],
    ['sending', 'http_req_sending'],
    ['waiting', 'http_req_waiting'],
    ['receiving', 'http_req_receiving']
  ]
  const byTimestamp = new Map<number, DurationBreakdownPoint>()

  for (const [key, metric] of metricMap) {
    for (const point of finalizeBuckets(bucketMaps.get(metric), 'trend', bucketSizeMs)) {
      let row = byTimestamp.get(point.timestamp)
      if (!row) {
        row = { timestamp: point.timestamp, blocked: 0, connecting: 0, tls: 0, sending: 0, waiting: 0, receiving: 0 }
        byTimestamp.set(point.timestamp, row)
      }
      row[key] = point.avg
    }
  }

  return [...byTimestamp.values()].sort((a, b) => a.timestamp - b.timestamp)
}

function finalizeEndpoint(endpoint: EndpointAccumulator, bucketSizeMs: number): EndpointStats {
  const methods = [...endpoint.methodCounts.entries()].sort((a, b) => b[1] - a[1])
  const requestCount = endpoint.requestCount || endpoint.durationValues.length
  const failedRequests = endpoint.failedTotal ? endpoint.failed : 0
  const successfulRequests = Math.max(0, requestCount - failedRequests)
  return {
    id: endpoint.id,
    name: endpoint.name,
    method: methods[0]?.[0] ?? endpoint.method,
    requestCount,
    duration: summarize(endpoint.durationValues),
    errorRate: endpoint.failedTotal ? endpoint.failed / endpoint.failedTotal : 0,
    failedRequests,
    successfulRequests,
    avgTTFB: endpoint.ttfbCount ? endpoint.ttfbSum / endpoint.ttfbCount : 0,
    statusCodes: Object.fromEntries([...endpoint.statusCodes.entries()].sort(([a], [b]) => a.localeCompare(b))),
    scenarios: [...endpoint.scenarios].sort(),
    groups: [...endpoint.groups].sort(),
    timeline: finalizeBuckets(endpoint.buckets, 'trend', bucketSizeMs)
  }
}

function evaluateThresholds(metrics: Map<string, MetricAccumulator>): ThresholdResult[] {
  const results: ThresholdResult[] = []
  const expressionPattern = /^(p\((\d+(?:\.\d+)?)\)|avg|min|max|med|median|rate|count|value)\s*(<=|>=|<|>|==|!=)\s*(-?\d+(?:\.\d+)?)$/

  for (const [metricName, metric] of metrics.entries()) {
    for (const expression of metric.definition.thresholds) {
      const match = expression.replace(/\s+/g, '').match(expressionPattern)
      if (!match) continue

      const selector = match[1] ?? ''
      const percentileValue = Number(match[2])
      const operator = match[3] as ThresholdResult['operator']
      const thresholdValue = Number(match[4])
      const stats = metric.values.length ? summarize(metric.values) : emptyStats()
      let actualValue = 0

      if (selector.startsWith('p(')) {
        const key = `p${Math.round(percentileValue)}` as keyof StatSummary
        actualValue = typeof stats[key] === 'number' ? Number(stats[key]) : stats.p95
      } else if (selector === 'avg') {
        actualValue = stats.avg
      } else if (selector === 'min') {
        actualValue = stats.min
      } else if (selector === 'max') {
        actualValue = stats.max
      } else if (selector === 'med' || selector === 'median') {
        actualValue = stats.median
      } else if (selector === 'rate') {
        actualValue = metric.count ? metric.truthy / metric.count : 0
      } else if (selector === 'count') {
        actualValue = metric.count
      } else {
        actualValue = metric.latest
      }

      results.push({
        metric: metricName,
        expression,
        passed: compare(actualValue, operator, thresholdValue),
        actualValue,
        thresholdValue,
        operator,
        label: `${metricName} ${selector} ${operator} ${thresholdValue}`
      })
    }
  }

  return results
}

function buildHistogram(values: number[]): HistogramBin[] {
  if (values.length === 0) return []
  const stats = summarize(values)
  if (stats.max === stats.min) {
    return [{ label: `${stats.min.toFixed(1)} ms`, min: stats.min, max: stats.max, count: values.length }]
  }
  const binCount = 20
  const width = (stats.max - stats.min) / binCount
  const bins = Array.from({ length: binCount }, (_, index) => ({
    min: stats.min + width * index,
    max: stats.min + width * (index + 1),
    count: 0
  }))

  for (const value of values) {
    const index = Math.min(binCount - 1, Math.floor((value - stats.min) / width))
    const bin = bins[index]
    if (bin) bin.count += 1
  }

  return bins.map((bin) => ({
    ...bin,
    label: `${bin.min.toFixed(0)}-${bin.max.toFixed(0)} ms`
  }))
}

function statsForMetric(metrics: Map<string, MetricAccumulator>, metric: string): StatSummary {
  return summarize(metrics.get(metric)?.values ?? [])
}

function phaseForMetric(metrics: Map<string, MetricAccumulator>, metric: string): { avg: number; p95: number } {
  const stats = statsForMetric(metrics, metric)
  return { avg: stats.avg, p95: stats.p95 }
}

function metricSum(metrics: Map<string, MetricAccumulator>, metric: string): number {
  return metrics.get(metric)?.sum ?? 0
}

function metricMax(metrics: Map<string, MetricAccumulator>, metric: string): number {
  const value = metrics.get(metric)?.max ?? 0
  return Number.isFinite(value) ? value : 0
}

function rateForMetric(metrics: Map<string, MetricAccumulator>, metric: string): number {
  const accumulator = metrics.get(metric)
  if (!accumulator || accumulator.count === 0) return 0
  return accumulator.truthy / accumulator.count
}

function incrementMap(map: Map<string, number>, key: string, value: number): void {
  map.set(key, (map.get(key) ?? 0) + value)
}

function postProgress(file: File, startedAt: number, bytesRead: number, linesProcessed: number): void {
  post({ type: 'progress', progress: progressState(file, startedAt, bytesRead, linesProcessed, 'Parsing JSONL', Math.min(99, (bytesRead / file.size) * 100)) })
}

function progressState(file: File, startedAt: number, bytesRead: number, linesProcessed: number, stage: string, percentage: number) {
  const elapsedSeconds = Math.max(0.001, (performance.now() - startedAt) / 1000)
  const bytesPerSecond = bytesRead / elapsedSeconds
  const remainingBytes = Math.max(0, file.size - bytesRead)
  return {
    fileName: file.name,
    fileSize: file.size,
    stage,
    bytesRead,
    linesProcessed,
    percentage,
    etaSeconds: bytesPerSecond > 0 && remainingBytes > 0 ? remainingBytes / bytesPerSecond : null
  }
}
