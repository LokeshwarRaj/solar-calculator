import { useState, useEffect, useRef } from "react";

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAYS   = [31,28,31,30,31,30,31,31,30,31,30,31];

// ── Helpers ─────────────────────────────────────────────────────────────────
function calcYield({ ghi, capacity, pr, tariff, om, degradation }) {
  const monthly = MONTHS.map((_, i) => {
    const irr    = ghi[i] * DAYS[i];
    const energy = irr * capacity * pr;
    const rev    = energy * tariff;
    return { irr, energy, rev };
  });
  const annualEnergy = monthly.reduce((s, m) => s + m.energy, 0);
  const annualRev    = monthly.reduce((s, m) => s + m.rev,    0);
  const annualOM     = capacity * om;

  const fiveYear = Array.from({ length: 5 }, (_, i) => {
    const cap  = capacity * (1 - degradation * i);
    const e    = monthly.reduce((s, m, mi) => s + ghi[mi] * DAYS[mi] * cap * pr, 0);
    const r    = e * tariff;
    const net  = r - annualOM;
    return { year: 2025 + i, cap: +cap.toFixed(2), energy: Math.round(e), rev: Math.round(r), net: Math.round(net) };
  });

  let cum = 0;
  const monthlyFull = monthly.map((m, i) => {
    cum += m.energy;
    return { ...m, month: MONTHS[i], cum: Math.round(cum), energy: Math.round(m.energy), rev: Math.round(m.rev), irr: +m.irr.toFixed(1) };
  });

  return { monthly: monthlyFull, annualEnergy: Math.round(annualEnergy), annualRev: Math.round(annualRev), annualOM, fiveYear };
}

// Fetch GHI from NASA POWER
async function fetchGHI(lat, lon) {
  const params = new URLSearchParams({
    parameters: "ALLSKY_SFC_SW_DWN",
    community: "RE",
    longitude: lon,
    latitude: lat,
    start: "2014",
    end: "2023",
    format: "JSON",
    temporal_api: "CLIMATOLOGY",
  });
  const url = `https://power.larc.nasa.gov/api/temporal/climatology/point?${params}`;
  const res  = await fetch(url);
  if (!res.ok) throw new Error("NASA POWER API error");
  const data = await res.json();
  const raw  = data.properties.parameter.ALLSKY_SFC_SW_DWN;
  return MONTHS.map((_, i) => {
    const key = String(i + 1).padStart(2, "0");
    return raw[key] ?? raw[`ANN`] ?? 5.0;
  });
}

