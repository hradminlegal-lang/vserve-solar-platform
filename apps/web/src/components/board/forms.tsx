'use client';

import { Checkbox, Input, NumberInput, Select } from '@vserve/ui';
import { useState } from 'react';
import { TextArea } from '@/components/crm/lead/text-area';
import { FileField } from '@/components/delivery/forms';
import { ActionForm } from '@/components/services/action-form';
import { LocationFields } from '@/components/services/location-fields';
import { SubmitButton } from '@/components/submit-button';
import {
  addPhotoAction,
  answerPostAction,
  createPostAction,
  reviewOrderAction,
  saveProfileAction,
  takeDownAction,
} from '@/lib/board/actions';
import {
  HOME_POST_SERVICES,
  POST_LABEL,
  POST_SERVICES,
  type PostService,
  type Serves,
} from '@/lib/board/types';

const NO_CONTACT = 'No phone numbers, emails or links. You share those after the payment.';

/** A homeowner asks for prices, or a company looks for people. */
export function PostForm({
  service,
  company,
  phone,
  city,
  minDate,
  maxDate,
}: {
  service?: PostService;
  company?: { id: string; name: string };
  phone: string;
  city: string;
  minDate: string;
  maxDate: string;
}) {
  const offered = company ? POST_SERVICES : HOME_POST_SERVICES;
  return (
    <ActionForm
      action={createPostAction}
      hidden={company ? { company: company.id } : {}}
      label={company ? 'Post a job' : 'Ask technicians for a price'}
      className="flex flex-col gap-4"
    >
      {(v) => (
        <>
          <Select
            key={`s-${v.service}`}
            name="service"
            label="Kind of work"
            defaultValue={
              v.service ?? (service && offered.includes(service) ? service : offered[0])
            }
            options={offered.map((s) => ({ value: s, label: POST_LABEL[s] }))}
          />
          <TextArea
            key={`d-${v.details}`}
            name="details"
            label={company ? 'The work, and what to bring' : 'What is wrong?'}
            help={NO_CONTACT}
            minLength={10}
            maxLength={1000}
            defaultValue={v.details}
            required
          />
          {company ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <NumberInput
                  key={`p-${v.people}`}
                  name="people"
                  label="People"
                  min="1"
                  max="20"
                  defaultValue={v.people || '1'}
                  required
                />
                <NumberInput
                  key={`y-${v.days}`}
                  name="days"
                  label="Days"
                  min="1"
                  max="60"
                  defaultValue={v.days || '1'}
                  required
                />
              </div>
              <Input
                key={`m-${v.pay}`}
                name="pay"
                label="Pay for each person, a day (₱)"
                inputMode="decimal"
                help="Leave it empty and technicians send their own price. VServe keeps 5% of what you pay."
                defaultValue={v.pay}
              />
            </>
          ) : null}
          <NumberInput
            key={`k-${v.kwp}`}
            name="kwp"
            label="System size"
            unit="kWp"
            step="any"
            min="0.1"
            help={
              company
                ? undefined
                : 'On your inverter label or your installer’s papers. A close guess is fine.'
            }
            defaultValue={v.kwp}
            required
          />
          <Input
            key={`dt-${v.date}`}
            name="date"
            type="date"
            label={company ? 'Start date' : 'Best day for a visit'}
            min={minDate}
            max={maxDate}
            defaultValue={v.date}
            required
          />
          <Select
            key={`w-${v.window}`}
            name="window"
            label="Time"
            defaultValue={v.window ?? 'morning'}
            options={[
              { value: 'morning', label: 'Morning (8 am to 12 nn)' },
              { value: 'afternoon', label: 'Afternoon (1 pm to 5 pm)' },
            ]}
          />
          <Input
            key={`c-${v.city}`}
            name="city"
            label="City or town"
            autoComplete="address-level2"
            defaultValue={v.city ?? city}
            required
          />
          <fieldset className="flex flex-col gap-3 rounded-2xl border border-line p-4">
            <legend className="px-1 font-bold">Only for the technician you pick and pay</legend>
            <Input
              key={`a-${v.address}`}
              name="address"
              label="Street address"
              autoComplete="street-address"
              defaultValue={v.address}
              required
            />
            <Input
              key={`b-${v.barangay}`}
              name="barangay"
              label="Barangay"
              help="Checked technicians see the barangay too, to plan the trip."
              defaultValue={v.barangay}
            />
            <Input
              key={`pr-${v.province}`}
              name="province"
              label="Province"
              autoComplete="address-level1"
              defaultValue={v.province}
            />
            <LocationFields
              key={`l-${v.lat}-${v.lng}`}
              lat={v.lat}
              lng={v.lng}
              help="Technicians see how far it is, never the exact place."
            />
            <Input
              key={`ph-${v.phone}`}
              name="phone"
              type="tel"
              label="Mobile number"
              autoComplete="tel-national"
              inputMode="tel"
              defaultValue={v.phone ?? phone}
              required
            />
          </fieldset>
          {company ? null : (
            <>
              <FileField
                name="photo"
                label="Photo of the problem (optional)"
                accept="image/jpeg,image/png,image/webp"
              />
              <div className="rounded-2xl bg-good-soft p-4">
                <Checkbox
                  key={`o-${v.board}`}
                  name="board"
                  label="Show it in the marketplace"
                  defaultChecked={v.board === 'on'}
                />
                <p className="text-sm">
                  Everyone sees the kind of work, your city and the date. Never your name, phone,
                  address or your own words. Not ticked: only technicians that VServe checked see
                  it.
                </p>
              </div>
            </>
          )}
          <SubmitButton fullWidth>
            {company ? 'Show it to technicians' : 'Ask technicians'}
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

/** A technician says yes to the pay in the post, or gives a price. */
export function AnswerForm({
  post,
  fixed,
  perDay,
  mine,
}: {
  post: string;
  /** The post has a fixed pay, so there is nothing to type. */
  fixed: boolean;
  perDay: boolean;
  mine: { priceCentavos: number; note: string | null } | null;
}) {
  return (
    <ActionForm
      action={answerPostAction}
      hidden={{ post }}
      label={fixed ? 'Answer this job' : 'Send your price'}
      className="flex flex-col gap-4"
    >
      {(v) => (
        <>
          {fixed ? null : (
            <Input
              key={`p-${v.price}`}
              name="price"
              label={perDay ? 'Your price for one day (₱)' : 'Your price (₱)'}
              inputMode="decimal"
              help="What the customer pays. VServe keeps 5%, and you get the rest."
              defaultValue={v.price ?? (mine ? String(mine.priceCentavos / 100) : '')}
              required
            />
          )}
          <TextArea
            key={`n-${v.note}`}
            name="note"
            label="Message (optional)"
            help="When you can come, what the price includes. No phone numbers or links."
            maxLength={300}
            defaultValue={v.note ?? mine?.note ?? ''}
          />
          <SubmitButton fullWidth>
            {mine ? 'Change my answer' : fixed ? 'I can do it' : 'Send my price'}
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

/** What a company says about itself in the marketplace. */
export function ProfileForm({
  company,
  companyId,
  about,
  serves,
  installs,
}: {
  company: string;
  companyId: string;
  about: string;
  serves: Serves[];
  installs: boolean;
}) {
  return (
    <ActionForm action={saveProfileAction} hidden={{ company, companyId }} label="Public profile">
      {(v) => {
        const sent = Object.keys(v).length > 0;
        const on = (k: Serves) => (sent ? v[k] === 'on' : serves.includes(k));
        return (
          <>
            <TextArea
              key={`a-${v.about}`}
              name="about"
              label="About your company"
              help="What you do best, in a few plain sentences. No phone numbers, emails or links."
              maxLength={500}
              defaultValue={v.about ?? about}
            />
            {installs ? (
              <fieldset className="flex flex-col">
                <legend className="text-sm font-bold">You install solar for</legend>
                <Checkbox
                  key={`h-${v.home}`}
                  name="home"
                  label="Homes"
                  defaultChecked={on('home')}
                />
                <Checkbox
                  key={`b-${v.business}`}
                  name="business"
                  label="Businesses"
                  defaultChecked={on('business')}
                />
              </fieldset>
            ) : null}
            <SubmitButton>Save</SubmitButton>
          </>
        );
      }}
    </ActionForm>
  );
}

export function PhotoForm({ company, companyId }: { company: string; companyId: string }) {
  return (
    <ActionForm action={addPhotoAction} hidden={{ company, companyId }} label="Add a photo">
      {(v) => (
        <>
          <FileField name="photo" label="Photo" accept="image/jpeg,image/png,image/webp" />
          <Input
            key={`c-${v.caption}`}
            name="caption"
            label="What it shows"
            help="For example: Home, 5 kWp, Biñan. Do not name the customer."
            maxLength={120}
            defaultValue={v.caption}
            required
          />
          <SubmitButton variant="secondary">Add photo</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function OrderReviewForm({ order, seller }: { order: string; seller: string }) {
  return (
    <ActionForm action={reviewOrderAction} hidden={{ order }} label={`Review ${seller}`}>
      {(v) => (
        <>
          <Select
            name="rating"
            label="Stars"
            defaultValue={v.rating ?? ''}
            options={[
              { value: '', label: 'Choose' },
              ...[5, 4, 3, 2, 1].map((n) => ({
                value: String(n),
                label: `${n} ${n === 1 ? 'star' : 'stars'}`,
              })),
            ]}
          />
          <TextArea
            key={`b-${v.body}`}
            name="body"
            label="Your review (20 to 2,000 letters)"
            minLength={20}
            maxLength={2000}
            defaultValue={v.body}
            required
          />
          <SubmitButton fullWidth>Post review</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

/** Staff: take a post or a photo down, with a reason. */
export function TakeDownForm({ hidden, label }: { hidden: Record<string, string>; label: string }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={label}
        className="inline-flex min-h-12 items-center self-start font-bold underline underline-offset-4"
      >
        Take down
      </button>
    );
  return (
    <ActionForm action={takeDownAction} hidden={hidden} label={label}>
      {(v) => (
        <>
          <Input
            name="note"
            label="Reason (they read this)"
            maxLength={300}
            defaultValue={v.note}
            required
          />
          <SubmitButton variant="secondary">Take it down</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
