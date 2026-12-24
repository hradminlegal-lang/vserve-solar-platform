'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

/** "Join or sign in" until the page sees a session cookie, so pages can stay static and fast. */
export function AccountLink() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => setSignedIn(/(^|; )sb-[^=]*auth-token/.test(document.cookie)), []);
  return (
    <Link
      href={signedIn ? '/me' : '/join'}
      className="inline-flex min-h-12 items-center rounded-[14px] whitespace-nowrap bg-navy px-4 font-bold text-navy-ink"
    >
      {signedIn ? 'My dashboard' : 'Join or sign in'}
    </Link>
  );
}
