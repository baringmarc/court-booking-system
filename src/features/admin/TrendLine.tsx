/**
 * T40.4: a small trend line under a headline number (hand-drawn SVG, no chart library). The caption is visible and the
 * image's name lists every value, so the line is never the only way to read the trend.
 */
export function TrendLine({ label, values, format }: { label: string; values: number[]; format: (n: number) => string }) {
  const max = Math.max(0, ...values)
  const min = Math.min(0, ...values)
  const span = max - min
  const y = (v: number) => (span > 0 ? 28 - ((v - min) / span) * 26 : 28)
  const points = values.length > 1
    ? values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(2)},${y(v).toFixed(2)}`).join(' ')
    : `0,${y(values[0] ?? 0).toFixed(2)} 100,${y(values[0] ?? 0).toFixed(2)}`
  return (
    <div className="trend">
      <svg className="trend-line" viewBox="0 0 100 30" preserveAspectRatio="none" role="img"
        aria-label={`${label}: ${values.map(format).join(', ')}`}>
        <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"
          strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <p className="small muted trend-label">{label}</p>
    </div>
  )
}
