'use client';

import { Checkbox, Input, Select } from '@vserve/ui';
import { type ChangeEvent, useState } from 'react';
import {
  addItemAction,
  addSerialsAction,
  checklistAction,
  commissionAction,
  handoverAction,
  permitAction,
} from '@/lib/delivery/actions';
import { type ChecklistItem, type Permit, PERMIT_STATUS } from '@/lib/delivery/types';
import { compressPhoto } from '@/lib/survey/idb';
import { TextArea } from '../crm/lead/text-area';
import { ActionForm } from '../services/action-form';
import { SubmitButton } from '../submit-button';

/** A file field that shrinks photos before sending; the host refuses requests over 4.5 MB. */
export function FileField({
  name,
  label,
  accept,
}: {
  name: string;
  label: string;
  accept: string;
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'big'>('idle');
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return setState('idle');
    let out = file;
    if (/^image\/(jpeg|png|webp)$/.test(file.type) && file.size > 800_000) {
      setState('busy');
      try {
        const small = await compressPhoto(file);
        out = new File([small], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' });
        const dt = new DataTransfer();
        dt.items.add(out);
        input.files = dt.files;
      } catch {
        // Keep the original; the size check below still applies.
      }
    }
    setState(out.size > 4 * 1024 * 1024 ? 'big' : 'idle');
  }
  return (
    <Input
      type="file"
      name={name}
      label={label}
      accept={accept}
      onChange={pick}
      help={state === 'busy' ? 'Making the photo smaller…' : undefined}
      error={state === 'big' ? 'This file is over 4 MB. Choose a smaller one.' : undefined}
    />
  );
}

export function ChecklistForm({
  item,
  projectId,
  back,
  hasPhoto,
}: {
  item: ChecklistItem;
  projectId: string;
  back: string;
  hasPhoto: boolean;
}) {
  return (
    <ActionForm
      action={checklistAction}
      hidden={{ id: item.id, projectId, back }}
      label={item.label}
    >
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <FileField
            name="photo"
            label={
              item.needsPhoto && !hasPhoto
                ? 'Photo (needed)'
                : hasPhoto
                  ? 'Add another photo'
                  : 'Photo (optional)'
            }
            accept="image/jpeg,image/png,image/webp"
          />
          <Input
            name="note"
            label="Team note (the customer does not see this)"
            maxLength={500}
            defaultValue={v.note ?? item.note ?? ''}
          />
          <Checkbox
            name="done"
            label="Done"
            defaultChecked={v.done === 'on' || Boolean(item.doneAt)}
          />
          <SubmitButton variant="secondary">Save</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function AddItemForm({ projectId, back }: { projectId: string; back: string }) {
  return (
    <ActionForm action={addItemAction} hidden={{ projectId, back }} label="Add a checklist item">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Input
            name="label"
            label="New item"
            required
            minLength={2}
            maxLength={120}
            defaultValue={v.label}
          />
          <Checkbox
            name="needsPhoto"
            label="Needs a photo"
            defaultChecked={v.needsPhoto === 'on'}
          />
          <SubmitButton variant="secondary">Add item</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function SerialsForm({ projectId, back }: { projectId: string; back: string }) {
  return (
    <ActionForm action={addSerialsAction} hidden={{ projectId, back }} label="Add serial numbers">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Input
            name="item"
            label="Brand and model"
            required
            maxLength={120}
            defaultValue={v.item}
          />
          <TextArea
            name="serials"
            label="Serial numbers (one per line)"
            required
            defaultValue={v.serials}
          />
          <SubmitButton variant="secondary">Add serials</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function CommissionForm({
  projectId,
  back,
  offGrid,
  today,
  licences,
}: {
  projectId: string;
  back: string;
  offGrid: boolean;
  today: string;
  licences: { id: string; label: string }[];
}) {
  return (
    <ActionForm action={commissionAction} hidden={{ projectId, back }} label="Commissioning tests">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Input
            name="testedOn"
            type="date"
            label="Test date"
            required
            max={today}
            defaultValue={v.testedOn ?? today}
          />
          <TextArea
            name="strings"
            label="Strings: name, open-circuit volts, short-circuit amps (one per line)"
            help="Example: A1, 480, 13.9"
            required
            defaultValue={v.strings}
          />
          <Input
            name="insulation"
            type="number"
            step="any"
            min="0"
            label="Insulation resistance (MΩ)"
            required
            defaultValue={v.insulation}
          />
          <Input
            name="earth"
            type="number"
            step="any"
            min="0"
            label="Earth resistance (Ω)"
            required
            defaultValue={v.earth}
          />
          <Input
            name="acVoltage"
            type="number"
            step="any"
            min="0"
            label="AC voltage (V)"
            required
            defaultValue={v.acVoltage}
          />
          <Input
            name="acPower"
            type="number"
            step="any"
            min="0"
            label="Inverter output during the test (kW, optional)"
            defaultValue={v.acPower}
          />
          <Checkbox
            name="polarity"
            label="Polarity is correct on every string"
            defaultChecked={v.polarity === 'on'}
          />
          <Select
            name="gridLoss"
            label="Grid-loss test: the inverter stops when the grid is off"
            defaultValue={v.gridLoss ?? ''}
            required
            options={[
              { value: '', label: 'Choose' },
              { value: 'passed', label: 'Passed' },
              ...(offGrid
                ? [{ value: 'not_applicable', label: 'Off-grid system, not applicable' }]
                : []),
            ]}
          />
          <Select
            name="licenceId"
            label="Responsible engineer or electrician"
            defaultValue={v.licenceId ?? ''}
            required
            options={[
              { value: '', label: 'Choose' },
              ...licences.map((l) => ({ value: l.id, label: l.label })),
            ]}
          />
          <TextArea
            name="notes"
            label="Notes (the customer sees these, optional)"
            maxLength={1000}
            defaultValue={v.notes}
          />
          <SubmitButton>Record tests</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function PermitForm({
  permit: m,
  projectId,
  back,
  customer,
}: {
  permit: Permit;
  projectId: string;
  back: string;
  customer: boolean;
}) {
  const statuses = (Object.keys(PERMIT_STATUS) as (keyof typeof PERMIT_STATUS)[]).filter(
    (s) => !customer || s !== 'not_needed',
  );
  return (
    <ActionForm action={permitAction} hidden={{ id: m.id, projectId, back }} label={m.label}>
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Select
            name="status"
            label="Status"
            defaultValue={v.status ?? m.status}
            options={statuses.map((s) => ({ value: s, label: PERMIT_STATUS[s] }))}
          />
          {customer ? null : (
            <Select
              name="owner"
              label="Who does this step"
              defaultValue={v.owner ?? m.owner}
              options={[
                { value: 'company', label: 'Our team' },
                { value: 'customer', label: 'The customer' },
              ]}
            />
          )}
          <Input
            name="reference"
            label="Permit or application number (optional)"
            maxLength={120}
            defaultValue={v.reference ?? m.reference ?? ''}
          />
          <Input
            name="remindOn"
            type="date"
            label="Remind on (empty = set when filed)"
            defaultValue={v.remindOn ?? m.remindOn ?? ''}
          />
          <Input
            name="note"
            label="Note (both sides see this)"
            maxLength={500}
            defaultValue={v.note ?? m.note ?? ''}
          />
          <FileField
            name="document"
            label="Document or photo (optional)"
            accept="application/pdf,image/jpeg,image/png,image/webp"
          />
          <SubmitButton variant="secondary">Save step</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function HandoverForm({
  projectId,
  back,
  versions,
  current,
}: {
  projectId: string;
  back: string;
  versions: number[];
  current: number | null;
}) {
  return (
    <ActionForm action={handoverAction} hidden={{ projectId, back }} label="Handover pack">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          {versions.length ? (
            <Select
              name="designVersion"
              label="As-built design version"
              defaultValue={v.designVersion ?? String(current ?? versions[0])}
              options={versions.map((n) => ({ value: String(n), label: `Version ${n}` }))}
            />
          ) : null}
          <TextArea
            name="monitoring"
            label="How the customer opens the monitoring app"
            help="App name and how to sign in. Never write a password here."
            required
            minLength={10}
            maxLength={2000}
            defaultValue={v.monitoring}
          />
          <TextArea
            name="maintenance"
            label="Maintenance schedule"
            help="What to check or clean, and how often."
            required
            minLength={10}
            maxLength={2000}
            defaultValue={v.maintenance}
          />
          <Input
            name="serviceContact"
            label="Service contact for the customer (phone or email, optional)"
            maxLength={200}
            defaultValue={v.serviceContact}
          />
          <p className="text-sm text-muted">
            The pack is final after this. Permits can still be updated.
          </p>
          <SubmitButton>Hand over</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
