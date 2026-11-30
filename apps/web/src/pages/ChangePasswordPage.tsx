import { PASSWORD_MIN_LENGTH } from '@pm-desk/types';
import { useState } from 'react';

import { Alert } from '../components/Alert';
import { PasswordInput } from '../components/PasswordInput';
import { Spinner } from '../components/Spinner';
import { KeyIcon } from '../components/icons';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

/**
 * Shown while `mustChangePassword` is set. The API blocks every other route in
 * that state, so this is not a suggestion the user can route around.
 */
export function ChangePasswordPage() {
  const { user, changePassword, logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const tooShort = newPassword.length > 0 && newPassword.length < PASSWORD_MIN_LENGTH;
  const mismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (newPassword !== confirmPassword) {
      setError('The two new passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : 'Could not reach the server. Try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col px-5 py-10 sm:items-center sm:justify-center">
      <div className="w-full sm:max-w-sm">
        <div className="mb-6 flex items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-field bg-accent-soft text-accent">
            <KeyIcon size={19} />
          </span>
          <div>
            <h1 className="text-lg font-bold -tracking-[0.4px]">Set your password</h1>
            <p className="mt-1 text-[13px] font-medium text-muted">
              {user?.name}, your account was created with a temporary password.
              Choose your own before you carry on.
            </p>
          </div>
        </div>

        <form onSubmit={submit} className="card space-y-4 p-5" noValidate>
          {error ? <Alert tone="error">{error}</Alert> : null}

          <div>
            <label htmlFor="current" className="label">
              Temporary password
            </label>
            <PasswordInput
              id="current"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              className="mt-1.5"
            />
          </div>

          <div>
            <label htmlFor="next" className="label">
              New password
            </label>
            <PasswordInput
              id="next"
              autoComplete="new-password"
              required
              minLength={PASSWORD_MIN_LENGTH}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              aria-describedby="next-hint"
              className="mt-1.5"
            />
            <p
              id="next-hint"
              className={`mt-1.5 text-[11px] font-medium ${tooShort ? 'text-bad-ink' : 'text-muted'}`}
            >
              At least {PASSWORD_MIN_LENGTH} characters.
            </p>
          </div>

          <div>
            <label htmlFor="confirm" className="label">
              Repeat new password
            </label>
            <PasswordInput
              id="confirm"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="mt-1.5"
            />
            {mismatch ? (
              <p className="mt-1.5 text-[11px] font-medium text-bad-ink">
                These do not match.
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={busy || tooShort || mismatch || newPassword.length === 0}
            className="btn-primary w-full"
          >
            {busy ? <Spinner /> : null}
            {busy ? 'Saving' : 'Save and continue'}
          </button>
        </form>

        <button
          type="button"
          onClick={() => void logout()}
          className="btn-ghost mt-3 w-full"
        >
          Sign out instead
        </button>
      </div>
    </div>
  );
}
