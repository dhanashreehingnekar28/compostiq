import { Link } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, Factory, FileCheck2, Leaf, Package, QrCode, ShieldCheck, Thermometer, Droplets, Clock } from 'lucide-react';
import { Badge, DataList, DemoBadge, InlineAlert, Stepper } from './ui/index.jsx';
import { HistoryChart } from './Charts.jsx';
import { fmtDate, fmtDateTime, relativeTime } from '../lib/format.js';

const STAGES = ['Active', 'Curing', 'Ready for Harvest', 'Harvested'];

/** Public, read-only compost passport. Contains no household or personal data. */
export function PassportView({ passport, compact = false }) {
  if (!passport) return null;
  const reached = passport.stage === 'Harvested' ? 4 : STAGES.indexOf(passport.stage);
  const steps = STAGES.map((s, i) => {
    const hit = passport.stageHistory?.find((h) => h.stage === s);
    return {
      label: s === 'Ready for Harvest' ? 'Ready for harvest' : s,
      sub: hit ? fmtDate(hit.at) : s === 'Harvested' ? (passport.packedDate ? `Packed ${fmtDate(passport.packedDate)}` : 'Not yet') : undefined,
      state: i < reached ? 'done' : i === reached ? 'current' : 'pending',
    };
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="badge badge-brand"><QrCode size={12} aria-hidden="true" /> Compost passport</span>
            {passport.demoData ? <DemoBadge /> : null}
            <Badge tone={passport.inspectionResult === 'approved' ? 'green' : passport.inspectionResult === 'rejected' ? 'red' : 'amber'}>
              Inspection: {passport.inspectionResult || 'pending'}
            </Badge>
          </div>
          <h2 className="mt-2 font-heading text-xl font-semibold sm:text-2xl">Batch {passport.batchId}</h2>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            {passport.societyName}{passport.societyArea ? ` · ${passport.societyArea}` : ''}
            {passport.bagCode ? ` · Bag ${passport.bagCode}` : ''}
            {passport.bagWeightKg ? ` · ${passport.bagWeightKg} kg` : ''}
          </p>
        </div>
        <div className="text-right text-xs" style={{ color: 'var(--muted)' }}>
          <p>Generated {relativeTime(passport.generatedAt)}</p>
          <p>{fmtDateTime(passport.generatedAt)}</p>
        </div>
      </div>

      <div className="card-soft p-4">
        <Stepper steps={steps} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card-soft p-3.5">
          <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--muted)' }}><Clock size={13} aria-hidden="true" /> Curing time</p>
          <p className="mt-1 font-heading text-xl font-semibold">{passport.curingDays ?? '—'} <span className="text-xs font-medium" style={{ color: 'var(--muted)' }}>days</span></p>
        </div>
        <div className="card-soft p-3.5">
          <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--muted)' }}><Thermometer size={13} aria-hidden="true" /> Peak temperature</p>
          <p className="mt-1 font-heading text-xl font-semibold">{passport.peakTemperature ?? '—'} <span className="text-xs font-medium" style={{ color: 'var(--muted)' }}>°C</span></p>
        </div>
        <div className="card-soft p-3.5">
          <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--muted)' }}><Droplets size={13} aria-hidden="true" /> Final moisture</p>
          <p className="mt-1 font-heading text-xl font-semibold">{passport.finalMoisture != null ? `${passport.finalMoisture}%` : '—'}</p>
        </div>
        <div className="card-soft p-3.5">
          <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--muted)' }}><Package size={13} aria-hidden="true" /> Packed date</p>
          <p className="mt-1 font-heading text-xl font-semibold">{passport.packedDate ? fmtDate(passport.packedDate) : 'Not packed yet'}</p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="card-soft p-4 lg:col-span-2">
          <h3 className="h3 flex items-center gap-2"><ClipboardCheck size={16} aria-hidden="true" /> Operator approval</h3>
          <div className="mt-3">
            {passport.operatorApproval?.approved ? (
              <div className="callout callout-success flex items-start gap-2 text-sm">
                <ShieldCheck size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{passport.operatorApproval.label}</p>
                  <p className="text-xs opacity-90">Approved on {fmtDateTime(passport.operatorApproval.approvedOn)}</p>
                </div>
              </div>
            ) : (
              <InlineAlert tone={passport.inspectionResult === 'rejected' ? 'danger' : 'warn'} title="Not approved for harvest">
                The operator has not approved this batch. It cannot be harvested, sold or reused yet.
              </InlineAlert>
            )}
          </div>
          <div className="mt-4">
            <h3 className="h3 flex items-center gap-2"><FileCheck2 size={16} aria-hidden="true" /> Intended use</h3>
            <p className="mt-2 text-sm font-semibold">{passport.intendedUse}</p>
            {passport.intendedUseBasis ? (
              <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
                Generated only from recorded stage ({passport.intendedUseBasis.stage}), curing days ({passport.intendedUseBasis.curingDays}), peak temperature ({passport.intendedUseBasis.peakTemperature} °C), final moisture ({passport.intendedUseBasis.finalMoisture}%) and inspection result ({passport.intendedUseBasis.inspectionResult}).
              </p>
            ) : null}
          </div>
          <div className="mt-4">
            <h3 className="h3 flex items-center gap-2"><Leaf size={16} aria-hidden="true" /> Quality summary</h3>
            <p className="mt-2 text-sm" style={{ color: 'var(--text-2)' }}>{passport.qualitySummary}</p>
          </div>
        </div>
        <div className="card-soft p-4 lg:col-span-3">
          <h3 className="h3">Temperature and moisture history</h3>
          <p className="mb-2 mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{passport.temperatureMoistureHistory?.length || 0} recorded readings across the batch life</p>
          <HistoryChart points={passport.temperatureMoistureHistory || []} height={compact ? 200 : 250} />
          <div className="mt-3">
            <DataList
              items={[
                { label: 'Batch ID', value: passport.batchId },
                { label: 'Stage', value: passport.stage },
                { label: 'Society', value: `${passport.societyName}${passport.societyArea ? `, ${passport.societyArea}` : ''}` },
                { label: 'Bag', value: passport.bagCode ? `${passport.bagCode} · ${passport.bagWeightKg} kg` : 'Not packed yet' },
              ]}
            />
          </div>
        </div>
      </div>

      <InlineAlert tone="info" icon={CheckCircle2}>
        {passport.note || 'Public, read-only compost passport. It contains no household or personal data. No nutrient, organic or edible-crop claim is made.'}
      </InlineAlert>
    </div>
  );
}

export function PassportLegend() {
  return (
    <p className="text-xs" style={{ color: 'var(--muted)' }}>
      Need help? <Link to="/" className="link">Back to home</Link>
    </p>
  );
}
