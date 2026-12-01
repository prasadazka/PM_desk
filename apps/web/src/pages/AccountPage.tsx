import { PASSWORD_MIN_LENGTH, ROLE_LABELS } from '@pm-desk/types';
import { useState } from 'react';

import { Link } from 'react-router-dom';

import { Alert } from '../components/Alert';
import { PageHeader } from '../components/AppShell';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PasswordInput } from '../components/PasswordInput';
import { RoleBadge } from '../components/RoleBadge';
import { Spinner } from '../components/Spinner';
import { SignOutIcon } from '../components/icons';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

/**
 * Where anyone already signed in changes their own password.
 *
 * The forced-change screen only exists for accounts still on a temporary
 * password, so without this an admin had no way to rotate their own — they
 * would have had to ask another admin to reset it for them.
 */
export function AccountPage() {
  const { user, changePassword, can, logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [busy, setBusy] = useState(false);

  const tooShort = newPassword.length > 0 && newPassword.length < PASSWORD_MIN_LENGTH;
  const mismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setDone(false);

    if (newPassword !== confirmPassword) {
      setError('The two new passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setDone(true);
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : 'Could not reach the server. Try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Your account" subtitle={user?.email} />

      <div className="max-w-xl space-y-4 px-4 pt-4 lg:px-6">
        <section className="card p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[15px] font-semibold -tracking-[0.2px]">{user?.name}</span>
            {user ? <RoleBadge role={user.role} /> : null}
          </div>
          <p className="mt-1.5 text-xs font-medium text-muted">
            {user?.designation ?? 'No designation'}
            {user && user.teams.length > 0
              ? ` · ${user.teams.map((team) => team.name).join(', ')}`
              : ''}
          </p>
          <p className="mt-2.5 text-[12px] font-medium text-muted">
            Your role is {user ? ROLE_LABELS[user.role] : ''}. Only an admin can change it.
          </p>
        </section>

        {/* The phone tab bar only holds the main few, so the rest live here. */}
        <section className="card p-4 lg:hidden">
          <h2 className="text-[12px] font-bold uppercase tracking-[0.6px] text-muted">
            Elsewhere
          </h2>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {can('budget.view') ? (
              <Link to="/budget" className="btn-secondary h-10 px-3 text-xs">
                Budget
              </Link>
            ) : null}
            {can('amc.read') ? (
              <Link to="/maintenance" className="btn-secondary h-10 px-3 text-xs">
                Maintenance
              </Link>
            ) : null}
            {can('client.read') ? (
              <Link to="/clients" className="btn-secondary h-10 px-3 text-xs">
                Clients
              </Link>
            ) : null}
            {can('user.read') ? (
              <Link to="/people" className="btn-secondary h-10 px-3 text-xs">
                People
              </Link>
            ) : null}
            {can('team.read') ? (
              <Link to="/teams" className="btn-secondary h-10 px-3 text-xs">
                Teams
              </Link>
            ) : null}
          </div>
        </section>

        <form onSubmit={submit} className="card space-y-4 p-4" noValidate>
          <h2 className="text-[12px] font-bold uppercase tracking-[0.6px] text-muted">
            Change your password
          </h2>

          {error ? <Alert tone="error">{error}</Alert> : null}
          {done ? (
            <Alert tone="success">
              Password changed. Your other devices have been signed out.
            </Alert>
          ) : null}

          <div>
            <label htmlFor="acc-current" className="label">
              Current password
            </label>
            <PasswordInput
              id="acc-current"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              className="mt-1.5"
            />
          </div>

          <div>
            <label htmlFor="acc-next" className="label">
              New password
            </label>
            <PasswordInput
              id="acc-next"
              autoComplete="new-password"
              required
              minLength={PASSWORD_MIN_LENGTH}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              aria-describedby="acc-next-hint"
              className="mt-1.5"
            />
            <p
              id="acc-next-hint"
              className={`mt-1.5 text-[12px] font-medium ${tooShort ? 'text-bad-ink' : 'text-muted'}`}
            >
              At least {PASSWORD_MIN_LENGTH} characters, and not one you have used here before.
            </p>
          </div>

          <div>
            <label htmlFor="acc-confirm" className="label">
              Repeat new password
            </label>
            <PasswordInput
              id="acc-confirm"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="mt-1.5"
            />
            {mismatch ? (
              <p className="mt-1.5 text-[12px] font-medium text-bad-ink">These do not match.</p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={busy || tooShort || mismatch || newPassword.length === 0}
            className="btn-primary w-full sm:w-auto"
          >
            {busy ? <Spinner /> : null}
            {busy ? 'Saving' : 'Change password'}
          </button>
        </form>

        {/* The way out on a phone. It used to sit in the header beside the
            bell, the same size and with no confirmation, so a thumb could
            end the session by accident. Here it is deliberate. */}
        <section className="card p-4">
          <h2 className="text-[12px] font-bold uppercase tracking-[0.6px] text-muted">
            This device
          </h2>
          <p className="mt-2 text-[12px] font-medium text-muted">
            Signing out ends this session on this device only. Anywhere else you
            are signed in stays signed in.
          </p>
          <button
            type="button"
            onClick={() => setSigningOut(true)}
            className="btn-secondary mt-3 w-full sm:w-auto"
          >
            <SignOutIcon size={16} />
            Sign out
          </button>
        </section>
      </div>

      <ConfirmDialog
        open={signingOut}
        title="Sign out?"
        description="You will need your password to get back in."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        onConfirm={() => void logout()}
        onCancel={() => setSigningOut(false)}
      />
    </>
  );
}
