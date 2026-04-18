<script setup lang="ts">
import { computed, ref } from 'vue'
import VChart from 'vue-echarts'
import type { EndpointStats } from '../types'
import { compactUrl, formatMs, formatNumber, formatPercent } from '../utils/format'

const props = defineProps<{
  endpoints: EndpointStats[]
}>()

type SortKey = 'requestCount' | 'avg' | 'p95' | 'p99' | 'min' | 'max' | 'errorRate' | 'avgTTFB'
type SortDirection = 'asc' | 'desc'
type FilterKey = 'all' | 'scenario' | 'group' | 'method' | 'status'

const search = ref('')
const sortKey = ref<SortKey>('requestCount')
const sortDirection = ref<SortDirection>('desc')
const expanded = ref<string | null>(null)
const filterKey = ref<FilterKey>('all')
const filterValue = ref('all')

const filterValues = computed(() => {
  const values = new Set<string>()
  for (const endpoint of props.endpoints) {
    if (filterKey.value === 'scenario') endpoint.scenarios.forEach((value) => values.add(value))
    if (filterKey.value === 'group') endpoint.groups.forEach((value) => values.add(value || '(empty)'))
    if (filterKey.value === 'method') values.add(endpoint.method)
    if (filterKey.value === 'status') Object.keys(endpoint.statusCodes).forEach((value) => values.add(value))
  }
  return [...values].sort()
})

const filteredEndpoints = computed(() => {
  const query = search.value.trim().toLowerCase()
  return props.endpoints
    .filter((endpoint) => {
      if (query && !endpoint.name.toLowerCase().includes(query) && !endpoint.method.toLowerCase().includes(query)) {
        return false
      }
      if (filterKey.value === 'all' || filterValue.value === 'all') return true
      if (filterKey.value === 'scenario') return endpoint.scenarios.includes(filterValue.value)
      if (filterKey.value === 'group') return endpoint.groups.map((value) => value || '(empty)').includes(filterValue.value)
      if (filterKey.value === 'method') return endpoint.method === filterValue.value
      if (filterKey.value === 'status') return endpoint.statusCodes[filterValue.value] !== undefined
      return true
    })
    .sort((a, b) => {
      const direction = sortDirection.value === 'asc' ? 1 : -1
      return (numericValue(a, sortKey.value) - numericValue(b, sortKey.value)) * direction
    })
})

function setSort(key: SortKey): void {
  if (sortKey.value === key) {
    sortDirection.value = sortDirection.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    sortDirection.value = 'desc'
  }
}

function numericValue(endpoint: EndpointStats, key: SortKey): number {
  if (key === 'avg') return endpoint.duration.avg
  if (key === 'p95') return endpoint.duration.p95
  if (key === 'p99') return endpoint.duration.p99
  if (key === 'min') return endpoint.duration.min
  if (key === 'max') return endpoint.duration.max
  return endpoint[key]
}

function durationOption(endpoint: EndpointStats): Record<string, unknown> {
  return {
    animation: false,
    backgroundColor: 'transparent',
    color: ['#2dd4bf', '#f59e0b'],
    grid: { left: 52, right: 24, top: 28, bottom: 36 },
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'time', axisLabel: { color: '#9ca3af' }, splitLine: { show: false } },
    yAxis: { type: 'value', name: 'ms', axisLabel: { color: '#9ca3af' }, splitLine: { lineStyle: { color: 'rgba(156, 163, 175, .18)' } } },
    dataZoom: [{ type: 'inside' }, { type: 'slider', height: 18, bottom: 8 }],
    series: [
      {
        name: 'avg',
        type: 'line',
        smooth: true,
        symbol: 'none',
        itemStyle: { color: '#2dd4bf' },
        lineStyle: { width: 2, color: '#2dd4bf' },
        data: endpoint.timeline.map((point) => [point.timestamp, Number(point.avg.toFixed(2))])
      },
      {
        name: 'p95',
        type: 'line',
        smooth: true,
        symbol: 'none',
        itemStyle: { color: '#f59e0b' },
        lineStyle: { width: 2, color: '#f59e0b' },
        data: endpoint.timeline.map((point) => [point.timestamp, Number(point.p95.toFixed(2))])
      }
    ]
  }
}

function statusOption(endpoint: EndpointStats): Record<string, unknown> {
  return {
    animation: false,
    backgroundColor: 'transparent',
    tooltip: { trigger: 'item' },
    legend: { bottom: 0, textStyle: { color: '#9ca3af' } },
    series: [
      {
        name: 'Status',
        type: 'pie',
        radius: ['42%', '70%'],
        center: ['50%', '42%'],
        label: { color: '#9ca3af' },
        data: Object.entries(endpoint.statusCodes).map(([name, value]) => ({ name, value }))
      }
    ]
  }
}

