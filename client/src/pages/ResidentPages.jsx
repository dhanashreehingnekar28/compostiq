import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, CalendarDays, CheckCircle2, Clock, Droplets, Filter, Leaf, MapPin, Package, Phone, Plus, Recycle,
  Scale, ShieldCheck, ShoppingBag, ShoppingCart, Sparkles, Timer, TrendingUp, TriangleAlert, Truck, Wallet, X, ExternalLink,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { get, post, errorMessage } from '../lib/api.js';
import { useAsync, useCountdown, useDocumentTitle, usePolling } from '../lib/hooks.js';
import { kg, fmtDate, fmtDateTime, relativeTime, countdown, titleCase, statusTone, formatMaterial, MATERIAL_OPTIONS, num } from '../lib/format.js';
import {
  Badge, Button, Card, DataList, DemoBadge, EmptyState, ErrorState, EstimateBadge, Field, InlineAlert, KeyValue,
  LoadingBlock, Modal, PageHeader, SectionHeader, Spinner, StatCard, TabPanel, Tabs, ToggleChip,
} from '../components/ui/index.jsx';
import { ShopBrowse, MyListingsView } from '../components/ShopParts.jsx';
import { OrdersView } from '../components/OrdersView.jsx';

/* ============================ Deposit flow modal ========================== */
/**
 * Phone-driven deposit flow (no lid reader):
 * start session -> bin polls it -> lid opens by hand -> weight arrives from the ESP32.
 * In simulation mode the resident records a simulated weight instead.
 */
