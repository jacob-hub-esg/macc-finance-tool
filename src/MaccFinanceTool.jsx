import { useState, useMemo, useRef } from "react";

/* ------------------------------------------------------------------ *
 *  MACC + Project Finance
 *  An abatement-cost curve tied to project-level financial metrics.
 *  All figures illustrative — overwrite the seeded measures with your
 *  own (e.g. the Ferretti EAF case) to make it real.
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

const num = (v, d = 0) =>
  v == null || !isFinite(v)
    ? "—"
    : v.toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d });

const pct = (v) => (v == null || !isFinite(v) ? "—" : (v * 100).toFixed(1) + "%");

const yrs = (v) => (v == null || !isFinite(v) ? "—" : v.toFixed(1) + "y");

/* ---------- colour logic keyed to the carbon price ---------- */

const SAVE = "#12A594";   // net saving (LCOA < 0)
const UNDER = "#E0A22B";  // costs money but cheaper than allowances
const OVER = "#C0432E";   // more expensive than buying allowances

const barColour = (lcoa, carbon) => {
  if (lcoa == null) return "#8A929C";
  if (lcoa < 0) return SAVE;
  if (lcoa < carbon) return UNDER;
  return OVER;
};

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

function MaccChart({ rows, carbon, hovered, setHovered }) {
  const wrapRef = useRef(null);
  const [tip, setTip] = useState(null);

  const W = 960, H = 460;
  const M = { t: 28, r: 24, b: 64, l: 78 };
  const plotW = W - M.l - M.r;
  const plotH = H - M.t - M.b;

  const totalAbate = rows.reduce((s, d) => s + (d.abate || 0), 0) || 1;

  const lcoas = rows.map((d) => d.lcoa).filter((v) => v != null && isFinite(v));
  let yMax = Math.max(carbon * 1.15, ...lcoas, 0);
  let yMin = Math.min(0, ...lcoas);
  const pad = (yMax - yMin) * 0.08 || 50;
  yMax += pad; yMin -= pad;

  const x = (t) => M.l + (t / totalAbate) * plotW;
  const y = (v) => M.t + (1 - (v - yMin) / (yMax - yMin)) * plotH;

  // y gridline ticks
  const step = niceStep((yMax - yMin) / 6);
  const ticks = [];
  for (let v = Math.ceil(yMin / step) * step; v <= yMax; v += step) ticks.push(v);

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

  return (
    <div ref={wrapRef} style={{ position: "relative", width: "100%" }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", display: "block" }}
           role="img" aria-label="Marginal abatement cost curve">
        {/* y gridlines + labels */}
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)}
                  stroke={v === 0 ? "#4A5563" : "#232C38"} strokeWidth={v === 0 ? 1.5 : 1} />
            <text x={M.l - 10} y={y(v) + 4} textAnchor="end"
                  className="mono" fill="#8A929C" fontSize="12">{num(v)}</text>
          </g>
        ))}

        {/* bars */}
        {bars.map((b, i) => {
          const active = hovered === b.d.id;
          return (
            <rect key={i} x={b.x0 + 0.5} y={b.yTop} width={Math.max(0, b.w - 1)} height={b.h}
                  fill={barColour(b.lcoa, carbon)} opacity={active ? 1 : 0.9}
                  stroke={active ? "#F4F6F8" : "none"} strokeWidth={active ? 1.5 : 0}
                  style={{ cursor: "pointer", transition: "opacity .12s" }}
                  onMouseEnter={(e) => { setHovered(b.d.id); moveTip(e); }}
                  onMouseMove={moveTip}
                  onMouseLeave={() => { setHovered(null); setTip(null); }} />
          );

          function moveTip(e) {
            const r = wrapRef.current.getBoundingClientRect();
            setTip({ id: b.d.id, x: e.clientX - r.left, y: e.clientY - r.top });
          }
        })}

        {/* carbon price reference line */}
        <line x1={M.l} x2={W - M.r} y1={y(carbon)} y2={y(carbon)}
              stroke="#E4C441" strokeWidth="1.5" strokeDasharray="6 4" />
        <text x={W - M.r} y={y(carbon) - 8} textAnchor="end" className="mono"
              fill="#E4C441" fontSize="12">ETS ≈ {eur(carbon)}/t</text>

        {/* axis titles */}
        <text x={M.l + plotW / 2} y={H - 18} textAnchor="middle" fill="#B8C0CA"
              fontSize="12.5" className="eyebrow">CUMULATIVE ABATEMENT — tCO₂e / yr →</text>
        <text transform={`translate(20 ${M.t + plotH / 2}) rotate(-90)`} textAnchor="middle"
              fill="#B8C0CA" fontSize="12.5" className="eyebrow">COST OF ABATEMENT — €/tCO₂e</text>
      </svg>

      {tip && (() => {
        const r = rows.find((d) => d.id === tip.id);
        if (!r) return null;
        const left = Math.min(tip.x + 14, (wrapRef.current?.clientWidth || 0) - 210);
        return (
          <div className="tip" style={{ left, top: tip.y + 14 }}>
            <div className="tip-name">{r.name}</div>
            <Row k="Abatement" v={`${num(r.abate)} tCO₂e/yr`} />
            <Row k="Cost of abatement" v={`${eur(r.lcoa)}/t`} hi={barColour(r.lcoa, carbon)} />
            <Row k="Net capex" v={eur(r.netCapex)} />
            <Row k="Payback" v={yrs(r.payback)} />
            <Row k="IRR" v={pct(r.irr)} />
          </div>
        );
      })()}
    </div>
  );
}

