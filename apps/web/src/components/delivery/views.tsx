import { Chip } from '@vserve/ui';
import {
  type Commissioning,
  day,
  type Pack,
  type Permit,
  PERMIT_STATUS,
  type ProjectFile,
  type Serial,
} from '@/lib/delivery/types';

export function PermitChip({ status }: { status: Permit['status'] }) {
  return (
    <Chip tone={status === 'done' ? 'good' : status === 'filed' ? 'sun' : 'neutral'}>
      {PERMIT_STATUS[status]}
    </Chip>
  );
}

export function PermitDates({ m }: { m: Permit }) {
  const parts = [
    m.filedOn ? `Filed ${day(m.filedOn)}` : null,
    m.doneOn ? `done ${day(m.doneOn)}` : null,
    m.remindOn ? `reminder ${day(m.remindOn)}` : null,
    m.reference ? `No. ${m.reference}` : null,
  ].filter(Boolean);
  return parts.length ? <p className="text-sm text-muted">{parts.join(' · ')}</p> : null;
}

export function FileList({ files, urls }: { files: ProjectFile[]; urls: Map<string, string> }) {
  if (!files.length) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 text-sm">
      {files.map((f) => {
        const url = urls.get(f.path);
        return (
          <li key={f.id} className="[overflow-wrap:anywhere]">
            {url ? (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-12 items-center underline underline-offset-4"
              >
                {f.name}
              </a>
            ) : (
              <span className="inline-flex min-h-12 items-center">{f.name}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function SerialList({ serials }: { serials: Serial[] }) {
  const items = [...new Set(serials.map((s) => s.item))];
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {items.map((i) => (
        <li key={i} className="[overflow-wrap:anywhere]">
          <strong>{i}:</strong>{' '}
          {serials
            .filter((s) => s.item === i)
            .map((s) => s.serial)
            .join(', ')}
        </li>
      ))}
    </ul>
  );
}

export function TestRecord({ c }: { c: Commissioning }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        Tested {day(c.tested_on)} by {c.engineer.name}, {c.engineer.type} No. {c.engineer.no}
      </p>
      <table className="w-full text-left">
        <caption className="sr-only">String tests</caption>
        <thead>
          <tr>
            <th scope="col">String</th>
            <th scope="col">Open-circuit (V)</th>
            <th scope="col">Short-circuit (A)</th>
          </tr>
        </thead>
        <tbody>
          {c.strings.map((s) => (
            <tr key={s.label}>
              <th scope="row" className="font-normal">
                {s.label}
              </th>
              <td>{s.voc_v}</td>
              <td>{s.isc_a}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul>
        <li>Insulation resistance: {c.insulation_mohm} MΩ</li>
        <li>Earth resistance: {c.earth_ohm} Ω</li>
        <li>AC voltage: {c.ac_voltage_v} V</li>
        {c.ac_power_kw ? <li>Inverter output: {c.ac_power_kw} kW</li> : null}
        <li>Polarity: correct</li>
        <li>Grid-loss test: {c.grid_loss === 'passed' ? 'passed' : 'not applicable (off-grid)'}</li>
      </ul>
      {c.notes ? <p className="whitespace-pre-line">{c.notes}</p> : null}
    </div>
  );
}

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** The handover pack the customer keeps, printable to PDF. */
export function PackView({ name, pack: p }: { name: string; pack: Pack }) {
  const h = 'text-lg font-bold';
  return (
    <article className="flex flex-col gap-6 print:text-sm">
      <header>
        <h1 className="font-display text-2xl font-extrabold">Solar handover pack</h1>
        <p>
          {name} · {p.kwp} kWp {p.systemLabel.toLowerCase()} · installed by {p.companyName} · handed
          over {day(p.issuedOn)}
        </p>
      </header>
      <section aria-labelledby="k-eq" className="flex flex-col gap-1">
        <h2 id="k-eq" className={h}>
          Equipment and serial numbers
        </h2>
        <ul className="text-sm">
          {p.equipment.map((e) => (
            <li key={`${e.kind}${e.name}`}>
              {e.kind}: {e.name}
            </li>
          ))}
        </ul>
        <SerialList serials={p.serials} />
      </section>
      {p.layoutSvg ? (
        <section aria-labelledby="k-lay" className="flex flex-col gap-2 break-inside-avoid">
          <h2 id="k-lay" className={h}>
            As-built layout (design version {p.designVersion})
          </h2>
          {/* eslint-disable-next-line @next/next/no-img-element -- generated SVG, not a photo */}
          <img
            src={svgUrl(p.layoutSvg)}
            alt="Roof plan with the installed panels"
            className="w-full border border-line"
          />
        </section>
      ) : null}
      {p.sldSvg ? (
        <section aria-labelledby="k-sld" className="flex flex-col gap-2 break-inside-avoid">
          <h2 id="k-sld" className={h}>
            Single-line diagram
          </h2>
          {/* eslint-disable-next-line @next/next/no-img-element -- generated SVG, not a photo */}
          <img
            src={svgUrl(p.sldSvg)}
            alt="Single-line diagram from the panels through the inverter to the grid"
            className="w-full border border-line"
          />
          <ul className="text-sm">
            {p.strings.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          {p.signedBy ? <p className="text-sm">Design signed off by {p.signedBy}.</p> : null}
          <p className="text-sm">
            Design estimate. Final design verified on site and signed by a licensed engineer.
          </p>
        </section>
      ) : null}
      <section aria-labelledby="k-test" className="flex flex-col gap-1 break-inside-avoid">
        <h2 id="k-test" className={h}>
          Commissioning tests
        </h2>
        <TestRecord c={p.commissioning} />
      </section>
      <section aria-labelledby="k-war" className="flex flex-col gap-1 break-inside-avoid">
        <h2 id="k-war" className={h}>
          Warranties
        </h2>
        <ul className="text-sm">
          {p.warranties.map((w) => (
            <li key={w.label}>
              {w.label}: {w.value}
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted">
          From the accepted quote. The installer or manufacturer decides each claim under their
          terms.
        </p>
      </section>
      <section aria-labelledby="k-mon" className="flex flex-col gap-1 break-inside-avoid">
        <h2 id="k-mon" className={h}>
          Monitoring
        </h2>
        <p className="whitespace-pre-line text-sm">{p.monitoring}</p>
      </section>
      <section aria-labelledby="k-main" className="flex flex-col gap-1 break-inside-avoid">
        <h2 id="k-main" className={h}>
          Maintenance schedule
        </h2>
        <p className="whitespace-pre-line text-sm">{p.maintenance}</p>
      </section>
    </article>
  );
}
