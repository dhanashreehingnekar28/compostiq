import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowRight, BarChart3, Building2, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList,
  Cpu, Download, Eye, EyeOff, FileText, Filter, Gauge as GaugeIcon, Globe2, History, KeyRound, Leaf, MapPin, Pencil,
  Plus, RefreshCw, RotateCcw, Save, Scale, Settings as SettingsIcon, ShieldAlert, ShieldCheck, ShoppingBag, Sparkles,
  Star, Store, Trash2, Truck, Users, Wallet, X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { get, post, put, patch, del, downloadFile, errorMessage } from '../lib/api.js';
import { useAsync, useDocumentTitle, usePolling } from '../lib/hooks.js';
import { kg, money, num, fmtDate, fmtDateTime, fmtTime, relativeTime, titleCase, roleLabel, formatMaterial, MATERIAL_OPTIONS } from '../lib/format.js';
import {
  Badge, Button, Card, ConfirmDialog, CopyButton, DataTable, DemoBadge, EmptyState, ErrorState, EstimateBadge, Field,
  InlineAlert, KeyValue, LoadingBlock, Modal, PageHeader, SectionHeader, Spinner, Stars, StatCard, Switch, TabPanel, Tabs, ToggleChip,
} from '../components/ui/index.jsx';

function statusBadgeTone(code) {
  if (code === 'online') return 'green';
  if (code === 'fault') return 'red';
  if (code === 'stale') return 'amber';
  return 'gray';
}

const ROLE_OPTIONS = ['resident', 'operator', 'society_admin', 'buyer', 'platform_admin'];
const ACTOR_ROLES = ['resident', 'operator', 'society_admin', 'buyer', 'platform_admin', 'device', 'system'];
const TARGET_TYPES = ['User', 'Society', 'Device', 'Batch', 'Deposit', 'Listing', 'Order', 'Review', 'Partner', 'Settings', 'Alert', 'Household'];

/* =============================== Overview ================================ */
export function PlatformOverview() {
  useDocumentTitle('Platform Overview');
  const { data, loading, error, reload } = useAsync(() => get('/platform/overview'), []);
  const reloadRef = useMemo(() => ({ current: reload }), []);
  reloadRef.current = reload;
  usePolling(() => reloadRef.current(), 30000, true);

  if (loading && !data) return <LoadingBlock rows={6} label="Loading platform overview" />;
  if (error && !data) return <ErrorState message={errorMessage(error)} onRetry={reload} />;
  if (!data) return null;
  const { societies, totals, impact } = data;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Platform Overview"
        subtitle="Every society, device, order and impact number on CompostIQ. Totals include Demo data and simulated devices where present."
        actions={<><Button variant="secondary" icon={RefreshCw} onClick={reload} loading={loading}>Refresh</Button><Link to="/app/network" className="btn btn-primary"><Globe2 size={15} aria-hidden="true" /> Manage network</Link></>}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Societies" value={totals.societies} icon={Building2} tone="brand" hint={`${totals.activeSocieties} active · ${totals.users} users`} />
        <StatCard label="Devices" value={totals.devices} icon={Cpu} tone="compost" hint={`${totals.realDevices} hardware (${totals.realDevicesOnline} online) · ${totals.simulatedDevices} simulated · ${totals.devicesOnline} online total`} delay={0.04} />
        <StatCard label="Open orders" value={totals.openOrders} icon={ShoppingBag} tone="brand" hint={`${totals.orders} orders total · ${totals.deliveredOrders} delivered`} delay={0.08} />
        <StatCard label="Marketplace GMV" value={totals.gmv} prefix="₹" decimals={0} icon={Wallet} tone="lime" hint={`${totals.activeListings} active listings · ${kg(totals.activeListingKg)} offered`} delay={0.12} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.45fr_1fr]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 sm:px-5">
            <SectionHeader title="Societies" subtitle="Activity and totals per society" icon={Building2} />
            <Link to="/app/network" className="btn btn-secondary btn-sm">Network <ChevronRight size={14} aria-hidden="true" /></Link>
          </div>
          <div className="table-wrap mt-3 !rounded-none !border-0">
            <table className="data">
              <thead>
                <tr><th>Society</th><th>Status</th><th>Users</th><th>Devices</th><th>Harvested</th><th>Orders</th><th>GMV</th></tr>
              </thead>
              <tbody>
                {societies.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <span className="block font-semibold" style={{ color: 'var(--text)' }}>{s.name}</span>
                      <span className="block text-[11px]" style={{ color: 'var(--muted)' }}>{s.code} · {s.area ? `${s.area}, ` : ''}{s.city} · share-back {s.shareBackPercent}%</span>
                    </td>
                    <td><Badge tone={s.status === 'Active' ? 'green' : s.status === 'Inactive' ? 'red' : 'amber'}>{s.status}</Badge></td>
                    <td>{s.users}</td>
                    <td className="whitespace-nowrap">{s.devices}{s.simulatedDevices ? <span className="block text-[11px]" style={{ color: 'var(--muted)' }}>{s.simulatedDevices} simulated</span> : null}</td>
                    <td className="whitespace-nowrap">{kg(s.harvestedKg, 1)}</td>
                    <td>{s.orders}</td>
                    <td className="whitespace-nowrap font-semibold">{money(s.gmv)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-5">
          <Card className="card-pad">
            <SectionHeader title="Platform impact" subtitle="Recorded weights across all societies; CO₂e is an estimate only" icon={Leaf} />
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="card-soft p-3.5"><p className="stat-label">Wet waste processed</p><p className="stat-value mt-1">{kg(impact.processedKg, 1)}</p></div>
                <div className="card-soft p-3.5"><p className="stat-label">Compost produced</p><p className="stat-value mt-1">{kg(impact.producedKg, 1)}</p></div>
              </div>
              <div className="card-soft p-3.5" style={{ borderColor: 'var(--brand)' }}>
                <p className="flex flex-wrap items-center gap-2 stat-label">Est. CO₂e avoided <EstimateBadge /></p>
                <p className="stat-value mt-1">{kg(impact.co2Avoided?.kg, 1)}</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px]" style={{ color: 'var(--muted)' }}>
                  {(impact.co2Avoided?.reasons || []).map((r, i) => <li key={i}>{r}</li>)}
                </ul>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--muted)' }}>{impact.note}</p>
            </div>
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Platform totals" subtitle="Counts by account role and batch state" icon={BarChart3} />
            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
              {[
                ['Residents', totals.residents], ['Buyers', totals.buyers], ['Operators', totals.operators], ['Society admins', totals.societyAdmins],
                ['Batches', totals.batches], ['Deposits', totals.deposits], ['Open alerts', totals.openAlerts], ['Reviews', undefined],
              ].filter(([, v]) => v !== undefined).map(([l, v]) => (
                <p key={l} className="flex items-center justify-between gap-2 border-b pb-1.5 text-xs" style={{ borderColor: 'var(--border)' }}>
                  <span style={{ color: 'var(--muted)' }}>{l}</span><span className="font-semibold">{v}</span>
                </p>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <InlineAlert tone="info" icon={ShieldCheck}>
        Platform Administrators manage societies, devices and marketplace moderation. Daily actuator commands (stir, spray, dry material, emergency stop reset) belong to the Processing Operator. Thresholds changed in System apply to every unit and are written to the audit log.
      </InlineAlert>
    </div>
  );
}

/* ================================ Network ================================ */
function SecretKeyModal({ open, onClose, title, apiKey, note }) {
  return (
    <Modal open={open} onClose={onClose} title={title} subtitle="This key is shown once. The server stores only a hash." footer={<Button onClick={onClose}>I have copied the key</Button>}>
      <div className="space-y-3">
        <InlineAlert tone="warn" icon={KeyRound}><strong>Copy this key now.</strong> It cannot be shown again. Store it in the ESP32 firmware config header and never commit it to git.</InlineAlert>
        <div className="flex flex-wrap items-center gap-2 rounded-xl p-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--border-strong)' }}>
          <code className="min-w-0 flex-1 break-all font-mono text-sm font-semibold">{apiKey}</code>
          <CopyButton text={apiKey} label="Copy key" />
        </div>
        <p className="text-xs" style={{ color: 'var(--muted)' }}>{note || 'The device sends this key in the x-device-key header on every reading and poll request.'}</p>
      </div>
    </Modal>
  );
}

function SocietiesTab() {
  const { toast } = useApp();
  const { data, loading, error, reload } = useAsync(() => get('/platform/societies'), []);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ name: '', code: '', area: '', city: '', address: '' });
  const [createErr, setCreateErr] = useState('');
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', area: '', city: '', address: '', status: 'Active', autoStirEnabled: true });
  const [editErr, setEditErr] = useState('');
  const [busy, setBusy] = useState(false);

  const openCreate = () => { setCreateForm({ name: '', code: '', area: '', city: '', address: '' }); setCreateErr(''); setCreateOpen(true); };
  const doCreate = async () => {
    setCreateErr('');
    if (createForm.name.trim().length < 3) { setCreateErr('Society name is required (at least 3 characters).'); return; }
    if (!/^[A-Za-z0-9-]{3,24}$/.test(createForm.code.trim())) { setCreateErr('Join code must be 3–24 letters, numbers or dashes.'); return; }
    setBusy(true);
    try {
      const res = await post('/platform/societies', { ...createForm, name: createForm.name.trim(), code: createForm.code.trim().toUpperCase() });
      toast(`Society ${res.society.name} created with join code ${res.society.code}. It starts in Onboarding status.`, 'success');
      setCreateOpen(false); reload();
    } catch (err) { setCreateErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const openEdit = (s) => { setEditTarget(s); setEditForm({ name: s.name || '', area: s.area || '', city: s.city || '', address: s.address || '', status: s.status || 'Active', autoStirEnabled: s.autoStirEnabled !== false }); setEditErr(''); };
  const doEdit = async () => {
    setEditErr('');
    if (editForm.name.trim().length < 3) { setEditErr('Society name is required.'); return; }
    setBusy(true);
    try {
      await patch(`/platform/societies/${editTarget.id}`, { ...editForm, name: editForm.name.trim(), area: editForm.area.trim(), city: editForm.city.trim(), address: editForm.address.trim() });
      toast('Society updated.', 'success');
      setEditTarget(null); reload();
    } catch (err) { setEditErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  return (
    <>
      <Card className="card-pad">
        <SectionHeader title="Societies" subtitle="Create a society, rename it or change its status. Each society has its own join code, residents, units and store." icon={Building2}
          action={<Button size="sm" icon={Plus} onClick={openCreate}>New society</Button>} />
        {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}
        {loading && !data ? <LoadingBlock rows={3} label="Loading societies" /> : null}
        {data ? (
          (data.societies || []).length ? (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {data.societies.map((s) => (
                <div key={s.id} className="card-soft p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-heading text-base font-semibold">{s.name}</p>
                      <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{s.code} · {s.area ? `${s.area}, ` : ''}{s.city || '—'}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge tone={s.status === 'Active' ? 'green' : s.status === 'Inactive' ? 'red' : 'amber'}>{s.status}</Badge>
                      <Badge tone={s.autoStirEnabled === false ? 'gray' : 'green'}>Auto-stir {s.autoStirEnabled === false ? 'OFF' : 'ON'}</Badge>
                      {s.seededDemo ? <DemoBadge /> : null}
                    </div>
                  </div>
                  {s.address ? <p className="mt-2 text-xs" style={{ color: 'var(--text-2)' }}>{s.address}</p> : null}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs" style={{ borderColor: 'var(--border)' }}>
                    <span style={{ color: 'var(--muted)' }}>Share-back {s.shareBackPercent > 0 ? `${s.shareBackPercent}%` : 'off'} · created {fmtDate(s.createdAt)}</span>
                    <Button size="sm" variant="secondary" icon={Pencil} onClick={() => openEdit(s)}>Edit</Button>
                  </div>
                </div>
              ))}
            </div>
          ) : <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>No societies yet. Create the first society, then add units, operators and residents.</p>
        ) : null}
      </Card>

      <Modal open={createOpen} onClose={() => { if (!busy) setCreateOpen(false); }} title="New society" subtitle="The society starts in Onboarding status with share-back off. The Society Administrator sets the share-back percentage later."
        footer={<><Button variant="secondary" onClick={() => setCreateOpen(false)} disabled={busy}>Cancel</Button><Button icon={Plus} loading={busy} onClick={doCreate}>Create society</Button></>}>
        <div className="space-y-3">
          <Field label="Society name" htmlFor="ns-name"><input id="ns-name" className="input" value={createForm.name} onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Sunrise Park CHS" autoFocus /></Field>
          <Field label="Join code" htmlFor="ns-code" hint="Letters, numbers and dashes. Residents type this when they register; it is stored in uppercase.">
            <input id="ns-code" className="input uppercase" value={createForm.code} onChange={(e) => setCreateForm((f) => ({ ...f, code: e.target.value }))} placeholder="e.g. SUNRISEPARK" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Area" htmlFor="ns-area"><input id="ns-area" className="input" value={createForm.area} onChange={(e) => setCreateForm((f) => ({ ...f, area: e.target.value }))} placeholder="e.g. Baner" /></Field>
            <Field label="City" htmlFor="ns-city"><input id="ns-city" className="input" value={createForm.city} onChange={(e) => setCreateForm((f) => ({ ...f, city: e.target.value }))} placeholder="e.g. Pune" /></Field>
          </div>
          <Field label="Address (optional)" htmlFor="ns-addr"><input id="ns-addr" className="input" value={createForm.address} onChange={(e) => setCreateForm((f) => ({ ...f, address: e.target.value }))} placeholder="Street address" /></Field>
          {createErr ? <InlineAlert tone="danger" role="alert">{createErr}</InlineAlert> : null}
          <p className="text-xs" style={{ color: 'var(--muted)' }}>Operator and Society Administrator accounts are not created automatically. Create a society first, then ask the platform team to provision accounts.</p>
        </div>
      </Modal>

      <Modal open={Boolean(editTarget)} onClose={() => { if (!busy) setEditTarget(null); }} title="Edit society" subtitle={editTarget ? `${editTarget.code} · ${editTarget.name}` : ''}
        footer={<><Button variant="secondary" onClick={() => setEditTarget(null)} disabled={busy}>Cancel</Button><Button icon={Save} loading={busy} onClick={doEdit}>Save changes</Button></>}>
        <div className="space-y-3">
          <Field label="Society name" htmlFor="es-name"><input id="es-name" className="input" value={editForm.name} onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))} /></Field>
          <Field label="Status" htmlFor="es-status" hint="Active societies can use all features. Onboarding is for setup. Inactive societies are hidden from new activity.">
            <select id="es-status" className="select" value={editForm.status} onChange={(e) => setEditForm((f) => ({ ...f, status: e.target.value }))}>
              {['Active', 'Onboarding', 'Inactive'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Area" htmlFor="es-area"><input id="es-area" className="input" value={editForm.area} onChange={(e) => setEditForm((f) => ({ ...f, area: e.target.value }))} /></Field>
            <Field label="City" htmlFor="es-city"><input id="es-city" className="input" value={editForm.city} onChange={(e) => setEditForm((f) => ({ ...f, city: e.target.value }))} /></Field>
          </div>
          <Field label="Address" htmlFor="es-addr"><input id="es-addr" className="input" value={editForm.address} onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))} /></Field>
          <label htmlFor="es-auto-stir" className="flex cursor-pointer items-start gap-2 rounded-xl p-3 text-sm" style={{ background: 'var(--surface-2)' }}>
            <input id="es-auto-stir" type="checkbox" className="mt-0.5" checked={Boolean(editForm.autoStirEnabled)} onChange={(e) => setEditForm((f) => ({ ...f, autoStirEnabled: e.target.checked }))} />
            <span>
              <span className="font-semibold">Automatic stirring for this society: {editForm.autoStirEnabled ? 'ON' : 'OFF'}</span>
              <span className="mt-0.5 block text-xs" style={{ color: 'var(--muted)' }}>Per-society switch. The Society Administrator can also change it from Unit Monitor. When ON, the scheduler queues a stir for due batches using the same interlocks and daily limit as a manual stir.</span>
            </span>
          </label>
          {editErr ? <InlineAlert tone="danger" role="alert">{editErr}</InlineAlert> : null}
        </div>
      </Modal>
    </>
  );
}