const Row = ({ k, v, hi }) => (
  <div className="tip-row">
    <span>{k}</span>
    <span className="mono" style={{ color: hi || "#E7EBEF" }}>{v}</span>
  </div>
);

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const n = raw / p;
  return (n >= 5 ? 5 : n >= 2 ? 2 : 1) * p;
}

/* ---------- editable input cell ---------- */

const NumCell = ({ value, onChange, w = 90, prefix }) => (
  <div className="ncell" style={{ width: w }}>
    {prefix && <span className="pre">{prefix}</span>}
    <input type="number" value={value}
           onChange={(e) => onChange(e.target.value === "" ? 0 : +e.target.value)}
           className="mono" />
  </div>
);

/* ---------- app ---------- */

export default function App() {
  const [measures, setMeasures] = useState(SEED);
  const [r1, setR1] = useState(8);
  const [r2, setR2] = useState(6);
  const [carbon, setCarbon] = useState(75);
  const [hovered, setHovered] = useState(null);

  const rows = useMemo(() => {
    const withMetrics = measures.map((m) => ({ ...m, ...computeMetrics(m, r1 / 100, r2 / 100) }));
    return withMetrics;
  }, [measures, r1, r2]);

  const chartRows = useMemo(
    () => [...rows].filter((d) => d.abate > 0).sort((a, b) => (a.lcoa ?? 1e9) - (b.lcoa ?? 1e9)),
    [rows]
  );

  const totals = useMemo(() => {
    const t = { capex: 0, abate: 0, npv: 0 };
    rows.forEach((d) => { t.capex += d.netCapex; t.abate += d.abate || 0; t.npv += d.npv || 0; });
    // portfolio weighted-average LCOA across positive-abatement measures
    const costSum = chartRows.reduce((s, d) => s + (d.lcoa ?? 0) * (d.abate || 0), 0);
    t.wavgLcoa = t.abate ? costSum / chartRows.reduce((s, d) => s + (d.abate || 0), 0) : null;
    t.underLine = chartRows.filter((d) => (d.lcoa ?? 1e9) < carbon).reduce((s, d) => s + d.abate, 0);
    return t;
  }, [rows, chartRows, carbon]);

  const upd = (id, key, v) =>
    setMeasures((ms) => ms.map((m) => (m.id === id ? { ...m, [key]: v } : m)));
  const updName = (id, v) => upd(id, "name", v);
  const add = () => setMeasures((ms) => [...ms, BLANK()]);
  const del = (id) => setMeasures((ms) => ms.filter((m) => m.id !== id));

  return (
    <div className="app">
      <style>{CSS}</style>

      <header className="head">
        <div>
          <div className="eyebrow" style={{ color: SAVE }}>DECARBONISATION · CAPITAL ALLOCATION</div>
          <h1>MACC + Project Finance</h1>
          <p className="sub">
            Every measure priced two ways at once: as a tonne of CO₂e abated, and as a capital
            project a CFO can rank. Bars are ordered cheapest-first; width is annual abatement,
            height is cost per tonne. Everything below the dashed line abates carbon for less than
            an ETS allowance costs.
          </p>
        </div>
      </header>

      <section className="globals">
        <Ctl label="Discount rate" val={r1} set={setR1} suf="%" />
        <Ctl label="Sensitivity rate" val={r2} set={setR2} suf="%" />
        <Ctl label="Carbon price" val={carbon} set={setCarbon} pre="€" step={5} />
        <div className="spacer" />
        <div className="kpi">
          <span className="eyebrow">PORTFOLIO ABATEMENT</span>
          <strong className="mono">{num(totals.abate)} <em>tCO₂e/yr</em></strong>
        </div>
        <div className="kpi">
          <span className="eyebrow">NET CAPEX</span>
          <strong className="mono">{eur(totals.capex)}</strong>
        </div>
        <div className="kpi">
          <span className="eyebrow">PORTFOLIO NPV @ {r1}%</span>
          <strong className="mono" style={{ color: totals.npv >= 0 ? SAVE : OVER }}>{eur(totals.npv)}</strong>
        </div>
        <div className="kpi">
          <span className="eyebrow">CHEAPER THAN ETS</span>
          <strong className="mono">{num(totals.underLine)} <em>tCO₂e/yr</em></strong>
        </div>
      </section>

      <section className="panel">
        <MaccChart rows={chartRows} carbon={carbon} hovered={hovered} setHovered={setHovered} />
        <div className="legend">
          <Lg c={SAVE} t="Net saving (LCOA < 0)" />
          <Lg c={UNDER} t={`Costs money, < ETS price`} />
          <Lg c={OVER} t="Above ETS price" />
        </div>
      </section>

      <section className="tablewrap">
        <table>
          <thead>
            <tr>
              <th className="l">Measure</th>
              <th>Capex</th><th>Subsidy</th><th>Energy<span>MWh/yr</span></th>
              <th>Saving<span>€/yr</span></th><th>O&M<span>€/yr</span></th>
              <th>Abate<span>tCO₂e/yr</span></th><th>Life<span>yr</span></th>
              <th className="sep">Payback</th><th>NPV @{r1}%</th><th>NPV @{r2}%</th>
              <th>IRR</th><th>LCOE<span>€/MWh</span></th><th>LCOA<span>€/t</span></th><th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.id} className={hovered === d.id ? "on" : ""}
                  onMouseEnter={() => setHovered(d.id)} onMouseLeave={() => setHovered(null)}>
                <td className="l">
                  <input className="name" value={d.name} onChange={(e) => updName(d.id, e.target.value)} />
                </td>
                <td><NumCell value={d.capex} onChange={(v) => upd(d.id, "capex", v)} w={104} prefix="€" /></td>
                <td><NumCell value={d.subsidy} onChange={(v) => upd(d.id, "subsidy", v)} w={96} prefix="€" /></td>
                <td><NumCell value={d.energy} onChange={(v) => upd(d.id, "energy", v)} w={78} /></td>
                <td><NumCell value={d.saving} onChange={(v) => upd(d.id, "saving", v)} w={96} prefix="€" /></td>
                <td><NumCell value={d.opex} onChange={(v) => upd(d.id, "opex", v)} w={78} prefix="€" /></td>
                <td><NumCell value={d.abate} onChange={(v) => upd(d.id, "abate", v)} w={70} /></td>
                <td><NumCell value={d.life} onChange={(v) => upd(d.id, "life", v)} w={54} /></td>
                <td className="sep mono r">{yrs(d.payback)}</td>
                <td className="mono r" style={{ color: d.npv >= 0 ? SAVE : OVER }}>{eur(d.npv)}</td>
                <td className="mono r dim">{eur(d.npv2)}</td>
                <td className="mono r">{pct(d.irr)}</td>
                <td className="mono r dim">{d.lcoe == null ? "—" : eur(d.lcoe)}</td>
                <td className="mono r" style={{ color: barColour(d.lcoa, carbon), fontWeight: 600 }}>
                  {d.lcoa == null ? "—" : eur(d.lcoa)}
                </td>
                <td><button className="del" onClick={() => del(d.id)} aria-label="Remove measure">×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="add" onClick={add}>+ Add measure</button>
      </section>

      <footer className="foot">
        <p>
          <strong>Method.</strong> Net capex = capex − subsidy. LCOA = (net capex × capital-recovery
          factor + O&M − energy saving) ÷ annual abatement; negative means the measure pays for itself.
          NPV and IRR use the net annual cash flow (saving − O&M) over each measure's life; payback is
          simple (undiscounted). LCOE = annualised cost ÷ energy, and is only truly meaningful for
          measures that generate or substitute energy (PV, heat recovery) — treat it as indicative for
          pure efficiency measures.
        </p>
        <p className="dim">
          Seeded figures are illustrative for an EAF steelmaker. Replace them with your real Ferretti
          numbers to turn this into a portfolio piece.
        </p>
      </footer>
    </div>
  );
}

