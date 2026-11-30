import type { ReactNode } from 'react';

import { AlertIcon, CheckIcon } from './icons';

type Tone = 'error' | 'success' | 'info';

const TONES: Record<Tone, { box: string; icon: string }> = {
  error: { box: 'bg-bad-soft text-bad-ink border-bad/25', icon: 'text-bad' },
  success: { box: 'bg-ok-soft text-ok-ink border-ok/25', icon: 'text-ok' },
  info: { box: 'bg-accent-soft text-accent-strong border-accent/20', icon: 'text-accent' },
};

export function Alert({
  tone = 'error',
  title,
  children,
}: {
  tone?: Tone;
  title?: string;
  children?: ReactNode;
}) {
  const styles = TONES[tone];

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex gap-2.5 rounded-field border px-3.5 py-3 text-[13px] font-medium leading-relaxed ${styles.box}`}
    >
      <span className={`mt-px shrink-0 ${styles.icon}`}>
        {tone === 'success' ? <CheckIcon size={17} /> : <AlertIcon size={17} />}
      </span>
      <div className="min-w-0">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children}
      </div>
    </div>
  );
}
