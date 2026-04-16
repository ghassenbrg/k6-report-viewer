import type { StatSummary } from '../types'

export function emptyStats(): StatSummary {
  return {
    avg: 0,
    min: 0,
    max: 0,
    median: 0,
    p90: 0,
    p95: 0,
    p99: 0,
    count: 0
  }
}

export function percentile(sortedValues: number[], percentileValue: number): number {
  if (sortedValues.length === 0) return 0
  if (sortedValues.length === 1) return sortedValues[0] ?? 0
  const rank = (percentileValue / 100) * (sortedValues.length - 1)
  const lower = Math.floor(rank)
  const upper = Math.ceil(rank)
  const weight = rank - lower
  const lowValue = sortedValues[lower] ?? 0
  const highValue = sortedValues[upper] ?? lowValue
  return lowValue + (highValue - lowValue) * weight
}

export function summarize(values: number[]): StatSummary {
  if (values.length === 0) return emptyStats()
  const sorted = [...values].sort((a, b) => a - b)
  const sum = values.reduce((total, value) => total + value, 0)
  return {
    avg: sum / values.length,
    min: sorted[0] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
    median: percentile(sorted, 50),
    p90: percentile(sorted, 90),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    count: values.length
  }
}

export function compare(actual: number, operator: string, threshold: number): boolean {
  switch (operator) {
    case '<':
      return actual < threshold
    case '<=':
      return actual <= threshold
    case '>':
      return actual > threshold
    case '>=':
      return actual >= threshold
    case '==':
      return actual === threshold
    case '!=':
      return actual !== threshold
    default:
      return false
  }
}
