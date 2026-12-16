// Inline SVG bar charts, no library. Colours come from CSS variables, so both themes work.
// Every chart is role="img" with a title; the caller renders a data table under it.

export type Bar = { label: string; value: number; display: string };

const W = 360;

export function VBarChart({ id, title, bars, height = 200 }: { id: string; title: string; bars: readonly Bar[]; height?: number }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  const top = 18;
  const bottom = 22;
  const plotH = height - top - bottom;
  const slot = W / Math.max(1, bars.length);
  const bw = Math.max(6, Math.min(34, slot * 0.62));
  return (
    <svg className="chart" viewBox={"0 0 " + W + " " + height} role="img" aria-labelledby={id + "-t"} data-testid={id}>
      <title id={id + "-t"}>{title}</title>
      <line className="grid" x1={0} x2={W} y1={top + plotH + 0.5} y2={top + plotH + 0.5} />
      <line className="grid" x1={0} x2={W} y1={top + plotH / 2} y2={top + plotH / 2} strokeDasharray="3 4" />
      {bars.map((b, i) => {
        const h = b.value > 0 ? Math.max(2, (b.value / max) * plotH) : 0;
        const cx = slot * i + slot / 2;
        return (
          <g key={i}>
            <rect className="bar" x={cx - bw / 2} y={top + plotH - h} width={bw} height={h} rx={3} />
            {b.value > 0 && bars.length <= 8 ? (
              <text className="value" x={cx} y={top + plotH - h - 4} textAnchor="middle">
                {b.display}
              </text>
            ) : null}
            <text x={cx} y={height - 6} textAnchor="middle">
              {b.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function HBarChart({ id, title, bars }: { id: string; title: string; bars: readonly Bar[] }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  const row = 34;
  const height = Math.max(row, bars.length * row) + 4;
  return (
    <svg className="chart" viewBox={"0 0 " + W + " " + height} role="img" aria-labelledby={id + "-t"} data-testid={id}>
      <title id={id + "-t"}>{title}</title>
      {bars.map((b, i) => {
        const y = i * row;
        const w = b.value > 0 ? Math.max(2, (b.value / max) * (W - 70)) : 0;
        const label = b.label.length > 34 ? b.label.slice(0, 33) + "…" : b.label;
        return (
          <g key={i}>
            <text x={0} y={y + 12}>
              {label}
            </text>
            <rect className="bar-alt" x={0} y={y + 17} width={w} height={12} rx={3} />
            <text className="value" x={w + 6} y={y + 28}>
              {b.display}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
