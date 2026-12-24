/** Sample companies and products for showing the site before launch (supabase/demo). */
export const isDemo = (slug: string) => slug.startsWith('demo-');
/** Sample people. They deal only with sample companies, and real people only with real ones. */
export const isSamplePerson = (id: string) => id.startsWith('de000000-0000-4000-8000-');
