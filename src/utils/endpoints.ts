export function normalizeEndpointName(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return 'unknown'

  try {
    const url = new URL(trimmed)
    return `${url.origin}${url.pathname}`
  } catch {
    // Continue below for relative paths or custom K6 request names.
  }

  if (trimmed.startsWith('/')) {
    try {
      const url = new URL(trimmed, 'https://k6.local')
      return url.pathname
    } catch {
      // Fall through to delimiter stripping.
    }
  }

  return trimmed.split(/[?#]/, 1)[0] || trimmed
}