function outcomeOption(endpoint: EndpointStats): Record<string, unknown> {
  return {
    animation: false,
    backgroundColor: 'transparent',
    tooltip: { trigger: 'item' },
    legend: { bottom: 0, textStyle: { color: '#9ca3af' } },
    series: [
      {
        name: 'Outcome',
        type: 'pie',
        radius: ['42%', '70%'],
        center: ['50%', '42%'],
        label: { color: '#9ca3af' },
        data: [
          { name: 'Success', value: endpoint.successfulRequests, itemStyle: { color: '#34d399' } },
          { name: 'Failed', value: endpoint.failedRequests, itemStyle: { color: '#f87171' } }
        ]
      }
    ]
  }
}
</script>

<template>
  <section id="endpoints" class="panel endpoint-panel">
    <div class="panel-header endpoint-header">
      <div>
        <h2>Endpoint Performance</h2>
        <p>{{ filteredEndpoints.length }} of {{ endpoints.length }} endpoint rows</p>
      </div>
      <div class="table-controls">
        <input v-model="search" type="search" placeholder="Search endpoints" aria-label="Search endpoints" />
        <select v-model="filterKey" aria-label="Group filter" @change="filterValue = 'all'">
          <option value="all">All groups</option>
          <option value="scenario">Scenario</option>
          <option value="group">Group</option>
          <option value="method">Method</option>
          <option value="status">Status</option>
        </select>
        <select v-if="filterKey !== 'all'" v-model="filterValue" aria-label="Group value">
          <option value="all">All values</option>
          <option v-for="value in filterValues" :key="value" :value="value">{{ value }}</option>
        </select>
      </div>
    </div>
    <div class="endpoint-table-wrap" role="region" aria-label="Endpoint table" tabindex="0">
      <table class="endpoint-table">
        <thead>
          <tr>
            <th>Endpoint</th>
            <th>Method</th>
            <th><button type="button" @click="setSort('requestCount')">Requests</button></th>
            <th><button type="button" @click="setSort('avg')">Avg</button></th>
            <th><button type="button" @click="setSort('p95')">p95</button></th>
            <th><button type="button" @click="setSort('p99')">p99</button></th>
            <th><button type="button" @click="setSort('min')">Min</button></th>
            <th><button type="button" @click="setSort('max')">Max</button></th>
            <th><button type="button" @click="setSort('errorRate')">Errors</button></th>
            <th><button type="button" @click="setSort('avgTTFB')">Avg TTFB</button></th>
          </tr>
        </thead>
        <tbody>
          <template v-for="endpoint in filteredEndpoints.slice(0, 300)" :key="endpoint.id">
            <tr class="endpoint-row" @click="expanded = expanded === endpoint.id ? null : endpoint.id">
              <td><button type="button" class="endpoint-name">{{ compactUrl(endpoint.name) }}</button></td>
              <td>{{ endpoint.method }}</td>
              <td>{{ formatNumber(endpoint.requestCount) }}</td>
              <td>{{ formatMs(endpoint.duration.avg) }}</td>
              <td>{{ formatMs(endpoint.duration.p95) }}</td>
              <td>{{ formatMs(endpoint.duration.p99) }}</td>
              <td>{{ formatMs(endpoint.duration.min) }}</td>
              <td>{{ formatMs(endpoint.duration.max) }}</td>
              <td>{{ formatPercent(endpoint.errorRate) }}</td>
              <td>{{ formatMs(endpoint.avgTTFB) }}</td>
            </tr>
            <tr v-if="expanded === endpoint.id" class="endpoint-detail-row">
              <td colspan="10">
                <div class="endpoint-detail">
                  <div>
                    <strong>{{ endpoint.method }} {{ endpoint.name }}</strong>
                    <span>
                      Status codes: {{ Object.entries(endpoint.statusCodes).map(([code, count]) => `${code}: ${count}`).join(', ') || 'N/A' }}
                      · Success {{ formatNumber(endpoint.successfulRequests) }}
                      · Failed {{ formatNumber(endpoint.failedRequests) }}
                    </span>
                  </div>
                  <div class="endpoint-detail-charts">
                    <div class="endpoint-chart-block">
                      <h3>Duration</h3>
                      <VChart class="detail-chart" :option="durationOption(endpoint)" autoresize />
                    </div>
                    <div class="endpoint-chart-block">
                      <h3>Status Responses</h3>
                      <VChart class="detail-chart" :option="statusOption(endpoint)" autoresize />
                    </div>
                    <div class="endpoint-chart-block">
                      <h3>Success And Failed</h3>
                      <VChart class="detail-chart" :option="outcomeOption(endpoint)" autoresize />
                    </div>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
    <p v-if="filteredEndpoints.length > 300" class="table-note">
      Showing the first 300 matching endpoints. Narrow the search to inspect additional rows.
    </p>
  </section>
</template>
