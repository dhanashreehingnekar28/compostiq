import { useId, useMemo } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, Line, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useReducedMotion } from 'framer-motion';

const COLORS = { temp: '#e07a3f', moisture: '#2f8fd8', weight: '#7aa53a', deposited: '#2f9a5f', harvested: '#b07a4b' };
const ANIM = { animationDuration: 750, animationEasing: 'ease-out' };

function ChartTooltip({ active, payload, label, unitMap = {} }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-2xl px-3.5 py-2.5 text-xs shadow-lift" style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }}>
      <p className="mb-1.5 font-semibold">{label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center gap-1.5" style={{ color: p.color }}>
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: p.color }} aria-hidden="true" />
          {p.name}: <span className="font-semibold">{p.value == null ? '—' : Number(p.value).toFixed(1)}{unitMap[p.dataKey] || ''}</span>
        </p>
      ))}
    </div>
  );
}

const axisTick = { fontSize: 10, fill: 'var(--muted)' };
const legendStyle = { fontSize: 11, paddingTop: 6 };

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
    return <div className="grid h-40 place-items-center rounded-2xl text-sm" style={{ background: 'var(--surface-2)', color: 'var(--muted)' }}>No sensor readings in this period.</div>;
  }
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="4 6" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="t" tick={axisTick} tickLine={false} axisLine={false} minTickGap={40} />
          <YAxis yAxisId="temp" tick={axisTick} tickLine={false} axisLine={false} width={44} label={{ value: '°C', angle: -90, position: 'insideLeft', fontSize: 10, fill: 'var(--muted)' }} />
          <YAxis yAxisId="moist" orientation="right" tick={axisTick} tickLine={false} axisLine={false} width={40} domain={[0, 100]} />
          <Tooltip content={<ChartTooltip unitMap={{ temperature: ' °C', moisture: '%', weightKg: ' kg' }} />} cursor={{ stroke: 'var(--border-strong)', strokeDasharray: '3 4' }} />
          <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={8} />
          <Line yAxisId="temp" type="monotone" dataKey="temperature" name="Temperature (°C)" stroke={COLORS.temp} strokeWidth={2.6} dot={false} activeDot={{ r: 4 }} isAnimationActive={!reduce} {...ANIM} />
          <Line yAxisId="moist" type="monotone" dataKey="moisture" name="Moisture (%)" stroke={COLORS.moisture} strokeWidth={2.6} dot={false} activeDot={{ r: 4 }} isAnimationActive={!reduce} {...ANIM} />
          {showWeight ? <Line yAxisId="temp" type="monotone" dataKey="weightKg" name="Weight (kg)" stroke={COLORS.weight} strokeWidth={1.8} strokeDasharray="5 4" dot={false} activeDot={{ r: 3 }} isAnimationActive={!reduce} {...ANIM} /> : null}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Compact temperature + moisture area chart for passports and unit monitor. */
export function HistoryChart({ points = [], height = 220 }) {
  const reduce = useReducedMotion();
  const gradId = `tempFill-${useId().replace(/:/g, '')}`;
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
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={COLORS.temp} stopOpacity={0.32} />
              <stop offset="100%" stopColor={COLORS.temp} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="4 6" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="t" tick={axisTick} tickLine={false} axisLine={false} minTickGap={56} />
          <YAxis tick={axisTick} tickLine={false} axisLine={false} width={44} domain={[0, 100]} />
          <Tooltip content={<ChartTooltip unitMap={{ temperature: ' °C', moisture: '%' }} />} cursor={{ stroke: 'var(--border-strong)', strokeDasharray: '3 4' }} />
          <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={8} />
          <Area type="monotone" dataKey="temperature" name="Temperature (°C)" stroke={COLORS.temp} fill={`url(#${gradId})`} strokeWidth={2.4} isAnimationActive={!reduce} {...ANIM} />
          <Line type="monotone" dataKey="moisture" name="Moisture (%)" stroke={COLORS.moisture} strokeWidth={2.4} dot={false} isAnimationActive={!reduce} {...ANIM} />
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
          <CartesianGrid strokeDasharray="4 6" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} />
          <YAxis tick={axisTick} tickLine={false} axisLine={false} width={44} />
          <Tooltip content={<ChartTooltip unitMap={{ depositedKg: ' kg', harvestedKg: ' kg' }} />} cursor={{ fill: 'var(--surface-2)', opacity: 0.7 }} />
          <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={8} />
          <Bar dataKey="depositedKg" name="Deposited (kg)" fill={COLORS.deposited} radius={[8, 8, 2, 2]} maxBarSize={38} isAnimationActive={!reduce} {...ANIM} />
          <Bar dataKey="harvestedKg" name="Harvested (kg)" fill={COLORS.harvested} radius={[8, 8, 2, 2]} maxBarSize={38} isAnimationActive={!reduce} {...ANIM} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
