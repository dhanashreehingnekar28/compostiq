import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowLeft, ArrowRight, CalendarDays, CheckCircle2, ChevronRight, Clock, Cpu, Droplets,
  FileCheck2, FileText, Flame, FlaskConical, Gauge as GaugeIcon, History, Layers, Leaf, ListChecks, Package, Plus, Printer,
  QrCode, RefreshCw, RotateCcw, Scale, ShieldAlert, ShieldCheck, Sparkles, Thermometer, Timer, Trash2, TriangleAlert,
  Upload, Waves, Weight, Wind, Wrench, X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { get, post, put, del, downloadFile, errorMessage } from '../lib/api.js';
import { useAsync, useCountdown, useDocumentTitle, usePolling } from '../lib/hooks.js';
import { kg, fmtDate, fmtDateTime, fmtTime, relativeTime, countdown, titleCase, statusTone, num } from '../lib/format.js';
import {
  Badge, Button, Card, ConfirmDialog, DataTable, DemoBadge, EmptyState, ErrorState, EstimateBadge, EstimateCard, Field,
  Gauge, InlineAlert, KeyValue, LoadingBlock, Modal, PageHeader, SectionHeader, SourceBadge, Spinner, StatCard, TabPanel, Tabs,
  Timeline, ToggleChip,
} from '../components/ui/index.jsx';
import { ReadingsChart } from '../components/Charts.jsx';

/* ------------------------------ Shared bits ------------------------------ */
function useOperatorDevices() {
  const { data, loading, error, reload } = useAsync(() => get('/operator/devices'), []);
  return { devices: data?.devices || [], loading, error, reload };
}

function DeviceSelect({ devices, value, onChange, label = 'Unit' }) {
  if (!devices.length) return null;
  return (
    <Field label={label} htmlFor="op-device-select" className="w-full sm:w-72">
      <select id="op-device-select" className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        {devices.map((d) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.deviceId} · {d.name}{d.simulation ? ' (simulation)' : ''}
          </option>
        ))}
      </select>
    </Field>
  );
}

function statusBadgeTone(code) {
  if (code === 'online') return 'green';
  if (code === 'fault') return 'red';
  if (code === 'stale') return 'amber';
  return 'gray';
}

function EStopBanner({ device, onReset, busy }) {
  if (!device?.emergencyStop) return null;
  return (
    <div className="callout callout-danger flex flex-wrap items-center justify-between gap-3" role="alert">
      <span className="flex items-start gap-2 text-sm">
        <ShieldAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          <strong>Emergency stop is active.</strong> Stir, spray and dry-material commands are blocked until the unit is inspected and reset.
          {device.emergencyStopAt ? <span className="block text-xs opacity-80">Triggered {fmtDateTime(device.emergencyStopAt)}</span> : null}
        </span>
      </span>
      {onReset ? (
        <Button variant="danger" size="sm" icon={RotateCcw} loading={busy} onClick={onReset}>Reset emergency stop</Button>
      ) : null}
    </div>
  );
}

