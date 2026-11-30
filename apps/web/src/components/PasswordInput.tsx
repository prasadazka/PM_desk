import { useState, type InputHTMLAttributes } from 'react';

import { EyeIcon, EyeOffIcon } from './icons';

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  /** Layout classes for the wrapper — spacing belongs on the box, not the input. */
  className?: string;
};

/**
 * A password field with a show/hide toggle.
 *
 * Temporary passwords here are 14 random characters handed over by phone or
 * pasted from a message, so being able to see what was typed matters more than
 * the usual argument against revealing a password.
 *
 * The toggle is a real `<button type="button">` — it must not submit the form —
 * and it reports its state through `aria-pressed`, so a screen reader announces
 * whether the password is currently visible.
 */
export function PasswordInput({ className = '', ...rest }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    // `className` lands here so the toggle, positioned against this box, stays
    // centred on the input however the caller spaces the field.
    <div className={`relative ${className}`}>
      <input
        {...rest}
        type={visible ? 'text' : 'password'}
        // Room on the right so a long value never runs under the button.
        className="input pr-12"
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        className="absolute right-0 top-0 flex h-tap w-tap items-center justify-center
                   rounded-field text-muted hover:text-ink"
      >
        {visible ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
      </button>
    </div>
  );
}
