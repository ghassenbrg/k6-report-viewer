export function formatNumber(value: number, maximumFractionDigits = 0): string {
  if (!Number.isFinite(value)) return 'N/A'
  return new Intl.NumberFormat(undefined, { maximumFractionDigits }).format(value)
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return 'N/A'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  return `${formatNumber(value, value >= 10 || index === 0 ? 0 : 1)} ${units[index]}`
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s'
  const totalSeconds = Math.round(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`
  if (minutes > 0) return `${minutes}m ${seconds}s`
  return `${seconds}s`
}

export function formatMs(value: number): string {
  if (!Number.isFinite(value)) return 'N/A'
  if (value >= 1000) return `${formatNumber(value / 1000, 2)} s`
  return `${formatNumber(value, value >= 10 ? 0 : 2)} ms`
}

export function formatPercent(value: number, fractionDigits = 1): string {
  if (!Number.isFinite(value)) return 'N/A'
  return `${formatNumber(value * 100, fractionDigits)}%`
}

export function formatRate(value: number): string {
  if (!Number.isFinite(value)) return 'N/A'
  return `${formatNumber(value, value >= 10 ? 1 : 2)} req/s`
}

export function formatDateTime(value: number | null): string {
  if (!value) return 'N/A'
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'medium'
  }).format(new Date(value))
}

export function compactUrl(value: string, maxLength = 92): string {
  if (value.length <= maxLength) return value
  try {
    const url = new URL(value)
    const cleanPath = `${url.hostname}${url.pathname}`
    if (cleanPath.length <= maxLength) return cleanPath
  } catch {
    // Keep non-URL names unchanged apart from middle truncation.
  }
  const head = Math.ceil((maxLength - 3) * 0.58)
  const tail = Math.floor((maxLength - 3) * 0.42)
  return `${value.slice(0, head)}...${value.slice(-tail)}`
}