function AlertList({ alerts = [], onAck, onResolve, busyId, compact = false }) {
  if (!alerts.length) {
    return <p className="text-sm" style={{ color: 'var(--muted)' }}>No open alerts for this unit. Alerts appear here when a reading crosses a threshold or stirring is due.</p>;
  }
  return (
    <div className="space-y-2.5">
      {alerts.map((a) => (
        <div key={a.id} className="card-soft p-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                <TriangleAlert size={15} style={{ color: a.severity === 'high' ? 'var(--danger)' : 'var(--warn)' }} aria-hidden="true" />
                {a.title}
              </p>
              <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>{a.message}</p>
              <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>
                {a.deviceName ? `${a.deviceName} · ` : ''}{a.batchCode ? `Batch ${a.batchCode} · ` : ''}{relativeTime(a.createdAt)}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <Badge tone={a.status === 'open' ? 'red' : a.status === 'acknowledged' ? 'amber' : 'green'}>{titleCase(a.status)}</Badge>
            </div>
          </div>
          {onAck || onResolve ? (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {onAck && a.status === 'open' ? (
                <Button size="sm" variant="secondary" loading={busyId === `ack-${a.id}`} onClick={() => onAck(a)}>Acknowledge</Button>
              ) : null}
              {onResolve && a.status !== 'resolved' ? (
                <Button size="sm" variant="secondary" icon={CheckCircle2} loading={busyId === `res-${a.id}`} onClick={() => onResolve(a)}>Resolve</Button>
              ) : null}
              {a.resolvedByName ? <span className="self-center text-[11px]" style={{ color: 'var(--muted)' }}>Resolved by {a.resolvedByName}</span> : null}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function ReasonDataList({ reasons = [], data = [] }) {
  return (
    <>
      {reasons.length ? (
        <div className="mt-3">
          <p className="eyebrow mb-1">Why</p>
          <ul className="list-disc space-y-1 pl-4 text-xs" style={{ color: 'var(--text-2)' }}>
            {reasons.map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        </div>
      ) : null}
      {data.length ? (
        <div className="mt-3">
          <p className="eyebrow mb-1">Data used</p>
          <ul className="space-y-1 text-xs" style={{ color: 'var(--text-2)' }}>
            {data.map((d, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
                <span className="font-medium">{d.label}: {d.value}</span>
                <span className="text-[11px]" style={{ color: 'var(--muted)' }}>{d.source}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

/* ============================== Dashboard ================================ */
export function OperatorDashboard() {
  useDocumentTitle('Operator Dashboard');
  const { toast, refreshNotifications } = useApp();
  const [params, setParams] = useSearchParams();
  const { devices, loading: dLoading, error: dError, reload: reloadDevices } = useOperatorDevices();
  const selected = params.get('device') || '';
  const deviceId = devices.some((d) => d.deviceId === selected) ? selected : (devices[0]?.deviceId || '');
  const setDeviceId = (id) => {
    const next = new URLSearchParams(params);
    next.set('device', id);
    setParams(next, { replace: true });
  };

  const { data, loading, error, reload } = useAsync(
    () => (deviceId ? get(`/operator/devices/${encodeURIComponent(deviceId)}/dashboard`) : Promise.resolve(null)),
    [deviceId]
  );
  // Poll quietly every 20 s so readings, alerts and countdowns stay current.
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  usePolling(() => { if (deviceId) reloadRef.current(); }, 20000, Boolean(deviceId));

  const [busyId, setBusyId] = useState(null);
  const remaining = useCountdown(data?.stirInfo?.nextStirAt || null);

  const ack = async (a) => {
    setBusyId(`ack-${a.id}`);
    try { await post(`/operator/alerts/${a.id}/ack`, {}); toast('Alert acknowledged.', 'success'); reload(); refreshNotifications(); }
    catch (err) { toast(errorMessage(err), 'error'); }
    finally { setBusyId(null); }
  };
  const resolve = async (a) => {
    setBusyId(`res-${a.id}`);
    try { await post(`/operator/alerts/${a.id}/resolve`, {}); toast('Alert resolved.', 'success'); reload(); refreshNotifications(); }
    catch (err) { toast(errorMessage(err), 'error'); }
    finally { setBusyId(null); }
  };

  if (dLoading && !devices.length) return <LoadingBlock rows={5} label="Loading units" />;
  if (dError && !devices.length) return <ErrorState message={errorMessage(dError)} onRetry={reloadDevices} />;
  if (!devices.length) {
    return (
      <div className="space-y-5">
        <PageHeader title="Dashboard" subtitle="Live unit status, readings, explainable estimates and the next recommended action." />
        <EmptyState icon={Cpu} title="No units registered for your society yet" message="A Platform Administrator registers each ESP32 bin and assigns it to your society. Once a unit is registered it appears here." />
      </div>
    );
  }

  const dev = data?.device;
  const r = data?.latestReading;
  const s = data?.settings || {};
  const est = data?.estimates;
  const rec = data?.recommendation;
  const stir = data?.stirInfo;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dashboard"
        subtitle="Device status, latest readings, explainable estimates and the next recommended action for the selected unit."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={reload} loading={loading}>Refresh</Button>
            <Link to={`/app/controls?device=${encodeURIComponent(deviceId)}`} className="btn btn-primary"><Wrench size={15} aria-hidden="true" /> Open controls</Link>
          </>
        }
      />

      <Card className="card-pad">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <DeviceSelect devices={devices} value={deviceId} onChange={setDeviceId} />
          {dev ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge tone={statusBadgeTone(data.status?.code)}>{data.status?.label || titleCase(data.status?.code)}</Badge>
              {dev.simulation ? <DemoBadge label="Simulation mode" /> : null}
              <Badge tone={data.autoStir?.enabled ? 'green' : 'gray'}>{data.autoStir?.enabled ? 'Society auto-stir ON' : 'Society auto-stir OFF'}</Badge>
              {dev.emergencyStop ? <Badge tone="red">Emergency stop active</Badge> : null}
              <span style={{ color: 'var(--muted)' }}>Last seen {relativeTime(dev.lastSeenAt)}</span>
              <span style={{ color: 'var(--muted)' }}>Last hardware reading {dev.lastHardwareReadingAt ? relativeTime(dev.lastHardwareReadingAt) : 'never'}</span>
            </div>
          ) : null}
        </div>
      </Card>

      <EStopBanner device={dev} onReset={async () => { try { const res = await post(`/operator/devices/${encodeURIComponent(deviceId)}/reset`, {}); toast(res.message || 'Emergency stop reset.', 'success'); reload(); } catch (err) { toast(errorMessage(err), 'error'); } }} />

      {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}
      {loading && !data ? <LoadingBlock rows={5} label="Loading unit dashboard" /> : null}

      {data ? (
        <>
          {/* Recommendation */}
          {rec ? (
            <Card className="card-pad" style={{ borderColor: 'var(--brand)' }}>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="eyebrow">Recommended next action</span>
                    {rec.estimate ? <EstimateBadge /> : null}
                    <Badge tone={rec.severity === 'high' ? 'red' : rec.severity === 'medium' ? 'amber' : 'brand'}>{titleCase(rec.severity || 'info')}</Badge>
                  </div>
                  <h3 className="mt-1.5 font-heading text-lg font-semibold">{rec.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed" style={{ color: 'var(--text-2)' }}>{rec.reason}</p>
                  {rec.data?.length ? (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {rec.data.map((d, i) => (
                        <div key={i} className="rounded-xl px-3 py-2 text-xs" style={{ background: 'var(--surface-2)' }}>
                          <span className="font-semibold">{d.label}: {d.value}</span>
                          <span className="mt-0.5 block text-[11px]" style={{ color: 'var(--muted)' }}>{d.source}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {rec.action === 'inspect' && data.batch ? <Link to={`/app/batches?batch=${encodeURIComponent(data.batch.batchId)}`} className="btn btn-primary btn-sm">Open batch <ArrowRight size={14} aria-hidden="true" /></Link> : null}
                  {['stir', 'spray', 'dry_material'].includes(rec.action) ? <Link to={`/app/controls?device=${encodeURIComponent(deviceId)}`} className="btn btn-primary btn-sm">Open controls <ArrowRight size={14} aria-hidden="true" /></Link> : null}
                  {(rec.action === 'verify_deposits' || rec.action === 'deposits') ? <Link to="/app/deposits" className="btn btn-primary btn-sm">Verify deposits <ArrowRight size={14} aria-hidden="true" /></Link> : null}
                </div>
              </div>
            </Card>
          ) : null}

          {/* Gauges + batch */}
          <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
            <Card className="card-pad">
              <SectionHeader
                title="Latest readings"
                subtitle={r ? `Recorded ${fmtDateTime(r.timestamp)} (${relativeTime(r.timestamp)})` : 'No reading received yet'}
                icon={Activity}
                action={<div className="flex flex-wrap gap-1.5">{r ? <SourceBadge source={r.source} demo={r.demo} simulation={dev?.simulation} /> : <Badge tone="gray">No readings yet</Badge>}{r?.batchId ? <Badge tone="outline">Batch {r.batchId}</Badge> : null}</div>}
              />
              {r ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div className="card-soft flex flex-col items-center p-3">
                    <Gauge value={r.temperature} min={0} max={80} label="Temperature" unit="°C" size={150} zones={[{ from: 0, to: s.tempLow ?? 15, color: 'var(--info)' }, { from: s.tempLow ?? 15, to: s.tempHigh ?? 65, color: '#e07a3f' }, { from: s.tempHigh ?? 65, to: 80, color: 'var(--danger)' }]} />
                    <SourceBadge source={r.source} demo={r.demo} simulation={dev?.simulation} />
                    <p className="mt-1 text-center text-[11px]" style={{ color: 'var(--muted)' }}>Composting range {s.tempLow ?? 15}–{s.tempHigh ?? 65} °C</p>
                  </div>
                  <div className="card-soft flex flex-col items-center p-3">
                    <Gauge value={r.moisture} min={0} max={100} label="Moisture" unit="%" size={150} zones={[{ from: 0, to: s.moistureLow ?? 38, color: 'var(--info)' }, { from: s.moistureLow ?? 38, to: s.moistureHigh ?? 62, color: '#2f8fd8' }, { from: s.moistureHigh ?? 62, to: 100, color: 'var(--warn)' }]} />
                    <SourceBadge source={r.source} demo={r.demo} simulation={dev?.simulation} />
                    <p className="mt-1 text-center text-[11px]" style={{ color: 'var(--muted)' }}>Target band {s.moistureLow ?? 38}–{s.moistureHigh ?? 62}% (target {s.moistureTarget ?? 50}%)</p>
                  </div>
                  <div className="card-soft flex flex-col items-center p-3">
                    <Gauge value={r.weightKg} min={0} max={Math.max(100, Math.ceil((r.weightKg || 0) / 25) * 25 + 25)} label="Bin weight" unit="kg" size={150} zones={[{ from: 0, to: 100000, color: 'var(--brand)' }]} />
                    <SourceBadge source={r.source} demo={r.demo} simulation={dev?.simulation} />
                    <p className="mt-1 text-center text-[11px]" style={{ color: 'var(--muted)' }}>Load-cell weight of bin contents</p>
                  </div>
                </div>
              ) : (
                <InlineAlert tone="info" className="mt-3">No sensor reading has been received from this unit yet. When the ESP32 posts a reading it appears here with its timestamp and source.</InlineAlert>
              )}
              {r?.fault ? <InlineAlert tone="danger" className="mt-3" title="Sensor fault">{r.fault}</InlineAlert> : null}
              <p className="mt-3 text-[11px]" style={{ color: 'var(--muted)' }}>
                Readings are measured values from the {r?.source === 'simulated' ? 'built-in simulator (demo)' : 'unit hardware'} and are never labelled as estimates.
              </p>
            </Card>

            <Card className="card-pad">
              <SectionHeader title="Current batch" subtitle={data.batch ? `${data.batch.batchId} · ${data.batch.wasteType}` : 'No open batch on this unit'} icon={Layers}
                action={data.batch ? <Link to={`/app/batches?batch=${encodeURIComponent(data.batch.batchId)}`} className="btn btn-ghost btn-sm">Open <ChevronRight size={14} aria-hidden="true" /></Link> : <Link to="/app/batches" className="btn btn-secondary btn-sm"><Plus size={14} aria-hidden="true" /> Start batch</Link>} />
              {data.batch ? (
                <>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <Badge tone={data.batch.stage === 'Ready for Harvest' ? 'lime' : 'brand'}>{data.batch.stage}</Badge>
                    <Badge tone={data.batch.inspectionResult === 'approved' ? 'green' : data.batch.inspectionResult === 'rejected' ? 'red' : 'gray'}>Inspection: {titleCase(data.batch.inspectionResult || 'pending')}</Badge>
                  </div>
                  <div className="mt-3">
                    <KeyValue
                      cols={2}
                      items={[
                        { label: 'Starting weight', value: kg(data.batch.startingWeightKg) },
                        { label: 'Dry material added', value: kg(data.batch.dryMaterialAddedKg) },
                        { label: 'Started', value: fmtDate(data.batch.date) },
                        { label: 'Curing days', value: `${data.batch.curingDays} days` },
                      ]}
                    />
                  </div>
                </>
              ) : (
                <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>This unit has no open batch. Create a batch from the Batches page before residents deposit wet waste here.</p>
              )}

              <div className="mt-4 rounded-2xl p-3.5" style={{ background: 'var(--surface-2)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold"><Clock size={14} aria-hidden="true" /> Stirring schedule</p>
                  {stir ? <Badge tone={stir.due ? 'amber' : 'green'}>{stir.due ? 'Stirring due' : 'On schedule'}</Badge> : null}
                </div>
                {stir ? (
                  <>
                    <p className="mt-1.5 font-heading text-xl font-semibold tabular-nums">{stir.due ? 'Due now' : countdown(stir.remainingMs || remaining)}</p>
                    <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>
                      Every {stir.intervalHours} h · last stirred {stir.lastStirAt ? relativeTime(stir.lastStirAt) : 'never'} · next {stir.nextStirAt ? fmtDateTime(stir.nextStirAt) : '—'}
                    </p>
                    <p className="mt-1 text-[11px] font-medium" style={{ color: data.autoStir?.enabled ? 'var(--brand)' : 'var(--muted)' }}>
                      Society auto-stir {data.autoStir?.enabled ? 'ON' : 'OFF'}
                      {data.autoStir?.enabled && stir.nextStirAt ? ` · next auto-stir in ${stir.due ? '0 min (next check)' : countdown(remaining)}` : ''}
                      {data.autoStir?.enabled && data.autoStir?.blockedReason ? ` · currently blocked: ${data.autoStir.blockedReason}` : ''}
                    </p>
                  </>
                ) : <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>No open batch to stir.</p>}
                {data.counters ? <p className="mt-2 text-[11px]" style={{ color: 'var(--muted)' }}>Today ({data.counters.date}): {data.counters.stirCount} stir / {s.motorDailyLimit ?? 6} max · {num(data.counters.sprayLitres, 2)} L sprayed</p> : null}
              </div>
            </Card>
          </div>

          {/* Estimates */}
          {est ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <EstimateCard
                title="Maturity estimate"
                icon={Sparkles}
                subtitle={`${est.maturity.label} · ${est.maturity.stage} · ${est.maturity.ageDays} days old`}
                value={est.maturity.score} unit="/100" score={est.maturity.score}
                reasons={est.maturity.reasons} data={est.maturity.data}
              />
              <EstimateCard
                title="Output estimate"
                icon={Scale}
                subtitle={`Planning estimate from ${kg(est.output.startingWeightKg)} recorded starting weight`}
                value={num(est.output.kg, 1)} unit="kg"
                reasons={est.output.reasons} data={est.output.data}
              >
                <p className="mt-2 text-[11px]" style={{ color: 'var(--muted)' }}>Factor {est.output.factor} (base {est.output.baseFactor}) · contamination adjustment {est.output.contaminationAdjustment}. The measured harvest weight is recorded separately at harvest.</p>
              </EstimateCard>
            </div>
          ) : null}

          {/* Tasks + alerts */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="card-pad">
              <SectionHeader title="Tasks" subtitle="Things that need an operator decision" icon={ListChecks} />
              <div className="mt-3 space-y-2">
                {(data.tasks || []).length ? data.tasks.map((t) => (
                  <Link key={t.id} to={t.link || '/app/dashboard'} className="card-soft card-hover flex items-center gap-3 p-3 text-left">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: t.priority === 'high' ? 'var(--warn-soft)' : 'var(--brand-soft)', color: t.priority === 'high' ? 'var(--warn)' : 'var(--brand)' }}>
                      {t.priority === 'high' ? <AlertTriangle size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{t.title}</span>
                      <span className="block text-[11px]" style={{ color: 'var(--muted)' }}>{t.detail}</span>
                    </span>
                    <ChevronRight size={16} style={{ color: 'var(--muted)' }} aria-hidden="true" />
                  </Link>
                )) : <p className="text-sm" style={{ color: 'var(--muted)' }}>No pending tasks. Everything is up to date.</p>}
              </div>
            </Card>
            <Card className="card-pad">
              <SectionHeader title="Open alerts" subtitle="Raised from recorded readings and schedules" icon={TriangleAlert} />
              <div className="mt-3">
                <AlertList alerts={data.alerts || []} onAck={ack} onResolve={resolve} busyId={busyId} />
              </div>
            </Card>
          </div>

          <p className="text-xs" style={{ color: 'var(--muted)' }}>
            Server time {fmtTime(data.serverTime)}. Thresholds come from platform settings and can only be changed by a Platform Administrator. {dev?.simulation ? 'This unit is simulated (Demo data).' : ''}
          </p>
        </>
      ) : null}
    </div>
  );
}

/* =============================== Controls ================================ */
const DRY_MATERIALS = ['Sawdust', 'Dry leaves', 'Shredded cardboard', 'Straw', 'Wood chips', 'Dry garden clippings', 'Other'];

export function OperatorControls() {
  useDocumentTitle('Controls');
  const { toast, refreshNotifications } = useApp();
  const [params, setParams] = useSearchParams();
  const { devices, loading: dLoading, error: dError, reload: reloadDevices } = useOperatorDevices();
  const selected = params.get('device') || '';
  const deviceId = devices.some((d) => d.deviceId === selected) ? selected : (devices[0]?.deviceId || '');
  const setDeviceId = (id) => {
    const next = new URLSearchParams(params);
    next.set('device', id);
    setParams(next, { replace: true });
  };

  const { data, loading, error, reload } = useAsync(
    () => (deviceId ? get(`/operator/devices/${encodeURIComponent(deviceId)}/controls`) : Promise.resolve(null)),
    [deviceId]
  );
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  usePolling(() => { if (deviceId) reloadRef.current(); }, 20000, Boolean(deviceId));

  const [stirOpen, setStirOpen] = useState(false);
  const [sprayOpen, setSprayOpen] = useState(false);
  const [dryOpen, setDryOpen] = useState(false);
  const [estopOpen, setEstopOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [sprayLitres, setSprayLitres] = useState('');
  const [sprayErr, setSprayErr] = useState('');
  const [sprayResult, setSprayResult] = useState(null);

  const [dryForm, setDryForm] = useState({ material: 'Sawdust', quantityKg: '', note: '' });
  const [dryErr, setDryErr] = useState('');
  const [dryResult, setDryResult] = useState(null);

  const [stirResult, setStirResult] = useState(null);

  const dev = data?.device;
  const r = data?.latestReading;
  const batch = data?.batch;
  const limits = data?.limits;
  const sim = Boolean(dev?.simulation);
  const autoRemaining = useCountdown(data?.autoStir?.nextStirAt || null);
  const moisture = r?.moisture;
  const isDry = moisture != null && moisture < (limits?.moistureLow ?? 38);
  const isWet = moisture != null && moisture > (limits?.moistureHigh ?? 62);
  const readyForHarvest = batch?.stage === 'Ready for Harvest';
  const noBatch = !batch;
  const estop = Boolean(dev?.emergencyStop);

  const recommendedLitres = useMemo(() => {
    if (moisture == null || !limits) return 0;
    const delta = Math.max(0, (limits.moistureTarget ?? 50) - moisture);
    return Math.min(limits.sprayPerRunLimitL, Math.round(delta * 0.08 * 10) / 10);
  }, [moisture, limits]);

  const openSpray = () => {
    setSprayErr(''); setSprayResult(null);
    setSprayLitres(recommendedLitres > 0 ? String(recommendedLitres) : '');
    setSprayOpen(true);
    // Refresh so the recommended amount shown in the dialog matches the server's latest reading.
    reload();
  };

  // If the refresh above (or a background poll) brings a newer reading while the spray dialog is open,
  // move the prefilled amount to the new recommendation — unless the operator has typed their own value.
  const prevRecommended = useRef(recommendedLitres);
  useEffect(() => {
    const prev = prevRecommended.current;
    prevRecommended.current = recommendedLitres;
    if (!sprayOpen || recommendedLitres === prev) return;
    setSprayLitres((cur) => (cur === '' || cur === String(prev) ? (recommendedLitres > 0 ? String(recommendedLitres) : '') : cur));
  }, [recommendedLitres, sprayOpen]);

  const doStir = async () => {
    setBusy(true);
    try {
      const res = await post(`/operator/devices/${encodeURIComponent(deviceId)}/stir`, {});
      setStirResult(res);
      toast(res.message || 'Stir command completed.', 'success');
      setStirOpen(false); reload(); refreshNotifications();
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setBusy(false); }
  };

  const doSpray = async () => {
    setSprayErr('');
    const litres = Number(sprayLitres);
    if (!Number.isFinite(litres) || litres <= 0) { setSprayErr('Enter a spray quantity in litres.'); return; }
    setBusy(true);
    try {
      const res = await post(`/operator/devices/${encodeURIComponent(deviceId)}/spray`, { litres });
      setSprayResult(res);
      toast(res.message || 'Spray recorded.', 'success');
      setSprayOpen(false); reload(); refreshNotifications();
    } catch (err) { setSprayErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const doDry = async () => {
    setDryErr('');
    const quantityKg = Number(dryForm.quantityKg);
    if (!dryForm.material.trim()) { setDryErr('Choose or enter a dry material.'); return; }
    if (!Number.isFinite(quantityKg) || quantityKg < 0.1 || quantityKg > 20) { setDryErr('Quantity must be between 0.1 and 20 kg.'); return; }
    setBusy(true);
    try {
      const res = await post(`/operator/devices/${encodeURIComponent(deviceId)}/dry-material`, { material: dryForm.material.trim(), quantityKg, note: dryForm.note.trim() });
      setDryResult(res);
      toast(res.message || 'Dry material logged.', 'success');
      setDryOpen(false); reload(); refreshNotifications();
    } catch (err) { setDryErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const doEstop = async () => {
    setBusy(true);
    try {
      const res = await post(`/operator/devices/${encodeURIComponent(deviceId)}/emergency-stop`, {});
      toast(res.message || 'Emergency stop active.', 'success');
      setEstopOpen(false); reload(); refreshNotifications();
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setBusy(false); }
  };

  const doReset = async () => {
    setBusy(true);
    try {
      const res = await post(`/operator/devices/${encodeURIComponent(deviceId)}/reset`, {});
      toast(res.message || 'Emergency stop reset.', 'success');
      reload(); refreshNotifications();
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setBusy(false); }
  };

  if (dLoading && !devices.length) return <LoadingBlock rows={5} label="Loading units" />;
  if (dError && !devices.length) return <ErrorState message={errorMessage(dError)} onRetry={reloadDevices} />;
  if (!devices.length) {
    return (
      <div className="space-y-5">
        <PageHeader title="Controls" subtitle="Stir, spray, add dry material and use the emergency stop — each action is checked against interlocks and limits on the server." />
        <EmptyState icon={Cpu} title="No units registered yet" message="Controls become available once a Platform Administrator registers a bin for your society." />
      </div>
    );
  }

  const blockReason = (kind) => {
    if (estop) return 'Emergency stop is active. Reset it after inspecting the unit.';
    if (noBatch) return 'No open batch on this unit.';
    if (kind === 'stir' && readyForHarvest) return 'This batch is at Ready for Harvest and should not be stirred.';
    if (kind === 'spray' && readyForHarvest) return 'This batch is drying for harvest. Spraying is blocked.';
    if (kind === 'dry' && readyForHarvest) return 'Adding dry material is blocked at Ready for Harvest.';
    if (kind === 'stir' && limits && limits.stirsRemainingToday <= 0) return `Daily stir limit reached (${limits.motorDailyLimit} per day).`;
    if (kind === 'spray' && limits && limits.sprayRemainingTodayL <= 0) return `Daily spray limit reached (${limits.sprayDailyLimitL} L per day).`;
    return '';
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Controls"
        subtitle="Actuator commands are checked on the server for interlocks, per-run and daily limits, and emergency stop. Every command is written to the batch log and audit trail."
        actions={<Button variant="secondary" icon={RefreshCw} onClick={reload} loading={loading}>Refresh</Button>}
      />

      <Card className="card-pad">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <DeviceSelect devices={devices} value={deviceId} onChange={setDeviceId} />
          {dev ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge tone={statusBadgeTone(data.status?.code)}>{data.status?.label || titleCase(data.status?.code)}</Badge>
              {dev.simulation ? <DemoBadge label="Simulation mode" /> : <Badge tone="outline">Hardware unit</Badge>}
              <Badge tone={data.autoStir?.enabled ? 'green' : 'gray'}>{data.autoStir?.enabled ? 'Society auto-stir ON' : 'Society auto-stir OFF'}</Badge>
              {r ? <SourceBadge source={r.source} demo={r.demo} simulation={sim} /> : <Badge tone="gray">No readings yet</Badge>}
              {batch ? <Badge tone="outline">Batch {batch.batchId} · {batch.stage}</Badge> : <Badge tone="gray">No open batch</Badge>}
              {dev ? <span style={{ color: 'var(--muted)' }}>Last hardware reading {dev.lastHardwareReadingAt ? relativeTime(dev.lastHardwareReadingAt) : 'never'}</span> : null}
            </div>
          ) : null}
        </div>
      </Card>

      <EStopBanner device={dev} onReset={doReset} busy={busy} />

      {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}
      {loading && !data ? <LoadingBlock rows={5} label="Loading controls" /> : null}

      {data ? (
        <>
          {!sim && dev ? (
            <InlineAlert tone="info" icon={Cpu}>
              This is a hardware unit. Commands are queued for the ESP32 to collect over HTTP; readings update when the unit next posts. {readyForHarvest ? 'The batch is at Ready for Harvest.' : ''}
            </InlineAlert>
          ) : null}

          {/* Result messages */}
          {stirResult ? (
            <InlineAlert tone="success" title="Stir command completed" icon={CheckCircle2}>{stirResult.message || `Motor ran for ${limits?.motorRunSeconds} s.`} {stirResult.stirsRemainingToday != null ? `${stirResult.stirsRemainingToday} stirs remaining today.` : ''}</InlineAlert>
          ) : null}
          {sprayResult ? (
            <InlineAlert tone={sprayResult.improved === false ? 'warn' : 'success'} title="Spray recorded" icon={Droplets}>
              {sprayResult.message}
              {sprayResult.correction ? (
                <span className="mt-1 block text-xs">
                  Before {sprayResult.correction.beforeMoisture}% → after {sprayResult.correction.afterMoisture}% (target {sprayResult.correction.target}%). Verdict: <strong>{sprayResult.correction.improved ? 'Improved' : 'Not improved'}</strong>.
                </span>
              ) : null}
            </InlineAlert>
          ) : null}
          {dryResult ? (
            <InlineAlert tone={dryResult.improved === false ? 'warn' : 'success'} title="Dry material logged" icon={Leaf}>
              {dryResult.message}
              {dryResult.correction && !dryResult.recheckPending ? (
                <span className="mt-1 block text-xs">Before {dryResult.correction.beforeMoisture}% → after {dryResult.correction.afterMoisture}% (target {dryResult.correction.target}%). Verdict: <strong>{dryResult.correction.improved ? 'Improved' : 'Not improved'}</strong>.</span>
              ) : null}
            </InlineAlert>
          ) : null}

          {/* Readings snapshot */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Temperature" value={r?.temperature ?? 0} decimals={1} suffix=" °C" icon={Thermometer} tone="compost" hint={r ? `Reading at ${fmtTime(r.timestamp)}${r.source === 'simulated' ? ' · simulated' : ''}` : 'No reading yet'} />
            <StatCard label="Moisture" value={r?.moisture ?? 0} decimals={1} suffix="%" icon={Droplets} tone="brand" hint={limits ? `Target ${limits.moistureLow}–${limits.moistureHigh}% · target ${limits.moistureTarget}%` : ''} delay={0.04} />
            <StatCard label="Bin weight" value={r?.weightKg ?? 0} decimals={1} suffix=" kg" icon={Weight} tone="brand" hint="Load-cell weight" delay={0.08} />
            <StatCard label="Stirs remaining today" value={limits?.stirsRemainingToday ?? 0} icon={RefreshCw} tone="lime" hint={limits ? `${limits.stirsToday} of ${limits.motorDailyLimit} used` : ''} delay={0.12} />
          </div>

          {/* Actuator cards */}
          <div className="grid gap-4 lg:grid-cols-3">
            {/* Stir */}
            <Card className="card-pad flex flex-col">
              <SectionHeader title="Stir the pile" subtitle={`Runs the motor for ${limits?.motorRunSeconds ?? 30} s to add air.`} icon={RefreshCw} />
              <div className="mt-3 flex-1 space-y-2 text-xs" style={{ color: 'var(--text-2)' }}>
                <p className="flex justify-between gap-2"><span>Schedule</span><span className="font-medium">{data.settings?.stirIntervalHours ?? 24} h between stirs</span></p>
                <p className="flex justify-between gap-2"><span>Last stirred</span><span className="font-medium">{dev.lastStirAt ? relativeTime(dev.lastStirAt) : 'Never'}</span></p>
                <p className="flex justify-between gap-2"><span>Today</span><span className="font-medium">{limits?.stirsToday ?? 0} / {limits?.motorDailyLimit ?? 6} stirs</span></p>
                <p className="flex justify-between gap-2"><span>Stirring status</span><span className="font-medium">{data.stirInfo?.due ? 'Due now' : data.stirInfo ? countdown(data.stirInfo.remainingMs || 0) + ' to next' : '—'}</span></p>
                <p className="flex justify-between gap-2"><span>Society auto-stir</span><span className="font-medium">{data.autoStir?.enabled ? 'ON' : 'OFF'}</span></p>
                <p className="flex justify-between gap-2"><span>Next auto-stir</span><span className="font-medium">{data.autoStir?.enabled ? (data.autoStir?.due ? 'Next server check' : `in ${countdown(autoRemaining)}`) : 'Paused'}</span></p>
              </div>
              {data.autoStir?.enabled && data.autoStir?.blockedReason ? <p className="mt-3 text-xs" style={{ color: 'var(--warn)' }}>Auto-stir blocked: {data.autoStir.blockedReason}</p> : null}
              {blockReason('stir') ? <p className="mt-3 text-xs" style={{ color: 'var(--warn)' }}>{blockReason('stir')}</p> : null}
              <Button className="mt-4 w-full" icon={RefreshCw} disabled={Boolean(blockReason('stir'))} onClick={() => { setStirResult(null); setStirOpen(true); }}>Stir now</Button>
            </Card>

            {/* Spray */}
            <Card className="card-pad flex flex-col">
              <SectionHeader title="Controlled spray" subtitle="Adds water only when the pile is below the dry threshold." icon={Droplets} />
              <div className="mt-3 flex-1 space-y-2 text-xs" style={{ color: 'var(--text-2)' }}>
                <p className="flex justify-between gap-2"><span>Current moisture</span><span className="font-medium">{moisture != null ? `${moisture}%` : '—'}</span></p>
                <p className="flex justify-between gap-2"><span>Dry threshold</span><span className="font-medium">below {limits?.moistureLow ?? 38}%</span></p>
                <p className="flex justify-between gap-2"><span>Per-run limit</span><span className="font-medium">{limits?.sprayPerRunLimitL ?? 2} L</span></p>
                <p className="flex justify-between gap-2"><span>Used today</span><span className="font-medium">{num(limits?.sprayUsedTodayL ?? 0, 2)} / {limits?.sprayDailyLimitL ?? 5} L ({num(limits?.sprayRemainingTodayL ?? 0, 2)} L left)</span></p>
                {moisture != null ? (
                  <div className="rounded-xl px-3 py-2" style={{ background: isDry ? 'var(--info-soft)' : isWet ? 'var(--warn-soft)' : 'var(--surface-2)' }}>
                    {isDry ? `Moisture is below ${limits?.moistureLow}%. A spray is allowed. Recommended: up to ${recommendedLitres} L.` : isWet ? `Moisture is above ${limits?.moistureHigh}%. Add dry material instead of water — spraying is blocked.` : 'Moisture is inside the target band. Spraying is blocked to prevent overwatering.'}
                  </div>
                ) : null}
              </div>
              {blockReason('spray') ? <p className="mt-3 text-xs" style={{ color: 'var(--warn)' }}>{blockReason('spray')}</p> : null}
              {!blockReason('spray') && !isDry ? <p className="mt-3 text-xs" style={{ color: 'var(--warn)' }}>Spray is blocked while moisture is at or above {limits?.moistureLow ?? 38}%.</p> : null}
              <Button className="mt-4 w-full" variant="secondary" icon={Droplets} disabled={Boolean(blockReason('spray')) || !isDry} onClick={openSpray}>Spray water…</Button>
            </Card>

            {/* Dry material */}
            <Card className="card-pad flex flex-col">
              <SectionHeader title="Add dry material" subtitle="Logs a carbon-rich amendment when the pile is too wet." icon={Leaf} />
              <div className="mt-3 flex-1 space-y-2 text-xs" style={{ color: 'var(--text-2)' }}>
                <p className="flex justify-between gap-2"><span>Current moisture</span><span className="font-medium">{moisture != null ? `${moisture}%` : '—'}</span></p>
                <p className="flex justify-between gap-2"><span>Wet threshold</span><span className="font-medium">above {limits?.moistureHigh ?? 62}%</span></p>
                <p className="flex justify-between gap-2"><span>Allowed quantity</span><span className="font-medium">0.1–20 kg per entry</span></p>
                <p className="flex justify-between gap-2"><span>Dry material added so far</span><span className="font-medium">{kg(batch?.dryMaterialAddedKg ?? 0)}</span></p>
                <div className="rounded-xl px-3 py-2" style={{ background: isWet ? 'var(--warn-soft)' : 'var(--surface-2)' }}>
                  {moisture == null ? 'Moisture reading not available yet.' : isWet ? `Moisture is above ${limits?.moistureHigh}%. Add sawdust, dry leaves or shredded cardboard.` : `Moisture is not above ${limits?.moistureHigh}%. Logging dry material is allowed (it can still reduce moisture), but check the reading again after.`}
                </div>
              </div>
              {blockReason('dry') ? <p className="mt-3 text-xs" style={{ color: 'var(--warn)' }}>{blockReason('dry')}</p> : null}
              <Button className="mt-4 w-full" variant="secondary" icon={Leaf} disabled={Boolean(blockReason('dry'))} onClick={() => { setDryErr(''); setDryResult(null); setDryOpen(true); }}>Add dry material…</Button>
            </Card>
          </div>

          {/* Emergency stop */}
          <Card className="card-pad" style={estop ? { borderColor: 'var(--danger)' } : undefined}>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <SectionHeader title="Emergency stop" subtitle="Immediately blocks every stir and spray command for this unit until an operator physically inspects it and resets." icon={ShieldAlert} />
                <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>
                  {estop ? `Active since ${fmtDateTime(dev.emergencyStopAt)}. Check the bin, motor, pump and lid before resetting.` : 'Use when the motor jams, the lid is stuck, water leaks or anything looks unsafe. Pending commands are cancelled.'}
                </p>
              </div>
              {estop ? (
                <Button variant="secondary" size="lg" icon={RotateCcw} loading={busy} onClick={doReset}>Reset emergency stop</Button>
              ) : (
                <Button variant="danger" size="lg" icon={ShieldAlert} onClick={() => setEstopOpen(true)}>Emergency stop</Button>
              )}
            </div>
          </Card>

          {/* Limits panel */}
          <Card className="card-pad">
            <SectionHeader title="Interlocks & limits" subtitle="Checked on the server before any actuator command is accepted" icon={ShieldCheck} />
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: 'Spray per run', value: `${limits?.sprayPerRunLimitL ?? '—'} L`, note: 'Hard cap on one spray command' },
                { label: 'Spray daily limit', value: `${limits?.sprayDailyLimitL ?? '—'} L`, note: `${num(limits?.sprayUsedTodayL ?? 0, 2)} L used today · ${num(limits?.sprayRemainingTodayL ?? 0, 2)} L left` },
                { label: 'Stir daily limit', value: `${limits?.motorDailyLimit ?? '—'} runs`, note: `${limits?.stirsToday ?? 0} used today` },
                { label: 'Motor timeout', value: `${limits?.motorRunSeconds ?? '—'} s`, note: 'Motor is cut off after this run time' },
                { label: 'Spray only below', value: `${limits?.moistureLow ?? '—'}%`, note: 'Moisture must be under the dry threshold' },
                { label: 'Dry material above', value: `${limits?.moistureHigh ?? '—'}%`, note: 'Recommended when moisture is high' },
                { label: 'Moisture target', value: `${limits?.moistureTarget ?? '—'}%`, note: 'Used to judge if a correction improved moisture' },
                { label: 'Ready-for-Harvest block', value: 'Stir / spray / dry off', note: 'No actuator commands at Ready for Harvest' },
              ].map((x) => (
                <div key={x.label} className="card-soft p-3.5">
                  <p className="text-[11px] font-medium" style={{ color: 'var(--muted)' }}>{x.label}</p>
                  <p className="mt-0.5 font-heading text-lg font-semibold">{x.value}</p>
                  <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>{x.note}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px]" style={{ color: 'var(--muted)' }}>
              Firmware interlock: the ESP32 also stops the motor at its timeout, checks the lid/limit switch and e-stop input, caps pump run time, and refuses commands when its local e-stop is active.
            </p>
          </Card>

          {/* Corrections */}
          <Card className="card-pad">
            <SectionHeader title="Moisture corrections" subtitle="Before and after readings for every spray and dry-material entry on this batch" icon={History} />
            {(data.corrections || []).length ? (
              <div className="table-wrap mt-4">
                <table className="data">
                  <thead>
                    <tr><th>When</th><th>Type</th><th>Quantity</th><th>Before</th><th>After</th><th>Target</th><th>Improved?</th><th>By</th><th>Note</th></tr>
                  </thead>
                  <tbody>
                    {data.corrections.map((c) => (
                      <tr key={c.id}>
                        <td className="whitespace-nowrap">{fmtDateTime(c.at)}{c.simulated ? <span className="ml-1"><DemoBadge label="Sim" /></span> : null}</td>
                        <td className="whitespace-nowrap">{c.type === 'spray' ? 'Spray' : c.type === 'dry_material' ? 'Dry material' : titleCase(c.type)}{c.material ? ` · ${c.material}` : ''}</td>
                        <td className="whitespace-nowrap">{num(c.quantity, 2)} {c.unit}</td>
                        <td className="whitespace-nowrap">{c.beforeMoisture != null ? `${c.beforeMoisture}%` : '—'}</td>
                        <td className="whitespace-nowrap">{c.afterMoisture != null ? `${c.afterMoisture}%` : (c.recheckPending ? 'Recheck pending' : '—')}</td>
                        <td className="whitespace-nowrap">{c.target != null ? `${c.target}%` : '—'}</td>
                        <td>
                          {c.recheckPending ? <Badge tone="amber">Pending recheck</Badge> : c.improved === true ? <Badge tone="green">Improved{c.delta != null ? ` (${c.delta > 0 ? '+' : ''}${num(c.delta, 1)})` : ''}</Badge> : c.improved === false ? <Badge tone="red">Not improved</Badge> : <Badge tone="gray">—</Badge>}
                        </td>
                        <td className="whitespace-nowrap">{c.byName || '—'}</td>
                        <td className="max-w-[220px] text-xs">{c.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>No moisture corrections recorded for this batch yet. Spray and dry-material entries appear here with before/after readings and an improved-or-not verdict.</p>
            )}
          </Card>
        </>
      ) : null}

      {/* Stir confirm */}
      <ConfirmDialog
        open={stirOpen}
        onClose={() => setStirOpen(false)}
        onConfirm={doStir}
        loading={busy}
        title="Stir the pile now?"
        message={`The motor will run for up to ${limits?.motorRunSeconds ?? 30} seconds. ${limits ? `${limits.stirsRemainingToday} of ${limits.motorDailyLimit} daily stirs will remain after this.` : ''} The action is blocked if the emergency stop is active.`}
        confirmLabel="Run stir"
      />

      {/* E-stop confirm */}
      <ConfirmDialog
        open={estopOpen}
        onClose={() => setEstopOpen(false)}
        onConfirm={doEstop}
        loading={busy}
        tone="danger"
        title="Activate emergency stop?"
        message="All pending stir and spray commands for this unit are cancelled immediately. Actuators stay blocked until an operator inspects the unit and resets the emergency stop. Trigger this only for a real safety concern."
        confirmLabel="Activate emergency stop"
      />

      {/* Spray modal */}
      <Modal
        open={sprayOpen}
        onClose={() => { if (!busy) setSprayOpen(false); }}
        title="Spray water"
        subtitle={`Current moisture ${moisture}% · dry threshold ${limits?.moistureLow}% · target ${limits?.moistureTarget}%`}
        footer={<><Button variant="secondary" onClick={() => setSprayOpen(false)} disabled={busy}>Cancel</Button><Button icon={Droplets} loading={busy} onClick={doSpray}>Spray {sprayLitres ? `${sprayLitres} L` : ''}</Button></>}
      >
        <div className="space-y-3">
          {sim ? <InlineAlert tone="info" icon={Sparkles}>Simulation mode: the moisture recheck is calculated by the simulator and labelled Demo data. On real hardware the pump runs for a limited time and the next reading confirms the result.</InlineAlert> : null}
          <Field label="Litres to spray" htmlFor="spray-l" hint={`Per-run limit ${limits?.sprayPerRunLimitL} L · daily limit ${limits?.sprayDailyLimitL} L · ${num(limits?.sprayRemainingTodayL ?? 0, 2)} L left today${recommendedLitres > 0 ? ` · recommended up to ${recommendedLitres} L` : ''}`} error={sprayErr}>
            <input id="spray-l" type="number" min="0.1" step="0.1" max={limits?.sprayPerRunLimitL ?? 2} className="input" value={sprayLitres} onChange={(e) => setSprayLitres(e.target.value)} inputMode="decimal" autoFocus />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {[0.5, 1, 1.5, 2].filter((n) => n <= (limits?.sprayPerRunLimitL ?? 2)).map((n) => (
              <ToggleChip key={n} active={Number(sprayLitres) === n} onClick={() => setSprayLitres(String(n))}>{n} L</ToggleChip>
            ))}
          </div>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>The server rejects any request above the per-run limit, the remaining daily limit, the recommended amount for the current reading, or when moisture is not below {limits?.moistureLow}%.</p>
        </div>
      </Modal>

      {/* Dry material modal */}
      <Modal
        open={dryOpen}
        onClose={() => { if (!busy) setDryOpen(false); }}
        title="Add dry material"
        subtitle={`Current moisture ${moisture}% · wet threshold ${limits?.moistureHigh}% · target ${limits?.moistureTarget}%`}
        footer={<><Button variant="secondary" onClick={() => setDryOpen(false)} disabled={busy}>Cancel</Button><Button icon={Leaf} loading={busy} onClick={doDry}>Log dry material</Button></>}
      >
        <div className="space-y-3">
          {sim ? <InlineAlert tone="info" icon={Sparkles}>Simulation mode: the moisture recheck is calculated by the simulator and labelled Demo data.</InlineAlert> : null}
          <Field label="Dry material" htmlFor="dry-mat">
            <select id="dry-mat" className="select" value={DRY_MATERIALS.includes(dryForm.material) ? dryForm.material : 'Other'} onChange={(e) => setDryForm((f) => ({ ...f, material: e.target.value }))}>
              {DRY_MATERIALS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          {dryForm.material === 'Other' || !DRY_MATERIALS.includes(dryForm.material) ? (
            <Field label="Material name" htmlFor="dry-other">
              <input id="dry-other" className="input" value={dryForm.material === 'Other' ? '' : dryForm.material} onChange={(e) => setDryForm((f) => ({ ...f, material: e.target.value }))} placeholder="e.g. Rice husk" />
            </Field>
          ) : null}
          <Field label="Quantity (kg)" htmlFor="dry-qty" hint="0.1 to 20 kg per entry" error={dryErr}>
            <input id="dry-qty" type="number" min="0.1" max="20" step="0.1" className="input" value={dryForm.quantityKg} onChange={(e) => setDryForm((f) => ({ ...f, quantityKg: e.target.value }))} inputMode="decimal" />
          </Field>
          <Field label="Note (optional)" htmlFor="dry-note">
            <input id="dry-note" className="input" value={dryForm.note} onChange={(e) => setDryForm((f) => ({ ...f, note: e.target.value }))} placeholder="e.g. Top layer looked wet after rain" maxLength={300} />
          </Field>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>Adding dry material is blocked at Ready for Harvest. The entry is written to the batch log and shown with before/after moisture and an improved-or-not verdict.</p>
        </div>
      </Modal>
    </div>
  );
}

/* =============================== Deposits ================================ */
const REMOVED_OPTIONS = ['plastic', 'glass', 'metal', 'other'];

export function OperatorDeposits() {
  useDocumentTitle('Operator Deposits');
  const { toast, refreshNotifications } = useApp();
  const { data, loading, error, reload } = useAsync(() => get('/operator/deposits'), []);
  const [verifyTarget, setVerifyTarget] = useState(null);
  const [flagTarget, setFlagTarget] = useState(null);
  const [flagReason, setFlagReason] = useState('');
  const [flagItems, setFlagItems] = useState([]);
  const [flagErr, setFlagErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('pending');

  const pending = data?.pending || [];
  const recent = data?.recent || [];

  const doVerify = async () => {
    setBusy(true);
    try {
      await post(`/operator/deposits/${verifyTarget.id}/verify`, {});
      toast(`Deposit for ${verifyTarget.householdCode} verified (${verifyTarget.weightKg} kg).`, 'success');
      setVerifyTarget(null); reload(); refreshNotifications();
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setBusy(false); }
  };

  const openFlag = (d) => {
    setFlagTarget(d); setFlagReason(''); setFlagItems([]); setFlagErr('');
  };

  const doFlag = async () => {
    setFlagErr('');
    if (flagReason.trim().length < 3) { setFlagErr('Give a short reason for the contamination flag.'); return; }
    if (!flagItems.length) { setFlagErr('Select at least one item that was removed.'); return; }
    setBusy(true);
    try {
      await post(`/operator/deposits/${flagTarget.id}/flag`, { reason: flagReason.trim(), removedItems: flagItems });
      toast(`Deposit for ${flagTarget.householdCode} flagged for contamination. The resident has been notified.`, 'success');
      setFlagTarget(null); reload(); refreshNotifications();
    } catch (err) { setFlagErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const columns = [
    { key: 'date', label: 'When', render: (d) => (<span className="whitespace-nowrap"><span className="block font-medium">{fmtDate(d.date)}</span><span className="block text-[11px]" style={{ color: 'var(--muted)' }}>{fmtTime(d.date)} · {relativeTime(d.date)}</span></span>) },
    { key: 'householdCode', label: 'Household', render: (d) => (<span><span className="font-semibold">{d.householdCode}</span>{!d.householdActive ? <span className="ml-1"><Badge tone="gray">Inactive</Badge></span> : null}</span>) },
    { key: 'weightKg', label: 'Weight', render: (d) => <span className="font-semibold">{kg(d.weightKg)}</span> },
    { key: 'batchId', label: 'Batch', render: (d) => d.batchId },
    { key: 'source', label: 'Source', render: (d) => <span className="inline-flex items-center gap-1 text-xs">{d.source === 'simulation' ? 'Simulated bin' : d.source === 'hardware' ? 'Hardware load cell' : titleCase(d.source || '—')}{d.deviceId ? <span style={{ color: 'var(--muted)' }}> · {d.deviceId}</span> : null}</span> },
    { key: 'status', label: 'Status', render: (d) => (<span className="inline-flex flex-wrap gap-1"><Badge tone={d.contaminationFlag ? 'red' : statusTone(d.status)}>{d.contaminationFlag ? 'Flagged' : titleCase(d.status)}</Badge>{d.contaminationFlag && d.reason ? <span className="block w-full text-[11px]" style={{ color: 'var(--muted)' }}>{d.reason}</span> : null}</span>) },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Deposits"
        subtitle="Confirm recorded weights or flag contamination with a reason. Flagged deposits count against the household’s segregation score."
        actions={<Button variant="secondary" icon={RefreshCw} onClick={reload} loading={loading}>Refresh</Button>}
      />

      <Tabs
        tabs={[{ value: 'pending', label: `Pending verification (${pending.length})` }, { value: 'recent', label: `Recent deposits (${recent.length})` }]}
        value={tab} onChange={setTab} label="Deposit lists"
      />

      {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}
      {loading && !data ? <LoadingBlock rows={5} label="Loading deposits" /> : null}

      <TabPanel panelKey={tab}>
        {tab === 'pending' && data ? (
        pending.length ? (
          <div className="space-y-3">
            {pending.map((d) => (
              <Card key={d.id} className="card-pad">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-heading text-xl font-semibold">{kg(d.weightKg)}</span>
                      <Badge tone="brand">{d.householdCode}</Badge>
                      <Badge tone="outline">Batch {d.batchId}</Badge>
                      {d.source === 'simulation' ? <DemoBadge label="Simulated" /> : <Badge tone="gray">{titleCase(d.source)}</Badge>}
                    </div>
                    <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
                      Recorded {fmtDateTime(d.date)} · {relativeTime(d.date)}{d.deviceId ? ` · ${d.deviceId}` : ''}
                    </p>
                    <p className="mt-1.5 text-xs" style={{ color: 'var(--text-2)' }}>Check the weight against the bin reading. Confirm it, or flag plastic, glass, metal or other contamination that was removed.</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button variant="secondary" icon={TriangleAlert} onClick={() => openFlag(d)}>Flag contamination</Button>
                    <Button icon={CheckCircle2} onClick={() => setVerifyTarget(d)}>Verify weight</Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <EmptyState icon={CheckCircle2} title="No deposits waiting for verification" message="When a resident’s deposit is weighed by the bin it appears here for confirmation. New deposits in demo mode can be recorded from the Resident account." />
        )
      ) : null}

      {tab === 'recent' && data ? (
        recent.length ? (
          <Card className="overflow-hidden">
            <DataTable columns={columns} rows={recent} rowKey={(d) => d.id} searchable searchKeys={['householdCode', 'batchId', 'reason', 'source', 'status']} searchPlaceholder="Search household, batch, status…" pageSize={12} caption="Recent deposits" />
          </Card>
        ) : (
          <EmptyState icon={Scale} title="No verified or flagged deposits yet" message="Verified and flagged deposits appear here with their household code, batch and source." />
        )
      ) : null}
      </TabPanel>

      <ConfirmDialog
        open={Boolean(verifyTarget)}
        onClose={() => setVerifyTarget(null)}
        onConfirm={doVerify}
        loading={busy}
        title="Verify this deposit weight?"
        message={verifyTarget ? `Confirm ${kg(verifyTarget.weightKg)} from ${verifyTarget.householdCode} in batch ${verifyTarget.batchId}. Verified deposits count toward the household’s segregation score, current-batch share and share-back allocation.` : ''}
        confirmLabel="Verify deposit"
      />

      <Modal
        open={Boolean(flagTarget)}
        onClose={() => { if (!busy) setFlagTarget(null); }}
        title="Flag contamination"
        subtitle={flagTarget ? `${flagTarget.householdCode} · ${kg(flagTarget.weightKg)} · batch ${flagTarget.batchId}` : ''}
        footer={<><Button variant="secondary" onClick={() => setFlagTarget(null)} disabled={busy}>Cancel</Button><Button variant="danger" icon={TriangleAlert} loading={busy} onClick={doFlag}>Flag deposit</Button></>}
      >
        <div className="space-y-3">
          <div>
            <p className="label">What was removed?</p>
            <div className="flex flex-wrap gap-1.5">
              {REMOVED_OPTIONS.map((m) => (
                <ToggleChip key={m} active={flagItems.includes(m)} onClick={() => setFlagItems((list) => list.includes(m) ? list.filter((x) => x !== m) : [...list, m])}>{titleCase(m)}</ToggleChip>
              ))}
            </div>
          </div>
          <Field label="Reason" htmlFor="flag-reason" error={flagErr} hint="Shown to the resident in their deposit history so they know what to fix.">
            <textarea id="flag-reason" className="input min-h-[84px]" value={flagReason} onChange={(e) => setFlagReason(e.target.value)} placeholder="e.g. Plastic wrapper and a tea sachet found in the wet waste." maxLength={300} />
          </Field>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>The deposit stays in the batch record but is marked as contaminated. It is excluded from the household’s clean-deposit score and reduces the batch quality score.</p>
        </div>
      </Modal>
    </div>
  );
}

/* ================================ Batches ================================ */
const STAGE_TONES = { 'Active': 'brand', 'Curing': 'amber', 'Ready for Harvest': 'lime', 'Harvested': 'green' };

function BatchTimeline({ events = [] }) {
  if (!events.length) return <p className="text-sm" style={{ color: 'var(--muted)' }}>No events recorded for this batch yet.</p>;
  return (
    <ol className="relative space-y-3.5 pl-5">
      <span className="absolute left-[5px] top-1.5 h-[calc(100%-0.6rem)] w-px" style={{ background: 'var(--border-strong)' }} aria-hidden="true" />
      {events.map((e, i) => (
        <li key={i} className="relative">
          <span className="absolute -left-5 top-1 h-[11px] w-[11px] rounded-full border-2" style={{ background: 'var(--surface)', borderColor: 'var(--brand)' }} aria-hidden="true" />
          <p className="text-sm font-medium">{e.title}</p>
          <p className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>{fmtDateTime(e.at)}{e.byName ? ` · ${e.byName}` : ''}</p>
        </li>
      ))}
    </ol>
  );
}

function PrintLabels({ bags, batchId }) {
  const print = () => {
    const w = window.open('', '_blank', 'width=900,height=700');
    if (!w) return;
    const cards = bags.map((b) => `
      <div class="label">
        <div class="brand">CompostIQ · Compost passport</div>
        <div class="code">${b.bagCode}</div>
        ${b.qrDataUrl ? `<img src="${b.qrDataUrl}" alt="QR for ${b.bagCode}" />` : '<p class="noqr">QR unavailable — regenerate in the app</p>'}
        <div class="wt">${Number(b.weightKg).toFixed(2)} kg · Batch ${batchId}</div>
        <div class="use">${b.intendedUse || ''}</div>
        <div class="note">Scan for the batch record. No fertiliser or nutrient claim is made. Check the Fertiliser Control Order before any real quality claim.</div>
        <a class="url" href="${b.passportUrl || '#'}">${b.passportUrl || b.passportPath || ''}</a>
      </div>`).join('');
    w.document.write(`<!doctype html><html><head><title>Bag labels — ${batchId}</title><style>
      body{font-family:Arial,Helvetica,sans-serif;margin:16px;color:#111;display:flex;flex-wrap:wrap;gap:10px}
      .label{width:46%;box-sizing:border-box;border:1.5px dashed #444;border-radius:10px;padding:10px 12px;text-align:center;page-break-inside:avoid}
      .brand{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#1f5437;font-weight:700}
      .code{font-size:13px;font-weight:700;margin:4px 0 6px;word-break:break-all}
      img{width:132px;height:132px}
      .wt{font-size:14px;font-weight:700;margin-top:4px}
      .use{font-size:11px;margin-top:2px}
      .note{font-size:9px;color:#444;margin-top:5px}
      .url{font-size:8px;color:#333;word-break:break-all;display:block;margin-top:3px}
      @media print{body{margin:8mm}}
    </style></head><body>${cards}<script>window.onload=function(){setTimeout(function(){window.print();},250);};</script></body></html>`);
    w.document.close();
  };
  return <Button variant="secondary" icon={Printer} onClick={print}>Print labels</Button>;
}

function PackResultModal({ open, onClose, result }) {
  if (!result) return null;
  const bags = result.bags || [];
  return (
    <Modal open={open} onClose={onClose} title="Bags packed" subtitle={`${bags.length} bag${bags.length === 1 ? '' : 's'} added to inventory · each bag has its own QR compost passport`} size="lg" footer={<><PrintLabels bags={bags} batchId={result.batch?.batchId || ''} /><Button onClick={onClose}>Done</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {bags.map((b) => (
          <div key={b.id} className="card-soft flex items-center gap-3 p-3">
            {b.qrDataUrl ? <img src={b.qrDataUrl} alt={`QR code for ${b.bagCode}`} className="h-20 w-20 shrink-0 rounded-lg bg-white p-1" /> : <span className="grid h-20 w-20 shrink-0 place-items-center rounded-lg" style={{ background: 'var(--surface-3)' }}><QrCode size={28} aria-hidden="true" /></span>}
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold" title={b.bagCode}>{b.bagCode}</p>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--text-2)' }}>{kg(b.weightKg)} · packed {fmtDate(b.packedAt)}</p>
              <p className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>{b.intendedUse}</p>
              {(b.passportPath || b.passportUrl) ? (
                <a href={b.passportPath || b.passportUrl} target="_blank" rel="noopener noreferrer" className="link mt-1 inline-block text-[11px]">Open passport</a>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      {!bags.some((b) => b.qrDataUrl) ? <InlineAlert tone="warn" className="mt-3">QR images could not be generated in this environment. Bag codes and passport links are still recorded; use Print labels to produce labels without QR images, or check the passport link directly.</InlineAlert> : null}
      <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>The print window opens your browser print dialog. Labels include the bag code, weight, passport link, QR code and a plain note that no nutrient claim is made.</p>
    </Modal>
  );
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read the selected file'));
    reader.readAsDataURL(file);
  });
}

const LAB_FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
const LAB_FILE_MAX_BYTES = 5 * 1024 * 1024;
const blankParam = () => ({ name: '', value: '', unit: '', method: '' });

function LabReportSection({ batch, onChanged }) {
  const { toast } = useApp();
  const report = batch.labReport;
  const [open, setOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [form, setForm] = useState({ labName: '', reportNumber: '', reportedAt: '', sampleDate: '', summary: '', parameters: [blankParam()] });
  const [file, setFile] = useState(null);

  const openModal = () => {
    setForm({
      labName: '',
      reportNumber: '',
      reportedAt: new Date().toISOString().slice(0, 10),
      sampleDate: '',
      summary: '',
      parameters: [blankParam()],
    });
    setFile(null);
    setErr('');
    setOpen(true);
  };

  const setParam = (idx, key, value) => setForm((f) => ({
    ...f,
    parameters: f.parameters.map((p, i) => (i === idx ? { ...p, [key]: value } : p)),
  }));
  const addParam = () => setForm((f) => ({ ...f, parameters: [...f.parameters, blankParam()] }));
  const removeParam = (idx) => setForm((f) => ({ ...f, parameters: f.parameters.length > 1 ? f.parameters.filter((_, i) => i !== idx) : [blankParam()] }));

  const onPickFile = (e) => {
    const picked = e.target.files?.[0] || null;
    if (!picked) { setFile(null); return; }
    if (!LAB_FILE_TYPES.includes(picked.type)) {
      setFile(null);
      setErr('Lab report must be a PDF, PNG or JPEG file.');
      e.target.value = '';
      return;
    }
    if (picked.size > LAB_FILE_MAX_BYTES) {
      setFile(null);
      setErr('Lab report file must be 5 MB or smaller.');
      e.target.value = '';
      return;
    }
    setErr('');
    setFile(picked);
  };

  const doSubmit = async () => {
    setErr('');
    if (form.labName.trim().length < 2) { setErr('Enter the laboratory name (at least 2 characters).'); return; }
    if (!form.reportNumber.trim()) { setErr('Enter the report number printed on the lab report.'); return; }
    if (!form.reportedAt || Number.isNaN(Date.parse(form.reportedAt))) { setErr('Enter a valid report date.'); return; }
    if (!file) { setErr('Choose the lab report file (PDF, PNG or JPEG).'); return; }
    const filled = form.parameters.filter((p) => p.name.trim() || p.value.trim() || p.unit.trim() || p.method.trim());
    if (filled.some((p) => !p.name.trim() || !p.value.trim())) {
      setErr('Each parameter row needs both a name and a result value, or remove the empty row.');
      return;
    }
    setBusy(true);
    try {
      const dataBase64 = await readFileAsBase64(file);
      await put(`/operator/batches/${encodeURIComponent(batch.batchId)}/lab-report`, {
        labName: form.labName.trim(),
        reportNumber: form.reportNumber.trim(),
        reportedAt: form.reportedAt,
        sampleDate: form.sampleDate || '',
        summary: form.summary.trim(),
        parameters: filled.map((p) => ({ name: p.name.trim(), value: p.value.trim(), unit: p.unit.trim(), method: p.method.trim() })),
        file: { fileName: file.name, mimeType: file.type, dataBase64 },
      });
      toast(`Lab report ${form.reportNumber.trim()} ${report ? 'replaced' : 'attached'} on batch ${batch.batchId}.`, 'success');
      setOpen(false);
      onChanged();
    } catch (e) { setErr(errorMessage(e)); }
    finally { setBusy(false); }
  };

  const doDownload = async () => {
    try {
      await downloadFile(`/operator/batches/${encodeURIComponent(batch.batchId)}/lab-report/file`, report?.file?.originalName || 'lab-report');
    } catch (e) { toast(errorMessage(e), 'error'); }
  };

  const doRemove = async () => {
    setBusy(true);
    try {
      await del(`/operator/batches/${encodeURIComponent(batch.batchId)}/lab-report`, {});
      toast(`Lab report removed from batch ${batch.batchId}.`, 'success');
      setRemoveOpen(false);
      onChanged();
    } catch (e) { toast(errorMessage(e), 'error'); }
    finally { setBusy(false); }
  };

  return (
    <>
      <Card className="card-pad">
        <SectionHeader
          title="Lab report"
          subtitle="Structured laboratory analysis recorded for this batch"
          icon={FlaskConical}
          action={<Badge tone={report ? (report.file?.available === false ? 'amber' : 'green') : 'gray'}>{report ? (report.file?.available === false ? 'Report unavailable' : 'On record') : 'Not on record'}</Badge>}
        />
        {report ? (
          <>
            <div className="mt-1">
              <KeyValue cols={2} items={[
                { label: 'Laboratory', value: report.labName },
                { label: 'Report number', value: report.reportNumber },
                { label: 'Report date', value: fmtDate(report.reportedAt) },
                { label: 'Sample date', value: report.sampleDate ? fmtDate(report.sampleDate) : 'Not recorded' },
                { label: 'Uploaded by', value: report.uploadedByName || 'Processing Operator' },
                { label: 'Uploaded at', value: report.uploadedAt ? fmtDateTime(report.uploadedAt) : '—' },
              ]} />
            </div>
            {report.summary ? (
              <div className="mt-3 rounded-xl p-3" style={{ background: 'var(--surface-2)' }}>
                <p className="eyebrow">Recorded summary</p>
                <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>{report.summary}</p>
              </div>
            ) : null}
            {report.parameters?.length ? (
              <div className="table-wrap mt-3">
                <table className="data">
                  <thead><tr><th>Parameter</th><th>Result</th><th>Unit</th><th>Method</th></tr></thead>
                  <tbody>
                    {report.parameters.map((p, i) => (
                      <tr key={`${p.name}-${i}`}>
                        <td>{p.name}</td>
                        <td className="font-semibold">{p.value}</td>
                        <td>{p.unit || '—'}</td>
                        <td>{p.method || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>No parameters were entered; the attached file is the lab report record.</p>}
            {report.file?.available === false ? (
              <div className="mt-3 rounded-xl px-3 py-2.5 text-xs" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }} role="status">
                <p className="flex items-center gap-1.5 font-semibold"><TriangleAlert size={13} aria-hidden="true" /> Report unavailable</p>
                <p className="mt-0.5">The recorded report details are still shown, but the attached file could not be found in storage. Replace the lab report to upload the file again.</p>
              </div>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" icon={FileText} onClick={doDownload} disabled={report.file?.available === false}>Open attached file</Button>
              <Button variant="secondary" size="sm" icon={Upload} onClick={openModal}>Replace lab report</Button>
              <Button variant="dangerOutline" size="sm" icon={Trash2} onClick={() => setRemoveOpen(true)}>Remove</Button>
            </div>
            <p className="mt-2 text-[11px]" style={{ color: 'var(--muted)' }}>
              File: {report.file?.originalName || 'attached'} ({Math.ceil((report.file?.sizeBytes || 0) / 1024)} KB){report.file?.available === false ? ' — report unavailable' : ''}. Nutrient, organic or edible-crop claims may cite only values recorded in this lab report; estimates elsewhere remain estimates.
            </p>
          </>
        ) : (
          <>
            <p className="mt-1 text-sm leading-relaxed" style={{ color: 'var(--text-2)' }}>
              No lab report is on record for this batch. No nutrient, organic or edible-crop claim is made, and buyer matching cites a lab report only when one is attached.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" icon={Upload} onClick={openModal} disabled={!batch.harvest}>Attach lab report</Button>
              {!batch.harvest ? <span className="text-[11px]" style={{ color: 'var(--muted)' }}>Available after the harvest weight is recorded.</span> : null}
            </div>
          </>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => { if (!busy) setOpen(false); }}
        title={report ? 'Replace lab report' : 'Attach lab report'}
        subtitle={`Batch ${batch.batchId} · PDF, PNG or JPEG up to 5 MB`}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            <Button icon={Upload} loading={busy} onClick={doSubmit}>Save lab report</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Laboratory name" htmlFor="lab-name">
              <input id="lab-name" className="input" value={form.labName} maxLength={120} onChange={(e) => setForm((f) => ({ ...f, labName: e.target.value }))} placeholder="Name printed on the lab report" />
            </Field>
            <Field label="Report number" htmlFor="lab-report-no">
              <input id="lab-report-no" className="input" value={form.reportNumber} maxLength={80} onChange={(e) => setForm((f) => ({ ...f, reportNumber: e.target.value }))} placeholder="e.g. LAB-2026-041" />
            </Field>
            <Field label="Report date" htmlFor="lab-reported-at">
              <input id="lab-reported-at" type="date" className="input" value={form.reportedAt} onChange={(e) => setForm((f) => ({ ...f, reportedAt: e.target.value }))} />
            </Field>
            <Field label="Sample date (optional)" htmlFor="lab-sample-date">
              <input id="lab-sample-date" type="date" className="input" value={form.sampleDate} onChange={(e) => setForm((f) => ({ ...f, sampleDate: e.target.value }))} />
            </Field>
          </div>
          <Field label="Summary (optional)" htmlFor="lab-summary" hint="Copy only what the lab report states. Do not add claims that are not in the attached report.">
            <textarea id="lab-summary" className="input" rows={3} maxLength={600} value={form.summary} onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))} />
          </Field>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="label">Reported parameters (optional)</p>
              <Button variant="secondary" size="sm" icon={Plus} onClick={addParam}>Add parameter</Button>
            </div>
            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>Enter values exactly as printed in the lab report. Leave the row empty if the report is attached as a file only.</p>
            <div className="mt-2 space-y-2">
              {form.parameters.map((p, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[1.3fr_1fr_0.7fr_1fr_auto]">
                  <input className="input" aria-label={`Parameter ${i + 1} name`} placeholder="Parameter (e.g. Organic carbon)" value={p.name} maxLength={80} onChange={(e) => setParam(i, 'name', e.target.value)} />
                  <input className="input" aria-label={`Parameter ${i + 1} value`} placeholder="Result (e.g. 1.8)" value={p.value} maxLength={60} onChange={(e) => setParam(i, 'value', e.target.value)} />
                  <input className="input" aria-label={`Parameter ${i + 1} unit`} placeholder="Unit" value={p.unit} maxLength={20} onChange={(e) => setParam(i, 'unit', e.target.value)} />
                  <input className="input" aria-label={`Parameter ${i + 1} method`} placeholder="Method (optional)" value={p.method} maxLength={80} onChange={(e) => setParam(i, 'method', e.target.value)} />
                  <button type="button" className="btn btn-ghost btn-icon" aria-label={`Remove parameter ${i + 1}`} onClick={() => removeParam(i)}>
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>
          <Field label="Lab report file" htmlFor="lab-file" hint="Required. Stored privately and downloadable only by signed-in staff of this society.">
            <input key={open ? 'lab-file-open' : 'lab-file-closed'} id="lab-file" type="file" className="input" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" onChange={onPickFile} />
          </Field>
          {file ? <p className="text-[11px]" style={{ color: 'var(--muted)' }}>Selected: {file.name} ({Math.ceil(file.size / 1024)} KB)</p> : null}
          {err ? <InlineAlert tone="danger" role="alert">{err}</InlineAlert> : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={removeOpen}
        onClose={() => { if (!busy) setRemoveOpen(false); }}
        onConfirm={doRemove}
        loading={busy}
        tone="danger"
        title="Remove the lab report?"
        message={`This detaches ${report?.reportNumber || 'the lab report'} and deletes its stored file. Buyer matching will again state that no lab report is on record.`}
        confirmLabel="Remove lab report"
      />
    </>
  );
}

export function OperatorBatches() {
  useDocumentTitle('Batches');
  const { toast, refreshNotifications } = useApp();
  const [params, setParams] = useSearchParams();
  const batchParam = params.get('batch') || '';
  const { devices } = useOperatorDevices();
  const { data, loading, error, reload } = useAsync(() => get('/operator/batches'), []);
  const detail = useAsync(
    () => (batchParam ? get(`/operator/batches/${encodeURIComponent(batchParam)}`) : Promise.resolve(null)),
    [batchParam]
  );
  const detailDeviceId = detail.data?.batch?.deviceId;
  const readings = useAsync(
    () => (batchParam && detailDeviceId ? get(`/operator/devices/${encodeURIComponent(detailDeviceId)}/readings?batchId=${encodeURIComponent(batchParam)}&hours=1440&limit=200`) : Promise.resolve(null)),
    [batchParam, detailDeviceId]
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ deviceId: '', wasteType: 'Kitchen and garden wet waste', source: '' });
  const [createErr, setCreateErr] = useState('');
  const [busy, setBusy] = useState(false);

  const [inspectOpen, setInspectOpen] = useState(false);
  const [inspectForm, setInspectForm] = useState({ decision: 'approved', temperatureOk: false, moistureOk: false, noContaminants: false, odourOk: false, curedEnough: false, notes: '' });
  const [inspectErr, setInspectErr] = useState('');

  const [harvestOpen, setHarvestOpen] = useState(false);
  const [finalWeight, setFinalWeight] = useState('');
  const [harvestErr, setHarvestErr] = useState('');

  const [packOpen, setPackOpen] = useState(false);
  const [packForm, setPackForm] = useState({ bagCount: '', weightPerBagKg: '' });
  const [packErr, setPackErr] = useState('');
  const [packResult, setPackResult] = useState(null);
  const [packDoneOpen, setPackDoneOpen] = useState(false);

  const [advanceOpen, setAdvanceOpen] = useState(false);

  const selectBatch = (batchId) => {
    const next = new URLSearchParams(params);
    if (batchId) next.set('batch', batchId); else next.delete('batch');
    setParams(next, { replace: true });
  };

  const refreshAll = () => { reload(); detail.reload(); refreshNotifications(); };
  const b = detail.data?.batch;

  const openCreate = () => {
    const available = devices.filter((d) => !d.batch);
    setCreateForm({ deviceId: available[0]?.deviceId || '', wasteType: 'Kitchen and garden wet waste', source: '' });
    setCreateErr('');
    setCreateOpen(true);
  };

  const doCreate = async () => {
    setCreateErr('');
    if (!createForm.deviceId) { setCreateErr('Choose a unit without an open batch.'); return; }
    if (createForm.wasteType.trim().length < 3) { setCreateErr('Waste type is required.'); return; }
    setBusy(true);
    try {
      const res = await post('/operator/batches', { deviceId: createForm.deviceId, wasteType: createForm.wasteType.trim(), source: createForm.source.trim() || undefined });
      toast(`Batch ${res.batch.batchId} started on ${createForm.deviceId}.`, 'success');
      setCreateOpen(false);
      reload();
      selectBatch(res.batch.batchId);
      refreshNotifications();
    } catch (err) { setCreateErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const doAdvance = async () => {
    if (!b?.actions?.nextStage) return;
    setBusy(true);
    try {
      await post(`/operator/batches/${encodeURIComponent(b.batchId)}/stage`, { stage: b.actions.nextStage });
      toast(`Batch ${b.batchId} moved to ${b.actions.nextStage}.`, 'success');
      setAdvanceOpen(false); refreshAll();
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setBusy(false); }
  };

  const openInspect = () => {
    const c = b?.inspection?.checklist || {};
    setInspectForm({ decision: 'approved', temperatureOk: Boolean(c.temperatureOk), moistureOk: Boolean(c.moistureOk), noContaminants: Boolean(c.noContaminants), odourOk: Boolean(c.odourOk), curedEnough: Boolean(c.curedEnough), notes: b?.inspection?.notes || '' });
    setInspectErr('');
    setInspectOpen(true);
  };

  const doInspect = async () => {
    setInspectErr('');
    if (inspectForm.decision === 'approved') {
      const c = ['temperatureOk', 'moistureOk', 'noContaminants', 'odourOk', 'curedEnough'];
      if (!c.every((k) => inspectForm[k])) { setInspectErr('All five checklist items must be confirmed before approval.'); return; }
    } else if (inspectForm.notes.trim().length < 3) {
      setInspectErr('Add notes explaining why the batch was rejected.'); return;
    }
    setBusy(true);
    try {
      const { decision, notes, ...checklist } = inspectForm;
      await post(`/operator/batches/${encodeURIComponent(b.batchId)}/inspect`, { decision, checklist, notes: notes.trim() });
      toast(decision === 'approved' ? 'Inspection approved. The batch can now be harvested with a measured final weight.' : 'Inspection rejected. Notes were saved.', 'success');
      setInspectOpen(false); refreshAll();
    } catch (err) { setInspectErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const openHarvest = () => {
    setFinalWeight(b?.estimates?.output?.kg != null ? String(Math.round(b.estimates.output.kg * 10) / 10) : '');
    setHarvestErr('');
    setHarvestOpen(true);
  };

  const doHarvest = async () => {
    setHarvestErr('');
    const w = Number(finalWeight);
    if (!Number.isFinite(w) || w <= 0) { setHarvestErr('Enter the measured final weight in kg.'); return; }
    setBusy(true);
    try {
      await post(`/operator/batches/${encodeURIComponent(b.batchId)}/harvest`, { finalWeightKg: w });
      toast(`Harvest recorded: ${w} kg measured final weight.`, 'success');
      setHarvestOpen(false); refreshAll();
    } catch (err) { setHarvestErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const openPack = () => {
    const remaining = b?.actions?.canPackKg ?? 0;
    const bags = 1;
    setPackForm({ bagCount: String(bags), weightPerBagKg: remaining > 0 ? String(Math.round((remaining / bags) * 100) / 100) : '' });
    setPackErr('');
    setPackOpen(true);
  };

  const doPack = async () => {
    setPackErr('');
    const bagCount = Number(packForm.bagCount);
    const weightPerBagKg = Number(packForm.weightPerBagKg);
    if (!Number.isInteger(bagCount) || bagCount < 1 || bagCount > 100) { setPackErr('Bag count must be a whole number from 1 to 100.'); return; }
    if (!Number.isFinite(weightPerBagKg) || weightPerBagKg < 0.25 || weightPerBagKg > 50) { setPackErr('Weight per bag must be between 0.25 and 50 kg.'); return; }
    setBusy(true);
    try {
      const res = await post(`/operator/batches/${encodeURIComponent(b.batchId)}/pack`, { bagCount, weightPerBagKg });
      setPackOpen(false);
      setPackResult(res);
      setPackDoneOpen(true);
      refreshAll();
    } catch (err) { setPackErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const packTotal = Number(packForm.bagCount || 0) * Number(packForm.weightPerBagKg || 0);
  const packRemaining = b?.actions?.canPackKg ?? 0;

  /* ----------------------------- Detail view ---------------------------- */
  if (batchParam) {
    if (detail.loading && !b) return <div className="space-y-4"><Button variant="ghost" icon={ArrowLeft} onClick={() => selectBatch('')}>All batches</Button><LoadingBlock rows={6} label="Loading batch" /></div>;
    if (detail.error && !b) return <div className="space-y-4"><Button variant="ghost" icon={ArrowLeft} onClick={() => selectBatch('')}>All batches</Button><ErrorState message={errorMessage(detail.error)} onRetry={detail.reload} /></div>;
    if (!b) return null;

    const nextStage = b.actions?.nextStage;
    const checklistItems = [
      { key: 'temperatureOk', label: 'Temperature stayed in the composting range', hint: `Peak ${b.peakTemperature ?? '—'} °C` },
      { key: 'moistureOk', label: 'Final moisture is in the acceptable range', hint: b.latestReading?.moisture != null ? `Latest reading ${b.latestReading.moisture}%` : 'No reading' },
      { key: 'noContaminants', label: 'No visible plastic, glass, metal or other contaminants', hint: `${b.depositStats?.flaggedCount ?? 0} flagged deposit(s) in this batch` },
      { key: 'odourOk', label: 'Odour is earthy, not sour or putrid', hint: 'Operator judgement recorded with the inspection' },
      { key: 'curedEnough', label: 'Batch looks and feels sufficiently cured', hint: `${b.curingDays} curing days recorded` },
    ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" icon={ArrowLeft} onClick={() => selectBatch('')}>All batches</Button>
          <Button variant="secondary" icon={RefreshCw} onClick={() => { detail.reload(); reload(); }} loading={detail.loading}>Refresh</Button>
        </div>

        <PageHeader
          title={`Batch ${b.batchId}`}
          subtitle={`${b.wasteType} · unit ${b.deviceId} · started ${fmtDate(b.date)}`}
          actions={
            <>
              {b.actions?.canAdvance && nextStage ? <Button icon={ArrowRight} onClick={() => setAdvanceOpen(true)}>Advance to {nextStage}</Button> : null}
              {b.actions?.canInspect ? <Button icon={FileCheck2} onClick={openInspect}>{b.inspection?.result === 'approved' ? 'Re-inspect batch' : 'Inspect & approve'}</Button> : null}
              {b.actions?.canHarvest ? <Button icon={Scale} onClick={openHarvest}>Record harvest</Button> : null}
              {b.actions?.canPack ? <Button icon={Package} onClick={openPack}>Pack bags</Button> : null}
            </>
          }
        />

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STAGE_TONES[b.stage] || 'gray'}>{b.stage}</Badge>
          <Badge tone={b.inspection?.result === 'approved' ? 'green' : b.inspection?.result === 'rejected' ? 'red' : 'gray'}>Inspection: {titleCase(b.inspection?.result || 'pending')}</Badge>
          {b.seededDemo ? <DemoBadge /> : null}
          {b.listable ? <Badge tone="lime">Listable in shop</Badge> : null}
        </div>

        {/* Summary stats */}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Recorded starting weight" value={b.startingWeightKg} decimals={1} suffix=" kg" icon={Scale} tone="brand" hint={`${b.depositStats?.verifiedCount ?? 0} verified deposits · ${b.depositStats?.totalRecordedKg ?? 0} kg recorded`} />
          <StatCard label="Curing days" value={b.curingDays} decimals={0} suffix=" days" icon={CalendarDays} tone="compost" hint={b.curingStartedAt ? `Curing started ${fmtDate(b.curingStartedAt)}` : 'Curing starts when the batch moves to Curing'} delay={0.04} />
          <StatCard label="Peak temperature" value={b.peakTemperature ?? 0} decimals={1} suffix=" °C" icon={Flame} tone="compost" hint="Highest recorded sensor reading" delay={0.08} />
          <StatCard label="Packed / on hand" value={b.inventory?.totalPackedKg ?? 0} decimals={2} suffix=" kg" icon={Package} tone="lime" hint={b.harvest ? `Harvest ${kg(b.harvest.finalWeightKg)} · unpacked ${kg(b.inventory?.unpackedKg ?? 0)}` : 'Harvest weight is recorded after inspection'} delay={0.12} />
        </div>

        {/* Stage progress */}
        <Card className="card-pad">
          <SectionHeader title="Lifecycle" subtitle="Active → Curing → Ready for Harvest → Harvested. Each stage change and inspection is recorded." icon={Layers} />
          <div className="mt-4 grid gap-2 sm:grid-cols-4">
            {['Active', 'Curing', 'Ready for Harvest', 'Harvested'].map((st, i) => {
              const order = ['Active', 'Curing', 'Ready for Harvest', 'Harvested'];
              const cur = b.harvest ? 'Harvested' : b.stage;
              const done = order.indexOf(cur) >= i;
              const hit = b.stageHistory?.find((h) => h.stage === st);
              return (
                <div key={st} className="rounded-2xl p-3.5" style={{ background: done ? 'var(--brand-soft)' : 'var(--surface-2)', border: `1px solid ${st === cur ? 'var(--brand)' : 'transparent'}` }}>
                  <p className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: done ? 'var(--brand)' : 'var(--muted)' }}>
                    {done ? <CheckCircle2 size={14} aria-hidden="true" /> : <span className="h-3.5 w-3.5 rounded-full border" aria-hidden="true" />} {st}
                  </p>
                  <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>{hit ? `${fmtDate(hit.at)}${hit.byName ? ` · ${hit.byName}` : ''}` : 'Not reached yet'}</p>
                </div>
              );
            })}
          </div>
          {b.harvest ? (
            <div className="mt-4 card-soft p-3.5">
              <p className="text-sm font-semibold">Harvest record</p>
              <div className="mt-2"><KeyValue cols={2} items={[
                { label: 'Measured final weight', value: kg(b.harvest.finalWeightKg) },
                { label: 'Final moisture reading', value: b.harvest.finalMoisture != null ? `${b.harvest.finalMoisture}%` : '—' },
                { label: 'Curing days at harvest', value: `${b.harvest.curingDays ?? b.curingDays} days` },
                { label: 'Harvested at', value: b.harvest.harvestedAt ? fmtDateTime(b.harvest.harvestedAt) : '—' },
              ]} /></div>
            </div>
          ) : null}
        </Card>

        <div className="grid gap-5 xl:grid-cols-[1.25fr_1fr]">
          <div className="space-y-5">
            {/* Estimates */}
            <Card className="card-pad">
              <SectionHeader title="Estimates for this batch" subtitle="Predictions, not measurements — each with its reason and the data behind it" icon={Sparkles} />
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <EstimateCard title="Maturity estimate" subtitle={`${b.estimates.maturity.label} · age ${b.estimates.maturity.ageDays} days`} value={b.estimates.maturity.score} unit="/100" score={b.estimates.maturity.score} reasons={b.estimates.maturity.reasons} data={b.estimates.maturity.data} />
                <EstimateCard title="Output estimate" subtitle="Planning estimate from recorded starting weight and stage" value={num(b.estimates.output.kg, 1)} unit="kg" reasons={b.estimates.output.reasons} data={b.estimates.output.data} />
              </div>
              <div className="mt-4 card-soft p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="flex items-center gap-2 text-sm font-semibold"><Sparkles size={15} aria-hidden="true" /> Suggested price per kg</p>
                  <EstimateBadge />
                </div>
                <p className="mt-1.5 font-heading text-xl font-semibold">₹{b.quality.priceSuggestion.suggestedPricePerKg}<span className="text-xs font-medium" style={{ color: 'var(--muted)' }}>/kg indicative range ₹{b.quality.priceSuggestion.min}–₹{b.quality.priceSuggestion.max}</span></p>
                <ReasonDataList reasons={b.quality.priceSuggestion.reasons} data={b.quality.priceSuggestion.data} />
              </div>
            </Card>

            {/* Readings */}
            <Card className="card-pad">
              <SectionHeader title="Sensor history" subtitle={`${b.events?.length || 0} events · latest reading ${b.latestReading ? `${fmtDateTime(b.latestReading.timestamp)}` : 'none'}`} icon={Activity}
                action={(() => {
                  const rows = readings.data?.readings || [];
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
              <div className="mt-4">
                <ReadingsChart readings={readings.data?.readings || []} height={240} />
                <p className="mt-2 text-[11px]" style={{ color: 'var(--muted)' }}>
                  {readings.data?.total != null ? `${readings.data.total} readings recorded for this batch · showing up to 200 sampled points. ` : ''}Readings are recorded sensor values with timestamps.
                </p>
              </div>
            </Card>
          </div>

          <div className="space-y-5">
            {/* Quality & intended use */}
            <Card className="card-pad">
              <SectionHeader title="Quality & intended use" subtitle="Derived only from recorded batch data" icon={ShieldCheck} />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Badge tone="lime">{b.quality.maturityLabel}</Badge>
                <Badge tone="brand">Quality {b.quality.score}/100</Badge>
              </div>
              <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>{b.quality.summary}</p>
              <div className="mt-3 rounded-xl p-3" style={{ background: 'var(--surface-2)' }}>
                <p className="eyebrow">Intended use</p>
                <p className="mt-1 text-sm font-semibold">{b.intendedUse.label}</p>
                {b.intendedUse.generated && b.intendedUse.basis ? (
                  <KeyValue cols={2} className="mt-2" items={[
                    { label: 'Stage', value: b.intendedUse.basis.stage },
                    { label: 'Curing days', value: `${b.intendedUse.basis.curingDays}` },
                    { label: 'Peak temp', value: b.intendedUse.basis.peakTemperature != null ? `${b.intendedUse.basis.peakTemperature} °C` : '—' },
                    { label: 'Final moisture', value: b.intendedUse.basis.finalMoisture != null ? `${b.intendedUse.basis.finalMoisture}%` : '—' },
                  ]} />
                ) : null}
                <p className="mt-2 text-[11px]" style={{ color: 'var(--muted)' }}>{b.intendedUse.note || 'Generated only from recorded batch data. No nutrient, organic or edible-crop claim is made.'}</p>
              </div>
            </Card>

            <LabReportSection batch={b} onChanged={() => { detail.reload(); reload(); }} />

            {/* Inspection */}
            <Card className="card-pad">
              <SectionHeader title="Inspection" subtitle={b.inspection?.result === 'pending' ? 'Pending — required before harvest' : `Recorded ${b.inspection?.inspectedAt ? fmtDateTime(b.inspection.inspectedAt) : ''}`} icon={FileCheck2}
                action={<Badge tone={b.inspection?.result === 'approved' ? 'green' : b.inspection?.result === 'rejected' ? 'red' : 'gray'}>{titleCase(b.inspection?.result || 'pending')}</Badge>} />
              {b.inspection?.result !== 'pending' ? (
                <div className="mt-3 space-y-2">
                  {checklistItems.map((c) => (
                    <p key={c.key} className="flex items-start gap-2 text-xs">
                      {b.inspection.checklist?.[c.key] ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--ok)' }} aria-hidden="true" /> : <X size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--muted)' }} aria-hidden="true" />}
                      <span style={{ color: 'var(--text-2)' }}>{c.label}</span>
                    </p>
                  ))}
                  {b.inspection.notes ? <p className="mt-2 rounded-xl px-3 py-2 text-xs" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>“{b.inspection.notes}” {b.inspection.byName ? `— ${b.inspection.byName}` : ''}</p> : null}
                </div>
              ) : (
                <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>No inspection recorded yet. At Ready for Harvest, work through the checklist and approve or reject the batch. Approval is required before harvest.</p>
              )}
            </Card>

            {/* Contributors */}
            <Card className="card-pad">
              <SectionHeader title="Contributing households" subtitle="Pseudonymous household codes only; no names or phone numbers on batch records" icon={Leaf} />
              {(b.contributors || []).length ? (
                <div className="table-wrap mt-3">
                  <table className="data">
                    <thead><tr><th>Household</th><th>Verified kg</th><th>Deposits</th><th>Share</th></tr></thead>
                    <tbody>
                      {b.contributors.map((c) => (
                        <tr key={c.householdId || c.householdCode}>
                          <td className="font-semibold">{c.householdCode}</td>
                          <td>{kg(c.weightKg)}</td>
                          <td>{c.deposits}{c.flagged ? <span className="ml-1 text-[11px]" style={{ color: 'var(--danger)' }}>({c.flagged} flagged)</span> : null}</td>
                          <td>{c.sharePercent}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>No household deposits are linked to this batch yet.</p>}
            </Card>
          </div>
        </div>

        {/* Bags */}
        <Card className="card-pad">
          <SectionHeader title="Packed bags" subtitle={`${(b.bags || []).length} bag${(b.bags || []).length === 1 ? '' : 's'} recorded · ${kg(b.inventory?.totalPackedKg ?? 0)} packed`} icon={QrCode}
            action={b.actions?.canPack ? <Button size="sm" icon={Package} onClick={openPack}>Pack bags</Button> : null} />
          {(b.bags || []).length ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {b.bags.map((bag) => (
                <div key={bag.id || bag.bagCode} className="card-soft p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold break-all">{bag.bagCode}</p>
                    <Badge tone="brand">{kg(bag.weightKg)}</Badge>
                  </div>
                  <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>Packed {fmtDate(bag.packedAt)}</p>
                  <p className="mt-1 text-[11px]" style={{ color: 'var(--text-2)' }}>{bag.intendedUse}</p>
                  {bag.passportPath ? <a href={bag.passportPath} target="_blank" rel="noopener noreferrer" className="link mt-2 inline-flex items-center gap-1 text-xs">Open passport <ArrowRight size={12} aria-hidden="true" /></a> : null}
                </div>
              ))}
            </div>
          ) : <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>No bags packed yet. After harvest and approval, pack the measured weight into bags. Each bag gets a QR compost passport.</p>}
          {(b.bags || []).length ? <div className="mt-4"><PrintLabels bags={b.bags} batchId={b.batchId} /></div> : null}
        </Card>

        {/* Timeline */}
        <Card className="card-pad">
          <SectionHeader title="Event log" subtitle="Every recorded action on this batch" icon={History} />
          <div className="mt-4"><BatchTimeline events={b.events || []} /></div>
        </Card>

        {/* Modals */}
        <ConfirmDialog
          open={advanceOpen}
          onClose={() => setAdvanceOpen(false)}
          onConfirm={doAdvance}
          loading={busy}
          title={`Move batch to ${nextStage}?`}
          message={nextStage === 'Ready for Harvest' ? 'The batch will be marked Ready for Harvest. An operator inspection is required before harvesting.' : 'The stage change is recorded in the batch history with your name and the time.'}
          confirmLabel={`Move to ${nextStage}`}
        />

        <Modal
          open={inspectOpen}
          onClose={() => { if (!busy) setInspectOpen(false); }}
          title="Batch inspection"
          subtitle={`${b.batchId} · ${b.curingDays} curing days · minimum ${detail.data?.settings?.minCuringDays ?? 7} days · peak ${b.peakTemperature ?? '—'} °C`}
          size="lg"
          footer={<><Button variant="secondary" onClick={() => setInspectOpen(false)} disabled={busy}>Cancel</Button><Button icon={FileCheck2} loading={busy} onClick={doInspect}>{inspectForm.decision === 'approved' ? 'Approve inspection' : 'Reject batch'}</Button></>}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {[{ v: 'approved', t: 'Approve', d: 'Batch passed the checklist and can be harvested' }, { v: 'rejected', t: 'Reject', d: 'Batch is not released; notes are required' }].map((o) => (
                <button key={o.v} type="button" onClick={() => setInspectForm((f) => ({ ...f, decision: o.v }))} aria-pressed={inspectForm.decision === o.v}
                  className="card-soft p-3 text-left transition-colors"
                  style={inspectForm.decision === o.v ? { borderColor: o.v === 'approved' ? 'var(--ok)' : 'var(--danger)', boxShadow: `0 0 0 1px ${o.v === 'approved' ? 'var(--ok)' : 'var(--danger)'}` } : undefined}>
                  <span className="block text-sm font-semibold" style={{ color: o.v === 'approved' ? 'var(--ok)' : 'var(--danger)' }}>{o.t}</span>
                  <span className="mt-0.5 block text-[11px]" style={{ color: 'var(--muted)' }}>{o.d}</span>
                </button>
              ))}
            </div>

            <div>
              <p className="label">Checklist {inspectForm.decision === 'approved' ? '(all required for approval)' : '(recorded with the rejection)'}</p>
              <div className="space-y-2">
                {checklistItems.map((c) => (
                  <label key={c.key} className="card-soft flex cursor-pointer items-start gap-3 p-3">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--brand)]" checked={inspectForm[c.key]} onChange={(e) => setInspectForm((f) => ({ ...f, [c.key]: e.target.checked }))} />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{c.label}</span>
                      <span className="block text-[11px]" style={{ color: 'var(--muted)' }}>{c.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <Field label={inspectForm.decision === 'rejected' ? 'Reason for rejection (required)' : 'Inspection notes (optional)'} htmlFor="insp-notes" error={inspectErr}>
              <textarea id="insp-notes" className="input min-h-[84px]" value={inspectForm.notes} onChange={(e) => setInspectForm((f) => ({ ...f, notes: e.target.value }))} placeholder={inspectForm.decision === 'rejected' ? 'e.g. Still too wet and strong sour odour — return to Curing.' : 'e.g. Earthy odour, no visible contaminants, moisture within range.'} maxLength={600} />
            </Field>
            <p className="text-xs" style={{ color: 'var(--muted)' }}>Approval is blocked by the server if the minimum curing period is not met, if there are no sensor readings, or if any checklist item is unconfirmed. Rejection requires notes.</p>
          </div>
        </Modal>

        <Modal
          open={harvestOpen}
          onClose={() => { if (!busy) setHarvestOpen(false); }}
          title="Record harvest"
          subtitle={`Batch ${b.batchId} · approved ${fmtDate(b.inspection?.inspectedAt)}`}
          footer={<><Button variant="secondary" onClick={() => setHarvestOpen(false)} disabled={busy}>Cancel</Button><Button icon={Scale} loading={busy} onClick={doHarvest}>Record harvest</Button></>}
        >
          <div className="space-y-3">
            <InlineAlert tone="info" icon={Scale}>
              Enter the <strong>measured</strong> final weight of compost after harvest. The output estimate was {num(b.estimates.output.kg, 1)} kg ± planning only; if your measured weight differs, record what the scale shows.
            </InlineAlert>
            <Field label="Measured final weight (kg)" htmlFor="harv-w" error={harvestErr} hint={`Must be greater than 0 and not more than the starting weight of ${kg(b.startingWeightKg)}.`}>
              <input id="harv-w" type="number" min="0.1" step="0.1" className="input" value={finalWeight} onChange={(e) => setFinalWeight(e.target.value)} inputMode="decimal" autoFocus />
            </Field>
            <p className="text-xs" style={{ color: 'var(--muted)' }}>The harvest records the final weight, the latest moisture reading and the curing days. After harvest the batch becomes listable only if the operator-approved inspection and intended-use rules are met.</p>
          </div>
        </Modal>

        <Modal
          open={packOpen}
          onClose={() => { if (!busy) setPackOpen(false); }}
          title="Pack bags"
          subtitle={`${kg(b.actions?.canPackKg ?? 0)} unpacked harvest weight available to pack`}
          footer={<><Button variant="secondary" onClick={() => setPackOpen(false)} disabled={busy}>Cancel</Button><Button icon={Package} loading={busy} onClick={doPack}>Pack {packForm.bagCount || 0} bag(s)</Button></>}
        >
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Number of bags" htmlFor="pack-n" hint="Whole number, 1 to 100">
                <input id="pack-n" type="number" min="1" max="100" step="1" className="input" value={packForm.bagCount} onChange={(e) => setPackForm((f) => ({ ...f, bagCount: e.target.value }))} inputMode="numeric" autoFocus />
              </Field>
              <Field label="Weight per bag (kg)" htmlFor="pack-w" hint="0.25 to 50 kg">
                <input id="pack-w" type="number" min="0.25" max="50" step="0.25" className="input" value={packForm.weightPerBagKg} onChange={(e) => setPackForm((f) => ({ ...f, weightPerBagKg: e.target.value }))} inputMode="decimal" />
              </Field>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 2.5, 5].map((w) => <ToggleChip key={w} active={Number(packForm.weightPerBagKg) === w} onClick={() => setPackForm((f) => ({ ...f, weightPerBagKg: String(w) }))}>{w} kg / bag</ToggleChip>)}
            </div>
            <div className="rounded-xl px-3.5 py-3 text-sm" style={{ background: 'var(--surface-2)' }}>
              Total to pack: <strong>{kg(packTotal)}</strong> of {kg(packRemaining)} available{packTotal > packRemaining + 0.001 ? <span style={{ color: 'var(--danger)' }}> — exceeds unpacked weight</span> : null}
            </div>
            {packErr ? <InlineAlert tone="danger" role="alert">{packErr}</InlineAlert> : null}
            <p className="text-xs" style={{ color: 'var(--muted)' }}>Each bag receives a unique bag code and a QR compost passport with the batch’s intended-use label. Bags add to unlisted inventory, ready for the Society Administrator to list or record as reuse.</p>
          </div>
        </Modal>

        <PackResultModal open={packDoneOpen} onClose={() => setPackDoneOpen(false)} result={packResult} />
      </div>
    );
  }

  /* ------------------------------ List view ----------------------------- */
  const batches = data?.batches || [];
  const columns = [
    { key: 'batchId', label: 'Batch', render: (b) => <span className="font-semibold">{b.batchId}{b.seededDemo ? <span className="ml-1.5"><DemoBadge /></span> : null}</span> },
    { key: 'deviceId', label: 'Unit', render: (b) => <span className="whitespace-nowrap">{b.deviceId}</span> },
    { key: 'stage', label: 'Stage', render: (b) => <span className="whitespace-nowrap"><Badge tone={STAGE_TONES[b.stage] || 'gray'}>{b.stage}</Badge></span> },
    { key: 'date', label: 'Started', render: (b) => <span className="whitespace-nowrap">{fmtDate(b.date)}</span> },
    { key: 'startingWeightKg', label: 'Start kg', render: (b) => <span className="whitespace-nowrap">{kg(b.startingWeightKg)}</span> },
    { key: 'peakTemperature', label: 'Peak temp', render: (b) => <span className="whitespace-nowrap">{`${b.peakTemperature ?? 0} °C`}</span> },
    { key: 'curingDays', label: 'Curing', render: (b) => <span className="whitespace-nowrap">{`${b.curingDays} d`}</span> },
    { key: 'totalPackedKg', label: 'Packed kg', render: (b) => <span className="whitespace-nowrap">{kg(b.totalPackedKg ?? 0)}</span> },
    { key: 'inspectionResult', label: 'Inspection', render: (b) => <span className="whitespace-nowrap"><Badge tone={b.inspectionResult === 'approved' ? 'green' : b.inspectionResult === 'rejected' ? 'red' : 'gray'}>{titleCase(b.inspectionResult || 'pending')}</Badge></span> },
    { key: 'open', label: '', render: (b) => <span className="whitespace-nowrap"><Button size="sm" variant="secondary" onClick={() => selectBatch(b.batchId)}>Open</Button></span> },
  ];

  const availableDevices = devices.filter((d) => !d.batch);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Batches"
        subtitle="Every batch from first deposit through curing, inspection, harvest, packing and QR passports."
        actions={<><Button variant="secondary" icon={RefreshCw} onClick={reload} loading={loading}>Refresh</Button><Button icon={Plus} onClick={openCreate}>Start batch</Button></>}
      />

      {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}
      {loading && !data ? <LoadingBlock rows={5} label="Loading batches" /> : null}

      {data ? (
        batches.length ? (
          <Card className="overflow-hidden">
            <DataTable columns={columns} rows={batches} rowKey={(b) => b.batchId} searchable searchKeys={['batchId', 'deviceId', 'stage', 'inspectionResult']} searchPlaceholder="Search batch, unit, stage…" caption="Batches" />
          </Card>
        ) : (
          <EmptyState icon={Layers} title="No batches yet" message="Start a batch on a unit that has no open batch. Deposits can only be accepted into an open batch." action={<Button icon={Plus} onClick={openCreate} disabled={!availableDevices.length}>Start batch</Button>} />
        )
      ) : null}

      <p className="text-xs" style={{ color: 'var(--muted)' }}>
        Stage order: Active → Curing → Ready for Harvest → Harvested. Inspection is only available at Ready for Harvest; harvest requires an approved inspection and a measured final weight.
      </p>

      {/* Create batch */}
      <Modal
        open={createOpen}
        onClose={() => { if (!busy) setCreateOpen(false); }}
        title="Start a new batch"
        subtitle="A unit can have one open batch at a time. New deposits go into the open batch on that unit."
        footer={<><Button variant="secondary" onClick={() => setCreateOpen(false)} disabled={busy}>Cancel</Button><Button icon={Plus} loading={busy} onClick={doCreate} disabled={!availableDevices.length}>Start batch</Button></>}
      >
        <div className="space-y-3">
          {availableDevices.length ? (
            <>
              <Field label="Unit" htmlFor="new-batch-dev" hint="Only units without an open batch are listed.">
                <select id="new-batch-dev" className="select" value={createForm.deviceId} onChange={(e) => setCreateForm((f) => ({ ...f, deviceId: e.target.value }))}>
                  {availableDevices.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.deviceId} · {d.name}{d.simulation ? ' (simulation)' : ''}</option>)}
                </select>
              </Field>
              <Field label="Waste type" htmlFor="new-batch-wt">
                <input id="new-batch-wt" className="input" value={createForm.wasteType} onChange={(e) => setCreateForm((f) => ({ ...f, wasteType: e.target.value }))} placeholder="e.g. Kitchen and garden wet waste" />
              </Field>
              <Field label="Source (optional)" htmlFor="new-batch-src" hint="Where the wet waste comes from, e.g. a bay or block.">
                <input id="new-batch-src" className="input" value={createForm.source} onChange={(e) => setCreateForm((f) => ({ ...f, source: e.target.value }))} placeholder="e.g. Wet waste bay A daily deposits" maxLength={160} />
              </Field>
              {createErr ? <InlineAlert tone="danger" role="alert">{createErr}</InlineAlert> : null}
              <p className="text-xs" style={{ color: 'var(--muted)' }}>A batch ID is assigned by the server, a passport token is created for the batch, and the unit’s stir schedule starts now.</p>
            </>
          ) : (
            <InlineAlert tone="warn">Every registered unit already has an open batch. Finish or harvest an existing batch (or ask a Platform Administrator to register another unit) before starting a new one.</InlineAlert>
          )}
        </div>
      </Modal>
    </div>
  );
}
