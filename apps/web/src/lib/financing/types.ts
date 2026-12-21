import { z } from 'zod';

export const PRODUCT_TYPES = {
  government_fund: 'Government fund loan',
  green_solar: 'Bank solar or green loan',
  housing_top_up: 'Housing loan top-up',
  home_improvement: 'Home improvement loan',
  personal: 'Personal loan',
  salary: 'Salary loan',
} as const;
export type ProductType = keyof typeof PRODUCT_TYPES;

export const BORROWER_TYPES = {
  employed: 'Employed',
  self_employed: 'Self-employed',
  ofw: 'OFW',
  business: 'Business owner',
} as const;
export type BorrowerType = keyof typeof BORROWER_TYPES;

export const INCOME_RANGES = {
  under_20k: 'Under ₱20,000 a month',
  '20k_40k': '₱20,000 to ₱40,000 a month',
  '40k_70k': '₱40,000 to ₱70,000 a month',
  '70k_100k': '₱70,000 to ₱100,000 a month',
  '100k_plus': 'Over ₱100,000 a month',
} as const;
export type IncomeRange = keyof typeof INCOME_RANGES;

export const LOAN_STATUS = {
  submitted: 'With VServe',
  sent: 'Sent to the lender',
  contacted: 'Lender contacted you',
  approved: 'Approved by the lender',
  declined: 'Not approved',
  withdrawn: 'Closed',
} as const;
export type LoanStatus = keyof typeof LOAN_STATUS;
export const PENDING: LoanStatus[] = ['submitted', 'sent', 'contacted'];
/** Next statuses an admin may set (mirrors admin_set_loan_status). */
export const NEXT_STATUS: Record<LoanStatus, LoanStatus[]> = {
  submitted: ['sent', 'withdrawn'],
  sent: ['contacted', 'approved', 'declined', 'withdrawn'],
  contacted: ['approved', 'declined', 'withdrawn'],
  approved: [],
  declined: [],
  withdrawn: [],
};

/** Days after which a product is hidden until re-checked (settings `loans.stale_days`). */
export const STALE_DAYS = 60;

export interface LenderProduct {
  id: string;
  lender: string;
  productName: string;
  productType: ProductType;
  annualRatePct: number;
  rateType: 'fixed' | 'variable';
  fixedYears: number | null;
  termYears: number[];
  minLoanCentavos: number;
  maxLoanCentavos: number;
  minDownPct: number;
  feesPct: number;
  borrowerTypes: BorrowerType[];
  requiredDocuments: string[];
  membershipRequired: string | null;
  sourceUrl: string;
  checkedOn: string;
  active: boolean;
  referralFeeNote: string | null;
  adminNote: string | null;
  lenderContact: string | null;
}

const list = (max: number) => z.array(z.string().trim().min(1).max(max)).max(20);
export const ProductInputSchema = z
  .object({
    lender: z.string().trim().min(2, 'Enter the lender.').max(120),
    productName: z.string().trim().min(2, 'Enter the product name.').max(120),
    productType: z.enum(Object.keys(PRODUCT_TYPES) as [ProductType, ...ProductType[]]),
    annualRatePct: z.number({ message: 'Enter the yearly rate.' }).min(0).max(100),
    rateType: z.enum(['fixed', 'variable']),
    fixedYears: z.number().int().min(1).max(40).nullable(),
    termYears: z
      .array(z.number().int().min(1).max(40))
      .min(1, 'Enter at least one term in years.')
      .max(10),
    minLoanCentavos: z.number().int().min(0),
    maxLoanCentavos: z.number().int().min(1, 'Enter the maximum loan.'),
    minDownPct: z.number().min(0).max(100),
    feesPct: z.number().min(0).max(100),
    borrowerTypes: z.array(z.enum(['employed', 'self_employed', 'ofw', 'business'])),
    requiredDocuments: list(120),
    membershipRequired: z.string().trim().max(200).nullable(),
    sourceUrl: z
      .string()
      .trim()
      .regex(
        /^https:\/\/\S+$/,
        'The source must be an https link to the lender’s published terms.',
      ),
    checkedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date you checked the terms.'),
    active: z.boolean(),
    referralFeeNote: z.string().trim().max(300).nullable(),
    adminNote: z.string().trim().max(1000).nullable(),
    lenderContact: z.string().trim().max(300).nullable(),
  })
  .refine((p) => p.maxLoanCentavos >= p.minLoanCentavos, {
    message: 'The maximum loan must be at least the minimum.',
    path: ['maxLoanCentavos'],
  });
export type ProductInput = z.infer<typeof ProductInputSchema>;

export const ApplicationInputSchema = z.object({
  productId: z.string().uuid(),
  priceCentavos: z.number().int().positive('Enter the system price.').max(10_000_000_000),
  termYears: z.number().int().min(1).max(40),
  proposalId: z.string().uuid().nullable(),
  option: z.number().int().min(1).max(10).nullable(),
  employmentType: z.enum(['employed', 'self_employed', 'ofw', 'business'], {
    message: 'Choose your type of work.',
  }),
  incomeRange: z.enum(['under_20k', '20k_40k', '40k_70k', '70k_100k', '100k_plus'], {
    message: 'Choose your income range.',
  }),
  incomeCentavos: z.number().int().min(0).nullable(),
  debtsCentavos: z.number().int().min(0).nullable(),
  membership: z.string().trim().max(200).nullable(),
  documents: z.array(z.string().max(120)).max(20),
  consent: z.literal(true, { message: 'Tick the consent box to send your application.' }),
});
export type ApplicationInput = z.infer<typeof ApplicationInputSchema>;

export interface LoanApplication {
  id: string;
  lender: string;
  productName: string;
  annualRatePct: number;
  checkedOn: string;
  sourceUrl: string;
  proposalId: string | null;
  priceCentavos: number;
  downCentavos: number;
  loanCentavos: number;
  termYears: number;
  monthlyPaymentCentavos: number;
  employmentType: BorrowerType;
  documentsReady: string[];
  incomeRange: IncomeRange | null;
  incomeCentavos: number | null;
  debtsCentavos: number | null;
  membership: string | null;
  status: LoanStatus;
  statusNote: string | null;
  statusChangedAt: string;
  proceedWithoutLoan: boolean;
  purged: boolean;
  createdAt: string;
}

export interface AdminApplication {
  id: string;
  customer: string;
  lender: string;
  productName: string;
  loanCentavos: number;
  termYears: number;
  status: LoanStatus;
  statusChangedAt: string;
  createdAt: string;
  hasLead: boolean;
}

export interface LoanPackage {
  id: string;
  status: LoanStatus;
  statusNote: string | null;
  createdAt: string;
  consentAt: string;
  purged: boolean;
  contact: { name: string | null; phone: string | null; email: string | null };
  property: {
    address: string | null;
    barangay: string | null;
    city: string | null;
    province: string | null;
    propertyType: string | null;
  };
  lender: string;
  productName: string;
  annualRatePct: number;
  checkedOn: string;
  sourceUrl: string;
  requiredDocuments: string[];
  lenderContact: string | null;
  priceCentavos: number;
  downCentavos: number;
  loanCentavos: number;
  termYears: number;
  monthlyPaymentCentavos: number;
  employmentType: BorrowerType;
  documentsReady: string[];
  incomeRange: IncomeRange | null;
  incomeCentavos: number | null;
  debtsCentavos: number | null;
  membership: string | null;
  company: string | null;
}

export interface LeadLoan {
  id: string;
  lender: string;
  productName: string;
  status: LoanStatus;
  statusChangedAt: string;
  proceedWithoutLoan: boolean;
}
