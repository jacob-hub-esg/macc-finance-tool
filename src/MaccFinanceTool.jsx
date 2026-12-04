import { useState, useMemo, useRef, useEffect } from "react";

/* ------------------------------------------------------------------ *
 *  MACC + Project Finance
 *  An abatement-cost curve tied to project-level financial metrics.
 *  All figures illustrative — overwrite the seeded measures with your
 *  own plant data to make it real.
 * ------------------------------------------------------------------ */

/* ---------- finance engine ---------- */

// Capital recovery factor: annualises an upfront capex over its life.
const crf = (r, T) => (r === 0 ? 1 / T : (r * (1 + r) ** T) / ((1 + r) ** T - 1));

// NPV of a level annuity A received for T years, minus upfront cost C0.
const projectNPV = (C0, A, r, T) => {
  if (r === 0) return -C0 + A * T;
  return -C0 + A * (1 - (1 + r) ** -T) / r;
};

// IRR by bisection on the (−C0, A, A, …, A) cash-flow stream.
const irr = (C0, A, T) => {
  if (A <= 0) return null;            // never pays back → no positive IRR
  const npvAt = (r) => projectNPV(C0, A, r, T);
  let lo = -0.99, hi = 10;
  if (npvAt(lo) * npvAt(hi) > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const v = npvAt(mid);
    if (Math.abs(v) < 1e-6) return mid;
    if (npvAt(lo) * v < 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
};

// Everything the tool computes for one measure at a given discount rate.
function computeMetrics(m, r, r2) {
  const netCapex = Math.max(0, m.capex - m.subsidy);
  const annualCash = m.saving - m.opex;               // net €/yr cash flow
  const annualisedCost = netCapex * crf(r, m.life) + m.opex; // €/yr, gross of savings

  const payback = annualCash > 0 ? netCapex / annualCash : null;
  const npv = projectNPV(netCapex, annualCash, r, m.life);
  const npv2 = projectNPV(netCapex, annualCash, r2, m.life);
  const rate = irr(netCapex, annualCash, m.life);

  // Cost per unit of energy delivered/saved (most meaningful for generation).
  const lcoe = m.energy > 0 ? annualisedCost / m.energy : null;
  // Cost per tonne abated — the MACC y-axis. Negative = net saving.
  const lcoa = m.abate > 0 ? (annualisedCost - m.saving) / m.abate : null;

  return { netCapex, annualCash, payback, npv, npv2, irr: rate, lcoe, lcoa };
}

/* ---------- formatting ---------- */

const eur = (v, d = 0) =>
  v == null || !isFinite(v)
    ? "—"
    : (v < 0 ? "−" : "") +
      "€" +
      Math.abs(v).toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d });

// Compact euros for prose: €4.9M, €350k.
const eurShort = (v) => {
  if (v == null || !isFinite(v)) return "—";
  const s = v < 0 ? "−" : "";
  const a = Math.abs(v);
  if (a >= 1e6) return `${s}€${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${s}€${Math.round(a / 1e3)}k`;
  return `${s}€${Math.round(a)}`;
};

const num = (v, d = 0) =>
  v == null || !isFinite(v)
    ? "—"
    : v.toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d });

const pct = (v) => (v == null || !isFinite(v) ? "—" : (v * 100).toFixed(1) + "%");

const yrs = (v) => (v == null || !isFinite(v) ? "—" : v.toFixed(1) + " y");

/* ---------- colour logic keyed to the carbon price ---------- */

const SAVE = "#0E8A6A";   // net saving (LCOA < 0)
const UNDER = "#D4951B";  // costs money but cheaper than allowances
const OVER = "#C33F2D";   // more expensive than buying allowances
const ETS = "#2945C9";    // the carbon-price line and its handle

const barColour = (lcoa, carbon) => {
  if (lcoa == null) return "#9AA3A8";
  if (lcoa < 0) return SAVE;
  if (lcoa < carbon) return UNDER;
  return OVER;
};

