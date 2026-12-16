import { redirect } from 'next/navigation';

/** Leads live on the pipeline board; each card opens its lead. */
export default async function LeadsIndex({ params }: { params: Promise<{ company: string }> }) {
  const { company } = await params;
  redirect(`/w/${company}/pipeline`);
}
