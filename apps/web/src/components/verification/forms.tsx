'use client';

import { Input, Select, WarningBanner } from '@vserve/ui';
import { useActionState, useState } from 'react';
import {
  reviewAction,
  setLevelAction,
  uploadDocumentAction,
  uploadLogoAction,
  type VFormState,
} from '@/lib/verification/actions';
import {
  DOC_LABELS,
  DOC_TYPES,
  type DocType,
  EXPIRING,
  type Level,
  LEVEL_LABELS,
  LEVELS,
} from '@/lib/verification/rules';
import { SubmitButton } from '../submit-button';

const idle: VFormState = { status: 'idle' };

function Banner({ state }: { state: VFormState }) {
  if (!state.message || state.field) return null;
  return <WarningBanner tone={state.status === 'ok' ? 'good' : 'bad'} title={state.message} />;
}

function FileInput({
  name,
  label,
  accept,
  help,
  error,
}: {
  name: string;
  label: string;
  accept: string;
  help: string;
  error?: string;
}) {
  const id = `${name}-file`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm text-muted">
        {label}
      </label>
      <input
        id={id}
        type="file"
        name={name}
        accept={accept}
        required
        aria-invalid={Boolean(error)}
        aria-describedby={`${id}-help`}
        className="min-h-12 rounded-lg border border-line bg-bg p-2 text-base file:mr-3 file:min-h-10 file:rounded-md file:border-0 file:bg-sunken file:px-3 file:font-bold"
      />
      <span
        id={`${id}-help`}
        className={error ? 'text-sm font-bold text-bad' : 'text-xs text-muted'}
      >
        {error ?? help}
      </span>
    </div>
  );
}

export function DocumentUploadForm({ companyId, slug }: { companyId: string; slug: string }) {
  const [state, action] = useActionState(uploadDocumentAction, idle);
  const [type, setType] = useState<DocType>('owner_id');
  return (
    // A new key after every answer: React's own reset would put the list back to its first choice
    // while `type` still holds the person's, and the next file would go in under the wrong name.
    <form action={action} className="flex flex-col gap-3" key={state.n ?? 0}>
      <input type="hidden" name="companyId" value={companyId} />
      <input type="hidden" name="slug" value={slug} />
      <Banner state={state} />
      <Select
        name="docType"
        label="Document"
        value={type}
        onChange={(e) => setType(e.target.value as DocType)}
        options={DOC_TYPES.map((t) => ({ value: t, label: DOC_LABELS[t] }))}
        error={state.field === 'docType' ? state.message : undefined}
      />
      <FileInput
        name="file"
        label="File"
        accept="application/pdf,image/jpeg,image/png"
        help="PDF, JPG or PNG, up to 10 MB. Only your company and VServe staff can see it."
        error={state.field === 'file' ? state.message : undefined}
      />
      {EXPIRING.has(type) ? (
        <Input
          name="expiresAt"
          type="date"
          label="Valid until"
          help="We remind you 30 and 7 days before it expires."
          error={state.field === 'expiresAt' ? state.message : undefined}
        />
      ) : null}
      <SubmitButton variant="secondary">Upload document</SubmitButton>
    </form>
  );
}

export function LogoForm({ companyId, slug }: { companyId: string; slug: string }) {
  const [state, action] = useActionState(uploadLogoAction, idle);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="companyId" value={companyId} />
      <input type="hidden" name="slug" value={slug} />
      <Banner state={state} />
      <FileInput
        name="logo"
        label="Logo"
        accept="image/jpeg,image/png,image/webp"
        help="Square JPG, PNG or WebP, up to 2 MB. Shown on your public page."
        error={state.field === 'logo' ? state.message : undefined}
      />
      <SubmitButton variant="secondary">Upload logo</SubmitButton>
    </form>
  );
}

export function ReviewForm({
  docId,
  companyId,
  label,
}: {
  docId: string;
  companyId: string;
  label: string;
}) {
  const [state, action] = useActionState(reviewAction, idle);
  if (state.status === 'ok')
    return (
      <p role="status" className="text-sm font-bold">
        {state.message}
      </p>
    );
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="docId" value={docId} />
      <input type="hidden" name="companyId" value={companyId} />
      <Banner state={state} />
      <Input
        name="reason"
        label={`Reason for ${label} (needed to reject)`}
        error={state.field === 'reason' ? state.message : undefined}
      />
      <div className="flex flex-wrap gap-2">
        <SubmitButton name="decision" value="approved">
          Approve
        </SubmitButton>
        <SubmitButton name="decision" value="rejected" variant="secondary">
          Reject
        </SubmitButton>
      </div>
    </form>
  );
}

export function LevelForm({
  companyId,
  current,
  supported,
}: {
  companyId: string;
  current: Level;
  supported: Level;
}) {
  const [state, action] = useActionState(setLevelAction, idle);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="companyId" value={companyId} />
      <Banner state={state} />
      <Select
        name="level"
        label="Level"
        defaultValue={current}
        options={LEVELS.map((l) => ({
          value: l,
          label: `${LEVEL_LABELS[l]}${LEVELS.indexOf(l) > LEVELS.indexOf(supported) ? ' (documents missing)' : ''}`,
        }))}
      />
      <Input name="reason" label="Reason (shown to the company)" required />
      <SubmitButton>Save level</SubmitButton>
    </form>
  );
}
