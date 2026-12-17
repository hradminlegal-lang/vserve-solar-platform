'use client';

import { Button, ErrorState } from '@vserve/ui';

export default function DesignError({ reset }: { reset: () => void }) {
  return (
    <ErrorState
      title="Could not open the design"
      body="Your last autosave is kept. Check your connection and try again."
      action={
        <Button variant="secondary" onClick={reset}>
          Try again
        </Button>
      }
    />
  );
}
