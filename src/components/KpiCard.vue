<script setup lang="ts">
defineProps<{
  label: string
  value: string
  detail?: string
  state?: 'good' | 'warn' | 'bad' | 'neutral'
}>()
</script>

<template>
  <article class="metric-card" :class="state ?? 'neutral'">
    <div>
      <p>{{ label }}</p>
      <strong>{{ value }}</strong>
    </div>
    <span v-if="detail">{{ detail }}</span>
  </article>
</template>