/* ---------- motion helpers ---------- */

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Eases a number towards its target so totals glide instead of jumping.
function useTween(target, ms = 600, startFrom = 0) {
  const [value, setValue] = useState(prefersReducedMotion() ? target : startFrom);
  const current = useRef(prefersReducedMotion() ? target : startFrom);
  const frame = useRef(0);

  useEffect(() => {
    if (target == null || !isFinite(target) || prefersReducedMotion()) {
      current.current = target;
      setValue(target);
      return;
    }
    const from = isFinite(current.current) ? current.current : target;
    const t0 = performance.now();
    cancelAnimationFrame(frame.current);
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      current.current = from + (target - from) * e;
      setValue(current.current);
      if (k < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [target, ms]);

  return value;
}

/* ---------- seed data: illustrative EAF steelmaker ---------- */

const SEED = [
  { id: 1, name: "Compressed-air leak programme", capex: 25000, subsidy: 0, energy: 900, saving: 135000, opex: 5000, abate: 220, life: 10 },
  { id: 2, name: "LED lighting retrofit", capex: 60000, subsidy: 0, energy: 400, saving: 60000, opex: 0, abate: 98, life: 12 },
  { id: 3, name: "VFDs on fume-extraction fans", capex: 180000, subsidy: 40000, energy: 1200, saving: 165000, opex: 3000, abate: 290, life: 12 },
  { id: 4, name: "EAF off-gas heat recovery", capex: 1200000, subsidy: 250000, energy: 3000, saving: 260000, opex: 40000, abate: 620, life: 15 },
  { id: 5, name: "Rooftop PV, 2 MWp", capex: 1700000, subsidy: 300000, energy: 2300, saving: 320000, opex: 20000, abate: 560, life: 25 },
  { id: 6, name: "Electric ladle preheating", capex: 900000, subsidy: 200000, energy: 0, saving: 90000, opex: 20000, abate: 1400, life: 15 },
  { id: 7, name: "High-efficiency transformer", capex: 220000, subsidy: 45000, energy: 700, saving: 95000, opex: 0, abate: 170, life: 20 },
  { id: 8, name: "Green-H₂ burner trial", capex: 2500000, subsidy: 400000, energy: 0, saving: 40000, opex: 120000, abate: 800, life: 15 },
];

const BLANK = () => ({
  id: Date.now() + Math.random(),
  name: "New measure",
  capex: 100000, subsidy: 0, energy: 0, saving: 20000, opex: 0, abate: 100, life: 15,
});

/* ---------- the MACC chart (custom SVG) ---------- */

const W = 1000, H = 480;
const M = { t: 30, r: 112, b: 62, l: 74 };
const plotW = W - M.l - M.r;
const plotH = H - M.t - M.b;

function naturalDomain(rows, carbon) {
  const lcoas = rows.map((d) => d.lcoa).filter((v) => v != null && isFinite(v));
  let yMax = Math.max(carbon * 1.15, ...lcoas, 0);
  let yMin = Math.min(0, ...lcoas);
  const pad = (yMax - yMin) * 0.08 || 50;
  return { yMin: yMin - pad, yMax: yMax + pad };
}

function MaccChart({ rows, rank, carbon, setCarbon, hovered, setHovered }) {
  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const [tip, setTip] = useState(null);
  const [frozen, setFrozen] = useState(null);   // scale held still while dragging
  const dragging = frozen != null;

  const { yMin, yMax } = frozen || naturalDomain(rows, carbon);
  const totalAbate = rows.reduce((s, d) => s + (d.abate || 0), 0) || 1;

  const x = (t) => M.l + (t / totalAbate) * plotW;
  const y = (v) => M.t + (1 - (v - yMin) / (yMax - yMin)) * plotH;

  const step = niceStep((yMax - yMin) / 6);
  const ticks = [];
  for (let v = Math.ceil(yMin / step) * step; v <= yMax; v += step) ticks.push(v);

  const xStep = niceStep(totalAbate / 6);
  const xTicks = [];
  for (let v = 0; v <= totalAbate + 1e-9; v += xStep) xTicks.push(v);

  let cum = 0;
  const bars = rows.map((d) => {
    const w = ((d.abate || 0) / totalAbate) * plotW;
    const x0 = x(cum);
    cum += d.abate || 0;
    const lcoa = d.lcoa ?? 0;
    const yTop = y(Math.max(0, lcoa));
    const yBot = y(Math.min(0, lcoa));
    return { d, x0, w, yTop, h: Math.max(1, yBot - yTop), lcoa };
  });

  /* dragging the carbon-price line */
  const svgY = (clientY) => {
    const svg = svgRef.current;
    const pt = svg.createSVGPoint();
    pt.x = 0; pt.y = clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse()).y;
  };
  const setFromPointer = (e, dom) => {
    const { yMin: a, yMax: b } = dom;
    const py = svgY(e.clientY);
    const v = a + (1 - (py - M.t) / plotH) * (b - a);
    setCarbon(Math.round(Math.min(Math.max(v, 0), b)));
  };
  const startDrag = (e) => {
    e.preventDefault();
    const dom = { yMin, yMax };
    setFrozen(dom);
    setTip(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    setFromPointer(e, dom);
  };
  const onDrag = (e) => { if (dragging) setFromPointer(e, frozen); };
  const endDrag = () => setFrozen(null);
  const onKey = (e) => {
    const big = e.shiftKey ? 10 : 1;
    if (e.key === "ArrowUp" || e.key === "ArrowRight") { e.preventDefault(); setCarbon((c) => c + big); }
    if (e.key === "ArrowDown" || e.key === "ArrowLeft") { e.preventDefault(); setCarbon((c) => Math.max(0, c - big)); }
  };

  const cy = y(carbon);
  const moveTip = (id) => (e) => {
    if (dragging) return;
    const r = wrapRef.current.getBoundingClientRect();
    setTip({ id, x: e.clientX - r.left, y: e.clientY - r.top });
  };

  return (
    <div ref={wrapRef} className={"chart" + (dragging ? " is-dragging" : "")}>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} role="img"
           aria-label="Marginal abatement cost curve. Bars are ordered from cheapest to most expensive per tonne.">
        {/* y gridlines + labels */}
        {ticks.map((v) => (
          <g key={v} className="grid">
            <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)}
                  className={v === 0 ? "zero" : ""} />
            <text x={M.l - 12} y={y(v) + 4} textAnchor="end">{num(v)}</text>
          </g>
        ))}
        {xTicks.map((v) => (
          <text key={v} className="xtick" x={x(v)} y={M.t + plotH + 22} textAnchor="middle">{num(v)}</text>
        ))}

        {/* bars */}
        <g>
          {bars.map((b, i) => {
            const active = hovered === b.d.id;
            const faded = hovered != null && !active;
            const labelY = b.lcoa >= 0 ? b.yTop - 8 : b.yTop + b.h + 17;
            return (
              <g key={b.d.id} className="bar"
                 style={{ animationDelay: `${120 + i * 75}ms`,
                          transformOrigin: b.lcoa >= 0 ? "center bottom" : "center top" }}>
                <rect style={{ x: b.x0 + 1, y: b.yTop, width: Math.max(0, b.w - 2), height: b.h,
                               fill: barColour(b.lcoa, carbon), opacity: faded ? 0.32 : 1 }}
                      rx="2"
                      className={active ? "on" : ""}
                      onMouseEnter={(e) => { setHovered(b.d.id); moveTip(b.d.id)(e); }}
                      onMouseMove={moveTip(b.d.id)}
                      onMouseLeave={() => { setHovered(null); setTip(null); }} />
                {b.w > 18 && (
                  <text className="rank" textAnchor="middle"
                        style={{ transform: `translate(${b.x0 + b.w / 2}px, ${labelY}px)`,
                                 opacity: faded ? 0.35 : 1 }}>
                    {rank[b.d.id]}
                  </text>
                )}
              </g>
            );
          })}
        </g>

        {/* carbon-price line: drag it, or focus it and use the arrow keys */}
        <g className="ets" tabIndex={0} role="slider"
           aria-label="Carbon price, euros per tonne"
           aria-valuemin={0} aria-valuenow={carbon} aria-valuetext={`${eur(carbon)} per tonne`}
           onKeyDown={onKey}
           onPointerDown={startDrag} onPointerMove={onDrag}
           onPointerUp={endDrag} onPointerCancel={endDrag}
           style={{ transform: `translateY(${cy}px)` }}>
          <rect className="ets-hit" x={M.l} y={-12} width={plotW + M.r - 4} height={24} />
          <line x1={M.l} x2={W - M.r} y1={0} y2={0} />
          <g className="ets-handle" transform={`translate(${W - M.r + 8} 0)`}>
            <rect x={0} y={-15} width={96} height={30} rx={15} />
            <path d="M14 -4 l4 -4 l4 4 M14 4 l4 4 l4 -4" />
            <text x={30} y={5}>{eur(carbon)}/t</text>
          </g>
        </g>

        {/* axis titles */}
        <text className="axis" x={M.l + plotW / 2} y={H - 12} textAnchor="middle">
          Cumulative abatement (tCO₂e per year)
        </text>
        <text className="axis" transform={`translate(18 ${M.t + plotH / 2}) rotate(-90)`} textAnchor="middle">
          Cost of abatement (€ per tCO₂e)
        </text>
      </svg>

      {tip && (() => {
        const r = rows.find((d) => d.id === tip.id);
        if (!r) return null;
        const wrapW = wrapRef.current?.clientWidth || 0;
        const left = Math.max(4, Math.min(tip.x + 16, wrapW - 236));
        return (
          <div className="tip" style={{ left, top: tip.y + 16 }}>
            <div className="tip-name"><b>{rank[r.id]}</b>{r.name}</div>
            <TipRow k="Abatement" v={`${num(r.abate)} t/yr`} />
            <TipRow k="Cost per tonne" v={`${eur(r.lcoa)}/t`} hi={barColour(r.lcoa, carbon)} />
            <TipRow k="Net capex" v={eur(r.netCapex)} />
            <TipRow k="Payback" v={yrs(r.payback)} />
            <TipRow k="IRR" v={pct(r.irr)} />
          </div>
        );
      })()}
    </div>
  );
}

