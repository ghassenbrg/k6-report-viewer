<script setup lang="ts">
import { ref } from 'vue'
import markUrl from '../assets/k6-mark.svg'
import { formatBytes } from '../utils/format'

const emit = defineEmits<{
  fileSelected: [file: File]
}>()

const isDragging = ref(false)
const inputRef = ref<HTMLInputElement | null>(null)

function browse(): void {
  inputRef.value?.click()
}

function onInput(event: Event): void {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (file) emit('fileSelected', file)
  target.value = ''
}

function onDrop(event: DragEvent): void {
  event.preventDefault()
  isDragging.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file) emit('fileSelected', file)
}
</script>

<template>
  <section
    class="import-surface"
    :class="{ dragging: isDragging }"
    tabindex="0"
    aria-label="Drop K6 JSON report file"
    @dragover.prevent="isDragging = true"
    @dragleave="isDragging = false"
    @drop="onDrop"
    @keydown.enter.prevent="browse"
    @keydown.space.prevent="browse"
  >
    <div class="import-copy">
      <img :src="markUrl" alt="" class="brand-image" />
      <p class="eyebrow">K6 JSONL dashboard</p>
      <h1>Drop a `k6 run --out json` file to start analysis.</h1>
      <p class="muted">
        Files stay in this browser. Streaming parsing keeps the interface responsive for large reports.
      </p>
      <div class="actions">
        <button type="button" class="primary" @click="browse">Browse JSON File</button>
        <span>.json files, up to 500 MB+</span>
      </div>
      <input ref="inputRef" class="sr-only" type="file" accept=".json,application/json" @change="onInput" />
    </div>
    <div class="import-facts" aria-label="Import capabilities">
      <div>
        <strong>Client-only</strong>
        <span>No upload step</span>
      </div>
      <div>
        <strong>{{ formatBytes(500 * 1024 * 1024) }}+</strong>
        <span>Streaming target</span>
      </div>
      <div>
        <strong>JSONL</strong>
        <span>Metric and Point lines</span>
      </div>
    </div>
  </section>
</template>
