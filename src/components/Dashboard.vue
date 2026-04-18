<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import ChartPanel from './ChartPanel.vue'
import EndpointTable from './EndpointTable.vue'
import KpiCard from './KpiCard.vue'
import RawDataPanel from './RawDataPanel.vue'
import ThresholdsPanel from './ThresholdsPanel.vue'
import type { DurationBreakdownPoint, HistogramBin, PhaseSummary, ProcessedReport, ThresholdResult, TimeSeriesPoint } from '../types'
import { formatBytes, formatDateTime, formatDuration, formatMs, formatNumber, formatPercent, formatRate } from '../utils/format'

const props = defineProps<{
  report: ProcessedReport
  theme: 'dark' | 'light'
}>()

const emit = defineEmits<{
  reset: []
  fileSelected: [file: File]
  toggleTheme: []
}>()

const dashboardRef = ref<HTMLElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const exporting = ref(false)
const replaying = ref(false)
const replayProgress = ref(1)
let replayFrame: number | null = null
let replayStartedAt = 0

const REPLAY_WALL_CLOCK_MS = 20_000

const passedThresholds = computed(() => props.report.thresholds.filter((threshold) => threshold.passed).length)
const slaScore = computed(() => (props.report.thresholds.length ? passedThresholds.value / props.report.thresholds.length : 1))

const phaseRows = computed<Array<[string, PhaseSummary]>>(() => [
  ['Blocked', props.report.kpis.phases.blocked],
  ['Connecting', props.report.kpis.phases.connecting],
  ['TLS', props.report.kpis.phases.tlsHandshaking],
  ['Sending', props.report.kpis.phases.sending],
  ['Waiting', props.report.kpis.phases.waiting],
  ['Receiving', props.report.kpis.phases.receiving]
])

const replayStartTime = computed(() => props.report.summary.startTime ?? firstTimestamp())
const replayEndTime = computed(() => props.report.summary.endTime ?? lastTimestamp())
const replayReady = computed(() => {
  const start = replayStartTime.value
  const end = replayEndTime.value
  return start !== null && end !== null && end > start
})
const replayCurrentTime = computed(() => {
  const start = replayStartTime.value
  const end = replayEndTime.value
  if (start === null || end === null) return null
  return start + (end - start) * replayProgress.value
})
const replayedResponseTime = computed(() => replayFilter(props.report.timeseries.responseTime))
const replayedRps = computed(() => replayFilter(props.report.timeseries.rps))
const replayedVus = computed(() => replayFilter(props.report.timeseries.vus))
const replayedErrorRate = computed(() => replayFilter(props.report.timeseries.errorRate))
const replayedThroughput = computed(() => replayFilter(props.report.timeseries.throughput))
const replayedIterationDuration = computed(() => replayFilter(props.report.timeseries.iterationDuration))
const replayedDurationBreakdown = computed(() => replayFilter(props.report.timeseries.durationBreakdown))

function health(value: number, warn: number, bad: number, lowerIsBetter = true): 'good' | 'warn' | 'bad' {
  if (lowerIsBetter) {
    if (value >= bad) return 'bad'
    if (value >= warn) return 'warn'
    return 'good'
  }
  if (value <= bad) return 'bad'
  if (value <= warn) return 'warn'
  return 'good'
}

