import type { TempCredentialResponse } from '@pm-desk/types';
import { useRef, useState } from 'react';

import { Alert } from './Alert';
import { CheckIcon, CopyIcon } from './icons';

/**
 * Shown once, right after an account is created or reset. The password is not
 * stored in readable form anywhere, so if this panel is dismissed without the
 * password being passed on, the only way forward is another reset.
 */
export function CredentialHandover({
  credential,
  intent,
  onDone,
}: {
  credential: TempCredentialResponse;
  /** Changes the wording — a reset is not a new account. */
  intent: 'created' | 'reset';
  onDone: () => void;
}) {
  /** `selected` is the fallback: the text is highlighted, ready for Ctrl+C. */
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'selected'>('idle');
  const code = useRef<HTMLElement>(null);

  /**
   * The Clipboard API is unavailable on insecure origins and can be refused
   * outright. Failing silently there leaves someone tapping a dead button, so
   * the fallback selects the password instead and says what to do next.
   */
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(credential.temporaryPassword);
      setCopyState('copied');
      window.setTimeout(() => setCopyState('idle'), 2500);
      return;
    } catch {
      // fall through
    }

    const node = code.current;
    const selection = window.getSelection();
    if (node && selection) {
      const range = document.createRange();
      range.selectNodeContents(node);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    setCopyState('selected');
  };

  return (
    <div className="space-y-4">
      <Alert
        tone="success"
        title={
          intent === 'created'
            ? `Login created for ${credential.user.name}`
            : `New password for ${credential.user.name}`
        }
      >
        {intent === 'created'
          ? 'Pass this password on now — it is shown only this once, and they will be asked to change it at first sign-in.'
          : 'Their old password no longer works and they have been signed out. Pass this on now — it is shown only this once.'}
      </Alert>

      <div className="space-y-3 rounded-field bg-canvas p-3.5">
        <div>
          <p className="label">Email</p>
          <p className="mt-1 break-all text-sm font-semibold">{credential.user.email}</p>
        </div>
        <div>
          <p className="label">Temporary password</p>
          <div className="mt-1 flex items-center gap-2">
            <code
              ref={code}
              className="tnum flex-1 break-all rounded-chip bg-surface px-3 py-2.5 text-sm font-semibold tracking-wide"
            >
              {credential.temporaryPassword}
            </code>
            <button
              type="button"
              onClick={() => void copy()}
              className={`btn shrink-0 gap-1.5 px-3 ${
                copyState === 'copied'
                  ? 'bg-ok-soft text-ok-ink'
                  : 'border border-field bg-surface text-ink hover:bg-canvas'
              }`}
            >
              {copyState === 'copied' ? <CheckIcon size={17} /> : <CopyIcon size={17} />}
              <span className="text-xs font-semibold">
                {copyState === 'copied' ? 'Copied' : 'Copy'}
              </span>
            </button>
          </div>
          <p
            aria-live="polite"
            className={`mt-1.5 text-[12px] font-medium ${
              copyState === 'idle' ? 'sr-only' : 'text-muted'
            }`}
          >
            {copyState === 'copied'
              ? 'Copied to the clipboard.'
              : copyState === 'selected'
                ? 'Your browser blocked the clipboard — the password is selected, press Ctrl+C.'
                : ''}
          </p>
        </div>
      </div>

      <button type="button" onClick={onDone} className="btn-primary w-full">
        I have passed it on
      </button>
    </div>
  );
}
