<script setup lang="ts">
import type { ProgressState } from '../types'
import { formatBytes, formatDuration, formatNumber } from '../utils/format'

defineProps<{
  progress: ProgressState
}>()

const emit = defineEmits<{
  cancel: []
}>()
</script>

<template>
  <div class="overlay" role="status" aria-live="polite">
    <div class="progress-dialog">
      <div>
        <p class="eyebrow">{{ progress.stage }}</p>
        <h2>{{ progress.fileName }}</h2>
      </div>
      <div class="progress-track" aria-label="Parsing progress">
        <div class="progress-fill" :style="{ width: `${progress.percentage}%` }"></div>
      </div>
      <div class="progress-grid">
        <span>{{ formatNumber(progress.percentage, 1) }}%</span>
        <span>{{ formatNumber(progress.linesProcessed) }} lines</span>
        <span>{{ formatBytes(progress.bytesRead) }} / {{ formatBytes(progress.fileSize) }}</span>
        <span>ETA {{ progress.etaSeconds === null ? 'calculating' : formatDuration(progress.etaSeconds * 1000) }}</span>
      </div>
      <button type="button" class="secondary" @click="emit('cancel')">Cancel Import</button>
    </div>
  </div>
</template>
