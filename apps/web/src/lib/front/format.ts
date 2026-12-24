/** Short number formats for estimates. Shared by server pages and the slider. */
export const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-PH')}`;
export const one = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-PH');
export const years = (a: number | null, b: number | null, sep = '–') =>
  a === null || b === null ? '–' : `${one(a)}${sep}${one(b)}`;
