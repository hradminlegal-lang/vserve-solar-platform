import { permanentRedirect } from 'next/navigation';

/** The company list is part of the marketplace now. Old links and bookmarks still work. */
export default function CompaniesPage() {
  permanentRedirect('/market?show=installers');
}