// ── Mini bar chart (pure SVG) ────────────────────────────────────────────────
function BarChart({ data, color = "#f59e0b", label = "kWh" }) {
  const max = Math.max(...data);
  const W = 480, H = 100, PAD = 28, BAR_W = 28, GAP = 8;
  return (
    <svg viewBox={`0 0 ${W} ${H + PAD}`} width="100%" style={{ display: "block" }}>
      {data.map((v, i) => {
        const bh   = (v / max) * H;
        const x    = i * (BAR_W + GAP) + 10;
        const y    = H - bh;
        const peak = v === max;
        return (
          <g key={i}>
            <rect x={x} y={y} width={BAR_W} height={bh}
              rx={4}
              fill={peak ? "#f59e0b" : color}
              opacity={peak ? 1 : 0.65}
            />
            <text x={x + BAR_W / 2} y={H + 14} textAnchor="middle"
              fontSize={9} fill="#94a3b8" fontFamily="monospace">
              {MONTHS[i]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// ── Tiny line spark ──────────────────────────────────────────────────────────
function Spark({ data, color = "#34d399" }) {
  const max = Math.max(...data), min = Math.min(...data);
  const W = 480, H = 60;
  const xs = data.map((_, i) => (i / (data.length - 1)) * W);
  const ys = data.map(v => H - ((v - min) / (max - min || 1)) * H * 0.85 - 5);
  const pts = xs.map((x, i) => `${x},${ys[i]}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block" }}>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
      {data.map((_, i) => (
        <circle key={i} cx={xs[i]} cy={ys[i]} r={3} fill={color} />
      ))}
    </svg>
  );
}

// ── Main App ─────────────────────────────────────────────────────────────────
export default function App() {
  const [lat,  setLat]  = useState("26.9");
  const [lon,  setLon]  = useState("75.8");
  const [cap,  setCap]  = useState(5);
  const [pr,   setPr]   = useState(0.75);
  const [tariff, setTariff] = useState(7.0);
  const [om,   setOm]   = useState(1500);
  const [deg,  setDeg]  = useState(0.005);

  const [status,  setStatus]  = useState("idle"); // idle | loading | done | error
  const [result,  setResult]  = useState(null);
  const [errMsg,  setErrMsg]  = useState("");
  const [ghiData, setGhiData] = useState(null);
  const [tab,     setTab]     = useState("monthly");

  const resultRef = useRef(null);

  async function handleCalculate() {
    const la = parseFloat(lat), lo = parseFloat(lon);
    if (isNaN(la) || isNaN(lo) || la < -90 || la > 90 || lo < -180 || lo > 180) {
      setErrMsg("Please enter valid latitude (−90 to 90) and longitude (−180 to 180).");
      setStatus("error"); return;
    }
    setStatus("loading"); setErrMsg("");
    try {
      const ghi = await fetchGHI(la, lo);
      setGhiData(ghi);
      const res = calcYield({ ghi, capacity: cap, pr, tariff, om, degradation: deg });
      setResult(res);
      setStatus("done");
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
    } catch (e) {
      setErrMsg("Could not fetch solar data. Check your coordinates or try again.");
      setStatus("error");
    }
  }

  const fmt  = n => n?.toLocaleString("en-IN");
  const fmtR = n => `₹${fmt(n)}`;

  return (
    <div style={{
      minHeight: "100vh",
      background: "linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)",
      fontFamily: "'Georgia', serif",
      color: "#e2e8f0",
      padding: "0 0 60px",
    }}>

      {/* ── Header ── */}
      <div style={{
        background: "linear-gradient(180deg, #1e3a5f 0%, #0f2744 100%)",
        borderBottom: "1px solid #f59e0b44",
        padding: "36px 24px 28px",
        textAlign: "center",
        position: "relative",
        overflow: "hidden",
      }}>
        <div style={{ fontSize: 44, marginBottom: 4 }}>☀</div>
        <h1 style={{
          fontSize: "clamp(1.4rem,4vw,2.2rem)", fontWeight: 700,
          letterSpacing: "0.04em", color: "#fef3c7", margin: "0 0 6px",
          fontFamily: "'Georgia', serif",
        }}>
          Residential Solar Yield Calculator
        </h1>
        <p style={{ color: "#94a3b8", fontSize: 14, margin: 0 }}>
          Enter your location coordinates · get instant energy & revenue forecast
        </p>
        <div style={{
          position: "absolute", top: -40, right: -40, width: 200, height: 200,
          borderRadius: "50%",
          background: "radial-gradient(circle, #f59e0b18 0%, transparent 70%)",
          pointerEvents: "none",
        }} />
      </div>

      <div style={{ maxWidth: 860, margin: "0 auto", padding: "0 16px" }}>

        {/* ── Input Card ── */}
        <div style={{
          background: "#1e293b",
          border: "1px solid #334155",
          borderRadius: 16,
          padding: "28px 28px 24px",
          marginTop: 28,
          boxShadow: "0 8px 32px #00000040",
        }}>
          <h2 style={{ fontSize: 13, letterSpacing: "0.12em", color: "#f59e0b", margin: "0 0 20px", textTransform: "uppercase", fontFamily: "monospace" }}>
            📍 Project Parameters
          </h2>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 16 }}>
            {[
              { label: "Latitude",           val: lat,    set: setLat,    type: "text",   hint: "e.g. 26.9 (Jaipur)" },
              { label: "Longitude",          val: lon,    set: setLon,    type: "text",   hint: "e.g. 75.8 (Jaipur)" },
              { label: "System Capacity (kWp)", val: cap, set: v => setCap(+v), type: "number", hint: "Typical home: 3–10 kWp" },
              { label: "Performance Ratio", val: pr,    set: v => setPr(+v),   type: "number", hint: "0.70–0.80 recommended" },
              { label: "Tariff (₹/kWh)",    val: tariff, set: v => setTariff(+v), type: "number", hint: "Check your DISCOM bill" },
              { label: "O&M Cost (₹/kWp/yr)", val: om, set: v => setOm(+v),   type: "number", hint: "Typically ₹1,200–2,000" },
            ].map(({ label, val: v, set, type, hint }) => (
              <div key={label}>
                <label style={{ fontSize: 11, color: "#94a3b8", letterSpacing: "0.08em", display: "block", marginBottom: 6, textTransform: "uppercase", fontFamily: "monospace" }}>
                  {label}
                </label>
                <input
                  type={type} value={v}
                  onChange={e => set(e.target.value)}
                  style={{
                    width: "100%", boxSizing: "border-box",
                    background: "#0f172a", border: "1px solid #334155",
                    borderRadius: 8, padding: "10px 12px",
                    color: "#f1f5f9", fontSize: 15,
                    fontFamily: "monospace", outline: "none",
                  }}
                  onFocus={e => e.target.style.borderColor = "#f59e0b"}
                  onBlur={e  => e.target.style.borderColor = "#334155"}
                />
                <div style={{ fontSize: 10, color: "#64748b", marginTop: 4, fontFamily: "monospace" }}>{hint}</div>
              </div>
            ))}
          </div>

          <button
            onClick={handleCalculate}
            disabled={status === "loading"}
            style={{
              marginTop: 24, width: "100%", padding: "14px",
              background: status === "loading"
                ? "#374151"
                : "linear-gradient(135deg, #d97706 0%, #f59e0b 100%)",
              border: "none", borderRadius: 10,
              color: "#0f172a", fontSize: 15, fontWeight: 700,
              letterSpacing: "0.06em", cursor: status === "loading" ? "not-allowed" : "pointer",
              fontFamily: "monospace", textTransform: "uppercase",
              transition: "opacity 0.2s",
            }}
          >
            {status === "loading" ? "⏳ Fetching NASA Solar Data…" : "⚡ Calculate Solar Yield"}
          </button>

          {status === "error" && (
            <div style={{ marginTop: 12, background: "#7f1d1d22", border: "1px solid #ef4444", borderRadius: 8, padding: "10px 14px", color: "#fca5a5", fontSize: 13, fontFamily: "monospace" }}>
              ⚠ {errMsg}
            </div>
          )}
        </div>

        {/* ── Results ── */}
        {status === "done" && result && (
          <div ref={resultRef}>

            {/* KPI Row */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 12, marginTop: 24 }}>
              {[
                { label: "Annual Yield",     val: `${fmt(result.annualEnergy)} kWh`, icon: "⚡", accent: "#34d399" },
                { label: "Annual Revenue",   val: fmtR(result.annualRev),           icon: "₹",  accent: "#f59e0b" },
                { label: "5-Year Net",       val: fmtR(result.fiveYear.reduce((s,r)=>s+r.net,0)), icon: "📈", accent: "#60a5fa" },
                { label: "Peak Month",       val: result.monthly.reduce((a,b)=>a.energy>b.energy?a:b).month, icon: "🌞", accent: "#f97316" },
                { label: "Monthly Avg Rev",  val: fmtR(Math.round(result.annualRev/12)), icon: "🗓", accent: "#a78bfa" },
              ].map(({ label, val: v, icon, accent }) => (
                <div key={label} style={{
                  background: "#1e293b", border: `1px solid ${accent}33`,
                  borderRadius: 12, padding: "16px 14px", textAlign: "center",
                  boxShadow: `0 0 16px ${accent}11`,
                }}>
                  <div style={{ fontSize: 22 }}>{icon}</div>
                  <div style={{ fontSize: 11, color: "#64748b", marginTop: 6, fontFamily: "monospace", textTransform: "uppercase", letterSpacing: "0.08em" }}>{label}</div>
                  <div style={{ fontSize: 17, fontWeight: 700, color: accent, marginTop: 4, fontFamily: "monospace" }}>{v}</div>
                </div>
              ))}
            </div>

            {/* GHI banner */}
            <div style={{ marginTop: 16, background: "#0f2744", border: "1px solid #1e40af44", borderRadius: 10, padding: "10px 16px", display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 11, color: "#60a5fa", fontFamily: "monospace", textTransform: "uppercase" }}>📡 NASA POWER GHI (kWh/m²/day) —</span>
              {ghiData?.map((v, i) => (
                <span key={i} style={{ fontSize: 11, fontFamily: "monospace", color: "#94a3b8" }}>
                  <span style={{ color: "#f59e0b" }}>{MONTHS[i]}</span> {v.toFixed(1)}
                </span>
              ))}
            </div>

            {/* Tabs */}
            <div style={{ display: "flex", gap: 8, marginTop: 20 }}>
              {["monthly","5year","charts"].map(t => (
                <button key={t} onClick={() => setTab(t)} style={{
                  padding: "8px 18px", borderRadius: 8,
                  border: tab === t ? "1px solid #f59e0b" : "1px solid #334155",
                  background: tab === t ? "#f59e0b11" : "transparent",
                  color: tab === t ? "#f59e0b" : "#64748b",
                  fontSize: 12, fontFamily: "monospace", cursor: "pointer",
                  textTransform: "uppercase", letterSpacing: "0.08em",
                }}>
                  {t === "monthly" ? "Monthly Breakdown" : t === "5year" ? "5-Year Forecast" : "Charts"}
                </button>
              ))}
            </div>

            {/* Monthly Table */}
            {tab === "monthly" && (
              <div style={{ marginTop: 16, background: "#1e293b", border: "1px solid #334155", borderRadius: 12, overflow: "hidden" }}>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                    <thead>
                      <tr style={{ background: "#0f2744" }}>
                        {["Month","GHI\n(kWh/m²/day)","Irradiance\n(kWh/m²)","Energy Yield\n(kWh)","Revenue\n(₹)","Cumulative\n(kWh)"].map(h => (
                          <th key={h} style={{ padding: "12px 14px", color: "#94a3b8", fontSize: 10, fontFamily: "monospace", textAlign: "center", textTransform: "uppercase", letterSpacing: "0.06em", whiteSpace: "pre-line", borderBottom: "1px solid #334155" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.monthly.map((m, i) => {
                        const isPeak = m.energy === Math.max(...result.monthly.map(x => x.energy));
                        return (
                          <tr key={m.month} style={{ background: isPeak ? "#78350f22" : i % 2 === 0 ? "#0f172a44" : "transparent", borderBottom: "1px solid #1e293b" }}>
                            <td style={{ padding: "10px 14px", textAlign: "center", fontFamily: "monospace", color: isPeak ? "#f59e0b" : "#e2e8f0", fontWeight: isPeak ? 700 : 400 }}>
                              {m.month} {isPeak ? "★" : ""}
                            </td>
                            <td style={{ padding: "10px 14px", textAlign: "center", fontFamily: "monospace", color: "#60a5fa" }}>{ghiData?.[i]?.toFixed(1)}</td>
                            <td style={{ padding: "10px 14px", textAlign: "center", fontFamily: "monospace", color: "#94a3b8" }}>{m.irr}</td>
                            <td style={{ padding: "10px 14px", textAlign: "center", fontFamily: "monospace", color: "#34d399", fontWeight: 600 }}>{fmt(m.energy)}</td>
                            <td style={{ padding: "10px 14px", textAlign: "center", fontFamily: "monospace", color: "#f59e0b" }}>{fmtR(m.rev)}</td>
                            <td style={{ padding: "10px 14px", textAlign: "center", fontFamily: "monospace", color: "#64748b" }}>{fmt(m.cum)}</td>
                          </tr>
                        );
                      })}
                      <tr style={{ background: "#0f2744", fontWeight: 700 }}>
                        <td colSpan={3} style={{ padding: "12px 14px", fontFamily: "monospace", color: "#f59e0b", textAlign: "center", letterSpacing: "0.1em" }}>ANNUAL TOTAL</td>
                        <td style={{ padding: "12px 14px", textAlign: "center", fontFamily: "monospace", color: "#34d399", fontSize: 15 }}>{fmt(result.annualEnergy)}</td>
                        <td style={{ padding: "12px 14px", textAlign: "center", fontFamily: "monospace", color: "#f59e0b", fontSize: 15 }}>{fmtR(result.annualRev)}</td>
                        <td style={{ padding: "12px 14px", textAlign: "center", fontFamily: "monospace", color: "#64748b" }}>—</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 5-Year Table */}
            {tab === "5year" && (
              <div style={{ marginTop: 16, background: "#1e293b", border: "1px solid #334155", borderRadius: 12, overflow: "hidden" }}>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                    <thead>
                      <tr style={{ background: "#0f2744" }}>
                        {["Year","Eff. Capacity\n(kWp)","Energy Yield\n(kWh)","Gross Revenue\n(₹)","O&M Cost\n(₹)","Net Revenue\n(₹)"].map(h => (
                          <th key={h} style={{ padding: "12px 14px", color: "#94a3b8", fontSize: 10, fontFamily: "monospace", textAlign: "center", textTransform: "uppercase", letterSpacing: "0.06em", whiteSpace: "pre-line", borderBottom: "1px solid #334155" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.fiveYear.map((r, i) => (
                        <tr key={r.year} style={{ background: i % 2 === 0 ? "#0f172a44" : "transparent", borderBottom: "1px solid #1e293b" }}>
                          <td style={{ padding: "11px 14px", textAlign: "center", fontFamily: "monospace", color: "#f59e0b", fontWeight: 700 }}>{r.year}</td>
                          <td style={{ padding: "11px 14px", textAlign: "center", fontFamily: "monospace", color: "#94a3b8" }}>{r.cap}</td>
                          <td style={{ padding: "11px 14px", textAlign: "center", fontFamily: "monospace", color: "#34d399", fontWeight: 600 }}>{fmt(r.energy)}</td>
                          <td style={{ padding: "11px 14px", textAlign: "center", fontFamily: "monospace", color: "#60a5fa" }}>{fmtR(r.rev)}</td>
                          <td style={{ padding: "11px 14px", textAlign: "center", fontFamily: "monospace", color: "#ef4444" }}>{fmtR(Math.round(result.annualOM))}</td>
                          <td style={{ padding: "11px 14px", textAlign: "center", fontFamily: "monospace", color: "#a78bfa", fontWeight: 700 }}>{fmtR(r.net)}</td>
                        </tr>
                      ))}
                      <tr style={{ background: "#0f2744", fontWeight: 700 }}>
                        <td colSpan={2} style={{ padding: "12px 14px", fontFamily: "monospace", color: "#f59e0b", textAlign: "center", letterSpacing: "0.1em" }}>5-YEAR TOTAL</td>
                        <td style={{ padding: "12px 14px", textAlign: "center", fontFamily: "monospace", color: "#34d399", fontSize: 14 }}>{fmt(result.fiveYear.reduce((s,r)=>s+r.energy,0))}</td>
                        <td style={{ padding: "12px 14px", textAlign: "center", fontFamily: "monospace", color: "#60a5fa", fontSize: 14 }}>{fmtR(result.fiveYear.reduce((s,r)=>s+r.rev,0))}</td>
                        <td style={{ padding: "12px 14px", textAlign: "center", fontFamily: "monospace", color: "#ef4444", fontSize: 14 }}>{fmtR(Math.round(result.annualOM * 5))}</td>
                        <td style={{ padding: "12px 14px", textAlign: "center", fontFamily: "monospace", color: "#a78bfa", fontSize: 14 }}>{fmtR(result.fiveYear.reduce((s,r)=>s+r.net,0))}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Charts */}
            {tab === "charts" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 16, marginTop: 16 }}>
                <div style={{ background: "#1e293b", border: "1px solid #334155", borderRadius: 12, padding: "20px 16px" }}>
                  <div style={{ fontSize: 11, color: "#94a3b8", fontFamily: "monospace", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 12 }}>Monthly Energy Yield (kWh)</div>
                  <BarChart data={result.monthly.map(m => m.energy)} color="#34d399" />
                </div>
                <div style={{ background: "#1e293b", border: "1px solid #334155", borderRadius: 12, padding: "20px 16px" }}>
                  <div style={{ fontSize: 11, color: "#94a3b8", fontFamily: "monospace", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 12 }}>Monthly Revenue (₹)</div>
                  <BarChart data={result.monthly.map(m => m.rev)} color="#60a5fa" />
                </div>
                <div style={{ background: "#1e293b", border: "1px solid #334155", borderRadius: 12, padding: "20px 16px" }}>
                  <div style={{ fontSize: 11, color: "#94a3b8", fontFamily: "monospace", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 12 }}>Cumulative Energy (kWh)</div>
                  <Spark data={result.monthly.map(m => m.cum)} color="#34d399" />
                </div>
                <div style={{ background: "#1e293b", border: "1px solid #334155", borderRadius: 12, padding: "20px 16px" }}>
                  <div style={{ fontSize: 11, color: "#94a3b8", fontFamily: "monospace", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 12 }}>5-Year Net Revenue (₹)</div>
                  <BarChart data={result.fiveYear.map(r => r.net)} color="#a78bfa" />
                </div>
              </div>
            )}

            {/* Footer note */}
            <div style={{ marginTop: 20, padding: "12px 16px", background: "#0f172a", borderRadius: 10, border: "1px solid #1e293b", fontSize: 11, color: "#475569", fontFamily: "monospace", lineHeight: 1.7 }}>
              📡 <strong style={{ color: "#60a5fa" }}>Data source:</strong> NASA POWER Climatology API (10-year GHI average) &nbsp;|&nbsp;
              ⚙ <strong style={{ color: "#60a5fa" }}>Model:</strong> GHI × Capacity × PR with 0.5%/yr degradation &nbsp;|&nbsp;
              ⚠ Projections are estimates. Actual yield varies with shading, soiling, and inverter health.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