const TipRow = ({ k, v, hi }) => (
  <div className="tip-row">
    <span>{k}</span>
    <span className="num" style={hi ? { color: hi } : undefined}>{v}</span>
  </div>
);

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const n = raw / p;
  return (n >= 5 ? 5 : n >= 2 ? 2 : 1) * p;
}

/* ---------- inputs ---------- */

// Shows 1,200,000 while reading; plain digits while typing.
function NumCell({ value, onChange, label, w = 80 }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const commit = (txt) => {
    const v = parseFloat(String(txt).replace(/[^0-9.\-]/g, ""));
    onChange(isFinite(v) ? v : 0);
  };
  return (
    <input className="ncell num" inputMode="decimal" aria-label={label} style={{ width: w }}
           value={editing ? draft : num(value)}
           onFocus={(e) => { setEditing(true); setDraft(String(value)); requestAnimationFrame(() => e.target.select()); }}
           onChange={(e) => { setDraft(e.target.value); commit(e.target.value); }}
           onBlur={() => setEditing(false)}
           onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
  );
}

const Slider = ({ label, hint, value, set, min, max, step, format }) => (
  <div className="slider">
    <div className="slider-top">
      <label htmlFor={`s-${label}`}>{label}</label>
      <output className="num">{format(value)}</output>
    </div>
    <input id={`s-${label}`} type="range" min={min} max={max} step={step} value={value}
           onChange={(e) => set(+e.target.value)}
           style={{ "--fill": `${((Math.min(value, max) - min) / (max - min)) * 100}%` }} />
    {hint && <div className="slider-hint">{hint}</div>}
  </div>
);

