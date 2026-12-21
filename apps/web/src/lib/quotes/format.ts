/** ₱12,345 from centavos (whole pesos; quotes show centavos only where they matter). */
export const peso = (centavos: number, cents = false) =>
  `₱${(centavos / 100).toLocaleString('en-PH', {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  })}`;
export const STATUS_LABEL = {
  draft: 'Draft',
  sent: 'Sent',
  accepted: 'Accepted',
  superseded: 'Replaced by a newer version',
  expired: 'Expired',
} as const;
export const dateManila = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T00:00:00+08:00` : iso).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
  });