export function DepositFlowModal({ open, onClose, presetDeviceId = '', existingSession = null, onRecorded }) {
  const { toast, refreshNotifications } = useApp();
  const [session, setSession] = useState(null);
  const [deposit, setDeposit] = useState(null);
  const [simWeight, setSimWeight] = useState('2.0');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const remaining = useCountdown(session?.status === 'open' ? session.expiresAt : null);

  useEffect(() => {
    if (!open) return;
    setError('');
    setDeposit(null);
    if (existingSession) {
      setSession({ ...existingSession, status: 'open' });
    } else {
      setSession(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, existingSession?.id, presetDeviceId]);

  // Poll the server while a session is open (the ESP32 posts the weight independently).
  const poll = useCallback(async () => {
    if (!session?.id) return;
    try {
      const data = await get(`/resident/deposits/sessions/${session.id}`);
      if (data.session) setSession((s) => ({ ...s, ...data.session }));
      if (data.deposit) {
        setDeposit(data.deposit);
        if (data.deposit.status !== 'pending' || true) {
          toast(`Weight recorded: ${data.deposit.weightKg} kg in batch ${data.deposit.batchId}.`, 'success');
          refreshNotifications();
          onRecorded?.(data.deposit);
        }
      }
    } catch { /* keep polling quietly */ }
  }, [session?.id, toast, refreshNotifications, onRecorded]);

  usePolling(poll, 3000, open && Boolean(session?.id) && session?.status === 'open' && !deposit && !session?.simulated);

  // While a simulator session is open, fetch its detail once to learn the simulation flag.
  useEffect(() => {
    if (!open || !session?.id || session.simulated !== undefined || deposit) return;
    poll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, session?.id]);

  const startSession = async () => {
    setError('');
    setStarting(true);
    try {
      const data = await post('/resident/deposits/sessions', presetDeviceId ? { deviceId: presetDeviceId } : {});
      setSession({ ...data.session, status: 'open' });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setStarting(false);
    }
  };

  const simulate = async () => {
    setError('');
    const w = Number(simWeight);
    if (!Number.isFinite(w) || w < 0.1 || w > 25) { setError('Enter a simulated weight between 0.1 and 25 kg.'); return; }
    setBusy(true);
    try {
      const data = await post(`/resident/deposits/sessions/${session.id}/simulate`, { weightKg: w });
      setDeposit(data.deposit);
      toast(data.deposit.confirmation || `Weight recorded: ${data.deposit.weightKg} kg`, 'success');
      refreshNotifications();
      onRecorded?.(data.deposit);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const cancelSession = async () => {
    setBusy(true);
    setError('');
    try {
      await post(`/resident/deposits/sessions/${session.id}/cancel`, {});
      setSession(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    setSession(null);
    setDeposit(null);
    onClose();
  };

  const isSim = Boolean(session?.simulated);
  const expired = session && session.status === 'open' && remaining <= 0 && !deposit;

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : finish}
      title={deposit ? 'Deposit recorded' : 'Start a deposit'}
      subtitle={deposit ? `Batch ${deposit.batchId} · awaiting operator verification.` : 'Your phone starts the session; the bin weighs what you drop in.'}
      size="md"
      footer={deposit ? (
        <Button onClick={finish}>Done</Button>
      ) : session ? (
        <>
          {session.status === 'open' && !expired ? <Button variant="secondary" onClick={cancelSession} disabled={busy}>Cancel session</Button> : null}
          {expired || session.status !== 'open' ? <Button onClick={() => { setSession(null); }}>Start a new session</Button> : isSim ? <Button onClick={simulate} loading={busy} icon={Scale}>Record {Number(simWeight) > 0 ? `${Number(simWeight)} kg` : 'weight'} (simulation)</Button> : <Button variant="secondary" onClick={finish}>Close</Button>}
        </>
      ) : (
        <>
          <Button variant="secondary" onClick={finish}>Cancel</Button>
          <Button onClick={startSession} loading={starting} icon={Scale}>Start deposit session</Button>
        </>
      )}
    >
      {deposit ? (
        <div className="space-y-4 text-center">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl" style={{ background: 'var(--ok-soft)', color: 'var(--ok)' }}><CheckCircle2 size={32} aria-hidden="true" /></span>
          <div>
            <p className="font-heading text-2xl font-semibold">{deposit.weightKg} kg recorded</p>
            <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>{deposit.confirmation || `Weight recorded: ${deposit.weightKg} kg in batch ${deposit.batchId}. Awaiting operator verification.`}</p>
          </div>
          <div className="card-soft p-4 text-left">
            <KeyValue
              cols={2}
              items={[
                { label: 'Batch', value: deposit.batchId },
                { label: 'Weight', value: kg(deposit.weightKg) },
                { label: 'Recorded', value: fmtDateTime(deposit.date) },
                { label: 'Status', value: 'Pending operator verification' },
                { label: 'Source', value: deposit.source === 'simulation' ? 'Simulated bin reading (Demo data)' : deposit.source === 'hardware' ? 'Hardware load cell' : titleCase(deposit.source) },
              ]}
            />
          </div>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>The Processing Operator confirms the weight or flags contamination. You will be notified either way.</p>
        </div>
      ) : !session ? (
        <div className="space-y-3">
          <div className="callout callout-info text-sm">
            <p className="font-semibold">How the deposit works</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-xs" style={{ color: 'var(--text-2)' }}>
              <li>Start a short-lived deposit session for your society bin (one active session per bin, 2-minute window).</li>
              <li>Open the lid by hand and put your wet waste in. There is no lid reader.</li>
              <li>When the lid closes and the load cell settles, the bin sends the weight. It is linked to your household code and the current batch.</li>
            </ol>
          </div>
          {presetDeviceId ? <p className="text-xs" style={{ color: 'var(--muted)' }}>Selected bin: <strong>{presetDeviceId}</strong></p> : null}
          {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
          <p className="text-xs" style={{ color: 'var(--muted)' }}>If the bin runs in simulation mode (demo), you can enter a simulated weight after starting the session. Simulated deposits are labelled Demo data.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="brand">Bin {session.deviceId}</Badge>
              <Badge tone="outline">Batch {session.batchId}</Badge>
              {session.simulated ? <DemoBadge label="Simulation" /> : null}
            </div>
            {session.status === 'open' && !expired ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums" style={{ color: remaining < 30000 ? 'var(--danger)' : 'var(--brand)' }}>
                <Timer size={14} aria-hidden="true" /> {countdown(remaining)} left
              </span>
            ) : null}
          </div>

          {session.status !== 'open' ? (
            <InlineAlert tone="warn" title={`Session ${session.status}`}>This deposit session is no longer open. Start a new one to try again.</InlineAlert>
          ) : expired ? (
            <InlineAlert tone="warn" title="Session expired">The 2-minute window closed before a weight arrived. Start a new session and try again.</InlineAlert>
          ) : isSim ? (
            <div className="space-y-3">
              <InlineAlert tone="info" icon={Sparkles}>
                This bin is in simulation mode. In a real installation the lid, load cell and ESP32 send the weight automatically. Here you can record a simulated weight for the demo (labelled Demo data).
              </InlineAlert>
              <Field label="Simulated deposit weight (kg)" htmlFor="dep-sim-w" hint="Between 0.1 and 25 kg. A typical household deposit is 1.5–4.5 kg.">
                <input id="dep-sim-w" type="number" min="0.1" max="25" step="0.1" className="input" value={simWeight} onChange={(e) => setSimWeight(e.target.value)} inputMode="decimal" />
              </Field>
              <div className="flex flex-wrap gap-1.5">
                {[1, 2, 3, 4].map((n) => <ToggleChip key={n} active={Number(simWeight) === n} onClick={() => setSimWeight(String(n))}>{n} kg</ToggleChip>)}
              </div>
            </div>
          ) : (
            <div className="card-soft flex flex-col items-center gap-3 p-6 text-center">
              <span className="relative grid h-16 w-16 place-items-center rounded-full" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}>
                <span className="absolute inset-0 animate-ping rounded-full opacity-20" style={{ background: 'var(--brand)' }} aria-hidden="true" />
                <Scale size={28} aria-hidden="true" />
              </span>
              <div>
                <p className="font-semibold">Waiting for the bin to weigh your deposit…</p>
                <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>Open the lid by hand, add your wet waste and close the lid. Keep this window open. The weight will appear here automatically.</p>
              </div>
              <Button variant="secondary" size="sm" onClick={poll}>Check now</Button>
            </div>
          )}
          {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
        </div>
      )}
    </Modal>
  );
}

/* ================================ Home ================================== */
export function ResidentHome() {
  const { user } = useAuth();
  const { refreshNotifications, refreshCart } = useApp();
  const [params, setParams] = useSearchParams();
  const binParam = params.get('bin') || '';
  useDocumentTitle('Home');
  const [depositOpen, setDepositOpen] = useState(false);
  const [resumeSession, setResumeSession] = useState(null);
  const [recorded, setRecorded] = useState(null);

  const { data, loading, error, reload } = useAsync(() => get('/resident/home'), []);
  useEffect(() => { refreshCart(); }, [refreshCart]);

  // Scanning the bin QR opens /app/home?bin=GM-BIN-01 -> start the deposit flow straight away.
  useEffect(() => {
    if (binParam && data && !loading) {
      setResumeSession(null);
      setDepositOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [binParam, loading]);

  const closeFlow = () => {
    setDepositOpen(false);
    setResumeSession(null);
    if (binParam) { params.delete('bin'); setParams(params, { replace: true }); }
    reload();
  };

  const onRecorded = useCallback((d) => {
    setRecorded(d);
    reload();
  }, [reload]);

  if (loading && !data) return <LoadingBlock rows={5} label="Loading your home" />;
  if (error && !data) return <ErrorState message={errorMessage(error)} onRetry={reload} />;
  if (!data) return null;

  const { household, society, totals, currentBatch, segregation, shareBack, openOrders, activeSession, depositBin } = data;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${greeting}, ${String(user.name || '').split(' ')[0]}`}
        subtitle={`${society.name}${society.area ? `, ${society.area}` : ''} · Household ${household.code}`}
        actions={
          <>
            <Button variant="secondary" icon={ShoppingBag} onClick={() => window.location.assign('/app/shop')}>Open shop</Button>
            <Button icon={Scale} onClick={() => { setResumeSession(null); setDepositOpen(true); }}>Start a deposit</Button>
          </>
        }
      />

      {recorded ? (
        <div className="callout callout-success flex flex-wrap items-center justify-between gap-3" role="status">
          <span className="flex items-start gap-2 text-sm">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span><strong>Weight recorded:</strong> {recorded.weightKg} kg in batch {recorded.batchId}. It is pending operator verification.</span>
          </span>
          <Link to="/app/deposits" className="btn btn-secondary btn-sm">View deposits</Link>
        </div>
      ) : null}

      {activeSession && !depositOpen ? (
        <div className="callout callout-warn flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm">You have a deposit session open on bin {activeSession.deviceId} ({activeSession.batchId}).</span>
          <Button size="sm" onClick={() => { setResumeSession(activeSession); setDepositOpen(true); }}>Resume deposit</Button>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total wet waste deposited" value={totals.totalKg} decimals={1} suffix=" kg" icon={Scale} tone="brand" hint={`${totals.depositsCount} deposits recorded`} />
        <StatCard label="Deposits this month" value={totals.monthKg} decimals={1} suffix=" kg" icon={CalendarDays} tone="compost" hint="Calendar month to date" delay={0.05} />
        <StatCard label="Your share of current batch" value={currentBatch?.ownKg || 0} decimals={1} suffix=" kg" icon={Leaf} tone="lime" hint={currentBatch ? `${currentBatch.batchId} · ${currentBatch.sharePercent}% of recorded deposits` : 'No active batch right now'} delay={0.1} />
        <StatCard label="Compost share-back available" value={shareBack.enabled ? shareBack.totalAvailableKg : 0} decimals={2} suffix=" kg" icon={Package} tone="brand" hint={shareBack.enabled ? `${shareBack.percent}% share-back set by your society` : 'Share-back is off until the society sets a percentage'} delay={0.15} />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          {/* Current batch */}
          <Card className="card-pad">
            <SectionHeader
              title="Contribution to the current batch"
              subtitle={currentBatch ? `Batch ${currentBatch.batchId} · ${currentBatch.batchStage} stage` : 'No active batch right now'}
              icon={Leaf}
            />
            {currentBatch ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center">
                <div className="relative grid h-28 w-28 place-items-center rounded-full" style={{ background: `conic-gradient(var(--brand) ${Math.min(100, currentBatch.sharePercent)}%, var(--surface-3) 0)` }} role="img" aria-label={`You contributed ${currentBatch.sharePercent} percent of the current batch`}>
                  <div className="grid h-[86px] w-[86px] place-items-center rounded-full text-center" style={{ background: 'var(--surface)' }}>
                    <span>
                      <span className="block font-heading text-xl font-semibold">{currentBatch.sharePercent}%</span>
                      <span className="block text-[10px]" style={{ color: 'var(--muted)' }}>of batch</span>
                    </span>
                  </div>
                </div>
                <div>
                  <KeyValue
                    cols={2}
                    items={[
                      { label: 'Your verified deposits', value: kg(currentBatch.ownKg) },
                      { label: 'Batch recorded weight', value: kg(currentBatch.batchWeightKg) },
                      { label: 'Your deposits in batch', value: String(currentBatch.depositsCount) },
                      { label: 'Batch stage', value: currentBatch.batchStage },
                    ]}
                  />
                  <p className="mt-3 flex items-start gap-1.5 text-xs" style={{ color: 'var(--muted)' }}>
                    <EstimateBadge /> Your share is computed from verified deposit weights recorded for this batch so far. It changes as more deposits are verified.
                  </p>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>There is no open batch accepting deposits. Your operator will start one soon.</p>
            )}
          </Card>

          {/* Share-back */}
          <Card className="card-pad">
            <SectionHeader
              title="Compost share-back"
              subtitle={shareBack.enabled ? shareBack.formula : 'Share-back stays off until the Society Administrator sets a percentage.'}
              icon={Package}
              action={<EstimateBadge />}
            />
            {shareBack.enabled ? (
              <div className="mt-4 space-y-3">
                {(shareBack.batches || []).length ? shareBack.batches.map((b) => (
                  <div key={b.batchId} className="card-soft p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold">{b.batchId} <span className="ml-1 text-xs font-normal" style={{ color: 'var(--muted)' }}>harvested {fmtDate(b.harvestedAt)} · {kg(b.finalWeightKg)}</span></p>
                      <Badge tone={b.availableKg > 0 ? 'green' : 'gray'}>{b.availableKg > 0 ? `${kg(b.availableKg)} available` : 'Fully used'}</Badge>
                    </div>
                    <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                      <div><p style={{ color: 'var(--muted)' }}>Your verified kg</p><p className="font-semibold">{kg(b.ownVerifiedKg)}</p></div>
                      <div><p style={{ color: 'var(--muted)' }}>Batch verified kg</p><p className="font-semibold">{kg(b.totalVerifiedKg)}</p></div>
                      <div><p style={{ color: 'var(--muted)' }}>Allocation ({shareBack.percent}%)</p><p className="font-semibold">{kg(b.allocationKg)}</p></div>
                      <div><p style={{ color: 'var(--muted)' }}>Used / available</p><p className="font-semibold">{kg(b.usedKg)} / {kg(b.availableKg)}</p></div>
                    </div>
                    <div className="mt-2.5 h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--surface-3)' }}>
                      <div className="h-full rounded-full" style={{ width: `${b.allocationKg > 0 ? Math.min(100, (b.usedKg / b.allocationKg) * 100) : 0}%`, background: 'var(--brand)' }} />
                    </div>
                    <p className="mt-2 text-[11px]" style={{ color: 'var(--muted)' }}>{b.formula}</p>
                  </div>
                )) : (
                  <p className="text-sm" style={{ color: 'var(--muted)' }}>No harvested batches yet. Share-back appears here once a batch that includes your verified deposits is harvested and approved.</p>
                )}
                {shareBack.totalAvailableKg > 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-3" style={{ background: 'var(--accent-soft)' }}>
                    <p className="text-sm font-semibold" style={{ color: 'var(--accent-ink)' }}>{kg(shareBack.totalAvailableKg)} share-back compost ready to collect or list</p>
                    <Link to="/app/shop?view=my-listings" className="btn btn-primary btn-sm">Sell your surplus <ArrowRight size={14} aria-hidden="true" /></Link>
                  </div>
                ) : null}
              </div>
            ) : (
              <InlineAlert tone="info" className="mt-3">Your society has not enabled share-back yet. Once the Society Administrator sets a percentage, your allocation from each harvested batch is calculated automatically from verified deposit weights.</InlineAlert>
            )}
          </Card>

          {/* Active session / bin info */}
          <Card className="card-pad">
            <SectionHeader title="Your society bin" subtitle={depositBin ? `${depositBin.name} · ${depositBin.location}` : 'No bin assigned to the current batch'} icon={Recycle} />
            {/* Home/Deposits shortcuts */}
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <button type="button" onClick={() => { setResumeSession(null); setDepositOpen(true); }} className="card-soft card-hover flex items-center gap-3 p-3.5 text-left">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}><Scale size={18} aria-hidden="true" /></span>
                <span><span className="block text-sm font-semibold">Start a deposit</span><span className="block text-[11px]" style={{ color: 'var(--muted)' }}>Open a session &amp; weigh waste</span></span>
              </button>
              <button type="button" onClick={() => { setResumeSession(null); setDepositOpen(true); }} className="card-soft card-hover flex items-center gap-3 p-3.5 text-left">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: 'var(--compost-soft)', color: 'var(--compost)' }}><Sparkles size={18} aria-hidden="true" /></span>
                <span><span className="block text-sm font-semibold">Simulate a deposit</span><span className="block text-[11px]" style={{ color: 'var(--muted)' }}>For simulation-mode bins (demo)</span></span>
              </button>
              <Link to="/app/shop?view=orders" className="card-soft card-hover flex items-center gap-3 p-3.5 text-left">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: 'var(--surface-3)', color: 'var(--info)' }}><ShoppingBag size={18} aria-hidden="true" /></span>
                <span><span className="block text-sm font-semibold">Open orders ({openOrders})</span><span className="block text-[11px]" style={{ color: 'var(--muted)' }}>Purchases and sales</span></span>
              </Link>
            </div>
            {depositBin?.simulation ? <p className="mt-3 text-[11px]" style={{ color: 'var(--muted)' }}>This bin is currently in simulation mode. Simulated deposits are labelled Demo data.</p> : null}
          </Card>
        </div>

        {/* Segregation score */}
        <div className="space-y-5">
          <Card className="card-pad">
            <SectionHeader title="Segregation score" subtitle={`${segregation.verifiedCount} verified deposits · ${segregation.flaggedCount} flagged`} icon={ShieldCheck} />
            <div className="mt-4 flex items-center gap-4">
              <div className="relative grid h-24 w-24 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(${segregation.score >= 90 ? 'var(--ok)' : segregation.score >= 70 ? 'var(--warn)' : 'var(--danger)'} ${segregation.score}%, var(--surface-3) 0)` }} role="img" aria-label={`Segregation score ${segregation.score} out of 100`}>
                <div className="grid h-[74px] w-[74px] place-items-center rounded-full" style={{ background: 'var(--surface)' }}>
                  <span className="font-heading text-xl font-semibold">{segregation.score}<span className="text-xs" style={{ color: 'var(--muted)' }}>/100</span></span>
                </div>
              </div>
              <p className="text-sm" style={{ color: 'var(--text-2)' }}>
                {segregation.score === 100 ? 'No contamination flags on your verified deposits. Keep it up!' : segregation.score >= 80 ? 'Mostly clean. Check the tips below to avoid the last few flags.' : 'A few deposits were flagged. Small changes make a big difference to compost quality.'}
              </p>
            </div>
            <div className="mt-4">
              <p className="eyebrow mb-2">Plain tips</p>
              <ul className="space-y-2">
                {(segregation.tips || []).map((t, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>
                    <Leaf size={13} className="mt-0.5 shrink-0" style={{ color: 'var(--brand)' }} aria-hidden="true" /> {t}
                  </li>
                ))}
              </ul>
            </div>
            <p className="mt-3 text-[11px]" style={{ color: 'var(--muted)' }}>Score = verified deposits without a contamination flag ÷ verified deposits × 100. Pending deposits are not counted yet.</p>
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Dry waste" subtitle="Recycling and pickup partners for paper, plastic, glass, metal, e-waste and clothes." icon={Truck} />
            <Link to="/app/dry-waste" className="btn btn-secondary mt-3 w-full">Find a dry-waste partner <ArrowRight size={15} aria-hidden="true" /></Link>
          </Card>
        </div>
      </div>

      <DepositFlowModal
        open={depositOpen}
        onClose={closeFlow}
        presetDeviceId={binParam || depositBin?.deviceId || ''}
        existingSession={resumeSession}
        onRecorded={onRecorded}
      />
    </div>
  );
}

/* =============================== Deposits ================================ */
export function ResidentDeposits() {
  const [params, setParams] = useSearchParams();
  const month = params.get('month') || '';
  const batchId = params.get('batchId') || '';
  const [flowOpen, setFlowOpen] = useState(false);
  const [recorded, setRecorded] = useState(null);
  useDocumentTitle('Deposits');

  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (month) p.set('month', month);
    if (batchId) p.set('batchId', batchId);
    return p.toString();
  }, [month, batchId]);
  const { data, loading, error, reload } = useAsync(() => get(`/resident/deposits${qs ? `?${qs}` : ''}`), [qs]);
  // Keep the filter option lists stable when filters change.
  const { data: allData, reload: reloadAll } = useAsync(() => get('/resident/deposits'), []);

  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  const onRecorded = (d) => {
    setRecorded(d);
    reload();
    reloadAll();
  };

  const deposits = data?.deposits || [];
  const months = allData?.months || data?.months || [];
  const batches = allData?.batches || data?.batches || [];
  const monthLabel = (m) => {
    const [y, mo] = m.split('-');
    return new Date(Number(y), Number(mo) - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Deposits"
        subtitle={`Household ${data?.householdId || ''} · every deposit with its recorded weight, batch and verification state.`}
        actions={<Button icon={Scale} onClick={() => setFlowOpen(true)}>Start a deposit</Button>}
      />

      {recorded ? (
        <div className="callout callout-success flex flex-wrap items-center justify-between gap-3" role="status">
          <span className="flex items-start gap-2 text-sm">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span><strong>Live confirmation — weight recorded:</strong> {recorded.weightKg} kg in batch {recorded.batchId}. Status: pending operator verification.</span>
          </span>
          <button type="button" className="text-xs font-semibold underline" onClick={() => setRecorded(null)}>Dismiss</button>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Total deposits shown" value={data?.counts?.total ?? 0} icon={Wallet} hint="After filters" />
        <StatCard label="Pending verification" value={data?.counts?.pending ?? 0} icon={Clock} tone="compost" hint="Operator has not verified these yet" delay={0.05} />
        <StatCard label="Flagged for contamination" value={data?.counts?.flagged ?? 0} icon={TriangleAlert} tone="brand" hint="Flagged deposits count against the segregation score" delay={0.1} />
      </div>

      <Card className="card-pad">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Month" htmlFor="dep-month">
            <select id="dep-month" className="select" value={month} onChange={(e) => setFilter('month', e.target.value)}>
              <option value="">All months</option>
              {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
          </Field>
          <Field label="Batch" htmlFor="dep-batch">
            <select id="dep-batch" className="select" value={batchId} onChange={(e) => setFilter('batchId', e.target.value)}>
              <option value="">All batches</option>
              {batches.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </Field>
          {(month || batchId) ? (
            <Button variant="secondary" icon={X} onClick={() => setParams(new URLSearchParams(), { replace: true })}>Clear filters</Button>
          ) : <span />}
        </div>
      </Card>

      {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}
      {loading && !data ? <LoadingBlock rows={5} label="Loading deposits" /> : null}

      {data ? (
        deposits.length ? (
          <Card className="overflow-hidden">
            <div className="table-wrap !rounded-none !border-0">
              <table className="data">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Weight</th>
                    <th>Batch</th>
                    <th>Status</th>
                    <th>Contamination</th>
                    <th>Source</th>
                    <th>Verified by</th>
                  </tr>
                </thead>
                <tbody>
                  {deposits.map((d) => (
                    <tr key={d.id}>
                      <td className="whitespace-nowrap">
                        <span className="font-medium" style={{ color: 'var(--text)' }}>{fmtDate(d.date)}</span>
                        <span className="block text-[11px]" style={{ color: 'var(--muted)' }}>{relativeTime(d.date)}</span>
                      </td>
                      <td className="whitespace-nowrap font-semibold" style={{ color: 'var(--text)' }}>{kg(d.weightKg)}</td>
                      <td className="whitespace-nowrap">{d.batchId}</td>
                      <td><Badge tone={statusTone(d.status)}>{titleCase(d.status)}</Badge></td>
                      <td className="max-w-[260px]">
                        {d.contaminationFlag ? (
                          <>
                            <Badge tone="red"><TriangleAlert size={11} aria-hidden="true" /> Flagged</Badge>
                            <span className="mt-1 block text-xs" style={{ color: 'var(--text-2)' }}>{d.reason || 'Contamination reported by the operator.'}</span>
                            {d.removedItems?.length ? <span className="mt-0.5 block text-[11px]" style={{ color: 'var(--muted)' }}>Removed: {d.removedItems.map(formatMaterial).join(', ')}</span> : null}
                          </>
                        ) : d.status === 'pending' ? <span className="text-xs" style={{ color: 'var(--muted)' }}>Not checked yet</span> : <span className="text-xs" style={{ color: 'var(--ok)' }}>Clean</span>}
                      </td>
                      <td>
                        <span className="inline-flex flex-wrap items-center gap-1">
                          <span className="text-xs">{d.source === 'simulation' ? 'Simulated' : d.source === 'hardware' ? 'Bin hardware' : titleCase(d.source || 'manual')}</span>
                          {d.seededDemo ? <DemoBadge /> : null}
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-xs">
                        {d.verifiedByName ? <>{d.verifiedByName}<span className="block text-[11px]" style={{ color: 'var(--muted)' }}>{fmtDate(d.verifiedAt)}</span></> : <span style={{ color: 'var(--muted)' }}>—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ) : (
          <EmptyState
            icon={Scale}
            title={month || batchId ? 'No deposits match these filters' : 'No deposits yet'}
            message={month || batchId ? 'Try another month or batch, or clear the filters.' : 'Start a deposit to record your first weight. In simulation-mode bins you can record a simulated weight labelled Demo data.'}
            action={(month || batchId) ? <Button variant="secondary" onClick={() => setParams(new URLSearchParams(), { replace: true })}>Clear filters</Button> : <Button icon={Scale} onClick={() => setFlowOpen(true)}>Start a deposit</Button>}
          />
        )
      ) : null}

      <p className="text-xs" style={{ color: 'var(--muted)' }}>
        Weights come from the bin’s load cell (or a simulated reading in demo mode). Only the operator can verify a deposit or flag contamination.
      </p>

      <DepositFlowModal open={flowOpen} onClose={() => { setFlowOpen(false); reload(); reloadAll(); }} onRecorded={onRecorded} />
    </div>
  );
}

/* ================================= Shop ================================== */
export function ResidentShop() {
  const [params, setParams] = useSearchParams();
  useDocumentTitle('Shop');
  const raw = params.get('view') || 'browse';
  const view = ['browse', 'my-listings', 'orders'].includes(raw) ? raw : 'browse';
  const tabs = [
    { value: 'browse', label: 'Browse' },
    { value: 'my-listings', label: 'My Listings' },
    { value: 'orders', label: 'Orders' },
  ];
  const setView = (v) => {
    const next = new URLSearchParams(params);
    if (v === 'browse') next.delete('view'); else next.set('view', v);
    setParams(next, { replace: true });
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title="Shop"
        subtitle="Buy cured compost from your society store and verified resident sellers, or list your own share-back surplus. Add compost to your cart from any listing; the cart icon is in the top bar."
      />
      <Tabs tabs={tabs} value={view} onChange={setView} label="Shop views" />
      <TabPanel panelKey={view}>
        {view === 'browse' ? <ShopBrowse /> : null}
        {view === 'my-listings' ? <MyListingsView role="resident" /> : null}
        {view === 'orders' ? <OrdersView heading={false} /> : null}
      </TabPanel>
    </div>
  );
}

/* =============================== Dry waste =============================== */
export function ResidentDryWaste() {
  useDocumentTitle('Dry Waste');
  const [area, setArea] = useState('');
  const [material, setMaterial] = useState('');
  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (area) p.set('area', area);
    if (material) p.set('material', material);
    return p.toString();
  }, [area, material]);
  const { data, loading, error, reload } = useAsync(() => get(`/resident/dry-waste${qs ? `?${qs}` : ''}`), [qs]);
  const { data: all } = useAsync(() => get('/resident/dry-waste'), []);
  const areas = all?.areas || data?.areas || [];
  const materials = all?.materials?.length ? all.materials : MATERIAL_OPTIONS;
  const partners = data?.partners || [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dry waste"
        subtitle="Confirmed recycling and pickup partners for dry waste. Call or use the booking link shown on each partner; contact details are only listed after CompostIQ confirms them."
      />

      <div className="callout callout-info flex items-start gap-2.5 text-sm">
        <ShieldCheck size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span><strong>{data?.label || 'Maintained by CompostIQ, check availability with the partner.'}</strong> Partner details can change; confirm timings and accepted materials when you contact them.</span>
      </div>

      <Card className="card-pad">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <div>
            <p className="label">Material</p>
            <div className="flex flex-wrap gap-1.5">
              <ToggleChip active={!material} onClick={() => setMaterial('')}>All materials</ToggleChip>
              {materials.map((m) => <ToggleChip key={m} active={material === m} onClick={() => setMaterial(material === m ? '' : m)}>{formatMaterial(m)}</ToggleChip>)}
            </div>
          </div>
          <Field label="Area" htmlFor="dw-area" className="sm:w-56">
            <select id="dw-area" className="select" value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">All areas</option>
              {areas.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </Field>
        </div>
        {(area || material) ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs" style={{ color: 'var(--muted)' }}>{loading ? 'Loading…' : `${partners.length} confirmed partner${partners.length === 1 ? '' : 's'} match`}</span>
            <Button size="sm" variant="ghost" icon={X} onClick={() => { setArea(''); setMaterial(''); }}>Clear filters</Button>
          </div>
        ) : null}
      </Card>

      {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}
      {loading && !data ? <LoadingBlock rows={3} label="Loading dry-waste partners" /> : null}

      {data ? (
        partners.length ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {partners.map((p) => {
              const safeUrl = /^https?:\/\//i.test(p.bookingUrl || '') ? p.bookingUrl : '';
              const phoneHref = (p.contactPhone || '').replace(/[^\d+]/g, '');
              return (
                <Card key={p.id} className="card-hover flex h-full flex-col p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl" style={{ background: p.type === 'pickup' ? 'var(--info-soft)' : 'var(--brand-soft)', color: p.type === 'pickup' ? 'var(--info)' : 'var(--brand)' }}>
                      {p.type === 'pickup' ? <Truck size={20} aria-hidden="true" /> : <MapPin size={20} aria-hidden="true" />}
                    </span>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Badge tone={p.type === 'pickup' ? 'blue' : 'brand'}>{p.type === 'pickup' ? 'Pickup' : 'Drop-off'}</Badge>
                      <Badge tone="green"><CheckCircle2 size={11} aria-hidden="true" /> Confirmed</Badge>
                    </div>
                  </div>
                  <h3 className="mt-3 font-heading text-base font-semibold leading-snug">{p.name}</h3>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-2)' }}>{p.address || 'Address shared on booking'}</p>

                  <div className="mt-3">
                    <p className="eyebrow mb-1.5">Accepts</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(p.materials || []).map((m) => <span key={m} className="badge badge-lime">{formatMaterial(m)}</span>)}
                    </div>
                  </div>
                  <div className="mt-3">
                    <p className="eyebrow mb-1.5">Service areas</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(p.areas || []).map((a) => <span key={a} className="badge badge-gray">{a}</span>)}
                    </div>
                  </div>

                  <div className="mt-4 space-y-2 border-t pt-3 text-xs" style={{ borderColor: 'var(--border)' }}>
                    {p.contactPhone ? (
                      <p className="flex items-start gap-2"><Phone size={13} className="mt-0.5 shrink-0" style={{ color: 'var(--muted)' }} aria-hidden="true" /><span><span className="block text-[11px]" style={{ color: 'var(--muted)' }}>Phone</span><span className="font-medium">{p.contactPhone}</span></span></p>
                    ) : null}
                    <p className="flex items-start gap-2"><CalendarDays size={13} className="mt-0.5 shrink-0" style={{ color: 'var(--muted)' }} aria-hidden="true" /><span><span className="block text-[11px]" style={{ color: 'var(--muted)' }}>Confirmed on</span><span className="font-medium">{fmtDate(p.confirmedOn)}{p.confirmedByName ? ` by ${p.confirmedByName}` : ''}</span></span></p>
                  </div>

                  <div className="mt-4 flex flex-1 items-end gap-2 pt-1">
                    {phoneHref ? <a href={`tel:${phoneHref}`} className="btn btn-primary btn-sm flex-1"><Phone size={14} aria-hidden="true" /> Call</a> : null}
                    {safeUrl ? <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm flex-1">Book <ExternalLink size={13} aria-hidden="true" /></a> : null}
                    {!phoneHref && !safeUrl ? <span className="text-[11px]" style={{ color: 'var(--muted)' }}>Contact details are being updated. Check back soon.</span> : null}
                  </div>
                  {p.seededDemo ? <div className="mt-2"><DemoBadge /></div> : null}
                </Card>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={Recycle}
            title="No confirmed partners match"
            message={(area || material) ? 'Try clearing a filter. Only partners confirmed by CompostIQ are listed here.' : 'No confirmed dry-waste partners are listed yet. Partners appear here only after CompostIQ verifies and confirms their details.'}
            action={(area || material) ? <Button variant="secondary" onClick={() => { setArea(''); setMaterial(''); }}>Clear filters</Button> : null}
          />
        )
      ) : null}

      <p className="text-xs" style={{ color: 'var(--muted)' }}>
        Only confirmed partners are shown. CompostIQ does not operate these services; availability, charges and accepted materials should be confirmed with the partner directly.
      </p>
    </div>
  );
}
