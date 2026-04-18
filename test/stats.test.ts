import { describe, expect, it } from 'vitest'
import { endpointGroupId, normalizeEndpointName } from '../src/utils/endpoints'
import { compare, percentile, summarize } from '../src/utils/stats'

describe('statistics helpers', () => {
  it('computes interpolated percentiles and summaries', () => {
    const stats = summarize([10, 20, 30, 40, 50])

    expect(stats.avg).toBe(30)
    expect(stats.min).toBe(10)
    expect(stats.max).toBe(50)
    expect(stats.median).toBe(30)
    expect(stats.p90).toBe(46)
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5)
  })

  it('evaluates threshold operators', () => {
    expect(compare(99, '<', 100)).toBe(true)
    expect(compare(100, '<=', 100)).toBe(true)
    expect(compare(0.99, '>=', 0.95)).toBe(true)
    expect(compare(2, '!=', 2)).toBe(false)
  })

  it('normalizes endpoint URLs for aggregation', () => {
    expect(normalizeEndpointName('https://example.com/login?k6_trace_id=one')).toBe('https://example.com/login')
    expect(normalizeEndpointName('https://example.com/login?k6_trace_id=two')).toBe('https://example.com/login')
    expect(normalizeEndpointName('/api/search?q=abc#top')).toBe('/api/search')
    expect(endpointGroupId('https://example.com/login?id=1', 'GET')).not.toBe(endpointGroupId('https://example.com/login?id=2', 'POST'))
  })
})
