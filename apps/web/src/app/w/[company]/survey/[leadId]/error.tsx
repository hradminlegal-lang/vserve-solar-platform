'use client';

import { Button, ErrorState } from '@vserve/ui';

export default function SurveyError({ reset }: { reset: () => void }) {
  return (
    <ErrorState
      title="Could not open the survey"
      body="If you are offline, open the survey once with a connection first. Anything you entered is still saved on this phone."
      action={
        <Button variant="secondary" onClick={reset}>
          Try again
        </Button>
      }
    />
  );
}
