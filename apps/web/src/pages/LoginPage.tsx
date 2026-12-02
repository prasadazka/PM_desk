import { useState } from 'react';

import { Alert } from '../components/Alert';
import { Logo } from '../components/Logo';
import { PasswordInput } from '../components/PasswordInput';
import { Spinner } from '../components/Spinner';
import { LockIcon } from '../components/icons';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(email.trim(), password);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : 'Could not reach the server. Check your connection.',
      );
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col px-5 py-10 sm:items-center sm:justify-center">
      <div className="w-full sm:max-w-sm">
        <div className="mb-7">
          <Logo />
          {/* The company name is in the mark above, so the line below names the
              product and what it does, rather than saying AZKASHINE twice. */}
          <p className="mt-4 font-display text-2xl font-bold -tracking-[0.6px]">PM Desk</p>
          <p className="mt-1.5 text-[13px] font-medium text-muted">
            Delivery and maintenance tracker
          </p>
        </div>

        <form onSubmit={submit} className="card space-y-4 p-5" noValidate>
          {error ? <Alert tone="error">{error}</Alert> : null}

          <div>
            <label htmlFor="email" className="label">
              Work email
            </label>
            <input
              id="email"
              type="email"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="input mt-1.5"
              placeholder="you@azkashine.com"
            />
          </div>

          <div>
            <label htmlFor="password" className="label">
              Password
            </label>
            <PasswordInput
              id="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1.5"
            />
          </div>

          <button type="submit" disabled={busy} className="btn-primary w-full">
            {busy ? <Spinner /> : null}
            {busy ? 'Signing in' : 'Sign in'}
          </button>
        </form>

        {/* No signup link, because there is no signup. Said plainly so nobody
            goes looking for one. */}
        <p className="mt-5 flex items-start gap-2 px-1 text-[12px] font-medium leading-relaxed text-muted">
          <span className="mt-px shrink-0">
            <LockIcon size={15} />
          </span>
          Accounts are created by an admin or your project manager. If you cannot
          get in, ask them to reset your password — there is no self-service
          signup or reset.
        </p>
      </div>
    </div>
  );
}