/* ---------- app ---------- */

export default function App() {
  const [measures, setMeasures] = useState(SEED);
  const [r1, setR1] = useState(8);
  const [r2, setR2] = useState(6);
  const [carbon, setCarbon] = useState(75);
  const [hovered, setHovered] = useState(null);
  const [fresh, setFresh] = useState(null);
  const nameRefs = useRef({});

  const rows = useMemo(
    () => measures.map((m) => ({ ...m, ...computeMetrics(m, r1 / 100, r2 / 100) })),
    [measures, r1, r2]
  );

  const chartRows = useMemo(
    () => [...rows].filter((d) => d.abate > 0).sort((a, b) => (a.lcoa ?? 1e9) - (b.lcoa ?? 1e9)),
    [rows]
  );

  // Position on the curve, cheapest first — shown on the bars and in the table.
  const rank = useMemo(() => {
    const r = {};
    chartRows.forEach((d, i) => { r[d.id] = i + 1; });
    return r;
  }, [chartRows]);

  const totals = useMemo(() => {
    const t = { capex: 0, abate: 0, npv: 0 };
    rows.forEach((d) => { t.capex += d.netCapex; t.abate += d.abate || 0; t.npv += d.npv || 0; });
    t.underLine = chartRows.filter((d) => (d.lcoa ?? 1e9) < carbon).reduce((s, d) => s + d.abate, 0);
    t.saving = chartRows.filter((d) => (d.lcoa ?? 1e9) < 0).length;
    return t;
  }, [rows, chartRows, carbon]);

  const capexT = useTween(totals.capex);
  const abateT = useTween(totals.abate);
  const underT = useTween(totals.underLine);
  const npvT = useTween(totals.npv);
  const share = totals.abate ? Math.round((totals.underLine / totals.abate) * 100) : 0;

  const upd = (id, key, v) =>
    setMeasures((ms) => ms.map((m) => (m.id === id ? { ...m, [key]: v } : m)));
  const add = () => {
    const m = BLANK();
    setMeasures((ms) => [...ms, m]);
    setFresh(m.id);
  };
  const del = (id) => setMeasures((ms) => ms.filter((m) => m.id !== id));

  useEffect(() => {
    if (fresh == null) return;
    const el = nameRefs.current[fresh];
    if (el) { el.focus(); el.select(); }
    const t = setTimeout(() => setFresh(null), 1600);
    return () => clearTimeout(t);
  }, [fresh]);

  return (
    <div className="app">
      <style>{CSS}</style>

      <header className="head">
        <div className="title">
          <h1>MACC + project finance</h1>
          <p className="lede">
            Ranks decarbonisation measures by what each tonne of CO₂ costs to abate, and by the
            return each one earns as a capital project. Every figure in the table is editable.
          </p>
        </div>
        <a className="byline" href="https://www.joathamjacob.com" target="_blank" rel="noreferrer">
          Built by Joatham Jacob
        </a>
      </header>

      <section className="story" aria-live="polite">
        <p>
          These {rows.length} measures need <b className="num">{eurShort(capexT)}</b> after subsidies
          and cut <b className="num">{num(abateT)} t</b> of CO₂e a year.{" "}
          <b className="num" style={{ color: ETS }}>{num(underT)} t</b> of that ({share}%) costs less
          than buying allowances at <b className="num" style={{ color: ETS }}>{eur(carbon)}/t</b>,
          and the portfolio NPV at {r1}% is{" "}
          <b className="num" style={{ color: totals.npv >= 0 ? SAVE : OVER }}>{eurShort(npvT)}</b>.
        </p>
      </section>

      <section className="controls" aria-label="Assumptions">
        <Slider label="Carbon price" value={carbon} set={setCarbon} min={0} max={250} step={1}
                format={(v) => `${eur(v)}/t`} hint="Or drag the blue line on the chart" />
        <Slider label="Discount rate" value={r1} set={setR1} min={0} max={20} step={0.5}
                format={(v) => `${v}%`} />
        <Slider label="Sensitivity rate" value={r2} set={setR2} min={0} max={20} step={0.5}
                format={(v) => `${v}%`} hint="Second NPV column" />
      </section>

      <section className="plot">
        <div className="chart-scroll">
          <MaccChart rows={chartRows} rank={rank} carbon={carbon} setCarbon={setCarbon}
                     hovered={hovered} setHovered={setHovered} />
        </div>
        <div className="legend">
          <Lg c={SAVE} t="Saves money over its life" />
          <Lg c={UNDER} t="Costs less than allowances" />
          <Lg c={OVER} t="Costs more than allowances" />
          <span className="legend-note">Bar width is tonnes abated a year; height is cost per tonne.</span>
        </div>
      </section>

      <section className="sheet">
        <div className="sheet-head">
          <h2>Measures</h2>
          <button className="add" onClick={add}>Add measure</button>
        </div>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th className="c" title="Position on the curve, cheapest first">#</th>
                <th className="l">Measure</th>
                <th>Cost per t<span>€/tCO₂e</span></th>
                <th>NPV<span>at {r1}%</span></th><th>NPV<span>at {r2}%</span></th>
                <th>IRR</th><th>Payback</th><th>LCOE<span>€/MWh</span></th>
                <th className="sep">Capex<span>€</span></th><th>Subsidy<span>€</span></th>
                <th>Saving<span>€/yr</span></th><th>O&amp;M<span>€/yr</span></th>
                <th>Energy<span>MWh/yr</span></th><th>Abatement<span>t/yr</span></th>
                <th>Life<span>years</span></th><th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}
                    className={(hovered === d.id ? "on " : "") + (fresh === d.id ? "fresh" : "")}
                    onMouseEnter={() => setHovered(d.id)} onMouseLeave={() => setHovered(null)}>
                  <td className="c">
                    <span className="chip" style={{ background: barColour(d.lcoa, carbon) }}>
                      {rank[d.id] ?? "–"}
                    </span>
                  </td>
                  <td className="l">
                    <input className="name" value={d.name} title={d.name} aria-label="Measure name"
                           ref={(el) => { nameRefs.current[d.id] = el; }}
                           onChange={(e) => upd(d.id, "name", e.target.value)} />
                  </td>
                  <td className="num strong" style={{ color: barColour(d.lcoa, carbon) }}>
                    {d.lcoa == null ? "—" : eur(d.lcoa)}
                  </td>
                  <td className="num" style={{ color: d.npv >= 0 ? SAVE : OVER }}>{eur(d.npv)}</td>
                  <td className="num dim">{eur(d.npv2)}</td>
                  <td className="num">{pct(d.irr)}</td>
                  <td className="num">{yrs(d.payback)}</td>
                  <td className="num dim">{d.lcoe == null ? "—" : eur(d.lcoe)}</td>
                  <td className="sep in"><NumCell label="Capex" value={d.capex} onChange={(v) => upd(d.id, "capex", v)} w={90} /></td>
                  <td className="in"><NumCell label="Subsidy" value={d.subsidy} onChange={(v) => upd(d.id, "subsidy", v)} w={80} /></td>
                  <td className="in"><NumCell label="Annual saving" value={d.saving} onChange={(v) => upd(d.id, "saving", v)} w={80} /></td>
                  <td className="in"><NumCell label="Annual O&M" value={d.opex} onChange={(v) => upd(d.id, "opex", v)} w={80} /></td>
                  <td className="in"><NumCell label="Energy" value={d.energy} onChange={(v) => upd(d.id, "energy", v)} w={66} /></td>
                  <td className="in"><NumCell label="Abatement" value={d.abate} onChange={(v) => upd(d.id, "abate", v)} w={66} /></td>
                  <td className="in"><NumCell label="Life" value={d.life} onChange={(v) => upd(d.id, "life", v)} w={50} /></td>
                  <td>
                    <button className="del" onClick={() => del(d.id)} aria-label={`Remove ${d.name}`}>×</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <footer className="foot">
        <p>
          <strong>Method.</strong> Net capex = capex − subsidy. Cost per tonne (LCOA) = (net capex ×
          capital-recovery factor + O&amp;M − energy saving) ÷ annual abatement; a negative value means
          the measure pays for itself. NPV and IRR use the net annual cash flow (saving − O&amp;M) over
          each measure's life; payback is simple (undiscounted). LCOE = annualised cost ÷ energy, and is
          only truly meaningful for measures that generate or substitute energy (PV, heat recovery):
          treat it as indicative for pure efficiency measures.
        </p>
        <p className="dim">
          Seeded figures are illustrative for an EAF steelmaker; all inputs are editable.
        </p>
      </footer>
    </div>
  );
}

