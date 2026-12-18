import { useMemo } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, Line, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useReducedMotion } from 'framer-motion';

const COLORS = { temp: '#e07a3f', moisture: '#2f8fd8', weight: '#6b8e23', deposited: '#358356', harvested: '#a4734c' };

function ChartTooltip({ active, payload, label, unitMap = {} }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl px-3 py-2 text-xs shadow-lift" style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }}>
      <p className="mb-1 font-semibold">{label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} style={{ color: p.color }}>
          {p.name}: <span className="font-semibold">{p.value == null ? '—' : Number(p.value).toFixed(1)}{unitMap[p.dataKey] || ''}</span>
        </p>
      ))}
    </div>
  );
}

/** Temperature + moisture history over time. */
export function ReadingsChart({ readings = [], height = 260, showWeight = true }) {
  const reduce = useReducedMotion();
  const data = useMemo(
    () => (readings || []).map((r) => ({
      t: new Date(r.timestamp).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
      temperature: r.temperature,
      moisture: r.moisture,
      weightKg: r.weightKg,
    })),
    [readings]
  );
  if (!data.length) {
    return <div className="grid h-40 place-items-center rounded-xl text-sm" style={{ background: 'var(--surface-2)', color: 'var(--muted)' }}>No sensor readings in this period.</div>;
  }
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="t" tick={{ fontSize: 10, fill: 'var(--muted)' }} minTickGap={40} />
          <YAxis yAxisId="temp" tick={{ fontSize: 10, fill: 'var(--muted)' }} width={44} label={{ value: '°C', angle: -90, position: 'insideLeft', fontSize: 10, fill: 'var(--muted)' }} />
          <YAxis yAxisId="moist" orientation="right" tick={{ fontSize: 10, fill: 'var(--muted)' }} width={40} domain={[0, 100]} />
          <Tooltip content={<ChartTooltip unitMap={{ temperature: ' °C', moisture: '%', weightKg: ' kg' }} />} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Line yAxisId="temp" type="monotone" dataKey="temperature" name="Temperature (°C)" stroke={COLORS.temp} strokeWidth={2.2} dot={false} isAnimationActive={!reduce} />
          <Line yAxisId="moist" type="monotone" dataKey="moisture" name="Moisture (%)" stroke={COLORS.moisture} strokeWidth={2.2} dot={false} isAnimationActive={!reduce} />
          {showWeight ? <Line yAxisId="temp" type="monotone" dataKey="weightKg" name="Weight (kg)" stroke={COLORS.weight} strokeWidth={1.6} strokeDasharray="4 3" dot={false} isAnimationActive={!reduce} /> : null}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Compact temperature + moisture area chart for passports and unit monitor. */
export function HistoryChart({ points = [], height = 220 }) {
  const reduce = useReducedMotion();
  const data = useMemo(() => {
    const list = points || [];
    // Readings that share a calendar day would otherwise produce duplicate axis labels;
    // append the time only for those days so every tick is unique and the tooltip stays precise.
    const dayOf = (r) => new Date(r.at || r.timestamp).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    const counts = {};
    list.forEach((r) => { const d = dayOf(r); counts[d] = (counts[d] || 0) + 1; });
    return list.map((r) => {
      const dt = new Date(r.at || r.timestamp);
      const day = dayOf(r);
      return {
        t: counts[day] > 1 ? `${day}, ${dt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : day,
        temperature: r.temperature,
        moisture: r.moisture,
      };
    });
  }, [points]);
  if (!data.length) return <p className="text-sm" style={{ color: 'var(--muted)' }}>No temperature or moisture history recorded for this batch.</p>;
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <defs>
            <linearGradient id="tempFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={COLORS.temp} stopOpacity={0.3} />
              <stop offset="100%" stopColor={COLORS.temp} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="t" tick={{ fontSize: 10, fill: 'var(--muted)' }} minTickGap={56} />
          <YAxis tick={{ fontSize: 10, fill: 'var(--muted)' }} width={44} domain={[0, 100]} />
          <Tooltip content={<ChartTooltip unitMap={{ temperature: ' °C', moisture: '%' }} />} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Area type="monotone" dataKey="temperature" name="Temperature (°C)" stroke={COLORS.temp} fill="url(#tempFill)" strokeWidth={2} isAnimationActive={!reduce} />
          <Line type="monotone" dataKey="moisture" name="Moisture (%)" stroke={COLORS.moisture} strokeWidth={2} dot={false} isAnimationActive={!reduce} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Deposited vs harvested kilograms per month. */
export function MonthlyChart({ data = [], height = 240 }) {
  const reduce = useReducedMotion();
  if (!data.length) return null;
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted)' }} />
          <YAxis tick={{ fontSize: 10, fill: 'var(--muted)' }} width={44} />
          <Tooltip content={<ChartTooltip unitMap={{ depositedKg: ' kg', harvestedKg: ' kg' }} />} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Bar dataKey="depositedKg" name="Deposited (kg)" fill={COLORS.deposited} radius={[6, 6, 0, 0]} isAnimationActive={!reduce} />
          <Bar dataKey="harvestedKg" name="Harvested (kg)" fill={COLORS.harvested} radius={[6, 6, 0, 0]} isAnimationActive={!reduce} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
