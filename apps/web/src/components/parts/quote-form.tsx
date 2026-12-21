'use client';

import { Checkbox, Input } from '@vserve/ui';
import { TextArea } from '@/components/crm/lead/text-area';
import { ActionForm } from '@/components/services/action-form';
import { SubmitButton } from '@/components/submit-button';
import { submitQuoteAction } from '@/lib/parts/actions';
import { POLICY_TEXT, type RfqLine, type SupplierQuote } from '@/lib/parts/types';

const pesos = (c: number | null | undefined) =>
  c === null || c === undefined ? '' : String(c / 100);

/** Line-by-line prices. Leave a price empty for lines you do not offer. */
export function QuoteForm({
  company,
  inviteId,
  lines,
  quote,
  today,
}: {
  company: string;
  inviteId: string;
  lines: RfqLine[];
  quote: SupplierQuote | null;
  today: string;
}) {
  const ql = new Map(quote?.lines.map((l) => [l.rfqLineId, l]));
  const plus7 = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return (
    <ActionForm action={submitQuoteAction} hidden={{ company, inviteId }} label="Your prices">
      {(v) => {
        const val = (k: string, d: string) => v[k] ?? d;
        const on = (k: string, d: boolean) => (Object.keys(v).length ? v[k] === 'on' : d);
        return (
          <>
            {lines.map((l) => {
              const q = ql.get(l.id);
              return (
                <fieldset
                  key={l.id}
                  className="flex flex-col gap-2 rounded-[10px] border border-line p-3"
                >
                  <legend className="px-1 font-bold">
                    {l.position}. {l.item}
                    {l.brand ? ` (${l.brand})` : ''}: {l.qty} {l.unit}
                  </legend>
                  <p className="text-xs text-muted">
                    Alternatives: {POLICY_TEXT[l.alternativesPolicy]}
                    {l.allowedModels ? `: ${l.allowedModels}` : ''}
                  </p>
                  <input type="hidden" name="lineId" value={l.id} />
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <Input
                      key={`p-${val(`price:${l.id}`, '')}`}
                      name={`price:${l.id}`}
                      label={`Unit price, line ${l.position} (₱, empty if not offered)`}
                      inputMode="decimal"
                      defaultValue={val(`price:${l.id}`, pesos(q?.unitPriceCentavos))}
                    />
                    <Input
                      key={`q-${val(`qty:${l.id}`, '')}`}
                      name={`qty:${l.id}`}
                      label="In stock now"
                      inputMode="decimal"
                      defaultValue={val(`qty:${l.id}`, q ? String(q.qtyAvailable) : '')}
                    />
                    <Input
                      key={`l-${val(`lead:${l.id}`, '')}`}
                      name={`lead:${l.id}`}
                      label="Lead time if short (days)"
                      inputMode="numeric"
                      defaultValue={val(`lead:${l.id}`, q?.leadTimeDays?.toString() ?? '')}
                    />
                  </div>
                  <Input
                    key={`a-${val(`alt:${l.id}`, '')}`}
                    name={`alt:${l.id}`}
                    label="Alternative offered (model and key specs, optional)"
                    defaultValue={val(`alt:${l.id}`, q?.alternative ?? '')}
                  />
                  <Checkbox
                    key={`s-${String(on(`specs:${l.id}`, q?.alternativeChangesSpecs ?? false))}`}
                    name={`specs:${l.id}`}
                    label="The alternative has different electrical specs"
                    defaultChecked={on(`specs:${l.id}`, q?.alternativeChangesSpecs ?? false)}
                  />
                  <Checkbox
                    key={`c-${String(on(`auth:${l.id}`, q?.authorised ?? false))}`}
                    name={`auth:${l.id}`}
                    label="We are an authorised distributor for this brand"
                    defaultChecked={on(`auth:${l.id}`, q?.authorised ?? false)}
                  />
                  <Input
                    key={`w-${val(`warranty:${l.id}`, '')}`}
                    name={`warranty:${l.id}`}
                    label="Warranty terms (optional)"
                    defaultValue={val(`warranty:${l.id}`, q?.warrantyTerms ?? '')}
                  />
                </fieldset>
              );
            })}
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                key={`f-${val('deliveryFee', '')}`}
                name="deliveryFee"
                label="Delivery fee (₱)"
                inputMode="decimal"
                defaultValue={val('deliveryFee', pesos(quote?.deliveryFeeCentavos ?? 0))}
              />
              <Input
                key={`dd-${val('deliveryDate', '')}`}
                name="deliveryDate"
                type="date"
                min={today}
                label="Delivery date"
                defaultValue={val('deliveryDate', quote?.deliveryDate ?? '')}
                required
              />
              <Input
                key={`vu-${val('validUntil', '')}`}
                name="validUntil"
                type="date"
                min={today}
                label="Prices valid until"
                defaultValue={val('validUntil', quote?.validUntil ?? plus7)}
                required
              />
            </div>
            <TextArea
              key={`n-${val('notes', '')}`}
              name="notes"
              label="Notes for the buyer (optional)"
              maxLength={2000}
              defaultValue={val('notes', quote?.notes ?? '')}
            />
            <SubmitButton>{quote ? 'Update prices' : 'Send prices'}</SubmitButton>
          </>
        );
      }}
    </ActionForm>
  );
}