const Lg = ({ c, t }) => (
  <span className="lg"><i style={{ background: c }} />{t}</span>
);

/* ---------- styles ---------- */

const CSS = `
@import url("https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&display=swap");

body{ margin:0; background:#EEF1EF; }
.app{
  --paper:#EEF1EF; --surface:#FFFFFF; --ink:#1A1F24; --muted:#5C676E; --dim:#8E989D;
  --rule:#D3D9D8; --soft:#E3E8E6; --ets:${ETS};
  background:var(--paper); color:var(--ink);
  font-family:"Archivo",system-ui,-apple-system,"Segoe UI",Helvetica,Arial,sans-serif;
  font-size:15px; line-height:1.5;
  max-width:1280px; margin:0 auto; padding:44px 32px 56px;
  -webkit-font-smoothing:antialiased;
}
.num{ font-variant-numeric:tabular-nums; }
.app :focus-visible{ outline:2px solid var(--ets); outline-offset:2px; }

/* header */
.head{ display:flex; justify-content:space-between; align-items:flex-start; gap:24px; }
.head h1{ font-size:clamp(34px,5.2vw,60px); font-weight:800; font-stretch:125%;
  letter-spacing:-.025em; line-height:.95; margin:0 0 16px; }
.lede{ margin:0; max-width:60ch; color:var(--muted); font-size:16px; }
.byline{ flex:none; color:var(--muted); font-size:13.5px; text-decoration:none;
  border-bottom:1px solid var(--rule); padding-bottom:2px; margin-top:10px; }
.byline:hover{ color:var(--ink); border-color:var(--ink); }

/* the live summary sentence */
.story{ margin:34px 0 26px; padding:22px 0 0; border-top:2px solid var(--ink); }
.story p{ margin:0; max-width:52ch; font-size:clamp(19px,2.2vw,25px); line-height:1.4;
  font-weight:420; letter-spacing:-.01em; }
.story b{ font-weight:700; }

/* sliders */
.controls{ display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:18px 36px; margin-bottom:12px; }
.slider-top{ display:flex; justify-content:space-between; align-items:baseline; margin-bottom:8px; }
.slider label{ font-size:13.5px; font-weight:600; }
.slider output{ font-size:15px; font-weight:700; }
.slider-hint{ font-size:12.5px; color:var(--dim); margin-top:6px; }
.slider input[type=range]{ -webkit-appearance:none; appearance:none; width:100%; height:22px;
  background:transparent; margin:0; cursor:pointer; }
.slider input[type=range]::-webkit-slider-runnable-track{ height:4px; border-radius:2px;
  background:linear-gradient(to right,var(--ink) var(--fill),var(--rule) var(--fill)); }
.slider input[type=range]::-moz-range-track{ height:4px; border-radius:2px; background:var(--rule); }
.slider input[type=range]::-moz-range-progress{ height:4px; border-radius:2px; background:var(--ink); }
.slider input[type=range]::-webkit-slider-thumb{ -webkit-appearance:none; width:18px; height:18px;
  margin-top:-7px; border-radius:50%; background:var(--surface); border:2px solid var(--ink);
  transition:transform .15s; }
.slider input[type=range]::-moz-range-thumb{ width:14px; height:14px; border-radius:50%;
  background:var(--surface); border:2px solid var(--ink); }
.slider input[type=range]:active::-webkit-slider-thumb{ transform:scale(1.2); }
.slider:first-child input[type=range]::-webkit-slider-runnable-track{
  background:linear-gradient(to right,var(--ets) var(--fill),var(--rule) var(--fill)); }
.slider:first-child input[type=range]::-moz-range-progress{ background:var(--ets); }
.slider:first-child input[type=range]::-webkit-slider-thumb{ border-color:var(--ets); }
.slider:first-child output{ color:var(--ets); }

/* chart */
.plot{ margin:8px -8px 40px; }
.chart{ position:relative; user-select:none; }
.chart svg{ width:100%; display:block; overflow:visible; font-family:inherit; }
.grid line{ stroke:var(--soft); stroke-width:1; }
.grid line.zero{ stroke:var(--ink); stroke-width:1.5; }
.grid text,.xtick{ fill:var(--dim); font-size:12.5px; font-variant-numeric:tabular-nums; }
.axis{ fill:var(--muted); font-size:13px; font-weight:500; }

.bar{ transform-box:fill-box; animation:grow .7s cubic-bezier(.2,.8,.2,1) both; }
.bar rect{ cursor:pointer;
  transition:x .5s cubic-bezier(.3,.7,.2,1), y .5s cubic-bezier(.3,.7,.2,1),
             width .5s cubic-bezier(.3,.7,.2,1), height .5s cubic-bezier(.3,.7,.2,1),
             fill .35s ease, opacity .2s ease; }
.bar rect.on{ stroke:var(--ink); stroke-width:1.5; }
.rank{ fill:var(--muted); font-size:12.5px; font-weight:700; font-variant-numeric:tabular-nums;
  transition:transform .5s cubic-bezier(.3,.7,.2,1), opacity .2s; pointer-events:none; }
@keyframes grow{ from{ transform:scaleY(0); } to{ transform:scaleY(1); } }

.ets{ cursor:ns-resize; outline:none; animation:etsIn .6s ease 1s both; }
.chart:not(.is-dragging) .ets{ transition:transform .5s cubic-bezier(.3,.7,.2,1); }
.ets-hit{ fill:transparent; }
.ets line{ stroke:var(--ets); stroke-width:2; stroke-dasharray:7 5; }
.ets-handle rect{ fill:var(--ets); transition:transform .15s; transform-box:fill-box; transform-origin:center; }
.ets-handle path{ stroke:#fff; stroke-width:1.6; fill:none; stroke-linecap:round; stroke-linejoin:round; }
.ets-handle text{ fill:#fff; font-size:13.5px; font-weight:700; font-variant-numeric:tabular-nums; }
.ets:hover .ets-handle rect,.is-dragging .ets-handle rect{ transform:scale(1.06); }
.ets:focus-visible .ets-handle rect{ stroke:var(--ink); stroke-width:2; }
@keyframes etsIn{ from{ opacity:0; } to{ opacity:1; } }

.legend{ display:flex; flex-wrap:wrap; gap:8px 22px; align-items:center; padding:10px 8px 0 74px;
  font-size:13px; color:var(--muted); }
.lg{ display:flex; align-items:center; gap:8px; }
.lg i{ width:12px; height:12px; border-radius:2px; display:inline-block; }
.legend-note{ color:var(--dim); }

.tip{ position:absolute; pointer-events:none; z-index:5; width:220px;
  background:var(--surface); border:1px solid var(--rule); border-radius:10px; padding:12px 14px;
  box-shadow:0 12px 32px -12px rgba(26,31,36,.35); animation:tipIn .14s ease-out; }
.tip-name{ font-size:14px; font-weight:700; margin-bottom:8px; line-height:1.25; display:flex; gap:8px; }
.tip-name b{ color:var(--dim); font-variant-numeric:tabular-nums; }
.tip-row{ display:flex; justify-content:space-between; gap:10px; font-size:13px; color:var(--muted); padding:2px 0; }
.tip-row .num{ color:var(--ink); font-weight:600; }
@keyframes tipIn{ from{ opacity:0; transform:translateY(4px); } to{ opacity:1; transform:none; } }

/* table */
.sheet-head{ display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; }
.sheet-head h2{ font-size:22px; font-weight:800; font-stretch:112%; letter-spacing:-.015em; margin:0; }
.add{ font:inherit; font-size:14px; font-weight:600; color:var(--surface); background:var(--ink);
  border:0; border-radius:999px; padding:9px 18px; cursor:pointer; transition:background .15s, transform .15s; }
.add:hover{ background:#000; }
.add:active{ transform:scale(.97); }
.tablewrap{ background:var(--surface); border-radius:14px; border:1px solid var(--rule); overflow-x:auto; }
table{ border-collapse:collapse; width:100%; min-width:1200px; }
th,td{ padding:8px 6px; text-align:right; white-space:nowrap; }
th{ font-size:12.5px; font-weight:600; color:var(--muted); border-bottom:1px solid var(--rule);
  vertical-align:bottom; padding-top:14px; }
th span{ display:block; font-size:11px; font-weight:400; color:var(--dim); }
th.l,td.l{ text-align:left; }
th.c,td.c{ text-align:center; width:34px; }
th.sep,td.sep{ border-left:1px solid var(--rule); }
td{ border-bottom:1px solid var(--soft); font-size:14px; transition:background .2s; }
tbody tr:last-child td{ border-bottom:0; }
td.dim{ color:var(--dim); }
td.strong{ font-weight:700; }
tr.on td{ background:#F5F8F7; }
tr.fresh td{ animation:fresh 1.6s ease-out; }
@keyframes fresh{ from{ background:#E6EBFB; } to{ background:transparent; } }
.chip{ display:inline-grid; place-items:center; min-width:22px; height:22px; border-radius:11px;
  color:#fff; font-size:12px; font-weight:700; font-variant-numeric:tabular-nums; transition:background .35s; }
.name{ font:inherit; font-size:14.5px; font-weight:600; color:var(--ink); border:0; background:transparent;
  width:206px; padding:6px 8px; border-radius:6px; text-overflow:ellipsis; }
.name:hover{ background:#F3F6F5; }
.name:focus{ background:#F3F6F5; outline:2px solid var(--ets); outline-offset:0; }
.ncell{ font:inherit; font-size:14px; font-variant-numeric:tabular-nums; color:var(--ink);
  box-sizing:border-box; text-align:right; padding:6px 8px;
  border:1px solid transparent; border-radius:6px; background:transparent; outline:none;
  transition:border-color .15s, background .15s; }
.ncell:hover{ background:#F3F6F5; }
.ncell:focus{ border-color:var(--ets); background:var(--surface); }
td.in{ padding:4px 2px; }
.del{ font:inherit; border:0; background:transparent; color:var(--dim); font-size:19px; cursor:pointer;
  width:28px; height:28px; border-radius:50%; line-height:1; transition:background .15s, color .15s; }
.del:hover{ background:#FBEAE7; color:${OVER}; }

.foot{ margin-top:36px; color:var(--muted); font-size:13.5px; max-width:72ch; }
.foot p{ margin:0 0 10px; }
.foot strong{ color:var(--ink); }
.foot .dim{ color:var(--dim); }

@media (max-width:760px){
  .app{ padding:28px 18px 40px; }
  .head{ flex-direction:column; gap:4px; }
  .byline{ margin-top:12px; }
  .controls{ grid-template-columns:1fr; }
  .legend{ padding-left:8px; }
  .plot{ margin:8px -18px 32px; }
  .chart-scroll{ overflow-x:auto; padding:0 18px; -webkit-overflow-scrolling:touch; }
  .chart{ min-width:700px; }
  .legend{ padding:10px 18px 0; }
}
@media (prefers-reduced-motion: reduce){
  .app *,.app *::before,.app *::after{ animation:none !important; transition:none !important; }
}
`;
