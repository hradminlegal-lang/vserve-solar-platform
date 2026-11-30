'use client';

import { Button, type ButtonProps } from '@vserve/ui';
import { useFormStatus } from 'react-dom';

/** Submit button that shows a spinner while its form's server action runs. */
export function SubmitButton(props: Omit<ButtonProps, 'type' | 'loading'>) {
  const { pending } = useFormStatus();
  return <Button {...props} type="submit" loading={pending} />;
}
