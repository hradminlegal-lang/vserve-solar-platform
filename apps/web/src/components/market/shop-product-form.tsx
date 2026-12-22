'use client';

import { Input, Select } from '@vserve/ui';
import { useState } from 'react';
import { addShopProductAction } from '@/lib/market/actions';
import { TextArea } from '../crm/lead/text-area';
import { ActionForm } from '../services/action-form';
import { SubmitButton } from '../submit-button';

const CATS = [
  { value: 'mounting', label: 'Mounting' },
  { value: 'cable', label: 'Cable' },
  { value: 'protection', label: 'Protection' },
  { value: 'kit', label: 'Kit' },
  { value: 'accessory', label: 'Accessory' },
];

/** Adds a mounting, cable, protection, kit or accessory product the company can then list. */
export function ShopProductForm({ slug }: { slug: string }) {
  return (
    <ActionForm action={addShopProductAction} hidden={{ slug }} label="Add a product">
      {(v) => <Fields key={JSON.stringify(v)} v={v} />}
    </ActionForm>
  );
}

function Fields({ v }: { v: Record<string, string> }) {
  const [cat, setCat] = useState(v.category ?? 'mounting');
  return (
    <div className="contents">
      <Select
        name="category"
        label="Category"
        defaultValue={cat}
        onChange={(e) => setCat(e.currentTarget.value)}
        options={CATS}
      />
      <Input name="brand" label="Brand" required maxLength={80} defaultValue={v.brand} />
      <Input name="model" label="Model" required maxLength={120} defaultValue={v.model} />
      {cat === 'mounting' ? (
        <>
          <Select
            name="roofType"
            label="Roof type"
            defaultValue={v.roofType ?? 'metal'}
            options={[
              { value: 'metal', label: 'Metal roof' },
              { value: 'tile', label: 'Tile roof' },
              { value: 'concrete', label: 'Concrete roof' },
              { value: 'ground', label: 'Ground mount' },
              { value: 'any', label: 'Any roof' },
            ]}
          />
          <Input name="material" label="Material" defaultValue={v.material} />
          <Input
            name="lengthM"
            label="Length (m, optional)"
            inputMode="decimal"
            defaultValue={v.lengthM}
          />
        </>
      ) : null}
      {cat === 'cable' ? (
        <>
          <Select
            name="cableType"
            label="Cable type"
            defaultValue={v.cableType ?? 'pv_dc'}
            options={[
              { value: 'pv_dc', label: 'PV (DC)' },
              { value: 'ac', label: 'AC' },
              { value: 'battery', label: 'Battery' },
              { value: 'earthing', label: 'Earthing' },
            ]}
          />
          <Input name="sizeMm2" label="Size (mm²)" inputMode="decimal" defaultValue={v.sizeMm2} />
          <Input
            name="lengthM"
            label="Length per item (m, optional)"
            inputMode="decimal"
            defaultValue={v.lengthM}
          />
        </>
      ) : null}
      {cat === 'protection' ? (
        <>
          <Select
            name="protectionType"
            label="Device"
            defaultValue={v.protectionType ?? 'dc_breaker'}
            options={[
              { value: 'dc_breaker', label: 'DC breaker' },
              { value: 'ac_breaker', label: 'AC breaker' },
              { value: 'fuse', label: 'Fuse' },
              { value: 'spd', label: 'Surge protection (SPD)' },
              { value: 'isolator', label: 'Isolator' },
              { value: 'rcd', label: 'RCD' },
            ]}
          />
          <Input name="ratingA" label="Rating (A)" inputMode="decimal" defaultValue={v.ratingA} />
          <Input
            name="voltageV"
            label="Voltage (V)"
            inputMode="decimal"
            defaultValue={v.voltageV}
          />
        </>
      ) : null}
      {cat === 'kit' ? (
        <>
          <Input name="kwp" label="System size (kWp)" inputMode="decimal" defaultValue={v.kwp} />
          <TextArea
            name="contents"
            label="What is in the kit"
            maxLength={1000}
            defaultValue={v.contents}
          />
        </>
      ) : null}
      {cat === 'accessory' ? (
        <TextArea
          name="description"
          label="Description"
          maxLength={500}
          defaultValue={v.description}
        />
      ) : null}
      <Input
        name="datasheetUrl"
        label="Datasheet link (https, optional)"
        type="url"
        defaultValue={v.datasheetUrl}
      />
      <SubmitButton variant="secondary">Add product</SubmitButton>
    </div>
  );
}
