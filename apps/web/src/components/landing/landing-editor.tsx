'use client';

import { Checkbox, Field, Input, Select, WarningBanner } from '@vserve/ui';
import Image from 'next/image';
import { useActionState } from 'react';
import {
  ACCENT_LABELS,
  ACCENTS,
  LIMITS,
  MAX_TESTIMONIALS,
  TEMPLATE_LABELS,
  TEMPLATES,
  type LandingContent,
  type Template,
} from '@/lib/landing/content';
import { type LandingFormState, saveLandingAction } from '@/lib/landing/actions';
import { TextArea } from '../crm/lead/text-area';
import { SubmitButton } from '../submit-button';

export function LandingEditor({
  slug,
  template,
  content,
  published,
  heroUrl,
}: {
  slug: string;
  template: Template;
  content: LandingContent;
  published: boolean;
  heroUrl: string | null;
}) {
  const [state, action] = useActionState<LandingFormState, FormData>(saveLandingAction, {
    status: 'idle',
  });
  const e = state.errors ?? {};
  const legend = 'mb-2 font-display text-lg font-bold';
  return (
    <form action={action} className="flex flex-col gap-6" aria-label="Landing page">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="heroPath" value={content.heroPath ?? ''} />
      {state.message ? (
        <WarningBanner tone={state.status === 'done' ? 'good' : 'bad'} title={state.message} />
      ) : null}

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>Layout</legend>
        <Select
          name="template"
          label="Template"
          defaultValue={template}
          options={TEMPLATES.map((t) => ({ value: t, label: TEMPLATE_LABELS[t] }))}
        />
        <Select
          name="accent"
          label="Top colour"
          defaultValue={content.accent}
          options={ACCENTS.map((a) => ({ value: a, label: ACCENT_LABELS[a] }))}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>Words</legend>
        <Input
          name="headline"
          label="Headline"
          defaultValue={content.headline}
          maxLength={LIMITS.headline}
          error={e.headline}
        />
        <TextArea
          name="subhead"
          label="Line under the headline"
          defaultValue={content.subhead}
          maxLength={LIMITS.subhead}
          error={e.subhead}
          rows={2}
        />
        <Input
          name="cta"
          label="Button text"
          defaultValue={content.cta}
          maxLength={LIMITS.cta}
          error={e.cta}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>Photo</legend>
        {heroUrl ? (
          <Image
            src={heroUrl}
            alt="Current photo"
            width={600}
            height={320}
            unoptimized={heroUrl.startsWith('data:')}
            className="max-h-40 w-full rounded-[10px] object-cover"
          />
        ) : null}
        <Field
          label="Photo of your work (optional)"
          help="JPG, PNG or WebP, up to 2 MB."
          error={e.hero}
        >
          {({ id, describedBy, invalid }) => (
            <input
              id={id}
              name="hero"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              className="min-h-12 w-full text-base file:mr-3 file:min-h-12 file:rounded-[10px] file:border file:border-line file:bg-surface file:px-4 file:font-bold"
            />
          )}
        </Field>
        {heroUrl ? <Checkbox name="removeHero" label="Remove the photo" /> : null}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>Customer stories (optional)</legend>
        <p className="text-sm text-muted">Only real customers, with their permission.</p>
        {Array.from({ length: MAX_TESTIMONIALS }, (_, i) => {
          const t = content.testimonials[i];
          return (
            <div key={i} className="flex flex-col gap-2 rounded-[10px] border border-line p-3">
              <TextArea
                name={`t${i}quote`}
                label={`Story ${i + 1}: what they said`}
                defaultValue={t?.quote}
                maxLength={LIMITS.quote}
                rows={2}
              />
              <div className="grid grid-cols-2 gap-2">
                <Input
                  name={`t${i}name`}
                  label={`Story ${i + 1}: name`}
                  defaultValue={t?.name}
                  maxLength={LIMITS.name}
                />
                <Input
                  name={`t${i}place`}
                  label={`Story ${i + 1}: city`}
                  defaultValue={t?.place}
                  maxLength={LIMITS.place}
                />
              </div>
            </div>
          );
        })}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>Search results</legend>
        <Input
          name="seoTitle"
          label="Page title in Google"
          defaultValue={content.seoTitle}
          maxLength={LIMITS.seoTitle}
          error={e.seoTitle}
        />
        <TextArea
          name="seoDescription"
          label="Description in Google"
          defaultValue={content.seoDescription}
          maxLength={LIMITS.seoDescription}
          error={e.seoDescription}
          rows={2}
        />
      </fieldset>

      <Checkbox
        name="published"
        label="Published (anyone with the link can see it)"
        defaultChecked={published}
      />
      <SubmitButton fullWidth>Save</SubmitButton>
    </form>
  );
}
