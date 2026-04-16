<script setup lang="ts">
import { ref } from 'vue'
import VChart from 'vue-echarts'

const props = defineProps<{
  title: string
  subtitle?: string
  option: Record<string, unknown>
  empty?: boolean
}>()

type ChartRef = {
  getDataURL: (options?: Record<string, unknown>) => string
}

const chartRef = ref<ChartRef | null>(null)

function downloadPng(): void {
  if (!chartRef.value) return
  const dataUrl = chartRef.value.getDataURL({ pixelRatio: 2, backgroundColor: 'transparent' })
  const anchor = document.createElement('a')
  anchor.href = dataUrl
  anchor.download = `${props.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`
  anchor.click()
}
</script>

<template>
  <section class="panel chart-panel">
    <div class="panel-header">
      <div>
        <h2>{{ title }}</h2>
        <p v-if="subtitle">{{ subtitle }}</p>
      </div>
      <button type="button" class="icon-button" :disabled="empty" aria-label="Download chart PNG" @click="downloadPng">
        PNG
      </button>
    </div>
    <div v-if="empty" class="empty-chart">No data points found for this metric.</div>
    <VChart v-else ref="chartRef" class="chart" :option="option" group="k6-report-viewer" autoresize />
  </section>
</template>
