import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity, ArrowLeft, ArrowRight, BarChart3, CalendarDays, CheckCircle2, ChevronRight, Clock, Copy, Cpu, Droplets,
  Eye, EyeOff, FileCheck2, FileText, FlaskConical, History, Leaf, Package, Plus, QrCode, RefreshCw, Recycle, Scale, ShieldAlert, ShieldCheck,
  ShoppingBag, Sparkles, Star, Store, Thermometer, Trash2, TriangleAlert, Truck, UserPlus, Users, Wallet, X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { get, post, put, del, downloadFile, errorMessage } from '../lib/api.js';
import { useAsync, useDocumentTitle, usePolling } from '../lib/hooks.js';
import { kg, money, fmtDate, fmtDateTime, fmtTime, relativeTime, countdown, titleCase, statusTone, num } from '../lib/format.js';
import {
  Badge, Button, Card, ConfirmDialog, CopyButton, DemoBadge, EmptyState, ErrorState, EstimateBadge, EstimateCard, Field,
  Gauge, InlineAlert, KeyValue, LoadingBlock, Modal, PageHeader, SectionHeader, SourceBadge, Spinner, Stars, StatCard, TabPanel, Tabs,
  ToggleChip,
} from '../components/ui/index.jsx';
import { MonthlyChart, ReadingsChart } from '../components/Charts.jsx';
import { MyListingsView } from '../components/ShopParts.jsx';
import { OrdersView } from '../components/OrdersView.jsx';