const Ctl = ({ label, val, set, pre, suf, step = 0.5 }) => (
  <label className="ctl">
    <span className="eyebrow">{label}</span>
    <div className="ncell wide">
      {pre && <span className="pre">{pre}</span>}
      <input type="number" step={step} value={val} className="mono"
             onChange={(e) => set(e.target.value === "" ? 0 : +e.target.value)} />
      {suf && <span className="suf">{suf}</span>}
    </div>
  </label>
);

const Lg = ({ c, t }) => (
  <span className="lg"><i style={{ background: c }} />{t}</span>
);

/* ---------- styles ---------- */

const CSS = `
.app{
  --ink:#0F1620; --panel:#141C27; --line:#232C38;
  --bg:#EEF0F2; --card:#FFFFFF; --text:#1A222C; --muted:#5A6470; --dim:#98A0AA;
  background:var(--bg); color:var(--text);
  font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Helvetica,Arial,sans-serif;
  padding:28px; max-width:1240px; margin:0 auto; line-height:1.5;
}
.mono{ font-family:ui-monospace,"SF Mono","JetBrains Mono",Menlo,Consolas,monospace;
  font-variant-numeric:tabular-nums; }
.eyebrow{ font-size:10.5px; letter-spacing:.14em; font-weight:600; text-transform:uppercase; color:var(--muted); }
.head h1{ font-size:30px; font-weight:680; letter-spacing:-.02em; margin:6px 0 8px; line-height:1.05; }
.head .sub{ color:var(--muted); font-size:14px; max-width:760px; margin:0; }

.globals{ display:flex; align-items:flex-end; gap:14px; flex-wrap:wrap;
  margin:22px 0 18px; padding:16px 18px; background:var(--card);
  border:1px solid #E1E4E8; border-radius:14px; }
.globals .spacer{ flex:1 1 24px; }
.ctl{ display:flex; flex-direction:column; gap:6px; }
.kpi{ display:flex; flex-direction:column; gap:3px; min-width:120px; }
.kpi strong{ font-size:16px; font-weight:600; }
.kpi em{ font-style:normal; font-size:11px; color:var(--dim); }

.ncell{ display:flex; align-items:center; gap:2px; background:#F4F6F8;
  border:1px solid #DDE1E6; border-radius:8px; padding:0 8px; height:34px; }
.ncell.wide{ height:36px; min-width:96px; }
.ncell:focus-within{ border-color:#12A594; box-shadow:0 0 0 3px rgba(18,165,148,.15); }
.ncell .pre,.ncell .suf{ color:var(--dim); font-size:13px; }
.ncell input{ border:0; background:transparent; outline:none; width:100%;
  font-size:13.5px; color:var(--text); text-align:right; padding:0; }

.panel{ background:var(--ink); border-radius:16px; padding:18px 18px 14px;
  margin-bottom:20px; box-shadow:0 1px 3px rgba(15,22,32,.16); }
.panel .legend{ display:flex; gap:20px; flex-wrap:wrap; padding:6px 8px 2px; }
.lg{ display:flex; align-items:center; gap:7px; color:#AEB6C0; font-size:12px; }
.lg i{ width:12px; height:12px; border-radius:3px; display:inline-block; }
.eyebrow{}

.tip{ position:absolute; pointer-events:none; z-index:5; width:196px;
  background:#0B1119; border:1px solid #2A3542; border-radius:10px; padding:10px 11px;
  box-shadow:0 8px 24px rgba(0,0,0,.4); }
.tip-name{ color:#F4F6F8; font-size:12.5px; font-weight:600; margin-bottom:7px; letter-spacing:-.01em; }
.tip-row{ display:flex; justify-content:space-between; gap:10px; font-size:11.5px;
  color:#8A929C; padding:2px 0; }

.tablewrap{ background:var(--card); border:1px solid #E1E4E8; border-radius:14px;
  padding:6px 6px 14px; overflow-x:auto; }
table{ border-collapse:collapse; width:100%; min-width:1120px; }
th,td{ padding:7px 8px; text-align:center; }
th{ font-size:10.5px; letter-spacing:.05em; text-transform:uppercase; color:var(--muted);
  font-weight:600; border-bottom:1.5px solid #E1E4E8; vertical-align:bottom; }
th span{ display:block; font-size:9px; letter-spacing:.03em; color:var(--dim); font-weight:500; }
th.l,td.l{ text-align:left; }
th.sep,td.sep{ border-left:1.5px solid #E1E4E8; }
td{ border-bottom:1px solid #F0F2F4; font-size:13px; }
td.r{ text-align:right; }
td.dim{ color:var(--dim); }
tr.on td{ background:#F6FBFA; }
.name{ border:0; background:transparent; font-size:13.5px; font-weight:500; color:var(--text);
  width:190px; padding:6px 6px; border-radius:6px; outline:none; }
.name:focus{ background:#F4F6F8; }
.del{ border:0; background:transparent; color:var(--dim); font-size:18px; cursor:pointer;
  width:26px; height:26px; border-radius:6px; line-height:1; }
.del:hover{ background:#FBEBE8; color:var(--OVER,#C0432E); }
.add{ margin:12px 6px 4px; border:1px dashed #C4CAD1; background:transparent; color:var(--muted);
  padding:9px 16px; border-radius:9px; font-size:13px; cursor:pointer; font-weight:500; }
.add:hover{ border-color:#12A594; color:#0E7C6B; background:#F2FAF9; }

.foot{ margin-top:20px; color:var(--muted); font-size:12.5px; max-width:900px; }
.foot p{ margin:0 0 8px; }
.foot .dim{ color:var(--dim); }
.foot strong{ color:var(--text); }

@media (prefers-reduced-motion: reduce){ *{ transition:none !important; } }
`;
