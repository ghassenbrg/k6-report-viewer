<script setup lang="ts">
import type { RawRow } from '../types'

defineProps<{
  rows: RawRow[]
}>()

async function copyRow(row: RawRow): Promise<void> {
  await navigator.clipboard.writeText(JSON.stringify(row, null, 2))
}
</script>

<template>
  <section id="raw" class="panel">
    <div class="panel-header">
      <div>
        <h2>Raw Data Sample</h2>
        <p>First {{ rows.length }} parsed rows retained for inspection.</p>
      </div>
    </div>
    <div class="raw-table" role="region" aria-label="Raw data rows" tabindex="0">
      <table>
        <thead>
          <tr>
            <th>Line</th>
            <th>Type</th>
            <th>Metric</th>
            <th>Time</th>
            <th>Value</th>
            <th>Tags</th>
            <th>Copy</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.line">
            <td>{{ row.line }}</td>
            <td>{{ row.type }}</td>
            <td>{{ row.metric }}</td>
            <td>{{ row.time }}</td>
            <td>{{ row.value }}</td>
            <td><code>{{ JSON.stringify(row.tags) }}</code></td>
            <td><button type="button" class="text-button" @click="copyRow(row)">Copy</button></td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