/* ------------------------------ Shared bits ------------------------------ */
function TempPasswordBox({ result, onDismiss }) {
  if (!result) return null;
  return (
    <div className="card-soft space-y-2 p-4" role="status" style={{ borderColor: 'var(--brand)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Temporary password for {result.householdCode}</p>
        {onDismiss ? <button type="button" className="text-xs underline" onClick={onDismiss}>Dismiss</button> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <code className="rounded-lg px-3 py-2 font-mono text-base font-semibold" style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)' }}>{result.temporaryPassword}</code>
        <CopyButton text={result.temporaryPassword} label="Copy password" />
      </div>
      <p className="text-xs" style={{ color: 'var(--text-2)' }}>{result.note || 'Share this temporary password once. The resident should change it after signing in.'}</p>
    </div>
  );
}

function statusBadgeTone(code) {
  if (code === 'online') return 'green';
  if (code === 'fault') return 'red';
  if (code === 'stale') return 'amber';
  return 'gray';
}

function AutoStirSwitch({ enabled, busy, onToggle }) {
  return (
    <Card className="card-pad">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-heading text-base font-semibold">
            Automatic stirring
            <Badge tone={enabled ? 'green' : 'gray'}>{enabled ? 'ON' : 'OFF'}</Badge>
            <Badge tone="outline">Per society</Badge>
          </p>
          <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>
            This switch applies to every unit in this society. When ON, the server checks every minute and queues a stir once the stirring interval since the last stir has elapsed, using the same interlocks and daily limit as a manual stir (emergency stop, open and stirrable batch, sensor fault, pending command, unit online and the ESP32 lid switch). When OFF, no automatic stir is queued for these units; manual stirring still works.
          </p>
        </div>
        <Button variant={enabled ? 'secondary' : 'primary'} icon={RefreshCw} loading={busy} onClick={() => onToggle(!enabled)}>
          {enabled ? 'Switch OFF' : 'Switch ON'}
        </Button>
      </div>
    </Card>
  );
}

/* =============================== Overview ================================ */
export function SocietyOverview() {
  useDocumentTitle('Society Overview');
  const { data, loading, error, reload } = useAsync(() => get('/society/overview'), []);
  const reloadRef = useMemo(() => ({ current: reload }), []);
  reloadRef.current = reload;
  usePolling(() => reloadRef.current(), 30000, true);

  if (loading && !data) return <LoadingBlock rows={6} label="Loading society overview" />;
  if (error && !data) return <ErrorState message={errorMessage(error)} onRetry={reload} />;
  if (!data) return null;

  const { society, kpis, units, alerts, impact, monthly, batchSnapshot } = data;

  return (
    <div className="space-y-5">
      <PageHeader
        title={society.name}
        subtitle={`${society.area ? `${society.area}, ` : ''}${society.city} · join code ${society.code} · share-back ${society.shareBackPercent > 0 ? `${society.shareBackPercent}%` : 'off'}`}
        badge={(
          <span className="inline-flex flex-wrap gap-1.5">
            <Badge tone={society.status === 'Active' ? 'green' : society.status === 'Inactive' ? 'red' : 'amber'}>{society.status}</Badge>
            <Badge tone={society.autoStirEnabled === false ? 'gray' : 'green'}>Auto-stir {society.autoStirEnabled === false ? 'OFF' : 'ON'}</Badge>
          </span>
        )}
        actions={<Link to="/app/units" className="btn btn-primary"><Activity size={15} aria-hidden="true" /> Unit monitor</Link>}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Units online" value={kpis.unitsOnline} suffix={` / ${kpis.units}`} icon={Cpu} tone="brand" hint={`${kpis.activeBatches} active batch${kpis.activeBatches === 1 ? '' : 'es'}`} />
        <StatCard label="Inventory on hand" value={kpis.inventoryKg} decimals={2} suffix=" kg" icon={Package} tone="lime" hint="Packed stock not yet sold or reused" estimate delay={0.05} />
        <StatCard label="Sales this month" value={kpis.salesThisMonth} prefix="₹" decimals={0} icon={Wallet} tone="brand" hint={`${kpis.deliveriesThisMonth} recorded sale${kpis.deliveriesThisMonth === 1 ? '' : 's'} this month`} delay={0.1} />
        <StatCard label="Open orders" value={kpis.openOrders} icon={ShoppingBag} tone="compost" hint="Requested, confirmed or dispatched" delay={0.15} />
      </div>

      {/* Units snapshot */}
      <Card className="card-pad">
        <SectionHeader title="Units" subtitle="Live snapshot of each bin. Open the Unit Monitor for readings and batch history." icon={Cpu}
          action={<Link to="/app/units" className="btn btn-secondary btn-sm">Open monitor <ChevronRight size={14} aria-hidden="true" /></Link>} />
        {units.length ? (
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {units.map((u) => (
              <Link key={u.deviceId} to={`/app/units?device=${encodeURIComponent(u.deviceId)}`} className="card-soft card-hover block p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{u.deviceId}</p>
                    <p className="truncate text-[11px]" style={{ color: 'var(--muted)' }}>{u.name}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1">
                    <Badge tone={statusBadgeTone(u.status?.code)}>{u.status?.label || titleCase(u.status?.code)}</Badge>
                    {u.latestReading ? <SourceBadge source={u.latestReading.source} demo={u.latestReading.demo} simulation={u.simulation} /> : <Badge tone="gray">No readings</Badge>}
                  </div>
                </div>
                {u.emergencyStop ? <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--danger)' }}><ShieldAlert size={12} aria-hidden="true" /> Emergency stop active</p> : null}
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div><p style={{ color: 'var(--muted)' }}>Temp</p><p className="font-semibold">{u.latestReading?.temperature != null ? `${u.latestReading.temperature} °C` : '—'}</p></div>
                  <div><p style={{ color: 'var(--muted)' }}>Moisture</p><p className="font-semibold">{u.latestReading?.moisture != null ? `${u.latestReading.moisture}%` : '—'}</p></div>
                  <div><p style={{ color: 'var(--muted)' }}>Weight</p><p className="font-semibold">{u.latestReading?.weightKg != null ? `${u.latestReading.weightKg} kg` : '—'}</p></div>
                </div>
                <p className="mt-2.5 text-[11px]" style={{ color: 'var(--muted)' }}>
                  {u.currentBatch ? `Batch ${u.currentBatch.batchId} · ${u.currentBatch.stage}` : 'No open batch'} · last seen {u.lastSeenAt ? relativeTime(u.lastSeenAt) : 'never'} · last hardware reading {u.lastHardwareReadingAt ? relativeTime(u.lastHardwareReadingAt) : 'never'}
                </p>
              </Link>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>No units are registered for this society yet. A Platform Administrator registers each ESP32 bin.</p>
        )}
      </Card>

      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        {/* Monthly chart */}
        <Card className="card-pad">
          <SectionHeader title="Deposits and harvests by month" subtitle="Recorded weights from your society, last six months" icon={BarChart3} />
          <div className="mt-4"><MonthlyChart data={monthly || []} height={260} /></div>
          <div className="mt-3 flex flex-wrap gap-3 text-xs" style={{ color: 'var(--muted)' }}>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: '#358356' }} /> Wet waste deposited (kg)</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: '#a4734c' }} /> Compost harvested (kg)</span>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="card-soft p-3"><p className="stat-label">Batches recorded</p><p className="mt-0.5 font-heading text-xl font-semibold">{batchSnapshot?.total ?? 0}</p></div>
            <div className="card-soft p-3"><p className="stat-label">Harvested</p><p className="mt-0.5 font-heading text-xl font-semibold">{batchSnapshot?.harvested ?? 0}</p></div>
            <div className="card-soft p-3"><p className="stat-label">Approved / rejected</p><p className="mt-0.5 font-heading text-xl font-semibold">{batchSnapshot?.approved ?? 0} / {batchSnapshot?.rejected ?? 0}</p></div>
          </div>
        </Card>

        {/* Alerts read-only */}
        <Card className="card-pad">
          <SectionHeader title="Open alerts" subtitle="Read-only view — the Processing Operator acknowledges and resolves alerts" icon={TriangleAlert} />
          {alerts?.length ? (
            <div className="mt-3 space-y-2.5">
              {alerts.map((a) => (
                <div key={a.id} className="card-soft p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="flex items-center gap-2 text-sm font-semibold">
                      <TriangleAlert size={15} style={{ color: a.severity === 'high' ? 'var(--danger)' : 'var(--warn)' }} aria-hidden="true" /> {a.title}
                    </p>
                    <Badge tone={a.status === 'open' ? 'red' : a.status === 'acknowledged' ? 'amber' : 'green'}>{titleCase(a.status)}</Badge>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>{a.message}</p>
                  <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>{a.deviceName}{a.batchCode ? ` · Batch ${a.batchCode}` : ''} · {relativeTime(a.createdAt)}</p>
                </div>
              ))}
            </div>
          ) : <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>No open alerts across your units.</p>}
        </Card>
      </div>

      {/* Impact */}
      <Card className="card-pad">
        <SectionHeader title="Impact" subtitle="Only recorded weights are reported. Environmental figures are model-based estimates." icon={Leaf} />
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="card-soft p-4">
            <p className="stat-label">Wet waste processed</p>
            <p className="stat-value mt-1">{kg(impact.processedKg, 1)}</p>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>Sum of verified deposits accepted into batches</p>
          </div>
          <div className="card-soft p-4">
            <p className="stat-label">Compost produced</p>
            <p className="stat-value mt-1">{kg(impact.producedKg, 1)}</p>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>Measured final harvest weights</p>
          </div>
          <div className="card-soft p-4">
            <p className="stat-label">Compost reused or sold</p>
            <p className="stat-value mt-1">{kg((impact.reusedKg || 0) + (impact.soldKg || 0), 1)}</p>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>{kg(impact.reusedKg || 0)} reused internally · {kg(impact.soldKg || 0)} sold</p>
          </div>
          <div className="card-soft p-4" style={{ borderColor: 'var(--brand)' }}>
            <p className="flex flex-wrap items-center gap-2 stat-label">Est. CO₂e avoided <EstimateBadge /></p>
            <p className="stat-value mt-1">{kg(impact.co2Avoided?.kg, 1)}</p>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>Model factor {impact.co2Avoided?.factor} kg CO₂e per kg recorded wet waste. Not a measured reduction or verified carbon credit.</p>
          </div>
        </div>
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <div className="rounded-xl p-3.5 text-xs" style={{ background: 'var(--surface-2)' }}>
            <p className="flex flex-wrap items-center gap-2 font-semibold">Waste diverted <EstimateBadge /></p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4" style={{ color: 'var(--text-2)' }}>
              {(impact.wasteDiverted?.reasons || []).map((r, i) => <li key={i}>{r}</li>)}
            </ul>
          </div>
          <div className="rounded-xl p-3.5 text-xs" style={{ background: 'var(--surface-2)' }}>
            <p className="flex flex-wrap items-center gap-2 font-semibold">CO₂e avoided <EstimateBadge /></p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4" style={{ color: 'var(--text-2)' }}>
              {(impact.co2Avoided?.reasons || []).map((r, i) => <li key={i}>{r}</li>)}
            </ul>
          </div>
        </div>
      </Card>
    </div>
  );
}

/* ============================== Unit Monitor ============================= */
export function SocietyUnits() {
  useDocumentTitle('Unit Monitor');
  const { toast } = useApp();
  const [autoBusy, setAutoBusy] = useState(false);
  const [params, setParams] = useSearchParams();
  const deviceParam = params.get('device') || '';
  const list = useAsync(() => get('/society/units'), []);
  const detail = useAsync(
    () => (deviceParam ? get(`/society/units/${encodeURIComponent(deviceParam)}`) : Promise.resolve(null)),
    [deviceParam]
  );

  const autoStirOn = list.data?.autoStir?.enabled !== false;
  const toggleAutoStir = async (enabled) => {
    setAutoBusy(true);
    try {
      const res = await put('/society/auto-stir', { enabled });
      toast(`Automatic stirring switched ${res.autoStir?.enabled ?? enabled ? 'ON' : 'OFF'} for this society.`, 'success');
      list.reload();
      detail.reload();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setAutoBusy(false);
    }
  };

  const select = (id) => {
    const next = new URLSearchParams(params);
    if (id) next.set('device', id); else next.delete('device');
    setParams(next, { replace: true });
  };

  const units = list.data?.units || [];

  if (deviceParam) {
    const d = detail.data;
    if (detail.loading && !d) return <div className="space-y-4"><Button variant="ghost" icon={ArrowLeft} onClick={() => select('')}>All units</Button><LoadingBlock rows={6} label="Loading unit" /></div>;
    if (detail.error && !d) return <div className="space-y-4"><Button variant="ghost" icon={ArrowLeft} onClick={() => select('')}>All units</Button><ErrorState message={errorMessage(detail.error)} onRetry={detail.reload} /></div>;
    if (!d) return null;
    const dev = d.device;
    const r = d.latestReading;
    const th = d.thresholds || {};
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" icon={ArrowLeft} onClick={() => select('')}>All units</Button>
          <div className="flex flex-wrap gap-2">
            <Badge tone="outline"><Eye size={12} aria-hidden="true" /> Read-only monitor</Badge>
            <Button variant="secondary" size="sm" icon={RefreshCw} onClick={detail.reload} loading={detail.loading}>Refresh</Button>
          </div>
        </div>

        <PageHeader
          title={dev.name}
          subtitle={`${dev.deviceId} · ${dev.location || 'No location recorded'} · firmware ${dev.firmware || '—'}`}
          badge={<Badge tone={statusBadgeTone(d.status?.code)}>{d.status?.label || titleCase(d.status?.code)}</Badge>}
        />

        <InlineAlert tone="info" icon={Eye}>
          This monitor is read-only for unit commands. Stirring, spraying, dry-material entries and inspections are performed by the Processing Operator. Society Administrators can only switch automatic stirring on or off for this society.
        </InlineAlert>

        <AutoStirSwitch enabled={d.autoStir?.enabled !== false && list.data?.autoStir?.enabled !== false} busy={autoBusy} onToggle={toggleAutoStir} />

        {dev.emergencyStop ? (
          <div className="callout callout-danger flex items-start gap-2 text-sm" role="alert">
            <ShieldAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span><strong>Emergency stop is active</strong> on this unit. Actuators are blocked until the Processing Operator inspects the unit and resets it.</span>
          </div>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          <Card className="card-pad">
            <SectionHeader title="Latest reading" subtitle={r ? `${fmtDateTime(r.timestamp)} · ${relativeTime(r.timestamp)}` : 'No readings yet'} icon={Activity}
              action={r ? <div className="flex flex-wrap gap-1.5"><SourceBadge source={r.source} demo={r.demo} simulation={dev.simulation} />{r.batchId ? <Badge tone="outline">Batch {r.batchId}</Badge> : null}</div> : <Badge tone="gray">No readings</Badge>} />
            {r ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="card-soft flex flex-col items-center p-3">
                  <Gauge value={r.temperature} min={0} max={80} label="Temperature" unit="°C" size={150} zones={[{ from: 0, to: th.tempLow ?? 15, color: 'var(--info)' }, { from: th.tempLow ?? 15, to: th.tempHigh ?? 65, color: '#e07a3f' }, { from: th.tempHigh ?? 65, to: 80, color: 'var(--danger)' }]} />
                  <SourceBadge source={r.source} demo={r.demo} simulation={dev.simulation} />
                  <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>Range {th.tempLow ?? 15}–{th.tempHigh ?? 65} °C</p>
                </div>
                <div className="card-soft flex flex-col items-center p-3">
                  <Gauge value={r.moisture} min={0} max={100} label="Moisture" unit="%" size={150} zones={[{ from: 0, to: th.moistureLow ?? 38, color: 'var(--info)' }, { from: th.moistureLow ?? 38, to: th.moistureHigh ?? 62, color: '#2f8fd8' }, { from: th.moistureHigh ?? 62, to: 100, color: 'var(--warn)' }]} />
                  <SourceBadge source={r.source} demo={r.demo} simulation={dev.simulation} />
                  <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>Band {th.moistureLow ?? 38}–{th.moistureHigh ?? 62}% · target {th.moistureTarget ?? 50}%</p>
                </div>
                <div className="card-soft flex flex-col items-center p-3">
                  <Gauge value={r.weightKg} min={0} max={Math.max(100, Math.ceil((r.weightKg || 0) / 25) * 25 + 25)} label="Bin weight" unit="kg" size={150} zones={[{ from: 0, to: 100000, color: 'var(--brand)' }]} />
                  <SourceBadge source={r.source} demo={r.demo} simulation={dev.simulation} />
                  <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>Load-cell weight</p>
                </div>
              </div>
            ) : <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>This unit has not sent any readings yet.</p>}
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Status & stir schedule" subtitle="From the latest device heartbeat and the batch stir log" icon={Clock} />
            <div className="mt-3">
              <KeyValue cols={2} items={[
                { label: 'Status', value: d.status?.label || titleCase(d.status?.code) },
                { label: 'Mode', value: dev.simulation ? 'Simulation (Demo data)' : 'Hardware unit' },
                { label: 'Reading source', value: r ? (dev.simulation || r.demo || r.source === 'simulated' ? 'Simulated' : r.source === 'hardware' ? 'Live hardware' : r.source) : 'No readings yet' },
                { label: 'Last seen', value: dev.lastSeenAt ? fmtDateTime(dev.lastSeenAt) : 'Never' },
                { label: 'Last hardware reading', value: d.device?.lastHardwareReadingAt || d.lastHardwareReadingAt ? fmtDateTime(d.device?.lastHardwareReadingAt || d.lastHardwareReadingAt) : 'None recorded' },
                { label: 'Firmware', value: dev.firmware || '—' },
                { label: 'Last stirred', value: d.stirInfo?.lastStirAt ? relativeTime(d.stirInfo.lastStirAt) : 'Never' },
                { label: 'Stirring interval', value: `${d.stirInfo?.intervalHours ?? 24} h` },
              ]} />
            </div>
            <div className="mt-4 rounded-2xl p-3.5" style={{ background: 'var(--surface-2)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold"><Clock size={14} aria-hidden="true" /> Next stir</p>
                {d.stirInfo ? <Badge tone={d.stirInfo.due ? 'amber' : 'green'}>{d.stirInfo.due ? 'Stirring due' : 'On schedule'}</Badge> : null}
              </div>
              <p className="mt-1.5 font-heading text-xl font-semibold tabular-nums">{d.stirInfo ? (d.stirInfo.due ? 'Due now' : countdown(d.stirInfo.remainingMs || 0)) : '—'}</p>
              <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>{d.stirInfo?.nextStirAt ? `Scheduled ${fmtDateTime(d.stirInfo.nextStirAt)}` : 'No open batch on this unit'}</p>
            </div>
          </Card>
        </div>

        <Card className="card-pad">
          <SectionHeader title="Temperature and moisture history" subtitle={`${d.readings?.length || 0} readings shown for the current batch`} icon={Thermometer}
            action={(() => {
              const rows = d.readings || [];
              const hasHardware = rows.some((x) => x.source === 'hardware' && !x.demo);
              const hasSimulated = rows.some((x) => x.source === 'simulated' || x.demo);
              if (!rows.length) return <Badge tone="gray">No readings</Badge>;
              return (
                <div className="flex flex-wrap gap-1.5">
                  {hasHardware ? <SourceBadge source="hardware" /> : null}
                  {hasSimulated ? <SourceBadge source="simulated" demo /> : null}
                </div>
              );
            })()}
          />
          <div className="mt-4"><ReadingsChart readings={d.readings || []} height={280} /></div>
          <p className="mt-2 text-[11px]" style={{ color: 'var(--muted)' }}>Readings are recorded sensor values. They are not estimates. {dev.simulation ? 'This unit is simulated, so readings are Demo data and are labelled Simulated.' : 'Readings posted by the physical ESP32 are labelled Live hardware; any simulated rows are labelled Simulated.'}</p>
        </Card>

        <Card className="card-pad">
          <SectionHeader title="Batch history" subtitle="All batches recorded on this unit, most recent first — read-only" icon={History} />
          {(d.batches || []).length ? (
            <div className="mt-4 space-y-4">
              {d.batches.map((b) => (
                <div key={b.batchId} className="card-soft p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-heading text-base font-semibold">Batch {b.batchId}</p>
                      <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{b.wasteType} · started {fmtDate(b.date)}{b.source ? ` · ${b.source}` : ''}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge tone={b.stage === 'Harvested' ? 'green' : b.stage === 'Ready for Harvest' ? 'lime' : 'brand'}>{b.stage || b.currentStage}</Badge>
                      <Badge tone={b.inspectionResult === 'approved' ? 'green' : b.inspectionResult === 'rejected' ? 'red' : 'gray'}>Inspection: {titleCase(b.inspectionResult || 'pending')}</Badge>
                    </div>
                  </div>
                  <div className="mt-3 grid gap-2 text-xs sm:grid-cols-4">
                    <div><p style={{ color: 'var(--muted)' }}>Starting weight</p><p className="font-semibold">{kg(b.startingWeightKg)}</p></div>
                    <div><p style={{ color: 'var(--muted)' }}>Peak temperature</p><p className="font-semibold">{b.peakTemperature != null ? `${b.peakTemperature} °C` : '—'}</p></div>
                    <div><p style={{ color: 'var(--muted)' }}>Curing days</p><p className="font-semibold">{b.curingDays ?? 0} days</p></div>
                    <div><p style={{ color: 'var(--muted)' }}>Harvest</p><p className="font-semibold">{b.harvest ? kg(b.harvest.finalWeightKg) : 'Not harvested'}</p></div>
                  </div>
                  {(b.stageHistory || []).length ? (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {b.stageHistory.map((h, i) => (
                        <span key={i} className="badge badge-outline" title={h.byName ? `${fmtDateTime(h.at)} · ${h.byName}` : fmtDateTime(h.at)}>{h.stage} · {fmtDate(h.at)}</span>
                      ))}
                    </div>
                  ) : null}
                  {(b.events || []).length ? (
                    <div className="mt-4 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                      <p className="eyebrow mb-2">Recorded events ({b.events.length})</p>
                      <ol className="relative space-y-2.5 pl-5">
                        <span className="absolute left-[5px] top-1.5 h-[calc(100%-0.6rem)] w-px" style={{ background: 'var(--border-strong)' }} aria-hidden="true" />
                        {b.events.map((e, i) => (
                          <li key={i} className="relative">
                            <span className="absolute -left-5 top-1 h-[10px] w-[10px] rounded-full border-2" style={{ background: 'var(--surface)', borderColor: 'var(--brand)' }} aria-hidden="true" />
                            <p className="text-xs font-medium">{e.title}</p>
                            <p className="text-[11px]" style={{ color: 'var(--muted)' }}>{fmtDateTime(e.at)}{e.byName ? ` · ${e.byName}` : ''}</p>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>No batches have been recorded on this unit yet.</p>}
        </Card>
      </div>
    );
  }

  /* List view */
  return (
    <div className="space-y-5">
      <PageHeader
        title="Unit Monitor"
        subtitle="Read-only view of each bin: status, latest readings, stir schedule and batch history. Operators command the actuators."
        actions={<Button variant="secondary" icon={RefreshCw} onClick={list.reload} loading={list.loading}>Refresh</Button>}
      />
      {list.error ? <ErrorState message={errorMessage(list.error)} onRetry={list.reload} /> : null}
      {list.loading && !list.data ? <LoadingBlock rows={3} label="Loading units" /> : null}
      {list.data ? <AutoStirSwitch enabled={autoStirOn} busy={autoBusy} onToggle={toggleAutoStir} /> : null}
      {list.data ? (
        units.length ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {units.map((u) => (
              <button key={u.deviceId} type="button" onClick={() => select(u.deviceId)} className="card card-hover card-pad text-left">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-heading text-base font-semibold">{u.name}</p>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{u.deviceId} · {u.location || 'No location'}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1">
                    <Badge tone={statusBadgeTone(u.status?.code)}>{u.status?.label || titleCase(u.status?.code)}</Badge>
                    {u.latestReading ? <SourceBadge source={u.latestReading.source} demo={u.latestReading.demo} simulation={u.simulation} /> : <Badge tone="gray">No readings</Badge>}
                  </div>
                </div>
                {u.emergencyStop ? <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--danger)' }}><ShieldAlert size={12} aria-hidden="true" /> Emergency stop active</p> : null}
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-xl px-2.5 py-2" style={{ background: 'var(--surface-2)' }}><p style={{ color: 'var(--muted)' }}>Temp</p><p className="font-semibold">{u.latestReading?.temperature != null ? `${u.latestReading.temperature} °C` : '—'}</p></div>
                  <div className="rounded-xl px-2.5 py-2" style={{ background: 'var(--surface-2)' }}><p style={{ color: 'var(--muted)' }}>Moisture</p><p className="font-semibold">{u.latestReading?.moisture != null ? `${u.latestReading.moisture}%` : '—'}</p></div>
                  <div className="rounded-xl px-2.5 py-2" style={{ background: 'var(--surface-2)' }}><p style={{ color: 'var(--muted)' }}>Weight</p><p className="font-semibold">{u.latestReading?.weightKg != null ? `${u.latestReading.weightKg} kg` : '—'}</p></div>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--muted)' }}>
                  <span>{u.currentBatch ? `Batch ${u.currentBatch.batchId} · ${u.currentBatch.stage}` : 'No open batch'} · last hardware reading {u.lastHardwareReadingAt ? relativeTime(u.lastHardwareReadingAt) : 'never'}</span>
                  <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--brand)' }}>Open monitor <ChevronRight size={13} aria-hidden="true" /></span>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <EmptyState icon={Cpu} title="No units registered" message="Units registered by a Platform Administrator for your society appear here." />
        )
      ) : null}
    </div>
  );
}

/* =============================== Residents =============================== */
export function SocietyResidents() {
  useDocumentTitle('Residents');
  const { toast } = useApp();
  const { data, loading, error, reload } = useAsync(() => get('/society/residents'), []);
  const [percent, setPercent] = useState('');
  const [percentErr, setPercentErr] = useState('');
  const [savingPercent, setSavingPercent] = useState(false);
  const [tempResult, setTempResult] = useState(null);

  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({ name: '', phone: '' });
  const [addErr, setAddErr] = useState('');
  const [busy, setBusy] = useState(false);

  const [resetTarget, setResetTarget] = useState(null);
  const [removeTarget, setRemoveTarget] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectErr, setRejectErr] = useState('');
  const [approveTarget, setApproveTarget] = useState(null);
  const [actionId, setActionId] = useState(null);

  // Keep the percent field in sync when data first arrives / reloads.
  const [percentSynced, setPercentSynced] = useState(false);
  if (data && !percentSynced) {
    setPercentSynced(true);
    setPercent(String(data.society?.shareBackPercent ?? 0));
  }

  const soc = data?.society;
  const residents = data?.residents || [];
  const pendingListings = data?.pendingListings || [];

  const saveShareBack = async () => {
    setPercentErr('');
    const p = Number(percent);
    if (!Number.isFinite(p) || p < 0 || p > 100) { setPercentErr('Enter a share-back percentage between 0 and 100.'); return; }
    setSavingPercent(true);
    try {
      const res = await put('/society/shareback', { percent: p });
      toast(res.shareBackEnabled ? `Share-back set to ${res.shareBackPercent}%.` : 'Share-back disabled.', 'success');
      reload();
    } catch (err) { setPercentErr(errorMessage(err)); }
    finally { setSavingPercent(false); }
  };

  const openAdd = () => { setAddForm({ name: '', phone: '' }); setAddErr(''); setAddOpen(true); };
  const doAdd = async () => {
    setAddErr('');
    if (addForm.name.trim().length < 2) { setAddErr('Resident name is required.'); return; }
    if (!/^\+?\d{10,15}$/.test(addForm.phone.replace(/[\s-]/g, ''))) { setAddErr('Enter a valid 10–15 digit phone number.'); return; }
    setBusy(true);
    try {
      const res = await post('/society/residents', { name: addForm.name.trim(), phone: addForm.phone.replace(/[\s-]/g, '') });
      setAddOpen(false);
      setTempResult({ householdCode: `${res.household.householdCode} · ${res.household.residentName}`, temporaryPassword: res.temporaryPassword, note: res.note });
      toast(`Resident added as ${res.household.householdCode}.`, 'success');
      reload();
    } catch (err) { setAddErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const doReset = async () => {
    if (!resetTarget) return;
    setBusy(true);
    try {
      const res = await post(`/society/residents/${resetTarget.id}/reset-access`, {});
      setResetTarget(null);
      setTempResult({ householdCode: `${res.householdCode} · ${resetTarget.residentName}`, temporaryPassword: res.temporaryPassword, note: res.note });
      toast(`Access reset for ${res.householdCode}.`, 'success');
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setBusy(false); }
  };

  const doRemove = async () => {
    if (!removeTarget) return;
    setBusy(true);
    try {
      const res = await del(`/society/residents/${removeTarget.id}`);
      toast(res.message || `${res.householdCode} deactivated.`, 'success');
      setRemoveTarget(null); reload();
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setBusy(false); }
  };

  const doApprove = async () => {
    if (!approveTarget) return;
    setBusy(true);
    try {
      await post(`/shop/listings/${approveTarget.id}/approve`, {});
      toast(`Listing “${approveTarget.title}” is now live in the shop.`, 'success');
      setApproveTarget(null); reload();
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setBusy(false); }
  };

  const doReject = async () => {
    setRejectErr('');
    if (rejectReason.trim().length < 3) { setRejectErr('Give a short reason so the resident can fix the listing.'); return; }
    setBusy(true);
    try {
      await post(`/shop/listings/${rejectTarget.id}/reject`, { reason: rejectReason.trim() });
      toast(`Listing rejected and stock returned to the resident’s share-back.`, 'success');
      setRejectTarget(null); setRejectReason(''); reload();
    } catch (err) { setRejectErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  if (loading && !data) return <LoadingBlock rows={6} label="Loading residents" />;
  if (error && !data) return <ErrorState message={errorMessage(error)} onRetry={reload} />;
  if (!data) return null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Residents"
        subtitle="Households in your society, their segregation record, share-back allocation and pending resident listings. Records use pseudonymous household codes."
        actions={<Button icon={UserPlus} onClick={openAdd}>Add resident</Button>}
      />

      {tempResult ? <TempPasswordBox result={tempResult} onDismiss={() => setTempResult(null)} /> : null}

      {/* Join code + share-back */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="card-pad">
          <SectionHeader title="Society join code" subtitle="Residents enter this code when they register. Share it only with people who live in your society." icon={ShieldCheck} />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="rounded-xl px-4 py-2.5 font-mono text-lg font-bold tracking-wide" style={{ background: 'var(--brand-soft)', color: 'var(--brand)', border: '1px solid var(--border-strong)' }}>{soc.joinCode}</code>
            <CopyButton text={soc.joinCode} label="Copy code" />
            <Link to="/register?role=resident" className="btn btn-secondary btn-sm">Open resident sign-up</Link>
          </div>
          <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>New residents choose Resident on the sign-up page, enter this code and get the next household code automatically. Operator and administrator accounts are never self-registered.</p>
        </Card>

        <Card className="card-pad">
          <SectionHeader title="Compost share-back" subtitle="Share of each approved harvest reserved for households that deposited wet waste into that batch" icon={Package} action={<EstimateBadge />} />
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <Field label="Share-back percentage" htmlFor="sb-percent" error={percentErr} hint="0 turns share-back off. Between 0 and 100." className="w-44">
              <input id="sb-percent" type="number" min="0" max="100" step="1" className="input" value={percent} onChange={(e) => { setPercent(e.target.value); setPercentErr(''); }} inputMode="decimal" />
            </Field>
            <Button onClick={saveShareBack} loading={savingPercent} disabled={percent === ''}>Save percentage</Button>
            {Number(percent) === 0 ? <Badge tone="gray">Share-back off</Badge> : <Badge tone="green">{num(Number(percent) || 0, 2)}% enabled</Badge>}
          </div>
          <p className="mt-2 text-[11px]" style={{ color: 'var(--muted)' }}>{soc.shareBackFormula}. Allocation is an estimate that changes as more deposits are verified. Residents can list surplus share-back compost after you approve it; until a percentage above 0 is set, residents cannot list compost.</p>
        </Card>
      </div>

      {/* Pending listings */}
      {pendingListings.length ? (
        <Card className="card-pad" style={{ borderColor: 'var(--warn)' }}>
          <SectionHeader title={`Resident listings waiting for approval (${pendingListings.length})`} subtitle="Only your society’s residents’ listings appear here. Approve to publish in the shop or reject with a reason to return the stock." icon={Store} />
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {pendingListings.map((l) => (
              <div key={l.id} className="card-soft p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-heading text-base font-semibold">{l.title}</p>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{l.sellerName} · batch {l.batchId} · submitted {relativeTime(l.createdAt)}</p>
                  </div>
                  <Badge tone="amber">Pending approval</Badge>
                </div>
                {l.description ? <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>{l.description}</p> : null}
                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
                  <span><span style={{ color: 'var(--muted)' }}>Quantity </span><strong>{kg(l.quantityKg)}</strong></span>
                  <span><span style={{ color: 'var(--muted)' }}>Price </span><strong>{money(l.pricePerKg)}/kg</strong></span>
                  <span><span style={{ color: 'var(--muted)' }}>Line total </span><strong>{money(l.pricePerKg * l.quantityKg)}</strong></span>
                </div>
                <p className="mt-2 text-[11px]" style={{ color: 'var(--text-2)' }}><span style={{ color: 'var(--muted)' }}>Intended use: </span>{l.intendedUse}</p>
                <p className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>{l.qualitySummary}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(l.passportToken || l.batchId) ? <Link to={`/passport/${l.passportToken || ''}`} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm"><QrCode size={14} aria-hidden="true" /> View passport</Link> : null}
                  <Button size="sm" variant="secondary" icon={X} onClick={() => { setRejectTarget(l); setRejectReason(''); setRejectErr(''); }}>Reject</Button>
                  <Button size="sm" icon={CheckCircle2} onClick={() => setApproveTarget(l)}>Approve & publish</Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {/* Residents table */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-0 pt-4 sm:px-5">
          <SectionHeader title={`Households (${residents.length})`} subtitle="Deposits use the household code — names and phone numbers are kept only for account administration." icon={Users} />
        </div>
        {residents.length ? (
          <div className="table-wrap !rounded-none !border-0">
            <table className="data">
              <thead>
                <tr>
                  <th>Household</th>
                  <th>Resident</th>
                  <th>Phone</th>
                  <th>Deposits</th>
                  <th>Verified kg</th>
                  <th>Segregation</th>
                  <th>Share-back available</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {residents.map((r) => (
                  <tr key={r.id}>
                    <td className="font-semibold whitespace-nowrap">{r.householdCode}</td>
                    <td className="whitespace-nowrap">{r.residentName}{!r.hasLogin ? <span className="ml-1"><Badge tone="gray">No login</Badge></span> : null}</td>
                    <td className="whitespace-nowrap text-xs">{r.phone || '—'}</td>
                    <td className="whitespace-nowrap">{r.depositsCount}{r.flaggedCount ? <span className="block text-[11px]" style={{ color: 'var(--danger)' }}>{r.flaggedCount} flagged</span> : null}</td>
                    <td className="whitespace-nowrap font-semibold">{kg(r.totalKg)}</td>
                    <td className="whitespace-nowrap">
                      <Badge tone={r.segregationScore >= 90 ? 'green' : r.segregationScore >= 70 ? 'amber' : 'red'}>{r.segregationScore}/100</Badge>
                    </td>
                    <td className="whitespace-nowrap">
                      <span className="font-semibold">{kg(r.shareBack?.availableKg ?? 0)}</span>
                      <span className="block text-[11px]" style={{ color: 'var(--muted)' }}>of {kg(r.shareBack?.allocationKg ?? 0)} · used {kg(r.shareBack?.usedKg ?? 0)}</span>
                    </td>
                    <td><Badge tone={r.active ? 'green' : 'gray'}>{r.active ? 'Active' : 'Inactive'}</Badge></td>
                    <td className="whitespace-nowrap">
                      {r.active ? (
                        <div className="flex flex-wrap gap-1.5">
                          {r.hasLogin ? <Button size="sm" variant="secondary" onClick={() => setResetTarget(r)}>Reset access</Button> : null}
                          <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setRemoveTarget(r)}>Deactivate</Button>
                        </div>
                      ) : <span className="text-xs" style={{ color: 'var(--muted)' }}>Deactivated</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-5"><EmptyState icon={Users} title="No households yet" message="Add a resident with their name and phone number, or share the join code so they can register themselves." action={<Button icon={UserPlus} onClick={openAdd}>Add resident</Button>} /></div>
        )}
      </Card>
      <p className="text-xs" style={{ color: 'var(--muted)' }}>Deactivating a household disables its login and keeps historical deposit weights under the household code so batch and share-back records stay traceable. Personal details are not shown to other residents.</p>

      {/* Add resident modal */}
      <Modal open={addOpen} onClose={() => { if (!busy) setAddOpen(false); }} title="Add resident" subtitle="Creates a household code and a login. The resident signs in with their phone number and the temporary password." footer={<><Button variant="secondary" onClick={() => setAddOpen(false)} disabled={busy}>Cancel</Button><Button icon={UserPlus} loading={busy} onClick={doAdd}>Add resident</Button></>}>
        <div className="space-y-3">
          <Field label="Resident name" htmlFor="add-name">
            <input id="add-name" className="input" value={addForm.name} onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))} placeholder="Full name" autoComplete="off" autoFocus />
          </Field>
          <Field label="Phone number" htmlFor="add-phone" hint="This becomes their sign-in identifier.">
            <input id="add-phone" className="input" value={addForm.phone} onChange={(e) => setAddForm((f) => ({ ...f, phone: e.target.value }))} placeholder="10-digit mobile number" inputMode="tel" autoComplete="off" />
          </Field>
          {addErr ? <InlineAlert tone="danger" role="alert">{addErr}</InlineAlert> : null}
          <p className="text-xs" style={{ color: 'var(--muted)' }}>A one-time temporary password is generated by the server and shown after the resident is created. Existing sessions for this household, if any, are not affected.</p>
        </div>
      </Modal>

      <ConfirmDialog open={Boolean(resetTarget)} onClose={() => setResetTarget(null)} onConfirm={doReset} loading={busy} title="Reset access for this household?" message={resetTarget ? `A new temporary password will be generated for ${resetTarget.householdCode} (${resetTarget.residentName}) and all existing sessions will be signed out. The old password stops working immediately.` : ''} confirmLabel="Reset access" />
      <ConfirmDialog open={Boolean(removeTarget)} onClose={() => setRemoveTarget(null)} onConfirm={doRemove} loading={busy} tone="danger" title="Deactivate this household?" message={removeTarget ? `${removeTarget.householdCode} (${removeTarget.residentName}) will be signed out and can no longer sign in or record deposits. Historical delivery weights stay under the household code. This cannot be undone from the app.` : ''} confirmLabel="Deactivate household" />
      <ConfirmDialog open={Boolean(approveTarget)} onClose={() => setApproveTarget(null)} onConfirm={doApprove} loading={busy} title="Publish this listing?" message={approveTarget ? `“${approveTarget.title}” (${kg(approveTarget.quantityKg)} at ${money(approveTarget.pricePerKg)}/kg) will go live in the shop with its batch passport attached. The resident is notified.` : ''} confirmLabel="Approve & publish" />

      <Modal open={Boolean(rejectTarget)} onClose={() => { if (!busy) setRejectTarget(null); }} title="Reject resident listing" subtitle={rejectTarget ? `${rejectTarget.title} · ${rejectTarget.sellerName}` : ''} footer={<><Button variant="secondary" onClick={() => setRejectTarget(null)} disabled={busy}>Cancel</Button><Button variant="danger" icon={X} loading={busy} onClick={doReject}>Reject listing</Button></>}>
        <div className="space-y-3">
          <Field label="Reason" htmlFor="rej-reason" error={rejectErr} hint="Shown to the resident in their listing history so they can fix and resubmit.">
            <textarea id="rej-reason" className="input min-h-[84px]" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="e.g. Please use a clearer title or a lower quantity that matches your surplus." maxLength={300} autoFocus />
          </Field>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>Rejecting returns the reserved quantity to the resident’s share-back allocation.</p>
        </div>
      </Modal>
    </div>
  );
}

/* =========================== Store and Inventory ========================== */
const REUSE_PURPOSES = [
  { value: 'society_garden', label: 'Society garden' },
  { value: 'residents', label: 'Residents' },
  { value: 'other', label: 'Other' },
];

export function SocietyStore() {
  useDocumentTitle('Store and Inventory');
  const { toast } = useApp();
  const [params, setParams] = useSearchParams();
  const raw = params.get('view') || 'inventory';
  const view = ['inventory', 'reuse', 'reviews'].includes(raw) ? raw : 'inventory';
  const setView = (v) => {
    const next = new URLSearchParams(params);
    if (v === 'inventory') next.delete('view'); else next.set('view', v);
    setParams(next, { replace: true });
  };

  const inventory = useAsync(() => get('/society/inventory'), []);
  const reuse = useAsync(() => get('/society/reuse'), []);
  const reviews = useAsync(() => get('/society/reviews'), []);

  const [reuseForm, setReuseForm] = useState({ batchId: '', quantityKg: '', purpose: 'society_garden', note: '' });
  const [reuseErr, setReuseErr] = useState('');
  const [reuseBusy, setReuseBusy] = useState(false);

  const batches = inventory.data?.batches || [];
  const totals = inventory.data?.totals;
  const listable = batches.filter((b) => b.listable && (b.unlistedKg ?? 0) > 0.0001);

  // Keep a sensible default batch in the reuse form.
  const chosenBatch = reuseForm.batchId || (listable[0]?.batchId || '');
  const chosenInfo = listable.find((b) => b.batchId === chosenBatch);

  const downloadLabReport = async (batchId, fileName) => {
    try {
      await downloadFile(`/society/inventory/${encodeURIComponent(batchId)}/lab-report/file`, fileName || 'lab-report');
    } catch (err) { toast(errorMessage(err), 'error'); }
  };

  const submitReuse = async () => {
    setReuseErr('');
    const quantityKg = Number(reuseForm.quantityKg);
    if (!chosenBatch) { setReuseErr('Choose a batch with unlisted stock.'); return; }
    if (!Number.isFinite(quantityKg) || quantityKg <= 0) { setReuseErr('Quantity must be greater than 0.'); return; }
    if (chosenInfo && quantityKg > chosenInfo.unlistedKg + 0.0001) { setReuseErr(`Only ${kg(chosenInfo.unlistedKg)} of unlisted stock is available on ${chosenBatch}.`); return; }
    setReuseBusy(true);
    try {
      await post('/society/reuse', { batchId: chosenBatch, quantityKg, purpose: reuseForm.purpose, note: reuseForm.note.trim() });
      toast(`Logged ${quantityKg} kg of internal reuse from ${chosenBatch}.`, 'success');
      setReuseForm({ batchId: '', quantityKg: '', purpose: reuseForm.purpose, note: '' });
      reuse.reload(); inventory.reload();
    } catch (err) { setReuseErr(errorMessage(err)); }
    finally { setReuseBusy(false); }
  };

  const tabs = [
    { value: 'inventory', label: 'Inventory & listings' },
    { value: 'reuse', label: 'Internal reuse' },
    { value: 'reviews', label: 'Reviews' },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Store and Inventory"
        subtitle="Packed compost on hand, store listings for approved batches, internal reuse for society gardens and residents, and buyer reviews."
      />
      <Tabs tabs={tabs} value={view} onChange={setView} label="Store views" />

      <TabPanel panelKey={view} className="space-y-4">
        {view === 'inventory' ? (
        <>
          {inventory.error ? <ErrorState message={errorMessage(inventory.error)} onRetry={inventory.reload} /> : null}
          {inventory.loading && !inventory.data ? <LoadingBlock rows={4} label="Loading inventory" /> : null}
          {inventory.data ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <StatCard label="On hand" value={totals?.onHandKg ?? 0} decimals={2} suffix=" kg" icon={Package} tone="brand" hint="Unlisted + reserved stock" />
                <StatCard label="Unlisted" value={totals?.unlistedKg ?? 0} decimals={2} suffix=" kg" icon={Leaf} tone="lime" hint="Available to list or reuse" delay={0.04} />
                <StatCard label="Reserved" value={totals?.reservedKg ?? 0} decimals={2} suffix=" kg" icon={Clock} tone="compost" hint="Held by open orders" delay={0.08} />
                <StatCard label="Sold" value={totals?.soldKg ?? 0} decimals={2} suffix=" kg" icon={ShoppingBag} tone="brand" hint="Delivered orders" delay={0.12} />
                <StatCard label="Reused internally" value={totals?.reusedKg ?? 0} decimals={2} suffix=" kg" icon={Recycle} tone="lime" hint="Society garden and residents" delay={0.16} />
              </div>

              <Card className="card-pad">
                <SectionHeader title="Approved batches" subtitle="Only harvested, operator-approved batches with a generated intended-use label can be listed or reused" icon={ShieldCheck} />
                {batches.length ? (
                  <div className="mt-4 grid gap-4 lg:grid-cols-2">
                    {batches.map((b) => (
                      <div key={b.id} className="card-soft p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-heading text-base font-semibold">Batch {b.batchId}</p>
                            <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>Harvested {fmtDate(b.harvestedAt)} · {kg(b.finalWeightKg)} measured · {b.bagsCount} bags packed</p>
                          </div>
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Badge tone="lime">{b.maturityLabel}</Badge>
                            <Badge tone="brand">Quality {b.qualityScore}/100</Badge>
                            <Badge tone={b.listable ? 'green' : 'gray'}>{b.listable ? 'Listable' : 'Not listable'}</Badge>
                          </div>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                          <div><p style={{ color: 'var(--muted)' }}>Packed</p><p className="font-semibold">{kg(b.totalPackedKg)}</p></div>
                          <div><p style={{ color: 'var(--muted)' }}>Unlisted</p><p className="font-semibold">{kg(b.unlistedKg)}</p></div>
                          <div><p style={{ color: 'var(--muted)' }}>Reserved / sold</p><p className="font-semibold">{kg(b.reservedKg)} / {kg(b.soldKg)}</p></div>
                          <div><p style={{ color: 'var(--muted)' }}>On hand</p><p className="font-semibold">{kg(b.onHandKg)}</p></div>
                        </div>
                        <p className="mt-2.5 text-xs" style={{ color: 'var(--text-2)' }}>{b.qualitySummary}</p>
                        <p className="mt-1 text-[11px]" style={{ color: 'var(--text-2)' }}><span style={{ color: 'var(--muted)' }}>Intended use: </span>{b.intendedUse}</p>
                        <div className="mt-3 rounded-xl px-3 py-2.5 text-xs" style={{ background: 'var(--surface)' }}>
                          <p className="flex flex-wrap items-center gap-1.5 font-semibold"><Sparkles size={13} aria-hidden="true" /> Suggested price: {money(b.priceSuggestion.suggestedPricePerKg)}/kg <EstimateBadge /></p>
                          <p className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>Indicative range {money(b.priceSuggestion.min)}–{money(b.priceSuggestion.max)}/kg · {b.activeListings} active listing{b.activeListings === 1 ? '' : 's'}</p>
                          <p className="mt-1 text-[11px]" style={{ color: 'var(--text-2)' }}>{(b.priceSuggestion.reasons || [])[0]}</p>
                        </div>
                        {b.buyerMatches?.buyers?.length ? (
                          <div className="mt-2 rounded-xl px-3 py-2.5 text-xs" style={{ background: 'var(--surface)' }}>
                            <p className="flex flex-wrap items-center gap-1.5 font-semibold"><Users size={13} aria-hidden="true" /> Buyer matches <EstimateBadge /> <Badge tone="outline">Indicative</Badge></p>
                            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>{b.buyerMatches.note}</p>
                            <ul className="mt-2 space-y-2">
                              {b.buyerMatches.buyers.slice(0, 3).map((m) => (
                                <li key={m.buyerId} className="rounded-lg p-2" style={{ background: 'var(--surface-2)' }}>
                                  <p className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                                    <span>{m.buyerName}</span>
                                    <span>Match {m.matchScore}/100 · {m.recommendedQtyKg != null ? `suggested ${m.recommendedQtyKg} kg` : 'quantity not estimated'}</span>
                                  </p>
                                  <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-2)' }}>{m.reason}</p>
                                  <p className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>
                                    Data used: {m.data.map((d) => `${d.label}: ${d.value} (${d.source})`).join(' · ')}
                                  </p>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        {b.labReport ? (
                          <div className="mt-2 rounded-xl px-3 py-2.5 text-xs" style={{ background: 'var(--surface)' }}>
                            <p className="flex flex-wrap items-center gap-1.5 font-semibold"><FlaskConical size={13} aria-hidden="true" /> Lab report: {b.labReport.reportNumber} <Badge tone={b.labReport.file?.available === false ? 'amber' : 'green'}>{b.labReport.file?.available === false ? 'Report unavailable' : 'On record'}</Badge></p>
                            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-2)' }}>
                              {b.labReport.labName} · reported {fmtDate(b.labReport.reportedAt)}{b.labReport.sampleDate ? ` · sampled ${fmtDate(b.labReport.sampleDate)}` : ''}{b.labReport.parameters?.length ? ` · ${b.labReport.parameters.length} recorded parameter${b.labReport.parameters.length === 1 ? '' : 's'}` : ''}
                            </p>
                            {b.labReport.file?.available === false ? (
                              <p className="mt-1 flex items-start gap-1 text-xs font-medium" style={{ color: 'var(--danger)' }} role="status">
                                <TriangleAlert size={13} className="mt-0.5 shrink-0" aria-hidden="true" /> Report unavailable — the attached lab report file could not be found in storage.
                              </p>
                            ) : (
                              <button type="button" className="link mt-1 inline-flex items-center gap-1 text-xs" onClick={() => downloadLabReport(b.batchId, b.labReport.file?.originalName)}>
                                <FileText size={13} aria-hidden="true" /> Open lab report file
                              </button>
                            )}
                          </div>
                        ) : (
                          <p className="mt-2 text-[11px]" style={{ color: 'var(--muted)' }}>Lab report: not on record. No nutrient, organic or edible-crop claim is made and buyer matching cites a report only when one is attached.</p>
                        )}
                        {b.passportToken ? <Link to={`/passport/${b.passportToken}`} target="_blank" rel="noopener noreferrer" className="link mt-2.5 inline-flex items-center gap-1 text-xs"><QrCode size={13} aria-hidden="true" /> Public batch passport</Link> : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>No approved, harvested batches yet. Once the Processing Operator harvests and approves a batch with a generated intended-use label, its inventory appears here for listing or reuse.</p>
                )}
              </Card>

              <MyListingsView role="society_admin" />
            </>
          ) : null}
        </>
      ) : null}

      {view === 'reuse' ? (
        <>
          {reuse.error ? <ErrorState message={errorMessage(reuse.error)} onRetry={reuse.reload} /> : null}
          {reuse.loading && !reuse.data ? <LoadingBlock rows={3} label="Loading reuse records" /> : null}
          <div className="grid gap-5 xl:grid-cols-[1fr_1.35fr]">
            <Card className="card-pad">
              <SectionHeader title="Log internal reuse" subtitle="Compost used by the society itself (gardens, common areas) or given to residents — not sold" icon={Recycle} />
              {listable.length ? (
                <div className="mt-4 space-y-3">
                  <Field label="Batch" htmlFor="reuse-batch" hint={chosenInfo ? `${kg(chosenInfo.unlistedKg)} unlisted kg available · ${chosenInfo.intendedUse}` : undefined}>
                    <select id="reuse-batch" className="select" value={chosenBatch} onChange={(e) => setReuseForm((f) => ({ ...f, batchId: e.target.value }))}>
                      {listable.map((b) => <option key={b.batchId} value={b.batchId}>{b.batchId} · {kg(b.unlistedKg)} unlisted</option>)}
                    </select>
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Quantity (kg)" htmlFor="reuse-qty" hint={chosenInfo ? `Up to ${kg(chosenInfo.unlistedKg)}` : undefined}>
                      <input id="reuse-qty" type="number" min="0.01" step="0.1" max={chosenInfo?.unlistedKg ?? undefined} className="input" value={reuseForm.quantityKg} onChange={(e) => setReuseForm((f) => ({ ...f, quantityKg: e.target.value }))} inputMode="decimal" placeholder="e.g. 2" />
                    </Field>
                    <Field label="Purpose" htmlFor="reuse-purpose">
                      <select id="reuse-purpose" className="select" value={reuseForm.purpose} onChange={(e) => setReuseForm((f) => ({ ...f, purpose: e.target.value }))}>
                        {REUSE_PURPOSES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                      </select>
                    </Field>
                  </div>
                  <Field label="Note (optional)" htmlFor="reuse-note">
                    <input id="reuse-note" className="input" value={reuseForm.note} onChange={(e) => setReuseForm((f) => ({ ...f, note: e.target.value }))} placeholder="e.g. Community garden beds near Block B" maxLength={300} />
                  </Field>
                  {reuseErr ? <InlineAlert tone="danger" role="alert">{reuseErr}</InlineAlert> : null}
                  <Button icon={Recycle} onClick={submitReuse} loading={reuseBusy} className="w-full">Log reuse</Button>
                  <p className="text-[11px]" style={{ color: 'var(--muted)' }}>Reuse moves stock from the batch’s unlisted inventory. It cannot exceed the available unlisted stock and is recorded with your name and the time.</p>
                </div>
              ) : (
                <InlineAlert tone="info" className="mt-3">No listable batch has unlisted stock right now. Harvest and pack a batch, or wait for open orders to be delivered or cancelled, before logging reuse.</InlineAlert>
              )}
            </Card>

            <Card className="card-pad">
              <SectionHeader title="Reuse records" subtitle={reuse.data ? `${reuse.data.records?.length || 0} entries · ${kg(reuse.data.totalKg ?? 0)} reused` : ''} icon={History} />
              {(reuse.data?.records || []).length ? (
                <div className="table-wrap mt-4">
                  <table className="data">
                    <thead><tr><th>When</th><th>Batch</th><th>Quantity</th><th>Purpose</th><th>Note</th><th>Recorded by</th></tr></thead>
                    <tbody>
                      {reuse.data.records.map((r) => (
                        <tr key={r.id}>
                          <td className="whitespace-nowrap">{fmtDate(r.createdAt)}<span className="block text-[11px]" style={{ color: 'var(--muted)' }}>{relativeTime(r.createdAt)}</span></td>
                          <td className="whitespace-nowrap font-semibold">{r.batchId}</td>
                          <td className="whitespace-nowrap font-semibold">{kg(r.quantityKg)}</td>
                          <td className="whitespace-nowrap">{REUSE_PURPOSES.find((p) => p.value === r.purpose)?.label || titleCase(r.purpose)}</td>
                          <td className="max-w-[220px] text-xs">{r.note || '—'}</td>
                          <td className="whitespace-nowrap text-xs">{r.recordedByName || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>No internal reuse recorded yet. Log compost used in society gardens or given to residents so stock and impact stay accurate.</p>}
            </Card>
          </div>
        </>
      ) : null}

      {view === 'reviews' ? (
        <>
          {reviews.error ? <ErrorState message={errorMessage(reviews.error)} onRetry={reviews.reload} /> : null}
          {reviews.loading && !reviews.data ? <LoadingBlock rows={3} label="Loading reviews" /> : null}
          {reviews.data ? (
            <Card className="card-pad">
              <SectionHeader title="Buyer reviews" subtitle={`Average ${reviews.data.averageRating ?? '—'} / 5 across non-hidden reviews of your society’s store and residents’ listings. Hidden reviews are managed by the Platform Administrator.`} icon={Star} />
              {(reviews.data.reviews || []).length ? (
                <div className="mt-4 space-y-3">
                  {reviews.data.reviews.map((rv) => (
                    <div key={rv.id} className="card-soft p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Stars value={rv.rating} size={14} />
                          <Badge tone="gray">{rv.rating}/5</Badge>
                          {rv.hidden ? <Badge tone="red">Hidden</Badge> : <Badge tone="green">Published</Badge>}
                          {rv.seededDemo ? <DemoBadge /> : null}
                        </div>
                        <span className="text-[11px]" style={{ color: 'var(--muted)' }}>{fmtDate(rv.createdAt)}</span>
                      </div>
                      <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-2)' }}>“{rv.comment}”</p>
                      <p className="mt-1.5 text-[11px]" style={{ color: 'var(--muted)' }}>{rv.buyerDisplay} · order {rv.orderNo} · {rv.listingTitle || `batch ${rv.batchId}`}</p>
                      {rv.hidden && rv.hiddenReason ? <p className="mt-1 text-[11px]" style={{ color: 'var(--danger)' }}>Hidden reason: {rv.hiddenReason}</p> : null}
                    </div>
                  ))}
                </div>
              ) : <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>No reviews yet. Buyers can review a delivered order from their Orders page.</p>}
            </Card>
          ) : null}
        </>
      ) : null}
      </TabPanel>
    </div>
  );
}

/* ================================ Orders ================================= */
export function SocietyOrders() {
  useDocumentTitle('Orders');
  return (
    <div className="space-y-4">
      <PageHeader
        title="Orders"
        subtitle="Orders for your society store and resident listings. Update status as the sale progresses; totals are calculated on the server."
      />
      <OrdersView heading={false} />
    </div>
  );
}
