import { z } from 'zod';
import type { Category } from '../catalog/specs';

export interface Seller {
  id: string;
  name: string;
  slug: string;
  level: string;
  rating: number | null;
  reviews: number;
}

export interface Tier {
  minQty: number;
  priceCentavos: number;
}

/** One listing as the shop shows it. */
export interface MarketListing {
  listingId: string;
  productId: string;
  category: Category;
  brand: string;
  model: string;
  specs: Record<string, unknown>;
  datasheetUrl: string | null;
  certifications: string[];
  priceCentavos: number;
  tiers: Tier[];
  stock: number;
  leadTimeDays: number;
  warrantyYears: number | null;
  shipsFrom: string;
  returnsPolicy: string;
  seller: Seller;
  /** Display only ("Sold by VServe"); never passed to ranking. */
  soldByVserve: boolean;
  updatedAt: string;
  /** Flat delivery fee per order from this seller (the highest of the seller's items in a cart). */
  deliveryFeeCentavos: number;
  pickupOk: boolean;
}

/** A company's own listing in the workspace store (active or paused). */
export interface MyListing {
  id: string;
  productId: string;
  category: Category;
  brand: string;
  model: string;
  priceCentavos: number;
  tiers: Tier[];
  stock: number;
  leadTimeDays: number;
  warrantyYears: number | null;
  shipsFrom: string;
  returnsPolicy: string;
  active: boolean;
  updatedAt: string;
  deliveryFeeCentavos: number;
  pickupOk: boolean;
}

export interface CatalogProduct {
  id: string;
  companyId: string | null;
  category: Category;
  brand: string;
  model: string;
  specs: Record<string, unknown>;
  datasheetUrl: string | null;
}

export const SORTS = {
  best: 'Best match',
  price: 'Lowest price',
  unit: 'Lowest ₱/W or ₱/kWh',
  lead: 'Fastest delivery',
  rating: 'Seller rating',
} as const;
export type SortKey = keyof typeof SORTS;

export const ListingInputSchema = z
  .object({
    productId: z.string().uuid({ message: 'Choose a product.' }),
    priceCentavos: z.number().int().positive('Enter the price.').max(100_000_000_000),
    tiers: z
      .array(
        z.object({ minQty: z.number().int().min(2), priceCentavos: z.number().int().positive() }),
      )
      .max(5),
    stock: z.number().int().min(0).max(1_000_000),
    leadTimeDays: z.number().int().min(0).max(180),
    warrantyYears: z.number().min(0).max(40).nullable(),
    shipsFrom: z.string().trim().min(2, 'Enter where it ships from.').max(120),
    returnsPolicy: z
      .string()
      .trim()
      .min(20, 'Write your returns policy (at least 20 characters).')
      .max(2000),
    active: z.boolean(),
    deliveryFeeCentavos: z.number().int().min(0).max(10_000_000),
    pickupOk: z.boolean(),
  })
  .superRefine((v, ctx) => {
    let prev: { minQty: number; priceCentavos: number } | null = null;
    for (const t of v.tiers) {
      if (
        t.priceCentavos >= v.priceCentavos ||
        (prev && (t.minQty <= prev.minQty || t.priceCentavos >= prev.priceCentavos))
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['tiers'],
          message:
            'Quantity prices must go up in quantity and down in price, and stay below the unit price.',
        });
        return;
      }
      prev = t;
    }
  });
export type ListingInput = z.infer<typeof ListingInputSchema>;