function timeSeriesOption(
  title: string,
  points: TimeSeriesPoint[],
  series: Array<{ name: string; key: 'avg' | 'p95' | 'p99' | 'sum' | 'rate'; color: string; type?: 'line' | 'bar' | 'lineArea' }>,
  yUnit: string,
  thresholds: ThresholdResult[] = []
): Record<string, unknown> {
  const markLines = thresholds
    .filter((threshold) => threshold.metric === 'http_req_duration' && threshold.operator.includes('<'))
    .map((threshold) => ({
      name: threshold.expression,
      yAxis: threshold.thresholdValue,
      label: { formatter: threshold.expression, color: '#f59e0b' },
      lineStyle: { color: '#f59e0b', type: 'dashed' }
    }))

  return {
    animation: false,
    backgroundColor: 'transparent',
    color: series.map((item) => item.color),
    tooltip: { trigger: 'axis', valueFormatter: (value: number) => `${formatNumber(value, 2)} ${yUnit}` },
    legend: { top: 0, textStyle: { color: axisTextColor.value } },
    toolbox: { right: 8, feature: { dataZoom: { yAxisIndex: 'none' }, restore: {}, brush: { type: ['lineX', 'clear'] } } },
    brush: { toolbox: ['lineX', 'clear'], xAxisIndex: 'all' },
    grid: { left: 58, right: 24, top: 48, bottom: 56 },
    xAxis: { type: 'time', axisLabel: { color: axisTextColor.value }, splitLine: { show: false } },
    yAxis: {
      type: 'value',
      name: yUnit,
      nameTextStyle: { color: axisTextColor.value },
      axisLabel: { color: axisTextColor.value },
      splitLine: { lineStyle: { color: gridColor.value } }
    },
    dataZoom: [
      { type: 'inside', xAxisIndex: 0, filterMode: 'weakFilter' },
      { type: 'slider', xAxisIndex: 0, height: 20, bottom: 18 }
    ],
    series: series.map((item) => ({
      name: item.name,
      type: item.type === 'bar' ? 'bar' : 'line',
      smooth: item.type !== 'bar',
      symbol: 'none',
      sampling: 'lttb',
      progressive: 1000,
      areaStyle: item.type === 'lineArea' ? { opacity: 0.16 } : undefined,
      lineStyle: { width: 2 },
      barMaxWidth: 14,
      data: points.map((point) => [point.timestamp, Number(seriesValue(point, item.key).toFixed(4))]),
      markLine: markLines.length && title.includes('Response') ? { symbol: 'none', data: markLines } : undefined
    }))
  }
}

function breakdownOption(points: DurationBreakdownPoint[]): Record<string, unknown> {
  const metrics: Array<{ key: keyof Omit<DurationBreakdownPoint, 'timestamp'>; label: string; color: string }> = [
    { key: 'blocked', label: 'Blocked', color: '#60a5fa' },
    { key: 'connecting', label: 'Connecting', color: '#2dd4bf' },
    { key: 'tls', label: 'TLS', color: '#a78bfa' },
    { key: 'sending', label: 'Sending', color: '#f59e0b' },
    { key: 'waiting', label: 'Waiting', color: '#f87171' },
    { key: 'receiving', label: 'Receiving', color: '#34d399' }
  ]
  return {
    animation: false,
    backgroundColor: 'transparent',
    color: metrics.map((item) => item.color),
    tooltip: { trigger: 'axis' },
    legend: { top: 0, textStyle: { color: axisTextColor.value } },
    toolbox: { right: 8, feature: { dataZoom: { yAxisIndex: 'none' }, restore: {}, brush: { type: ['lineX', 'clear'] } } },
    grid: { left: 58, right: 24, top: 48, bottom: 56 },
    xAxis: { type: 'time', axisLabel: { color: axisTextColor.value }, splitLine: { show: false } },
    yAxis: { type: 'value', name: 'ms', axisLabel: { color: axisTextColor.value }, splitLine: { lineStyle: { color: gridColor.value } } },
    dataZoom: [{ type: 'inside' }, { type: 'slider', height: 20, bottom: 18 }],
    series: metrics.map((item) => ({
      name: item.label,
      type: 'line',
      stack: 'duration',
      symbol: 'none',
      areaStyle: { opacity: 0.22 },
      data: points.map((point) => [point.timestamp, Number(point[item.key].toFixed(3))])
    }))
  }
}

function histogramOption(bins: HistogramBin[]): Record<string, unknown> {
  return {
    animation: false,
    backgroundColor: 'transparent',
    tooltip: { trigger: 'axis' },
    grid: { left: 58, right: 18, top: 24, bottom: 64 },
    xAxis: { type: 'category', data: bins.map((bin) => bin.label), axisLabel: { color: axisTextColor.value, rotate: 35 } },
    yAxis: { type: 'value', axisLabel: { color: axisTextColor.value }, splitLine: { lineStyle: { color: gridColor.value } } },
    dataZoom: [{ type: 'inside' }, { type: 'slider', height: 20, bottom: 18 }],
    series: [{ name: 'Requests', type: 'bar', itemStyle: { color: '#2dd4bf' }, data: bins.map((bin) => bin.count) }]
  }
}

function statusOption(statusCodes: Record<string, number>): Record<string, unknown> {
  return {
    animation: false,
    backgroundColor: 'transparent',
    tooltip: { trigger: 'item' },
    legend: { bottom: 0, textStyle: { color: axisTextColor.value } },
    series: [
      {
        type: 'pie',
        radius: ['42%', '70%'],
        center: ['50%', '45%'],
        label: { color: axisTextColor.value },
        data: Object.entries(statusCodes).map(([name, value]) => ({ name, value }))
      }
    ]
  }
}

