<script setup lang="ts">
import type { ThresholdResult } from '../types'
import { formatMs, formatNumber, formatPercent } from '../utils/format'

defineProps<{
  thresholds: ThresholdResult[]
}>()

function formatThresholdValue(threshold: ThresholdResult): string {
  if (threshold.metric.includes('duration') || threshold.metric.includes('waiting')) {
    return formatMs(threshold.actualValue)
  }
  if (threshold.expression.includes('rate')) return formatPercent(threshold.actualValue)
  return formatNumber(threshold.actualValue, 2)
}
</script>

<template>
  <section id="thresholds" class="panel">
    <div class="panel-header">
      <div>
        <h2>Thresholds</h2>
        <p>{{ thresholds.length }} evaluated SLA rule{{ thresholds.length === 1 ? '' : 's' }}</p>
      </div>
    </div>
    <div v-if="thresholds.length === 0" class="empty-chart">
      No threshold definitions were present in the metric metadata.
    </div>
    <div v-else class="threshold-list">
      <article v-for="threshold in thresholds" :key="`${threshold.metric}-${threshold.expression}`" class="threshold-row">
        <span class="status-pill" :class="threshold.passed ? 'good' : 'bad'">
          {{ threshold.passed ? 'PASS' : 'FAIL' }}
        </span>
        <div>
          <strong>{{ threshold.metric }}</strong>
          <span>{{ threshold.expression }}</span>
        </div>
        <span class="threshold-actual">Actual {{ formatThresholdValue(threshold) }}</span>
      </article>
    </div>
  </section>
</template>
