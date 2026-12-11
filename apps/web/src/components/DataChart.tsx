import type { ChartSpec } from "../api";

/**
 * Grafik SVG sederhana tanpa library tambahan. Angka datang dari server (dibangun dari
 * database), komponen ini hanya menggambar. Arahkan kursor ke titik/batang untuk nilai persis.
 */
const COLORS = ["#0e7490", "#c2410c", "#4d7c0f", "#7c3aed"];
const W = 560;
const H = 220;
const PAD = { left: 64, right: 12, top: 12, bottom: 44 };

const rupiah = (n: number) => "Rp" + n.toLocaleString("id-ID", { maximumFractionDigits: 0 });
const short = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 1 })} M`
  : n >= 1e6 ? `${(n / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 2 })} jt`
  : n >= 1e3 ? `${(n / 1e3).toLocaleString("id-ID", { maximumFractionDigits: 0 })} rb`
  : String(n);

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v)!;
}

export function DataChart({ spec }: { spec: ChartSpec }) {
  const n = spec.x.length;
  if (n === 0) return null;
  const max = niceMax(Math.max(...spec.series.flatMap((s) => s.values)));
  const iw = W - PAD.left - PAD.right;
  const ih = H - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + ih - (v / max) * ih;
  const step = iw / n;
  const cx = (i: number) => PAD.left + step * i + step / 2;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const every = Math.max(1, Math.ceil(n / 8)); // label tanggal maksimal ~8
  const barW = Math.max(2, (step * 0.8) / spec.series.length);

  return (
    <figure style={{ margin: "6px 0", maxWidth: W }}>
      <figcaption className="small muted">
        {spec.title} · grafik {spec.type === "bar" ? "batang" : "garis"} · sumber: database
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={spec.title} style={{ fontSize: 10 }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="#e5e7eb" />
            <text x={PAD.left - 6} y={y(t) + 3} textAnchor="end" fill="#6b7280">{short(t)}</text>
          </g>
        ))}
        {spec.x.map((d, i) =>
          i % every === 0 ? (
            <text key={d} x={cx(i)} y={H - PAD.bottom + 14} textAnchor="middle" fill="#6b7280">{d.slice(5)}</text>
          ) : null,
        )}
        <text x={PAD.left + iw / 2} y={H - 6} textAnchor="middle" fill="#374151">{spec.xLabel}</text>
        {spec.series.map((s, si) => {
          const color = COLORS[si % COLORS.length];
          if (spec.type === "bar") {
            return s.values.map((v, i) => (
              <rect key={`${si}-${i}`} x={cx(i) - (barW * spec.series.length) / 2 + si * barW} y={y(v)} width={barW - 1} height={PAD.top + ih - y(v)} fill={color}>
                <title>{`${spec.x[i]} · ${s.name}: ${rupiah(v)}`}</title>
              </rect>
            ));
          }
          const pts = s.values.map((v, i) => `${cx(i)},${y(v)}`).join(" ");
          return (
            <g key={s.name}>
              <polyline points={pts} fill="none" stroke={color} strokeWidth={2} />
              {s.values.map((v, i) => (
                <circle key={i} cx={cx(i)} cy={y(v)} r={3} fill={color}>
                  <title>{`${spec.x[i]} · ${s.name}: ${rupiah(v)}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="small" style={{ display: "flex", gap: 12 }}>
        {spec.series.map((s, si) => (
          <span key={s.name}>
            <span style={{ display: "inline-block", width: 10, height: 10, background: COLORS[si % COLORS.length], marginRight: 4 }} />
            {s.name}
          </span>
        ))}
        <span className="muted">{spec.yLabel}</span>
      </div>
    </figure>
  );
}