const axisTextColor = computed(() => (props.theme === 'dark' ? '#c7c7c7' : '#44403c'))
const gridColor = computed(() => (props.theme === 'dark' ? 'rgba(199, 199, 199, .14)' : 'rgba(68, 64, 60, .16)'))

const responseTimeOption = computed(() =>
  timeSeriesOption(
    'Response Time',
    replayedResponseTime.value,
    [
      { name: 'avg', key: 'avg', color: '#2dd4bf' },
      { name: 'p95', key: 'p95', color: '#f59e0b' },
      { name: 'p99', key: 'p99', color: '#f87171' }
    ],
    'ms',
    props.report.thresholds
  )
)
const rpsOption = computed(() => timeSeriesOption('RPS', replayedRps.value, [{ name: 'req/s', key: 'avg', color: '#60a5fa', type: 'bar' }], 'req/s'))
const vusOption = computed(() => timeSeriesOption('VUs', replayedVus.value, [{ name: 'active VUs', key: 'avg', color: '#34d399', type: 'lineArea' }], 'VU'))
const errorOption = computed(() => timeSeriesOption('Error Rate', replayedErrorRate.value, [{ name: 'failed', key: 'rate', color: '#f87171', type: 'lineArea' }], 'ratio'))
const throughputOption = computed(() => timeSeriesOption('Throughput', replayedThroughput.value, [{ name: 'bytes/s', key: 'avg', color: '#a78bfa', type: 'bar' }], 'B/s'))
const iterationOption = computed(() => timeSeriesOption('Iteration Duration', replayedIterationDuration.value, [{ name: 'avg', key: 'avg', color: '#f59e0b' }], 'ms'))
const durationBreakdownOption = computed(() => breakdownOption(replayedDurationBreakdown.value))
const histogramChartOption = computed(() => histogramOption(props.report.histogram))
const statusChartOption = computed(() => statusOption(props.report.statusCodes))

function seriesValue(point: TimeSeriesPoint, key: 'avg' | 'p95' | 'p99' | 'sum' | 'rate'): number {
  return key === 'rate' ? (point.rate ?? 0) : point[key]
}

async function exportJson(): Promise<void> {
  const blob = new Blob([JSON.stringify(props.report, null, 2)], { type: 'application/json' })
  downloadBlob(blob, `${props.report.file.name.replace(/\.json$/i, '')}-processed.json`)
}

async function exportPng(): Promise<void> {
  if (!dashboardRef.value) return
  exporting.value = true
  try {
    const { default: html2canvas } = await import('html2canvas')
    const canvas = await html2canvas(dashboardRef.value, { backgroundColor: null, scale: 2 })
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (blob) downloadBlob(blob, `${props.report.file.name.replace(/\.json$/i, '')}-dashboard.png`)
  } finally {
    exporting.value = false
  }
}

async function exportPdf(): Promise<void> {
  if (!dashboardRef.value) return
  exporting.value = true
  try {
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')])
    const canvas = await html2canvas(dashboardRef.value, { backgroundColor: props.theme === 'dark' ? '#171717' : '#f7f3ed', scale: 1.5 })
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'px', format: [canvas.width, canvas.height + 72] })
    pdf.setFontSize(24)
    pdf.text(`K6 Report Viewer - ${props.report.file.name}`, 32, 38)
    pdf.setFontSize(14)
    pdf.text(`Generated ${new Date().toLocaleString()}`, 32, 60)
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 72, canvas.width, canvas.height)
    pdf.save(`${props.report.file.name.replace(/\.json$/i, '')}-dashboard.pdf`)
  } finally {
    exporting.value = false
  }
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  URL.revokeObjectURL(url)
}

function browseForFile(): void {
  fileInputRef.value?.click()
}

function onFileInput(event: Event): void {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (file) emit('fileSelected', file)
  target.value = ''
}

function firstTimestamp(): number | null {
  const candidates = [
    props.report.timeseries.responseTime[0]?.timestamp,
    props.report.timeseries.rps[0]?.timestamp,
    props.report.timeseries.vus[0]?.timestamp,
    props.report.timeseries.errorRate[0]?.timestamp
  ].filter((value): value is number => Number.isFinite(value))
  return candidates.length ? Math.min(...candidates) : null
}

