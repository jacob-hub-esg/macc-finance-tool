# MACC + Project Finance

An interactive **marginal abatement cost curve** tied to project-level financial
metrics. Every decarbonisation measure is priced two ways at once — as a tonne of
CO₂e abated, and as a capital project a CFO can rank.

> **[▶ Live demo](https://YOUR-USERNAME.github.io/macc-finance-tool/)**
> _(replace with your Pages URL once deployed)_

## What it does

- Builds a true MACC waterfall: bars ordered cheapest-first, **width = annual
  abatement**, **height = cost of abatement (€/tCO₂e)**.
- Computes per measure: **simple payback, NPV** (at two discount rates), **IRR,
  LCOE, LCOA**.
- Colours every measure against an adjustable **EU ETS allowance price** — so you
  can see at a glance which abatement is cheaper than buying your way out.
- Everything recomputes live as you edit inputs, add, or remove measures.

## Method

- **Net capex** = capex − subsidy (e.g. Transizione 5.0).
- **LCOA** = (net capex × capital-recovery factor + O&M − energy saving) ÷ annual
  abatement. Negative means the measure pays for itself.
- **NPV / IRR** use the net annual cash flow (saving − O&M) over each measure's
  life; **payback** is simple (undiscounted).
- **LCOE** = annualised cost ÷ energy delivered, and is only truly meaningful for
  measures that generate or substitute energy (PV, heat recovery).

Assumes level annual savings (no energy-price escalation or degradation) — the
appropriate simplification for a first-pass MACC.

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build to /dist
```

Built with React + Vite. The chart is hand-drawn SVG (no charting library), so a
MACC's variable-width bars render correctly.

## Notes

The seeded figures are illustrative for an electric-arc-furnace steelmaker.
Replace them with real plant data to use it in earnest.
