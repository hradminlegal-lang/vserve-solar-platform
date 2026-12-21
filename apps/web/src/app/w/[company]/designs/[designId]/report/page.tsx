import { notFound } from 'next/navigation';
import Link from 'next/link';
import { PrintButton } from '@/components/studio/print-button';
import { requireCompany } from '@/lib/companies/guard';
import { getLeadService } from '@/lib/crm';
import { layoutPlan, singleLineDiagram } from '@/lib/studio/drawings';
import { warningText } from '@/lib/studio/electrical';
import { getStudioService } from '@/lib/studio/service';
import type { ElectricalWarning } from '@vserve/calc';

export const metadata = { title: 'Design report', robots: { index: false } };
export const dynamic = 'force-dynamic';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const n0 = (v: number) => Math.round(v).toLocaleString('en-PH');
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Design report for one version: everything an engineer signs, printable to PDF. */
export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string; designId: string }>;
  searchParams: Promise<{ v?: string }>;
}) {
  const { company: slug, designId } = await params;
  const sp = await searchParams;
  const { svc: companies, company } = await requireCompany(
    slug,
    `/w/${slug}/designs/${designId}/report`,
  );
  const studio = getStudioService()!;
  const settings = await studio.settings(company.id);
  const design = /^[0-9a-f-]{36}$/i.test(designId)
    ? await studio.get(designId, settings.gapM)
    : null;
  if (!design || design.companyId !== company.id) notFound();
  const vn = Number(sp.v ?? design.currentVersion);
  const v = Number.isInteger(vn) && vn > 0 ? await studio.version(design.id, vn) : null;
  if (!v) notFound();
  const [equipment, lead, licences] = await Promise.all([
    studio.equipment(company.id),
    getLeadService()!.lead(design.leadId),
    companies.licences(company.id),
  ]);
  const panel = equipment.panels.find((p) => p.id === v.content.panelModelId) ?? null;
  const spec = panel ? { widthM: panel.widthM, heightM: panel.heightM, watts: panel.watts } : null;
  const panelCount = v.content.panels.length;
  const kwp = panel ? (panelCount * panel.watts) / 1000 : 0;
  const plan = layoutPlan(v.content, spec);
  const fuseA = Number(v.bom.find((l) => l.key === 'fuse')?.item.match(/(\d+) A/)?.[1]) || null;
  const sld = v.inverters.length
    ? singleLineDiagram({
        panelLabel: panel ? `${panel.brand} ${panel.model}` : 'Panel',
        inverters: v.inverters.map((i) => ({
          label: `${i.brand} ${i.model}`,
          acKw: i.specs.ac_kw,
          type: i.specs.type,
        })),
        // Fuses are needed from 3 parallel strings (stringFuse); the rating is on the parts list.
        strings: v.strings.map((s) => ({ ...s, fuseA: s.parallel >= 3 ? fuseA : null })),
        battery: v.battery ? { label: `${v.battery.brand} ${v.battery.model}` } : null,
      })
    : null;
  const signer = v.signedOff ? licences.find((l) => l.licenceNo === v.signedOff!.prcNo) : null;
  const e = v.energy;

  return (
    <article className="mx-auto flex max-w-4xl flex-col gap-6 print:max-w-none print:text-sm">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link
          href={`/w/${slug}/designs/${design.id}`}
          className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
        >
          ← Back to the studio
        </Link>
        <PrintButton />
        <Link
          href={`/w/${slug}/parts/new?design=${design.id}&v=${v.version}`}
          className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
        >
          Ask suppliers for prices
        </Link>
        <a
          className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
          href={svgUrl(plan)}
          download={`layout-v${v.version}.svg`}
        >
          Layout plan (SVG)
        </a>
        {sld ? (
          <a
            className="inline-flex min-h-12 items-center text-sm underline underline-offset-4"
            href={svgUrl(sld)}
            download={`single-line-v${v.version}.svg`}
          >
            Single-line diagram (SVG)
          </a>
        ) : null}
      </div>

      <header className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-extrabold">Solar design report</h1>
        <p>
          {company.tradeName ?? company.legalName} · {design.name}, version {v.version} · saved{' '}
          {when(v.createdAt)}
        </p>
        <p>
          Customer: {lead?.fullName ?? '—'}
          {lead?.city
            ? ` · ${[lead.barangay, lead.city, lead.province].filter(Boolean).join(', ')}`
            : ''}
          {design.origin
            ? ` · ${design.origin.lat.toFixed(5)}, ${design.origin.lng.toFixed(5)}`
            : ''}
        </p>
        <p className="font-bold" data-testid="report-signoff">
          {v.signedOff
            ? `Signed off by ${signer?.fullName ?? 'a licensed engineer'}, PRC REE No. ${v.signedOff.prcNo}, on ${when(v.signedOff.at)}.`
            : 'Not signed off yet.'}
        </p>
      </header>

      <section aria-labelledby="r-system" className="flex flex-col gap-2">
        <h2 id="r-system" className="text-lg font-bold">
          System
        </h2>
        <p>
          {panelCount} ×{' '}
          {panel ? `${panel.brand} ${panel.model} (${panel.watts} W)` : 'panel not chosen'} ={' '}
          {kwp.toFixed(2)} kWp
          {v.inverters.length
            ? ` · ${v.inverters.map((i) => `${i.brand} ${i.model} (${i.specs.ac_kw} kW)`).join(', ')}`
            : ''}
          {v.battery
            ? ` · battery ${v.battery.brand} ${v.battery.model} (${v.battery.specs.usable_kwh} kWh)`
            : ''}
        </p>
        <table className="w-full text-sm">
          <caption className="sr-only">Roof planes</caption>
          <thead>
            <tr className="text-left">
              <th scope="col">Roof plane</th>
              <th scope="col">Slope</th>
              <th scope="col">Facing</th>
              <th scope="col">Panels</th>
            </tr>
          </thead>
          <tbody>
            {v.content.roofPlanes.map((p) => (
              <tr key={p.id}>
                <th scope="row" className="font-normal">
                  {p.name || 'Plane'}
                </th>
                <td>{p.pitchDeg}°</td>
                <td>{Math.round(p.azimuthDeg)}°</td>
                <td>{v.content.panels.filter((x) => x.planeId === p.id).length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="r-layout" className="flex flex-col gap-2 break-inside-avoid">
        <h2 id="r-layout" className="text-lg font-bold">
          Layout plan
        </h2>
        {/* eslint-disable-next-line @next/next/no-img-element -- generated SVG, not a photo */}
        <img
          src={svgUrl(plan)}
          alt={`Layout plan: ${v.content.roofPlanes.length} roof planes, ${panelCount} numbered panels`}
          className="w-full border border-line"
        />
      </section>

      <section aria-labelledby="r-energy" className="flex flex-col gap-2 break-inside-avoid">
        <h2 id="r-energy" className="text-lg font-bold">
          Energy and shading
        </h2>
        {e ? (
          <>
            <p>
              About {n0(e.annualKwh)} kWh a year ({n0(e.specificYield)} kWh per kWp), after shading
              and {e.lossesPct}% system losses.
              {e.selfUse
                ? ` About ${n0(e.selfUse.selfUsedKwh)} kWh used in the daytime; ${n0(e.selfUse.exportedKwh)} kWh exported.`
                : ''}
            </p>
            <table className="w-full text-sm">
              <caption className="sr-only">Monthly production</caption>
              <thead>
                <tr className="text-left">
                  <th scope="col">kWh</th>
                  {MONTHS.map((m) => (
                    <th key={m} scope="col" className="text-right">
                      {m}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row" className="font-normal">
                    Solar
                  </th>
                  {e.monthlyKwh.map((x, i) => (
                    <td key={i} className="text-right tabular-nums">
                      {n0(x)}
                    </td>
                  ))}
                </tr>
                {e.usage ? (
                  <tr>
                    <th scope="row" className="font-normal">
                      Use
                    </th>
                    {e.usage.monthlyKwh.map((x, i) => (
                      <td key={i} className="text-right tabular-nums">
                        {n0(x)}
                      </td>
                    ))}
                  </tr>
                ) : null}
              </tbody>
            </table>
            <ul className="text-sm">
              {e.planes
                .filter((p) => p.panelCount > 0)
                .map((p) => (
                  <li key={p.id}>
                    {p.name}: shading loss {p.shadingLossPct.toFixed(1)}%, {n0(p.annualKwh)} kWh a
                    year
                  </li>
                ))}
            </ul>
          </>
        ) : (
          <p>No energy estimate was saved with this version.</p>
        )}
      </section>

      <section aria-labelledby="r-strings" className="flex flex-col gap-2 break-inside-avoid">
        <h2 id="r-strings" className="text-lg font-bold">
          Strings and single-line diagram
        </h2>
        {v.strings.length ? (
          <ul className="text-sm">
            {v.strings.map((s, i) => (
              <li key={i}>
                Inverter {s.inverter + 1}, MPPT {s.mppt + 1}: {s.parallel} string
                {s.parallel > 1 ? 's' : ''} of {s.panelsInSeries} panels
              </li>
            ))}
          </ul>
        ) : (
          <p>No strings saved.</p>
        )}
        {sld ? (
          // eslint-disable-next-line @next/next/no-img-element -- generated SVG, not a photo
          <img
            src={svgUrl(sld)}
            alt="Single-line diagram from the panels through the inverter to the meter and grid"
            className="w-full border border-line"
          />
        ) : null}
        {v.warnings.length ? (
          <>
            <h3 className="font-bold">Warnings and overrides</h3>
            <ul className="text-sm">
              {v.warnings.map((w) => {
                const o = v.overrides.find((x) => x.key === w.key);
                return (
                  <li key={w.key}>
                    {warningText(w as ElectricalWarning)}
                    {o
                      ? ` Overridden by ${o.by || 'a team member'}: “${o.reason}”`
                      : ' Not overridden.'}
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
      </section>

      <section aria-labelledby="r-bom" className="flex flex-col gap-2 break-inside-avoid">
        <h2 id="r-bom" className="text-lg font-bold">
          Parts list
        </h2>
        {v.bom.length ? (
          <table className="w-full text-sm">
            <caption className="sr-only">Parts list</caption>
            <thead>
              <tr className="text-left">
                <th scope="col">Item</th>
                <th scope="col" className="text-right">
                  Quantity
                </th>
                <th scope="col">Unit</th>
              </tr>
            </thead>
            <tbody>
              {v.bom.map((l) => (
                <tr key={l.key}>
                  <th scope="row" className="font-normal">
                    {l.item}
                  </th>
                  <td className="text-right tabular-nums">{l.qty ?? 'to be measured'}</td>
                  <td>{l.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>No parts list saved.</p>
        )}
      </section>

      <section aria-labelledby="r-sources" className="flex flex-col gap-1 text-sm">
        <h2 id="r-sources" className="text-lg font-bold">
          Assumptions and data sources
        </h2>
        <ul className="list-disc pl-5">
          <li>Roof drawn by hand on a 1 m grid; no satellite imagery yet.</li>
          {e?.sources.map((s) => (
            <li key={s.dataset}>
              Energy: {s.source === 'pvwatts' ? 'PVWatts v8 (NLR)' : 'PVGIS 5.3 (EU JRC)'},{' '}
              {s.dataset}, fetched {when(s.fetchedAt)}.
            </li>
          ))}
          <li>
            Shading from the obstructions drawn and the sun&apos;s path; direct light only; string
            mismatch not modelled.
          </li>
          <li>
            Electrical checks use catalogue datasheet values and the design temperatures and cable
            runs entered in the studio.
          </li>
          <li>
            Structural adequacy of the roof is not calculated; the site survey records the
            engineer&apos;s check.
          </li>
        </ul>
        <p className="font-bold">
          Design estimate. Final design verified on site and signed by a licensed engineer.
        </p>
      </section>
    </article>
  );
}
