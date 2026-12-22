'use client';

import { Checkbox, Input, NumberInput, Select } from '@vserve/ui';
import {
  answerAction,
  approveAction,
  assetsAction,
  documentAction,
  newSystemAction,
  openTicketAction,
  productionAction,
  sendInstallerAction,
  shareAction,
  workAction,
} from '@/lib/systems/actions';
import { ASSET_KIND, CATEGORY, DOC_KIND } from '@/lib/systems/types';
import { TextArea } from '../crm/lead/text-area';
import { FileField } from '../delivery/forms';
import { ActionForm } from '../services/action-form';
import { SubmitButton } from '../submit-button';

const FILES = 'application/pdf,image/jpeg,image/png,image/webp';
const IMAGES = 'image/jpeg,image/png,image/webp';
const options = (o: Record<string, string>, first?: string) => [
  ...(first ? [{ value: '', label: first }] : []),
  ...Object.entries(o).map(([value, label]) => ({ value, label })),
];

export function NewSystemForm({ today }: { today: string }) {
  return (
    <ActionForm action={newSystemAction} label="Add a system">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Input
            name="name"
            label="Name of the system"
            help="Example: Home in Cabuyao"
            required
            minLength={2}
            maxLength={120}
            defaultValue={v.name}
          />
          <NumberInput
            name="kwp"
            label="Size"
            unit="kWp"
            step="any"
            min="0.1"
            required
            defaultValue={v.kwp}
          />
          <Select
            name="systemType"
            label="Type (optional)"
            defaultValue={v.systemType ?? ''}
            options={[
              { value: '', label: 'Not sure' },
              { value: 'grid_tied', label: 'Grid-tied' },
              { value: 'hybrid', label: 'Hybrid (with battery)' },
              { value: 'off_grid', label: 'Off-grid' },
            ]}
          />
          <Input
            name="startedOn"
            type="date"
            label="Running since (optional)"
            max={today}
            defaultValue={v.startedOn}
          />
          <Input
            name="address"
            label="Address (optional)"
            maxLength={300}
            defaultValue={v.address}
          />
          <Input name="city" label="City or town (optional)" maxLength={80} defaultValue={v.city} />
          <Input
            name="installer"
            label="Installer (optional)"
            maxLength={200}
            defaultValue={v.installer}
          />
          <Input
            name="contact"
            label="Installer phone or email (optional)"
            maxLength={200}
            defaultValue={v.contact}
          />
          <NumberInput
            name="workmanship"
            label="Workmanship warranty (optional)"
            unit="years"
            step="any"
            min="0"
            max="50"
            defaultValue={v.workmanship}
          />
          <SubmitButton>Add system</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function AssetsForm({ id, back, today }: { id: string; back: string; today: string }) {
  return (
    <ActionForm action={assetsAction} hidden={{ id, back }} label="Add equipment">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Select
            name="kind"
            label="Type"
            defaultValue={v.kind ?? 'panel'}
            options={options(ASSET_KIND)}
          />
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
            help="They are on the label of each panel and inverter."
            required
            defaultValue={v.serials}
          />
          <Input
            name="supplier"
            label="Bought from (optional)"
            maxLength={200}
            defaultValue={v.supplier}
          />
          <Input
            name="purchased"
            type="date"
            label="Date bought (optional)"
            max={today}
            defaultValue={v.purchased}
          />
          <NumberInput
            name="years"
            label="Warranty on paper (optional)"
            unit="years"
            step="any"
            min="0"
            max="50"
            defaultValue={v.years}
          />
          <SubmitButton variant="secondary">Add equipment</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function DocumentForm({ id, back }: { id: string; back: string }) {
  return (
    <ActionForm action={documentAction} hidden={{ id, back }} label="Add a document">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Select
            name="kind"
            label="What is it?"
            defaultValue={v.kind ?? ''}
            required
            options={options(DOC_KIND, 'Choose')}
          />
          <FileField name="file" label="PDF or photo" accept={FILES} />
          <SubmitButton variant="secondary">Add document</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function TicketPhotoForm({
  id,
  ticketId,
  back,
}: {
  id: string;
  ticketId: string;
  back: string;
}) {
  return (
    <ActionForm action={documentAction} hidden={{ id, ticketId, back }} label="Add a photo">
      <FileField name="file" label="Photo" accept={IMAGES} />
      <SubmitButton variant="secondary">Add photo</SubmitButton>
    </ActionForm>
  );
}

export function ProductionForm({ id, back, month }: { id: string; back: string; month: string }) {
  return (
    <ActionForm action={productionAction} hidden={{ id, back }} label="Add a month">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Input
            name="month"
            type="month"
            label="Month"
            placeholder="2026-07"
            pattern="\d{4}-\d{2}"
            max={month}
            required
            defaultValue={v.month}
          />
          <NumberInput
            name="kwh"
            label="Energy made"
            unit="kWh"
            step="any"
            min="0"
            help="From your inverter app. Saving the same month again replaces it."
            required
            defaultValue={v.kwh}
          />
          <SubmitButton variant="secondary">Save month</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function ShareForm({
  id,
  back,
  companies,
}: {
  id: string;
  back: string;
  companies: { slug: string; name: string }[];
}) {
  return (
    <ActionForm action={shareAction} hidden={{ id, back }} label="Share with a company">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Select
            name="company"
            label="Company"
            required
            defaultValue={v.company ?? ''}
            options={[
              { value: '', label: 'Choose' },
              ...companies.map((c) => ({ value: c.slug, label: c.name })),
            ]}
          />
          <Select
            name="days"
            label="For how long"
            defaultValue={v.days ?? '30'}
            options={[
              { value: '7', label: '7 days' },
              { value: '30', label: '30 days' },
              { value: '90', label: '90 days' },
              { value: '365', label: '1 year' },
            ]}
          />
          <p className="text-sm text-muted">
            They can read your equipment, warranties, documents and production. They cannot see your
            contract, receipts or payments, or change anything.
          </p>
          <SubmitButton variant="secondary">Share</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function TicketForm({ id }: { id: string }) {
  return (
    <ActionForm action={openTicketAction} hidden={{ id }} label="Ask for service">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Select
            name="category"
            label="What do you need?"
            required
            defaultValue={v.category ?? ''}
            options={options(CATEGORY, 'Choose')}
          />
          <TextArea
            name="description"
            label="Tell us more"
            help="What happened, and since when?"
            required
            minLength={10}
            maxLength={2000}
            defaultValue={v.description}
          />
          <Input
            name="errorCode"
            label="Error code on the inverter (optional)"
            maxLength={120}
            defaultValue={v.errorCode}
          />
          <FileField name="file" label="Photo (optional)" accept={IMAGES} />
          <p className="text-sm text-muted">
            Stay off the roof and do not open the inverter. If you see smoke or burning, keep away
            and call your fire station.
          </p>
          <SubmitButton>Continue</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function SendInstallerForm({ id, back, name }: { id: string; back: string; name: string }) {
  return (
    <ActionForm action={sendInstallerAction} hidden={{ id, back }} label="Send to the installer">
      <Checkbox name="agree" label={`Let ${name} read my system record and contact me`} />
      <SubmitButton>Send to {name}</SubmitButton>
    </ActionForm>
  );
}

export function AnswerForm({ id, back, desk }: { id: string; back: string; desk: string }) {
  return (
    <ActionForm action={answerAction} hidden={{ id, back, desk }} label="Answer the request">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Select
            name="accept"
            label="Can you do it?"
            defaultValue={v.accept ?? 'yes'}
            options={[
              { value: 'yes', label: 'Yes' },
              { value: 'no', label: 'No' },
            ]}
          />
          <TextArea
            name="note"
            label="Message to the customer"
            help="Say when you can come and if there is a charge, or why you cannot."
            required
            minLength={5}
            maxLength={1000}
            defaultValue={v.note}
          />
          <SubmitButton>Send answer</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function WorkForm({ id, back }: { id: string; back: string }) {
  return (
    <ActionForm action={workAction} hidden={{ id, back }} label="Record the work">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <TextArea
            name="findings"
            label="What you found and did"
            required
            minLength={10}
            maxLength={2000}
            defaultValue={v.findings}
          />
          <TextArea
            name="parts"
            label="Parts replaced: old serial, new item, new serial (one per line, optional)"
            help="Example: DY-1234, Deye 5K, DY-9876"
            defaultValue={v.parts}
          />
          <Select
            name="fixed"
            label="Is it fixed?"
            defaultValue={v.fixed ?? ''}
            required
            options={[
              { value: '', label: 'Choose' },
              { value: 'yes', label: 'Yes, ask the customer to check' },
              { value: 'no', label: 'No, more work is needed' },
            ]}
          />
          <SubmitButton>Save work</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function ApproveForm({ id, back }: { id: string; back: string }) {
  return (
    <ActionForm action={approveAction} hidden={{ id, back }} label="Check the work">
      {(v) => (
        <div key={JSON.stringify(v)} className="contents">
          <Select
            name="fixed"
            label="Is the problem fixed?"
            defaultValue={v.fixed ?? 'yes'}
            options={[
              { value: 'yes', label: 'Yes, update my record' },
              { value: 'no', label: 'No' },
            ]}
          />
          <Input
            name="note"
            label="If not, what is still wrong?"
            maxLength={1000}
            defaultValue={v.note}
          />
          <SubmitButton>Send</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
