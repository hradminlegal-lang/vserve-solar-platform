/** Why a review waits for a person (docs/trust.md). Shared by company and technician reviews. */
export const FLAG_TEXT: Record<string, string> = {
  contact_or_link: 'contact details or a link',
  profanity: 'bad language',
  duplicate_text: 'same text as another review',
  new_account: 'account under 7 days old',
  open_dispute: 'a dispute on this project is open',
};
export const REVIEW_STATUS_TEXT = {
  pending: 'Being checked by VServe',
  published: 'Public',
  hidden: 'Removed by VServe',
} as const;
