export const manilaToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
export const isId = (s: string) => /^[0-9a-f-]{36}$/.test(s);