function lastTimestamp(): number | null {
  const series = [
    props.report.timeseries.responseTime,
    props.report.timeseries.rps,
    props.report.timeseries.vus,
    props.report.timeseries.errorRate,
    props.report.timeseries.throughput,
    props.report.timeseries.iterationDuration
  ]
  const candidates = series
    .map((points) => points.at(-1)?.timestamp)
    .filter((value): value is number => Number.isFinite(value))
  return candidates.length ? Math.max(...candidates) : null
}

function replayFilter<T extends { timestamp: number }>(points: T[]): T[] {
  if (!replaying.value) return points
  const cutoff = replayCurrentTime.value
  if (cutoff === null) return points
  return points.filter((point) => point.timestamp <= cutoff)
}

function startReplay(): void {
  if (!replayReady.value) return
  stopReplay(false)
  replaying.value = true
  replayProgress.value = 0
  replayStartedAt = performance.now()
  replayFrame = requestAnimationFrame(tickReplay)
}

function stopReplay(showFullData = true): void {
  if (replayFrame !== null) {
    cancelAnimationFrame(replayFrame)
    replayFrame = null
  }
  replaying.value = false
  if (showFullData) replayProgress.value = 1
}

function tickReplay(now: number): void {
  const elapsed = now - replayStartedAt
  replayProgress.value = Math.min(1, elapsed / REPLAY_WALL_CLOCK_MS)
  if (replayProgress.value < 1 && replaying.value) {
    replayFrame = requestAnimationFrame(tickReplay)
    return
  }
  stopReplay(true)
}

watch(() => props.report.generatedAt, () => {
  stopReplay(true)
})

onBeforeUnmount(() => {
  stopReplay(false)
})
</script>