function DevicesTab() {
  const { toast } = useApp();
  const { data, loading, error, reload } = useAsync(() => get('/platform/devices'), []);
  const societies = useAsync(() => get('/platform/societies'), []);
  const [regOpen, setRegOpen] = useState(false);
  const [regForm, setRegForm] = useState({ societyId: '', deviceId: '', name: '', location: '', simulation: false });
  const [regErr, setRegErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState(null);
  const [secret, setSecret] = useState(null);
  const [rotateTarget, setRotateTarget] = useState(null);
  const [estopTarget, setEstopTarget] = useState(null);

  const socList = societies.data?.societies || [];
  const devices = data?.devices || [];

  const openReg = () => {
    setRegForm({ societyId: socList[0]?.id || '', deviceId: '', name: '', location: '', simulation: false });
    setRegErr('');
    setRegOpen(true);
  };

  const doRegister = async () => {
    setRegErr('');
    if (!regForm.societyId) { setRegErr('Choose a society.'); return; }
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(regForm.deviceId.trim())) { setRegErr('Device ID must be 3–40 letters, numbers, dashes or underscores.'); return; }
    if (regForm.name.trim().length < 2) { setRegErr('Device name is required.'); return; }
    setBusy(true);
    try {
      const res = await post('/platform/devices', { ...regForm, deviceId: regForm.deviceId.trim(), name: regForm.name.trim(), location: regForm.location.trim() });
      setRegOpen(false);
      setSecret({ title: `Device ${res.device.deviceId} registered`, apiKey: res.apiKey, note: res.note });
      reload();
    } catch (err) { setRegErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const toggleSimulation = async (d, value) => {
    setRowBusy(`sim-${d.deviceId}`);
    try {
      await patch(`/platform/devices/${encodeURIComponent(d.deviceId)}`, { simulation: value });
      toast(`${d.deviceId} switched to ${value ? 'simulation (Demo data)' : 'hardware'} mode.`, 'success');
      reload();
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setRowBusy(null); }
  };

  const toggleActive = async (d, value) => {
    setRowBusy(`act-${d.deviceId}`);
    try {
      await patch(`/platform/devices/${encodeURIComponent(d.deviceId)}`, { active: value });
      toast(`${d.deviceId} ${value ? 'enabled' : 'disabled'}.`, 'success');
      reload();
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setRowBusy(null); }
  };

  const doRotate = async () => {
    if (!rotateTarget) return;
    setBusy(true);
    try {
      const res = await post(`/platform/devices/${encodeURIComponent(rotateTarget)}/rotate-key`, {});
      setRotateTarget(null);
      setSecret({ title: `New key for ${rotateTarget}`, apiKey: res.apiKey, note: res.note });
      reload();
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setBusy(false); }
  };

  const doEstop = async () => {
    if (!estopTarget) return;
    setBusy(true);
    try {
      const res = await post(`/platform/devices/${encodeURIComponent(estopTarget)}/emergency-stop`, {});
      toast(res.message || 'Emergency stop activated.', 'success');
      setEstopTarget(null); reload();
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setBusy(false); }
  };

  return (
    <>
      <Card className="card-pad">
        <SectionHeader title="Devices" subtitle="Register ESP32 bins, switch simulation mode, enable or disable units and rotate per-device keys." icon={Cpu}
          action={<Button size="sm" icon={Plus} onClick={openReg} disabled={!socList.length}>Register device</Button>} />
        {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}
        {loading && !data ? <LoadingBlock rows={4} label="Loading devices" /> : null}
        {data ? (
          devices.length ? (
            <div className="mt-4 space-y-3">
              {devices.map((d) => (
                <div key={d.deviceId} className="card-soft p-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-heading text-base font-semibold">{d.deviceId}</p>
                        <Badge tone={statusBadgeTone(d.status?.code)}>{d.status?.label || titleCase(d.status?.code)}</Badge>
                        {d.simulation ? <DemoBadge label="Simulation" /> : <Badge tone="outline">Hardware</Badge>}
                        {!d.active ? <Badge tone="gray">Disabled</Badge> : null}
                        {d.emergencyStop ? <Badge tone="red">Emergency stop active</Badge> : null}
                      </div>
                      <p className="mt-1 text-sm" style={{ color: 'var(--text-2)' }}>{d.name} <span style={{ color: 'var(--muted)' }}>· {d.location || 'No location'}</span></p>
                      <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
                        {d.society ? `${d.society.name} (${d.society.code})` : 'No society'} · key ••••{d.apiKeyLast4} · firmware {d.firmware || '—'} · last seen {d.lastSeenAt ? relativeTime(d.lastSeenAt) : 'never'}
                      </p>
                      {d.latestReading ? (
                        <p className="mt-2 text-xs" style={{ color: 'var(--text-2)' }}>
                          Latest reading: {d.latestReading.temperature != null ? `${d.latestReading.temperature} °C` : '—'} · {d.latestReading.moisture != null ? `${d.latestReading.moisture}%` : '—'} · {d.latestReading.weightKg != null ? `${d.latestReading.weightKg} kg` : '—'}
                          <span style={{ color: 'var(--muted)' }}> ({d.latestReading.source === 'simulated' ? 'simulated, Demo data' : 'hardware'}, {relativeTime(d.latestReading.timestamp)})</span>
                        </p>
                      ) : <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>No readings received yet.</p>}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-2 text-xs">
                        <span style={{ color: 'var(--muted)' }}>Simulation</span>
                        <Switch checked={Boolean(d.simulation)} onChange={(v) => toggleSimulation(d, v)} label={`Simulation mode for ${d.deviceId}`} disabled={rowBusy === `sim-${d.deviceId}`} />
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs">
                        <span style={{ color: 'var(--muted)' }}>Enabled</span>
                        <Switch checked={Boolean(d.active)} onChange={(v) => toggleActive(d, v)} label={`Enabled for ${d.deviceId}`} disabled={rowBusy === `act-${d.deviceId}`} />
                      </label>
                      <Button size="sm" variant="secondary" icon={KeyRound} onClick={() => setRotateTarget(d.deviceId)}>Rotate key</Button>
                      {!d.emergencyStop ? <Button size="sm" variant="ghost" icon={ShieldAlert} onClick={() => setEstopTarget(d.deviceId)}>Emergency stop</Button> : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>No devices registered yet. Register a bin to get its per-device key for the ESP32 firmware.</p>
        ) : null}
        <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>
          Each unit has its own key kept only as a hash. Rotating a key invalidates the old key immediately. Simulation mode lets a unit run without hardware and labels all of its readings, deposits and alerts as Demo data. Inactive units reject device posts and cannot start batches.
        </p>
      </Card>

      <Modal open={regOpen} onClose={() => { if (!busy) setRegOpen(false); }} title="Register a device" subtitle="The unit gets a unique per-device key, shown once after registration."
        footer={<><Button variant="secondary" onClick={() => setRegOpen(false)} disabled={busy}>Cancel</Button><Button icon={KeyRound} loading={busy} onClick={doRegister}>Register & generate key</Button></>}>
        <div className="space-y-3">
          <Field label="Society" htmlFor="rd-soc">
            <select id="rd-soc" className="select" value={regForm.societyId} onChange={(e) => setRegForm((f) => ({ ...f, societyId: e.target.value }))}>
              {socList.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
            </select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Device ID" htmlFor="rd-id" hint="3–40 letters, numbers, dashes or underscores. Printed on the unit.">
              <input id="rd-id" className="input uppercase" value={regForm.deviceId} onChange={(e) => setRegForm((f) => ({ ...f, deviceId: e.target.value }))} placeholder="e.g. GM-BIN-04" autoComplete="off" />
            </Field>
            <Field label="Display name" htmlFor="rd-name">
              <input id="rd-name" className="input" value={regForm.name} onChange={(e) => setRegForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Bin 04 — Wet waste bay C" />
            </Field>
          </div>
          <Field label="Location" htmlFor="rd-loc"><input id="rd-loc" className="input" value={regForm.location} onChange={(e) => setRegForm((f) => ({ ...f, location: e.target.value }))} placeholder="e.g. Wet waste yard, Gate 2" /></Field>
          <Switch checked={regForm.simulation} onChange={(v) => setRegForm((f) => ({ ...f, simulation: v }))} label="Start in simulation mode" description="Use for demos and testing without a physical ESP32. Simulated readings and deposits are labelled Demo data." />
          {regErr ? <InlineAlert tone="danger" role="alert">{regErr}</InlineAlert> : null}
        </div>
      </Modal>

      <SecretKeyModal open={Boolean(secret)} onClose={() => setSecret(null)} title={secret?.title || 'Device key'} apiKey={secret?.apiKey || ''} note={secret?.note} />

      <ConfirmDialog open={Boolean(rotateTarget)} onClose={() => setRotateTarget(null)} onConfirm={doRotate} loading={busy} tone="danger" title={`Rotate the key for ${rotateTarget}?`} message="A new key is generated and shown once. The old key stops working immediately, so the unit will be rejected until its firmware config is updated with the new key." confirmLabel="Rotate key" />
      <ConfirmDialog open={Boolean(estopTarget)} onClose={() => setEstopTarget(null)} onConfirm={doEstop} loading={busy} tone="danger" title={`Trigger emergency stop on ${estopTarget}?`} message="This blocks every stir and spray command on the unit and cancels pending commands. Use only for a real safety concern. The Processing Operator must inspect the unit before resetting it." confirmLabel="Trigger emergency stop" />
    </>
  );
}

const EMPTY_PARTNER = { name: '', type: 'dropoff', areas: '', materials: [], contactPhone: '', bookingUrl: '', address: '' };

function PartnersTab() {
  const { toast } = useApp();
  const { data, loading, error, reload } = useAsync(() => get('/platform/partners'), []);
  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [form, setForm] = useState(EMPTY_PARTNER);
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState(null);

  const openNew = () => { setEditTarget(null); setForm(EMPTY_PARTNER); setFormErr(''); setFormOpen(true); };
  const openEdit = (p) => {
    setEditTarget(p);
    setForm({ name: p.name || '', type: p.type || 'dropoff', areas: (p.areas || []).join(', '), materials: p.materials || [], contactPhone: p.contactPhone || '', bookingUrl: p.bookingUrl || '', address: p.address || '' });
    setFormErr('');
    setFormOpen(true);
  };

  const save = async () => {
    setFormErr('');
    if (form.name.trim().length < 2) { setFormErr('Partner name is required.'); return; }
    if (!form.materials.length) { setFormErr('Select at least one accepted material.'); return; }
    if (form.bookingUrl.trim() && !/^https?:\/\//i.test(form.bookingUrl.trim())) { setFormErr('Booking link must start with http:// or https://'); return; }
    const payload = {
      name: form.name.trim(), type: form.type,
      areas: form.areas.split(',').map((s) => s.trim()).filter(Boolean),
      materials: form.materials,
      contactPhone: form.contactPhone.trim(), bookingUrl: form.bookingUrl.trim(), address: form.address.trim(),
    };
    setBusy(true);
    try {
      if (editTarget) {
        const wasConfirmed = editTarget.status === 'confirmed';
        await patch(`/platform/partners/${editTarget.id}`, payload);
        toast(wasConfirmed ? 'Partner updated. It was moved back to hidden until you confirm the new details.' : 'Partner updated.', 'success');
      } else {
        await post('/platform/partners', payload);
        toast('Partner added as hidden. Confirm it to show it to residents.', 'success');
      }
      setFormOpen(false); reload();
    } catch (err) { setFormErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const act = async (p, action) => {
    setRowBusy(`${action}-${p.id}`);
    try {
      await post(`/platform/partners/${p.id}/${action}`, {});
      toast(action === 'confirm' ? `${p.name} confirmed and visible to residents.` : `${p.name} hidden from residents.`, 'success');
      reload();
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setRowBusy(null); }
  };

  const partners = data?.partners || [];

  return (
    <>
      <Card className="card-pad">
        <SectionHeader title="Dry-waste partners" subtitle="Only confirmed partners are shown to residents. New and edited partners stay hidden until confirmed." icon={Truck}
          action={<Button size="sm" icon={Plus} onClick={openNew}>Add partner</Button>} />
        <InlineAlert tone="info" className="mt-3">Editing a confirmed partner resets it to hidden so residents never see unverified contact details. Confirm again after checking the phone number, areas and booking link.</InlineAlert>
        {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}
        {loading && !data ? <LoadingBlock rows={3} label="Loading partners" /> : null}
        {data ? (
          partners.length ? (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {partners.map((p) => (
                <div key={p.id} className="card-soft p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-heading text-base font-semibold leading-snug">{p.name}</p>
                      <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{p.address || 'No address recorded'}</p>
                    </div>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Badge tone={p.type === 'pickup' ? 'blue' : 'brand'}>{p.type === 'pickup' ? 'Pickup' : 'Drop-off'}</Badge>
                      {p.status === 'confirmed' ? <Badge tone="green"><CheckCircle2 size={11} aria-hidden="true" /> Confirmed</Badge> : <Badge tone="amber">Hidden</Badge>}
                      {p.seededDemo ? <DemoBadge /> : null}
                    </div>
                  </div>
                  <div className="mt-3 space-y-2 text-xs">
                    <div><p className="eyebrow mb-1">Accepts</p><div className="flex flex-wrap gap-1.5">{(p.materials || []).map((m) => <span key={m} className="badge badge-lime">{formatMaterial(m)}</span>)}</div></div>
                    <div><p className="eyebrow mb-1">Service areas</p><div className="flex flex-wrap gap-1.5">{(p.areas || []).length ? p.areas.map((a) => <span key={a} className="badge badge-gray">{a}</span>) : <span style={{ color: 'var(--muted)' }}>Not set</span>}</div></div>
                    <p style={{ color: 'var(--text-2)' }}><span style={{ color: 'var(--muted)' }}>Phone: </span>{p.contactPhone || '—'}</p>
                    <p className="break-all" style={{ color: 'var(--text-2)' }}><span style={{ color: 'var(--muted)' }}>Booking link: </span>{p.bookingUrl || '—'}</p>
                    {p.status === 'confirmed' ? <p style={{ color: 'var(--muted)' }}>Confirmed {p.confirmedOn ? fmtDate(p.confirmedOn) : '—'}{p.confirmedByName ? ` by ${p.confirmedByName}` : ''}</p> : null}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                    <Button size="sm" variant="ghost" icon={Pencil} onClick={() => openEdit(p)}>Edit</Button>
                    {p.status === 'confirmed' ? (
                      <Button size="sm" variant="secondary" icon={EyeOff} loading={rowBusy === `hide-${p.id}`} onClick={() => act(p, 'hide')}>Hide from residents</Button>
                    ) : (
                      <Button size="sm" icon={CheckCircle2} loading={rowBusy === `confirm-${p.id}`} onClick={() => act(p, 'confirm')}>Confirm & show</Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>No dry-waste partners yet. Add a partner, verify its details and confirm it before residents can see it.</p>
        ) : null}
      </Card>

      <Modal open={formOpen} onClose={() => { if (!busy) setFormOpen(false); }} title={editTarget ? 'Edit dry-waste partner' : 'Add dry-waste partner'} subtitle={editTarget && editTarget.status === 'confirmed' ? 'Saving changes will hide this partner until it is confirmed again.' : 'Partners are hidden until confirmed.'} size="lg"
        footer={<><Button variant="secondary" onClick={() => setFormOpen(false)} disabled={busy}>Cancel</Button><Button icon={Save} loading={busy} onClick={save}>{editTarget ? 'Save changes' : 'Add partner'}</Button></>}>
        <div className="space-y-3">
          <Field label="Partner name" htmlFor="pt-name"><input id="pt-name" className="input" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Kothrud dry waste drop-off centre" autoFocus /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type" htmlFor="pt-type">
              <select id="pt-type" className="select" value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}>
                <option value="dropoff">Drop-off</option>
                <option value="pickup">Pickup</option>
              </select>
            </Field>
            <Field label="Contact phone" htmlFor="pt-phone" hint="Shown to residents as a call link. Leave blank if the partner has no public phone.">
              <input id="pt-phone" className="input" value={form.contactPhone} onChange={(e) => setForm((f) => ({ ...f, contactPhone: e.target.value }))} placeholder="e.g. +91 98XXXXXXXX" />
            </Field>
          </div>
          <Field label="Service areas" htmlFor="pt-areas" hint="Comma-separated list, e.g. Kothrud, Karve Nagar, Warje">
            <input id="pt-areas" className="input" value={form.areas} onChange={(e) => setForm((f) => ({ ...f, areas: e.target.value }))} placeholder="Kothrud, Karve Nagar" />
          </Field>
          <div>
            <p className="label">Accepted materials</p>
            <div className="flex flex-wrap gap-1.5">
              {MATERIAL_OPTIONS.map((m) => (
                <ToggleChip key={m} active={form.materials.includes(m)} onClick={() => setForm((f) => ({ ...f, materials: f.materials.includes(m) ? f.materials.filter((x) => x !== m) : [...f.materials, m] }))}>{formatMaterial(m)}</ToggleChip>
              ))}
            </div>
          </div>
          <Field label="Booking link (optional)" htmlFor="pt-url" hint="Must start with http:// or https://">
            <input id="pt-url" className="input" value={form.bookingUrl} onChange={(e) => setForm((f) => ({ ...f, bookingUrl: e.target.value }))} placeholder="https://example.com/booking" />
          </Field>
          <Field label="Address (optional)" htmlFor="pt-addr"><input id="pt-addr" className="input" value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} placeholder="Where residents should go or where pickup happens" /></Field>
          {formErr ? <InlineAlert tone="danger" role="alert">{formErr}</InlineAlert> : null}
        </div>
      </Modal>
    </>
  );
}

export function PlatformNetwork() {
  useDocumentTitle('Network');
  const [params, setParams] = useSearchParamsSafe();
  const raw = params.get('view') || 'societies';
  const view = ['societies', 'devices', 'partners'].includes(raw) ? raw : 'societies';
  const setView = (v) => { const next = new URLSearchParams(params); if (v === 'societies') next.delete('view'); else next.set('view', v); setParams(next, { replace: true }); };
  return (
    <div className="space-y-4">
      <PageHeader title="Network" subtitle="Societies, ESP32 units, per-device keys and confirmed dry-waste partners across the platform." />
      <Tabs tabs={[{ value: 'societies', label: 'Societies' }, { value: 'devices', label: 'Devices' }, { value: 'partners', label: 'Dry-waste partners' }]} value={view} onChange={setView} label="Network views" />
      <TabPanel panelKey={view}>
        {view === 'societies' ? <SocietiesTab /> : null}
        {view === 'devices' ? <DevicesTab /> : null}
        {view === 'partners' ? <PartnersTab /> : null}
      </TabPanel>
    </div>
  );
}

// Small helper so PlatformPages does not depend on the page-level param name.
function useSearchParamsSafe() {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useSearchParamsHook();
}
import { useSearchParams as useSearchParamsHook } from 'react-router-dom';

/* ================================= Users ================================= */
export function PlatformUsers() {
  useDocumentTitle('Users');
  const { toast } = useApp();
  const { user: me } = useAuthSafe();
  const [filters, setFilters] = useState({ role: '', societyId: '', status: '', q: '' });
  const [draftQ, setDraftQ] = useState('');
  const [page, setPage] = useState(1);
  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (filters.role) p.set('role', filters.role);
    if (filters.societyId) p.set('societyId', filters.societyId);
    if (filters.status) p.set('status', filters.status);
    if (filters.q) p.set('q', filters.q);
    p.set('page', String(page));
    p.set('limit', '50');
    return p.toString();
  }, [filters, page]);
  const { data, loading, error, reload } = useAsync(() => get(`/platform/users?${qs}`), [qs]);
  const users = data?.users || [];
  const societies = data?.societies || [];
  const roleLabels = data?.roleLabels || {};

  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({ role: 'resident', societyId: '', active: true, note: '' });
  const [editErr, setEditErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [historyId, setHistoryId] = useState(null);
  const history = useAsync(() => (historyId ? get(`/platform/users/${historyId}/history`) : Promise.resolve(null)), [historyId]);

  const applyQ = (e) => { e.preventDefault(); setPage(1); setFilters((f) => ({ ...f, q: draftQ.trim() })); };
  const setFilter = (k, v) => { setPage(1); setFilters((f) => ({ ...f, [k]: v })); };

  const openEdit = (u) => {
    setEditTarget(u);
    setEditForm({ role: u.role, societyId: u.society?._id || '', active: Boolean(u.active), note: '' });
    setEditErr('');
  };

  const doEdit = async () => {
    setEditErr('');
    const body = { role: editForm.role, active: editForm.active };
    if (editForm.societyId) body.societyId = editForm.societyId;
    if (editForm.note.trim()) body.note = editForm.note.trim();
    setBusy(true);
    try {
      await patch(`/platform/users/${editTarget.id}`, body);
      toast(`${editTarget.name} updated.`, 'success');
      setEditTarget(null); reload();
    } catch (err) { setEditErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const needsSociety = ['resident', 'operator', 'society_admin'].includes(editForm.role);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users"
        subtitle="Every account on the platform with its role, society and status. Role changes and deactivation take effect on the server immediately and end existing sessions."
        actions={<Button variant="secondary" icon={RefreshCw} onClick={reload} loading={loading}>Refresh</Button>}
      />

      <Card className="card-pad">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1.4fr_auto] xl:items-end">
          <Field label="Role" htmlFor="uf-role">
            <select id="uf-role" className="select" value={filters.role} onChange={(e) => setFilter('role', e.target.value)}>
              <option value="">All roles</option>
              {ROLE_OPTIONS.map((r) => <option key={r} value={r}>{roleLabels[r] || roleLabel(r)}</option>)}
            </select>
          </Field>
          <Field label="Society" htmlFor="uf-soc">
            <select id="uf-soc" className="select" value={filters.societyId} onChange={(e) => setFilter('societyId', e.target.value)}>
              <option value="">All societies</option>
              {societies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Status" htmlFor="uf-status">
            <select id="uf-status" className="select" value={filters.status} onChange={(e) => setFilter('status', e.target.value)}>
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </Field>
          <form onSubmit={applyQ} className="flex items-end gap-2">
            <Field label="Search" htmlFor="uf-q" className="flex-1">
              <input id="uf-q" className="input" value={draftQ} onChange={(e) => setDraftQ(e.target.value)} placeholder="Name, phone, email, organisation…" />
            </Field>
            <Button type="submit" variant="secondary">Search</Button>
          </form>
          <Button variant="ghost" icon={X} onClick={() => { setDraftQ(''); setPage(1); setFilters({ role: '', societyId: '', status: '', q: '' }); }}>Clear</Button>
        </div>
      </Card>

      {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}

      <Card className="overflow-hidden">
        {loading && !data ? <div className="p-5"><LoadingBlock rows={5} label="Loading users" /></div> : null}
        {data ? (
          users.length ? (
            <>
              <div className="table-wrap !rounded-none !border-0">
                <table className="data">
                  <thead>
                    <tr><th>User</th><th>Contact</th><th>Role</th><th>Society</th><th>Status</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <span className="block font-semibold" style={{ color: 'var(--text)' }}>{u.name}{me?.id === u.id ? <span className="ml-1.5"><Badge tone="brand">You</Badge></span> : null}</span>
                          <span className="block text-[11px]" style={{ color: 'var(--muted)' }}>
                            {u.householdCode ? `Household ${u.householdCode} · ` : ''}{u.organisation ? `${u.organisation} · ` : ''}joined {fmtDate(u.createdAt)}
                            {u.seededDemo ? ' · Demo data' : ''}
                          </span>
                        </td>
                        <td className="whitespace-nowrap text-xs">
                          {u.phone || '—'}
                          {u.email ? <span className="block" style={{ color: 'var(--muted)' }}>{u.email}</span> : null}
                        </td>
                        <td><Badge tone={u.role === 'platform_admin' ? 'brand' : u.role === 'society_admin' ? 'blue' : u.role === 'operator' ? 'amber' : u.role === 'buyer' ? 'lime' : 'gray'}>{u.roleLabel || roleLabels[u.role] || roleLabel(u.role)}</Badge></td>
                        <td className="whitespace-nowrap text-xs">{u.society ? u.society.name : <span style={{ color: 'var(--muted)' }}>—</span>}</td>
                        <td>
                          <Badge tone={u.active ? 'green' : 'red'}>{u.active ? 'Active' : 'Inactive'}</Badge>
                          {u.anonymisedAt ? <span className="mt-1 block text-[11px]" style={{ color: 'var(--muted)' }}>Anonymised {fmtDate(u.anonymisedAt)}</span> : null}
                        </td>
                        <td className="whitespace-nowrap">
                          <div className="flex flex-wrap gap-1.5">
                            <Button size="sm" variant="ghost" icon={History} onClick={() => setHistoryId(u.id)}>History</Button>
                            <Button size="sm" variant="secondary" icon={Pencil} onClick={() => openEdit(u)}>Manage</Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs" style={{ color: 'var(--muted)' }}>
                <span>{data.total ?? users.length} user{(data.total ?? users.length) === 1 ? '' : 's'}{data.pages > 1 ? ` · page ${data.page} of ${data.pages}` : ''}</span>
                {data.pages > 1 ? (
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="secondary" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Button>
                    <Button size="sm" variant="secondary" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)}>Next <ChevronRight size={14} aria-hidden="true" /></Button>
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <div className="p-5"><EmptyState icon={Users} title="No users match these filters" message="Try a different role, society or search term." action={<Button variant="secondary" onClick={() => { setDraftQ(''); setFilters({ role: '', societyId: '', status: '', q: '' }); setPage(1); }}>Clear filters</Button>} /></div>
          )
        ) : null}
      </Card>

      <p className="text-xs" style={{ color: 'var(--muted)' }}>The last active Platform Administrator cannot be deactivated or demoted, and you cannot change your own role or deactivate your own account.</p>

      {/* Manage user modal */}
      <Modal open={Boolean(editTarget)} onClose={() => { if (!busy) setEditTarget(null); }} title="Manage user" subtitle={editTarget ? `${editTarget.name} · ${editTarget.phone || editTarget.email || ''}` : ''}
        footer={<><Button variant="secondary" onClick={() => setEditTarget(null)} disabled={busy}>Cancel</Button><Button icon={Save} loading={busy} onClick={doEdit}>Save changes</Button></>}>
        {editTarget ? (
          <div className="space-y-3">
            <Field label="Role" htmlFor="mu-role" hint={me?.id === editTarget.id ? 'You cannot change your own role.' : 'A role change takes effect immediately; the user’s existing sessions are revoked.'}>
              <select id="mu-role" className="select" value={editForm.role} onChange={(e) => setEditForm((f) => ({ ...f, role: e.target.value }))} disabled={me?.id === editTarget.id}>
                {ROLE_OPTIONS.map((r) => <option key={r} value={r}>{roleLabels[r] || roleLabel(r)}</option>)}
              </select>
            </Field>
            {needsSociety ? (
              <Field label="Society" htmlFor="mu-soc" hint={['operator', 'society_admin'].includes(editForm.role) ? 'Staff accounts need a society.' : 'Residents are linked to their society for deposits and share-back.'}>
                <select id="mu-soc" className="select" value={editForm.societyId} onChange={(e) => setEditForm((f) => ({ ...f, societyId: e.target.value }))}>
                  <option value="">— Choose a society —</option>
                  {societies.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
                </select>
              </Field>
            ) : <p className="text-xs" style={{ color: 'var(--muted)' }}>Buyers and Platform Administrators are not tied to a society.</p>}
            <Switch checked={editForm.active} onChange={(v) => setEditForm((f) => ({ ...f, active: v }))} label="Account active" description="Deactivating signs the user out and blocks sign-in. Existing records are kept." disabled={me?.id === editTarget.id} />
            <Field label="Audit note (optional)" htmlFor="mu-note" hint="Recorded with the change in the audit log.">
              <input id="mu-note" className="input" value={editForm.note} onChange={(e) => setEditForm((f) => ({ ...f, note: e.target.value }))} placeholder="e.g. Promoted to operator for Green Meadows" maxLength={300} />
            </Field>
            {editTarget.householdCode ? <InlineAlert tone="info">This user is household {editTarget.householdCode}. Changing their role does not move or copy the household record; only change a resident’s role if you also intend to stop using that household code for deposits.</InlineAlert> : null}
            {editErr ? <InlineAlert tone="danger" role="alert">{editErr}</InlineAlert> : null}
          </div>
        ) : null}
      </Modal>

      {/* History modal */}
      <Modal open={Boolean(historyId)} onClose={() => setHistoryId(null)} title="User activity history" subtitle="Audit log entries where this user was the actor, most recent first (up to 80)." size="lg" footer={<Button onClick={() => setHistoryId(null)}>Close</Button>}>
        {history.loading ? <Spinner label="Loading history" /> : null}
        {history.error ? <InlineAlert tone="danger">{errorMessage(history.error)}</InlineAlert> : null}
        {history.data ? (
          <div className="space-y-4">
            <div className="card-soft p-3.5">
              <KeyValue cols={2} items={[
                { label: 'User', value: history.data.user.name },
                { label: 'Role', value: history.data.user.roleLabel },
                { label: 'Status', value: history.data.user.active ? 'Active' : 'Inactive' },
                { label: 'Household', value: history.data.household ? `${history.data.household.code} (${history.data.household.active ? 'active' : 'inactive'})` : '—' },
              ]} />
            </div>
            {(history.data.history || []).length ? (
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>When</th><th>Action</th><th>Target</th><th>Details</th><th>IP</th></tr></thead>
                  <tbody>
                    {history.data.history.map((h) => (
                      <tr key={h.id}>
                        <td className="whitespace-nowrap">{fmtDateTime(h.createdAt)}</td>
                        <td className="whitespace-nowrap font-medium">{h.action}</td>
                        <td className="whitespace-nowrap">{h.targetType || '—'}</td>
                        <td className="max-w-[280px] break-words text-[11px]">{h.details && Object.keys(h.details).length ? JSON.stringify(h.details) : '—'}</td>
                        <td className="whitespace-nowrap text-[11px]">{h.ip || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="text-sm" style={{ color: 'var(--muted)' }}>No audit entries recorded for this user as actor.</p>}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

// Lazy import to avoid a circular-looking import block at the top of the file.
import { useAuth as useAuthHook } from '../context/AuthContext.jsx';
function useAuthSafe() { return useAuthHook(); }

/* =============================== Marketplace ============================== */
export function PlatformMarketplace() {
  useDocumentTitle('Marketplace');
  const { toast } = useApp();
  const [params, setParams] = useSearchParamsSafe();
  const raw = params.get('view') || 'listings';
  const view = ['listings', 'reviews', 'orders'].includes(raw) ? raw : 'listings';
  const setView = (v) => { const next = new URLSearchParams(params); if (v === 'listings') next.delete('view'); else next.set('view', v); setParams(next, { replace: true }); };

  const { data, loading, error, reload } = useAsync(() => get('/platform/marketplace'), []);

  const [listingAction, setListingAction] = useState(null); // {listing, mode:'remove'|'restore'}
  const [reviewHide, setReviewHide] = useState(null);
  const [disputeTarget, setDisputeTarget] = useState(null);
  const [disputeMode, setDisputeMode] = useState('flag'); // 'flag' | 'clear'
  const [reason, setReason] = useState('');
  const [reasonErr, setReasonErr] = useState('');
  const [busy, setBusy] = useState(false);

  const listings = data?.listings || [];
  const reviews = data?.reviews || [];
  const disputedOrders = data?.disputedOrders || [];

  const doListingAction = async () => {
    setReasonErr('');
    if (listingAction.mode === 'remove' && reason.trim().length < 3) { setReasonErr('Give a short moderation reason.'); return; }
    setBusy(true);
    try {
      await post(`/platform/listings/${listingAction.listing.id}/${listingAction.mode}`, listingAction.mode === 'remove' ? { reason: reason.trim() } : {});
      toast(listingAction.mode === 'remove' ? `Listing removed and stock returned to the batch. The seller was notified.` : 'Listing restored to active.', 'success');
      setListingAction(null); reload();
    } catch (err) { setReasonErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const doHideReview = async () => {
    setReasonErr('');
    if (reviewHide.mode === 'hide' && reason.trim().length < 3) { setReasonErr('Give a short reason for hiding the review.'); return; }
    setBusy(true);
    try {
      await post(`/platform/reviews/${reviewHide.review.id}/${reviewHide.mode}`, reviewHide.mode === 'hide' ? { reason: reason.trim() } : {});
      toast(reviewHide.mode === 'hide' ? 'Review hidden from listings and ratings.' : 'Review visible again.', 'success');
      setReviewHide(null); reload();
    } catch (err) { setReasonErr(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const doDispute = async () => {
    setBusy(true);
    try {
      await post(`/platform/orders/${disputeTarget.id}/dispute`, { disputed: disputeMode === 'flag', note: disputeMode === 'flag' ? reason.trim() : '' });
      toast(disputeMode === 'flag' ? `Order ${disputeTarget.orderNo} flagged for review. Both parties were notified.` : `Dispute flag cleared on ${disputeTarget.orderNo}.`, 'success');
      setDisputeTarget(null); reload();
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setBusy(false); }
  };

  const tabs = [
    { value: 'listings', label: `Listings (${listings.length})` },
    { value: 'reviews', label: `Reviews (${reviews.length})` },
    { value: 'orders', label: `Cancelled / disputed orders (${disputedOrders.length})` },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Marketplace"
        subtitle="Moderate listings, reviews and problem orders across every society. Every action requires a reason where noted and is written to the audit log."
        actions={<Button variant="secondary" icon={RefreshCw} onClick={reload} loading={loading}>Refresh</Button>}
      />
      <Tabs tabs={tabs} value={view} onChange={setView} label="Marketplace views" />

      {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}
      {loading && !data ? <LoadingBlock rows={5} label="Loading marketplace" /> : null}

      <TabPanel panelKey={view}>
        {view === 'listings' && data ? (
        listings.length ? (
          <div className="grid gap-3 lg:grid-cols-2">
            {listings.map((l) => (
              <Card key={l.id} className="card-pad">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-heading text-base font-semibold leading-snug">{l.title}</p>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{l.sellerName} · {l.society?.name || '—'} · batch {l.batchId}</p>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <Badge tone={l.status === 'active' ? 'green' : l.status === 'pending_approval' ? 'amber' : l.status === 'removed' ? 'red' : 'gray'}>{titleCase(String(l.status).replace('_', ' '))}</Badge>
                    <Badge tone={l.sellerType === 'resident' ? 'lime' : 'brand'}>{l.sellerType === 'resident' ? 'Resident seller' : 'Society store'}</Badge>
                    {l.seededDemo ? <DemoBadge /> : null}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                  <div><p style={{ color: 'var(--muted)' }}>Price</p><p className="font-semibold">{money(l.pricePerKg)}/kg</p></div>
                  <div><p style={{ color: 'var(--muted)' }}>Offered</p><p className="font-semibold">{kg(l.quantityKg)}</p></div>
                  <div><p style={{ color: 'var(--muted)' }}>Available</p><p className="font-semibold">{kg(l.availableKg)}</p></div>
                  <div><p style={{ color: 'var(--muted)' }}>Sold / reserved</p><p className="font-semibold">{kg(l.soldKg)} / {kg(l.reservedKg)}</p></div>
                </div>
                {l.status === 'removed' && l.removedReason ? <p className="mt-2 rounded-xl px-3 py-2 text-xs" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>Removed: {l.removedReason}</p> : null}
                {l.status === 'rejected' && l.rejectionReason ? <p className="mt-2 rounded-xl px-3 py-2 text-xs" style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}>Rejected by society admin: {l.rejectionReason}</p> : null}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                  <span className="text-[11px]" style={{ color: 'var(--muted)' }}>Created {fmtDate(l.createdAt)} · {l.passportToken ? <Link to={`/passport/${l.passportToken}`} target="_blank" rel="noopener noreferrer" className="link">View passport</Link> : 'No passport token'}</span>
                  {l.status === 'removed' ? (
                    <Button size="sm" icon={RotateCcw} onClick={() => { setListingAction({ listing: l, mode: 'restore' }); setReason(''); setReasonErr(''); }}>Restore listing</Button>
                  ) : (
                    <Button size="sm" variant="secondary" icon={EyeOff} onClick={() => { setListingAction({ listing: l, mode: 'remove' }); setReason(''); setReasonErr(''); }}>Remove from shop…</Button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        ) : <EmptyState icon={Store} title="No listings yet" message="Store and resident listings from every society appear here for moderation." />
      ) : null}

      {view === 'reviews' && data ? (
        reviews.length ? (
          <div className="grid gap-3 lg:grid-cols-2">
            {reviews.map((rv) => (
              <Card key={rv.id} className="card-pad">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Stars value={rv.rating} size={14} />
                    <Badge tone="gray">{rv.rating}/5</Badge>
                    {rv.hidden ? <Badge tone="red">Hidden</Badge> : <Badge tone="green">Visible</Badge>}
                    {rv.seededDemo ? <DemoBadge /> : null}
                  </div>
                  <span className="text-[11px]" style={{ color: 'var(--muted)' }}>{fmtDate(rv.createdAt)}</span>
                </div>
                <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-2)' }}>“{rv.comment}”</p>
                <p className="mt-1.5 text-[11px]" style={{ color: 'var(--muted)' }}>{rv.listingTitle || 'Listing'}{rv.batchId ? ` · batch ${rv.batchId}` : ''}</p>
                {rv.hidden && rv.hiddenReason ? <p className="mt-2 rounded-xl px-3 py-2 text-xs" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>Hidden reason: {rv.hiddenReason}</p> : null}
                <div className="mt-3 flex justify-end gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                  {rv.hidden ? (
                    <Button size="sm" icon={Eye} onClick={() => { setReviewHide({ review: rv, mode: 'unhide' }); setReason(''); setReasonErr(''); }}>Unhide review</Button>
                  ) : (
                    <Button size="sm" variant="secondary" icon={EyeOff} onClick={() => { setReviewHide({ review: rv, mode: 'hide' }); setReason(''); setReasonErr(''); }}>Hide review…</Button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        ) : <EmptyState icon={Star} title="No reviews yet" message="Buyer reviews of delivered orders appear here for moderation." />
      ) : null}

      {view === 'orders' && data ? (
        disputedOrders.length ? (
          <div className="space-y-3">
            {disputedOrders.map((o) => (
              <Card key={o.id} className="card-pad">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-heading text-base font-semibold">{o.orderNo}</p>
                      <Badge tone={o.status === 'Cancelled' ? 'red' : o.status === 'Delivered' ? 'green' : o.status === 'Dispatched' ? 'blue' : 'amber'}>{o.status}</Badge>
                      {o.disputed ? <Badge tone="red"><AlertTriangle size={11} aria-hidden="true" /> Flagged for review</Badge> : <Badge tone="gray">Not flagged</Badge>}
                    </div>
                    <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>{o.buyerName} ← {o.sellerName} · created {fmtDate(o.createdAt)}</p>
                    {o.cancelReason ? <p className="mt-1.5 text-xs" style={{ color: 'var(--text-2)' }}><span style={{ color: 'var(--muted)' }}>Cancel reason: </span>{o.cancelReason}</p> : null}
                    {o.disputeNote ? <p className="mt-1 rounded-xl px-3 py-2 text-xs" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>Review note: {o.disputeNote}</p> : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
                    <p className="font-heading text-lg font-semibold sm:text-right">{money(o.totalAmount)}</p>
                    {o.disputed ? (
                      <Button size="sm" variant="secondary" onClick={() => { setDisputeTarget(o); setDisputeMode('clear'); setReason(''); }}>Clear review flag</Button>
                    ) : (
                      <Button size="sm" icon={AlertTriangle} onClick={() => { setDisputeTarget(o); setDisputeMode('flag'); setReason(''); }}>Flag for review…</Button>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        ) : <EmptyState icon={ClipboardList} title="No cancelled or disputed orders" message="Cancelled orders and orders flagged for review appear here." />
      ) : null}

      </TabPanel>

      {/* Listing remove/restore modal */}
      <Modal
        open={Boolean(listingAction)}
        onClose={() => { if (!busy) setListingAction(null); }}
        title={listingAction?.mode === 'remove' ? 'Remove listing from shop' : 'Restore listing'}
        subtitle={listingAction ? `${listingAction.listing.title} · ${listingAction.listing.sellerName}` : ''}
        footer={<><Button variant="secondary" onClick={() => setListingAction(null)} disabled={busy}>Cancel</Button>{listingAction?.mode === 'remove' ? <Button variant="danger" icon={EyeOff} loading={busy} onClick={doListingAction}>Remove listing</Button> : <Button icon={RotateCcw} loading={busy} onClick={doListingAction}>Restore listing</Button>}</>}
      >
        {listingAction?.mode === 'remove' ? (
          <div className="space-y-3">
            <Field label="Moderation reason" htmlFor="mod-reason" error={reasonErr} hint="Shown to the seller in their listing and notification.">
              <textarea id="mod-reason" className="input min-h-[84px]" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Listing description makes an unverified nutrient claim." maxLength={300} autoFocus />
            </Field>
            <p className="text-xs" style={{ color: 'var(--muted)' }}>Removing a listing returns its available stock to the batch’s unlisted inventory so it can be reused or listed again. The seller is notified with your reason.</p>
          </div>
        ) : (
          <p className="text-sm" style={{ color: 'var(--text-2)' }}>The listing will become active again if the batch is still listable and enough unlisted stock is available. Stock is moved back from the batch’s unlisted inventory to this listing.</p>
        )}
      </Modal>

      {/* Review hide/unhide modal */}
      <Modal
        open={Boolean(reviewHide)}
        onClose={() => { if (!busy) setReviewHide(null); }}
        title={reviewHide?.mode === 'hide' ? 'Hide review' : 'Unhide review'}
        subtitle={reviewHide ? `${reviewHide.review.rating}/5 · ${reviewHide.review.listingTitle || 'Listing'}` : ''}
        footer={<><Button variant="secondary" onClick={() => setReviewHide(null)} disabled={busy}>Cancel</Button>{reviewHide?.mode === 'hide' ? <Button variant="danger" icon={EyeOff} loading={busy} onClick={doHideReview}>Hide review</Button> : <Button icon={Eye} loading={busy} onClick={doHideReview}>Unhide review</Button>}</>}
      >
        {reviewHide?.mode === 'hide' ? (
          <div className="space-y-3">
            <Field label="Reason for hiding" htmlFor="rev-reason" error={reasonErr} hint="Stored with the review and visible to administrators.">
              <textarea id="rev-reason" className="input min-h-[84px]" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Contains personal contact details." maxLength={300} autoFocus />
            </Field>
            <p className="text-xs" style={{ color: 'var(--muted)' }}>Hidden reviews are removed from listing ratings and are not shown in the shop. The review record is kept for audit.</p>
          </div>
        ) : (
          <p className="text-sm" style={{ color: 'var(--text-2)' }}>The review will be visible again on the listing and will count toward the seller’s rating.</p>
        )}
      </Modal>

      {/* Dispute modal */}
      <Modal
        open={Boolean(disputeTarget)}
        onClose={() => { if (!busy) setDisputeTarget(null); }}
        title={disputeMode === 'flag' ? 'Flag order for review' : 'Clear review flag'}
        subtitle={disputeTarget ? `${disputeTarget.orderNo} · ${disputeTarget.status} · ${money(disputeTarget.totalAmount)}` : ''}
        footer={<><Button variant="secondary" onClick={() => setDisputeTarget(null)} disabled={busy}>Cancel</Button>{disputeMode === 'flag' ? <Button variant="danger" icon={AlertTriangle} loading={busy} onClick={doDispute}>Flag order</Button> : <Button icon={RotateCcw} loading={busy} onClick={doDispute}>Clear flag</Button>}</>}
      >
        {disputeMode === 'flag' ? (
          <div className="space-y-3">
            <Field label="Review note (optional)" htmlFor="dis-note" hint="Shown to the buyer and seller in their notification.">
              <textarea id="dis-note" className="input min-h-[84px]" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Buyer reports a weight mismatch — check dispatch records." maxLength={400} autoFocus />
            </Field>
            <p className="text-xs" style={{ color: 'var(--muted)' }}>Flagging does not change the order status. Both the buyer and seller receive a notification that the order is under review.</p>
          </div>
        ) : (
          <p className="text-sm" style={{ color: 'var(--text-2)' }}>The review flag and note will be removed from this order. Both parties are notified that the review is closed.</p>
        )}
      </Modal>
    </div>
  );
}

/* ================================= System ================================ */
const AUDIT_PAGE_SIZE = 25;

export function PlatformSystem() {
  useDocumentTitle('System');
  const { toast } = useApp();
  const [params, setParams] = useSearchParamsSafe();
  const raw = params.get('view') || 'settings';
  const view = ['settings', 'audit'].includes(raw) ? raw : 'settings';
  const setView = (v) => { const next = new URLSearchParams(params); if (v === 'settings') next.delete('view'); else next.set('view', v); setParams(next, { replace: true }); };

  /* ------------------------------ Settings ------------------------------ */
  const settings = useAsync(() => get('/platform/settings'), []);
  const [edits, setEdits] = useState({});
  const [saveErr, setSaveErr] = useState('');
  const [saving, setSaving] = useState(false);

  const baseValues = settings.data?.values || {};
  const settingMeta = useMemo(() => {
    const out = {};
    for (const g of settings.data?.groups || []) for (const item of g.items || []) out[item.key] = item;
    return out;
  }, [settings.data]);
  const changed = useMemo(() => {
    const out = {};
    for (const [k, v] of Object.entries(edits)) {
      if (v === '' || v == null) continue;
      if (settingMeta[k]?.type === 'boolean') {
        if (Boolean(v) !== Boolean(baseValues[k])) out[k] = Boolean(v);
      } else if (Number(v) !== Number(baseValues[k])) out[k] = Number(v);
    }
    return out;
  }, [edits, baseValues, settingMeta]);
  const changedCount = Object.keys(changed).length;

  const resetEdits = () => { setEdits({}); setSaveErr(''); };

  const saveSettings = async () => {
    setSaveErr('');
    if (!changedCount) { setSaveErr('Change at least one value before saving.'); return; }
    setSaving(true);
    try {
      await put('/platform/settings', { values: changed });
      toast(`${changedCount} setting${changedCount === 1 ? '' : 's'} updated. Changes apply to every unit and were written to the audit log.`, 'success');
      setEdits({});
      settings.reload();
    } catch (err) { setSaveErr(errorMessage(err)); }
    finally { setSaving(false); }
  };

  /* -------------------------------- Audit ------------------------------- */
  const [auditFilters, setAuditFilters] = useState({ action: '', actorRole: '', societyId: '', targetType: '', from: '', to: '', q: '' });
  const [draftAuditQ, setDraftAuditQ] = useState('');
  const [auditPage, setAuditPage] = useState(1);

  const auditQs = useMemo(() => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(auditFilters)) if (v) p.set(k, v);
    p.set('page', String(auditPage));
    p.set('limit', String(AUDIT_PAGE_SIZE));
    return p.toString();
  }, [auditFilters, auditPage]);

  const audit = useAsync(
    () => (view === 'audit' ? get(`/platform/audit?${auditQs}`) : Promise.resolve(null)),
    [view, auditQs]
  );

  const setAuditFilter = (k, v) => { setAuditPage(1); setAuditFilters((f) => ({ ...f, [k]: v })); };
  const applyAuditQ = (e) => { e.preventDefault(); setAuditPage(1); setAuditFilters((f) => ({ ...f, q: draftAuditQ.trim() })); };
  const clearAudit = () => {
    setDraftAuditQ('');
    setAuditPage(1);
    setAuditFilters({ action: '', actorRole: '', societyId: '', targetType: '', from: '', to: '', q: '' });
  };

  const exportCsv = async () => {
    try {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(auditFilters)) if (v) p.set(k, v);
      const qs = p.toString();
      await downloadFile(`/platform/audit/export.csv${qs ? `?${qs}` : ''}`, 'compostiq-audit-log.csv');
      toast('Audit log CSV downloaded.', 'success');
    } catch (err) { toast(errorMessage(err), 'error'); }
  };

  const logs = audit.data?.logs || [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="System"
        subtitle="Platform-wide thresholds and actuator limits, plus the append-only audit log of security-relevant actions."
      />
      <Tabs tabs={[{ value: 'settings', label: 'Thresholds & limits' }, { value: 'audit', label: 'Audit log' }]} value={view} onChange={setView} label="System views" />

      <TabPanel panelKey={view} className="space-y-4">
        {view === 'settings' ? (
        <>
          {settings.error ? <ErrorState message={errorMessage(settings.error)} onRetry={settings.reload} /> : null}
          {settings.loading && !settings.data ? <LoadingBlock rows={5} label="Loading settings" /> : null}
          {settings.data ? (
            <>
              <InlineAlert tone="info" icon={SettingsIcon}>
                These values are used by the server for interlocks, alerts and estimates, and are sent to units. Changing them affects every society. Limits are enforced on the server; the ESP32 also enforces its own motor timeout, pump limit and emergency stop.
              </InlineAlert>
              {(settings.data.groups || []).map((g) => (
                <Card key={g.group} className="card-pad">
                  <SectionHeader title={g.group} subtitle={`${g.items.length} setting${g.items.length === 1 ? '' : 's'} in this group`} icon={SettingsIcon} />
                  <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {g.items.map((item) => {
                      const val = edits[item.key] !== undefined ? edits[item.key] : item.value;
                      const isChanged = edits[item.key] !== undefined && (item.type === 'boolean'
                        ? Boolean(edits[item.key]) !== Boolean(item.value)
                        : Number(edits[item.key]) !== Number(item.value));
                      return (
                        <div key={item.key} className="card-soft p-3.5" style={isChanged ? { borderColor: 'var(--brand)' } : undefined}>
                          <label htmlFor={`set-${item.key}`} className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
                            <span>{item.label}</span>
                            {isChanged ? <Badge tone="brand">Changed</Badge> : null}
                          </label>
                          {item.type === 'boolean' ? (
                            <label htmlFor={`set-${item.key}`} className="mt-2 flex cursor-pointer items-center gap-2 text-sm">
                              <input
                                id={`set-${item.key}`}
                                type="checkbox"
                                checked={Boolean(val)}
                                onChange={(e) => setEdits((s) => ({ ...s, [item.key]: e.target.checked }))}
                              />
                              <span className="font-medium">{val ? 'ON' : 'OFF'}</span>
                            </label>
                          ) : (
                            <div className="mt-2 flex items-center gap-2">
                              <input
                                id={`set-${item.key}`}
                                type="number"
                                className="input"
                                value={val}
                                min={item.min}
                                max={item.max}
                                step="any"
                                onChange={(e) => setEdits((s) => ({ ...s, [item.key]: e.target.value }))}
                              />
                              <span className="shrink-0 text-xs font-medium" style={{ color: 'var(--muted)' }}>{item.unit}</span>
                            </div>
                          )}
                          <p className="mt-1.5 text-[11px]" style={{ color: 'var(--muted)' }}>{item.help}</p>
                          <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>{item.type === 'boolean' ? `Current ${item.value ? 'ON' : 'OFF'}` : `Allowed ${item.min}–${item.max} ${item.unit} · current ${item.value} ${item.unit}`}</p>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              ))}
              {saveErr ? <InlineAlert tone="danger" role="alert">{saveErr}</InlineAlert> : null}
              <div className="sticky bottom-3 z-10">
                <div className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3" style={{ boxShadow: 'var(--shadow)' }}>
                  <p className="text-xs" style={{ color: 'var(--text-2)' }}>
                    {changedCount ? <><strong>{changedCount}</strong> unsaved change{changedCount === 1 ? '' : 's'} · only changed keys are sent to the server</> : 'No unsaved changes. Fields show the current saved values.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={resetEdits} disabled={!changedCount || saving}>Discard changes</Button>
                    <Button icon={Save} onClick={saveSettings} loading={saving} disabled={!changedCount}>Save changes</Button>
                  </div>
                </div>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--muted)' }}>Saved values are validated by the server: low moisture must stay below high moisture, moisture target must sit between them, and every value must stay inside its allowed range.</p>
            </>
          ) : null}
        </>
      ) : null}

      {view === 'audit' ? (
        <>
          <Card className="card-pad">
            <form onSubmit={applyAuditQ} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Field label="Action prefix" htmlFor="af-action" hint="e.g. auth., device_command, settings.">
                <input id="af-action" className="input" value={auditFilters.action} onChange={(e) => setAuditFilter('action', e.target.value)} placeholder="auth.login" />
              </Field>
              <Field label="Actor role" htmlFor="af-role">
                <select id="af-role" className="select" value={auditFilters.actorRole} onChange={(e) => setAuditFilter('actorRole', e.target.value)}>
                  <option value="">All actors</option>
                  {ACTOR_ROLES.map((r) => <option key={r} value={r}>{titleCase(r)}</option>)}
                </select>
              </Field>
              <Field label="Society" htmlFor="af-soc">
                <select id="af-soc" className="select" value={auditFilters.societyId} onChange={(e) => setAuditFilter('societyId', e.target.value)}>
                  <option value="">All societies</option>
                  {(audit.data?.societies || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label="Target type" htmlFor="af-target">
                <select id="af-target" className="select" value={auditFilters.targetType} onChange={(e) => setAuditFilter('targetType', e.target.value)}>
                  <option value="">All targets</option>
                  {TARGET_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </Field>
              <Field label="From date" htmlFor="af-from">
                <input id="af-from" type="date" className="input" value={auditFilters.from} onChange={(e) => setAuditFilter('from', e.target.value)} />
              </Field>
              <Field label="To date" htmlFor="af-to">
                <input id="af-to" type="date" className="input" value={auditFilters.to} onChange={(e) => setAuditFilter('to', e.target.value)} />
              </Field>
              <Field label="Search" htmlFor="af-q" hint="Actor, action, target ID or type">
                <input id="af-q" className="input" value={draftAuditQ} onChange={(e) => setDraftAuditQ(e.target.value)} placeholder="e.g. settings.update" />
              </Field>
              <div className="flex flex-wrap items-end gap-2">
                <Button type="submit" icon={Filter}>Apply</Button>
                <Button type="button" variant="secondary" onClick={clearAudit}>Clear</Button>
                <Button type="button" variant="secondary" icon={Download} onClick={exportCsv}>Export CSV</Button>
              </div>
            </form>
          </Card>

          {audit.error ? <ErrorState message={errorMessage(audit.error)} onRetry={audit.reload} /> : null}
          <Card className="overflow-hidden">
            {audit.loading && !audit.data ? <div className="p-5"><LoadingBlock rows={6} label="Loading audit log" /></div> : null}
            {audit.data ? (
              logs.length ? (
                <>
                  <div className="table-wrap !rounded-none !border-0">
                    <table className="data">
                      <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Society</th><th>Details</th><th>IP</th></tr></thead>
                      <tbody>
                        {logs.map((l) => (
                          <tr key={l.id}>
                            <td className="whitespace-nowrap">
                              <span className="block font-medium" style={{ color: 'var(--text)' }}>{fmtDate(l.createdAt)}</span>
                              <span className="block text-[11px]" style={{ color: 'var(--muted)' }}>{fmtTime(l.createdAt)} · {relativeTime(l.createdAt)}</span>
                            </td>
                            <td className="whitespace-nowrap">
                              <span className="block text-xs font-medium">{l.actorName || l.actorRole || 'System'}</span>
                              <span className="block text-[11px]" style={{ color: 'var(--muted)' }}>{l.actorRole ? roleLabel(l.actorRole) : ''}</span>
                            </td>
                            <td className="whitespace-nowrap"><code className="rounded-md px-1.5 py-0.5 text-[11px]" style={{ background: 'var(--surface-2)' }}>{l.action}</code></td>
                            <td className="whitespace-nowrap text-xs">{l.targetType || '—'}{l.targetId ? <span className="block max-w-[130px] truncate text-[10px]" style={{ color: 'var(--muted)' }} title={l.targetId}>{l.targetId}</span> : null}</td>
                            <td className="whitespace-nowrap text-xs">{l.society ? l.society.name : <span style={{ color: 'var(--muted)' }}>—</span>}</td>
                            <td className="max-w-[300px] break-words text-[11px]">{l.details && Object.keys(l.details).length ? JSON.stringify(l.details) : '—'}</td>
                            <td className="whitespace-nowrap text-[11px]">{l.ip || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs" style={{ color: 'var(--muted)' }}>
                    <span>{audit.data.total} entr{audit.data.total === 1 ? 'y' : 'ies'} · page {audit.data.page} of {audit.data.pages}</span>
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="secondary" icon={ChevronLeft} disabled={auditPage <= 1} onClick={() => setAuditPage((p) => Math.max(1, p - 1))}>Previous</Button>
                      <Button size="sm" variant="secondary" disabled={auditPage >= audit.data.pages} onClick={() => setAuditPage((p) => p + 1)}>Next <ChevronRight size={14} aria-hidden="true" /></Button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-5"><EmptyState icon={FileText} title="No audit entries match" message="Try clearing a filter or widening the date range. Every sign-in, settings change, moderation action and device command is recorded here." action={<Button variant="secondary" onClick={clearAudit}>Clear filters</Button>} /></div>
              )
            ) : null}
          </Card>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>Audit entries are append-only. CSV export applies the same filters as the table (up to 5,000 most recent rows).</p>
        </>
      ) : null}
      </TabPanel>
    </div>
  );
}
