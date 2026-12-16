'use client';

import { Button, ErrorState } from '@vserve/ui';

export default function LeadError({ reset }: { reset: () => void }) {
  return (
    <ErrorState
      title="Could not load this lead"
      body="Check your connection and try again."
      action={
        <Button variant="secondary" onClick={reset}>
          Try again
        </Button>
      }
    />
  );
}