<template>
  <div class="dashboard-shell">
    <header class="topbar">
      <a class="brand" href="#overview" aria-label="K6 Report Viewer home">
        <span>K6</span>
        Report Viewer
      </a>
      <div class="file-meta">
        <strong>{{ report.file.name }}</strong>
        <span>{{ formatBytes(report.file.size) }}</span>
      </div>
      <nav aria-label="Dashboard sections">
        <a href="#overview">Overview</a>
        <a href="#charts">Charts</a>
        <a href="#endpoints">Endpoints</a>
        <a href="#thresholds">Thresholds</a>
        <a href="#raw">Raw Data</a>
      </nav>
      <div class="topbar-actions">
        <button type="button" class="secondary" @click="emit('toggleTheme')">{{ theme === 'dark' ? 'Light' : 'Dark' }}</button>
        <button type="button" class="secondary" @click="browseForFile">Open JSON</button>
        <input ref="fileInputRef" class="sr-only" type="file" accept=".json,application/json" @change="onFileInput" />
        <button v-if="!replaying" type="button" class="secondary" :disabled="!replayReady" @click="startReplay">Replay</button>
        <button v-else type="button" class="secondary" @click="stopReplay(true)">Stop Replay</button>
        <a class="secondary button-link" href="http://127.0.0.1:5665/" target="_blank" rel="noreferrer">XK6 Dashboard</a>
        <div class="export-menu">
          <button type="button" class="primary" :disabled="exporting">Export</button>
          <div class="export-list">
            <button type="button" @click="exportPdf">PDF</button>
            <button type="button" @click="exportPng">PNG</button>
            <button type="button" @click="exportJson">JSON</button>
          </div>
        </div>
        <button type="button" class="secondary" @click="emit('reset')">New File</button>
      </div>
    </header>

    <main ref="dashboardRef" class="dashboard">
      <section v-if="replaying" class="replay-panel" aria-live="polite">
        <div>
          <strong>Replaying report</strong>
          <span>{{ replayCurrentTime === null ? 'Preparing timeline' : formatDateTime(replayCurrentTime) }}</span>
        </div>
        <div class="replay-track" aria-label="Replay progress">
          <div class="replay-fill" :style="{ width: `${replayProgress * 100}%` }"></div>
        </div>
        <span>{{ formatPercent(replayProgress, 0) }}</span>
      </section>

      <section id="overview" class="overview-grid">
        <KpiCard label="Execution Date" :value="formatDateTime(report.summary.startTime)" :detail="formatDuration(report.summary.durationMs)" state="neutral" />
        <KpiCard label="Total Requests" :value="formatNumber(report.summary.totalRequests)" :detail="formatRate(report.kpis.requestsPerSecond)" state="good" />
        <KpiCard label="Peak VUs" :value="formatNumber(report.summary.peakVUs)" :detail="`Max configured ${formatNumber(report.summary.maxVUs)}`" state="neutral" />
        <KpiCard label="Iterations" :value="formatNumber(report.summary.totalIterations)" :detail="`${report.summary.scenarios.length || 0} scenario(s)`" state="neutral" />
        <KpiCard label="Avg Response" :value="formatMs(report.kpis.responseTime.avg)" :detail="`median ${formatMs(report.kpis.responseTime.median)}`" :state="health(report.kpis.responseTime.avg, 750, 2000)" />
        <KpiCard label="p95 Response" :value="formatMs(report.kpis.responseTime.p95)" :detail="`p99 ${formatMs(report.kpis.responseTime.p99)}`" :state="health(report.kpis.responseTime.p95, 1000, 3000)" />
        <KpiCard label="Error Rate" :value="formatPercent(report.kpis.errorRate)" :detail="`${formatNumber(report.statusCodes['500'] ?? 0)} HTTP 500s`" :state="health(report.kpis.errorRate, 0.01, 0.05)" />
        <KpiCard label="Checks" :value="formatPercent(report.kpis.checksPassRate)" :detail="`SLA ${formatPercent(slaScore)}`" :state="health(report.kpis.checksPassRate, 0.99, 0.95, false)" />
        <KpiCard label="Throughput" :value="`${formatBytes(report.kpis.throughputBytesPerSecond)}/s`" :detail="`${formatBytes(report.summary.totalDataReceived + report.summary.totalDataSent)} total`" state="neutral" />
        <KpiCard label="Endpoints" :value="formatNumber(report.summary.endpoints.length)" :detail="report.summary.scenarios.join(', ') || 'default'" state="neutral" />
      </section>

      <section class="panel phase-panel">
        <div class="panel-header">
          <div>
            <h2>HTTP Request Phases</h2>
            <p>Average and p95 duration by K6 timing phase.</p>
          </div>
        </div>
        <div class="phase-grid">
          <div v-for="[name, phase] in phaseRows" :key="name">
            <span>{{ name }}</span>
            <strong>{{ formatMs(phase.avg) }}</strong>
            <small>p95 {{ formatMs(phase.p95) }}</small>
          </div>
        </div>
      </section>

      <section id="charts" class="charts-grid">
        <ChartPanel title="Response Time Over Time" subtitle="Average, p95, and p99 request duration" :option="responseTimeOption" :empty="report.timeseries.responseTime.length === 0" />
        <ChartPanel title="Requests Per Second" subtitle="HTTP request counter aggregated by time bucket" :option="rpsOption" :empty="report.timeseries.rps.length === 0" />
        <ChartPanel title="Active VUs" subtitle="Virtual users over time" :option="vusOption" :empty="report.timeseries.vus.length === 0" />
        <ChartPanel title="Error Rate Over Time" subtitle="Failed request ratio by time bucket" :option="errorOption" :empty="report.timeseries.errorRate.length === 0" />
        <ChartPanel title="Throughput Over Time" subtitle="Received bytes per second" :option="throughputOption" :empty="report.timeseries.throughput.length === 0" />
        <ChartPanel title="Request Duration Breakdown" subtitle="Stacked request timing phases" :option="durationBreakdownOption" :empty="report.timeseries.durationBreakdown.length === 0" />
        <ChartPanel title="Response Time Distribution" subtitle="Histogram of request durations" :option="histogramChartOption" :empty="report.histogram.length === 0" />
        <ChartPanel title="Status Code Distribution" subtitle="HTTP response statuses" :option="statusChartOption" :empty="Object.keys(report.statusCodes).length === 0" />
        <ChartPanel title="Iteration Duration" subtitle="Full iteration timing" :option="iterationOption" :empty="report.timeseries.iterationDuration.length === 0" />
      </section>

      <EndpointTable :endpoints="report.endpoints" />
      <ThresholdsPanel :thresholds="report.thresholds" />
      <RawDataPanel :rows="report.rawSample" />

      <section v-if="report.summary.warningCount || report.summary.totalRequests === 0" class="warning-band">
        <strong>Warnings</strong>
        <span v-if="report.summary.warningCount">{{ report.summary.warningCount }} malformed or incomplete lines were skipped.</span>
        <span v-if="report.summary.totalRequests === 0">No `http_reqs` points were found; this may be a non-HTTP test.</span>
      </section>
    </main>
  </div>
</template>
