import type {
  MaintenanceCheckSummary,
  MaintenanceContractSummary,
  ProjectSummary,
} from '@pm-desk/types';
import {
  CHECK_KINDS,
  CHECK_KIND_LABELS,
  CONTRACT_STATE_LABELS,
  type BundleState,
  type CheckKind,
  type ContractState,
  formatMinor,
  formatMinutes,
} from '@pm-desk/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { Alert } from '../components/Alert';
import { PageHeader } from '../components/AppShell';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Sheet } from '../components/Sheet';
import { Spinner } from '../components/Spinner';
import { CheckIcon, PlusIcon } from '../components/icons';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDay } from '../lib/format';

const STATE_TONES: Record<ContractState, string> = {
  UPCOMING: 'bg-accent-soft text-accent-strong',
  ACTIVE: 'bg-ok-soft text-ok-ink',
  DUE_RENEWAL: 'bg-warn-soft text-warn-ink',
  EXPIRED: 'bg-bad-soft text-bad-ink',
};

const BUNDLE_FILL: Record<BundleState, string> = {
  HEALTHY: 'bg-ok',
  TIGHT: 'bg-warn',
  EXHAUSTED: 'bg-bad',
};

export function MaintenancePage() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<MaintenanceContractSummary | 'new' | null>(null);
  const [addingCheck, setAddingCheck] = useState(false);
  const [renewing, setRenewing] = useState<MaintenanceContractSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const bucket = params.get('bucket') ?? 'live';

  const contracts = useQuery({
    queryKey: ['contracts', bucket],
    queryFn: () => api<MaintenanceContractSummary[]>(`/maintenance/contracts?bucket=${bucket}`),
  });
  const checks = useQuery({
    queryKey: ['checks'],
    queryFn: () => api<MaintenanceCheckSummary[]>('/maintenance/checks'),
  });

  const refresh = () => {
    // Clearing here means a stale complaint about one action does not outlive
    // the next one that worked.
    setError(null);
    void queryClient.invalidateQueries({ queryKey: ['contracts'] });
    void queryClient.invalidateQueries({ queryKey: ['checks'] });
  };

  const complete = useMutation({
    mutationFn: (id: string) =>
      api<MaintenanceCheckSummary>(`/maintenance/checks/${id}/complete`, {
        method: 'POST',
        body: {},
      }),
    onSuccess: refresh,
    onError: (cause) => setError(describe(cause)),
  });

  const [removing, setRemoving] = useState<MaintenanceContractSummary | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) =>
      api<void>(`/maintenance/contracts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setRemoving(null);
      refresh();
    },
    onError: (cause) => {
      setRemoving(null);
      setError(describe(cause));
    },
  });

  const renew = useMutation({
    mutationFn: (id: string) =>
      api<MaintenanceContractSummary>(`/maintenance/contracts/${id}/renew`, {
        method: 'POST',
      }),
    onSuccess: () => {
      setRenewing(null);
      refresh();
    },
    onError: (cause) => {
      setRenewing(null);
      setError(describe(cause));
    },
  });

  const overdueChecks = (checks.data ?? []).filter((check) => check.isOverdue);
  const soonChecks = (checks.data ?? []).filter((check) => !check.isOverdue && check.isDueSoon);
  const dueRenewal = (contracts.data ?? []).filter((c) => c.state === 'DUE_RENEWAL');

  return (
    <>
      <PageHeader
        title="Maintenance"
        subtitle={
          contracts.isSuccess
            ? `${contracts.data.length} contract${contracts.data.length === 1 ? '' : 's'} · ${dueRenewal.length} due renewal · ${overdueChecks.length} check${overdueChecks.length === 1 ? '' : 's'} overdue`
            : undefined
        }
        action={
          can('amc.manage') ? (
            <button
              type="button"
              onClick={() => setEditing('new')}
              className="btn-primary hidden lg:inline-flex"
            >
              <PlusIcon size={18} />
              New contract
            </button>
          ) : undefined
        }
      />

      <div className="space-y-4 px-4 pt-4 lg:px-6">
        {error ? <Alert tone="error">{error}</Alert> : null}

        <div className="flex gap-1.5" role="group" aria-label="Filter contracts">
          {['live', 'expired', 'all'].map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => {
                const next = new URLSearchParams(params);
                if (option === 'live') next.delete('bucket');
                else next.set('bucket', option);
                setParams(next, { replace: true });
              }}
              aria-pressed={bucket === option}
              className={`h-tap rounded-field px-3.5 text-xs font-semibold capitalize ${
                bucket === option
                  ? 'bg-ink text-white'
                  : 'border border-line bg-surface text-muted'
              }`}
            >
              {option}
            </button>
          ))}
        </div>

        {contracts.isPending ? (
          <div className="flex justify-center py-12 text-muted">
            <Spinner className="h-5 w-5" />
          </div>
        ) : null}
        {contracts.isError ? <Alert tone="error">{describe(contracts.error)}</Alert> : null}
        {contracts.isSuccess && contracts.data.length === 0 ? (
          <p className="py-8 text-center text-sm font-medium text-muted">
            No maintenance contracts {bucket === 'live' ? 'running' : 'here'}.
          </p>
        ) : null}

        <div className="grid gap-2.5 lg:grid-cols-2">
          {(contracts.data ?? []).map((contract) => (
            <article key={contract.id} className="card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`chip ${STATE_TONES[contract.state]}`}>
                  {CONTRACT_STATE_LABELS[contract.state]}
                </span>
                {contract.autoRenew ? (
                  <span className="chip bg-hold-soft text-hold-ink">Auto-renews</span>
                ) : null}
                <span className="ml-auto text-[11px] font-medium text-muted">
                  {contract.daysToRenewal >= 0
                    ? `${contract.daysToRenewal}d to renewal`
                    : `ended ${-contract.daysToRenewal}d ago`}
                </span>
              </div>

              <h2 className="mt-2 text-[15px] font-semibold -tracking-[0.2px]">
                {contract.client.name} · {contract.label}
              </h2>
              <p className="mt-0.5 text-[11px] font-medium text-muted">
                <Link to={`/projects/${contract.project.id}`} className="text-accent hover:underline">
                  {contract.project.code}
                </Link>{' '}
                · {formatDay(contract.periodStart)} to {formatDay(contract.periodEnd)}
              </p>

              {/* The number the renewal conversation turns on. */}
              <div className="mt-3">
                <div className="flex items-baseline gap-2">
                  <span className="tnum text-lg font-bold -tracking-[0.4px]">
                    {formatMinutes(contract.consumedMinutes)}
                  </span>
                  <span className="text-[11px] font-medium text-muted">
                    of {contract.bundledMinutes > 0 ? formatMinutes(contract.bundledMinutes) : 'no bundle'}
                    {contract.bundledMinutes > 0 ? ` · ${contract.percentUsed}%` : ''}
                  </span>
                </div>
                {contract.bundledMinutes > 0 ? (
                  <div
                    className="mt-1.5 h-2 overflow-hidden rounded-full bg-track"
                    role="progressbar"
                    aria-valuenow={contract.percentUsed}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${contract.percentUsed}% of bundled hours used`}
                  >
                    <div
                      className={`h-full rounded-full ${BUNDLE_FILL[contract.bundleState]}`}
                      // The figure can exceed 100; the bar cannot.
                      style={{ width: `${Math.min(100, contract.percentUsed)}%` }}
                    />
                  </div>
                ) : null}

                {contract.isOverBundle ? (
                  <p className="mt-1.5 text-[11px] font-semibold text-bad-ink">
                    {formatMinutes(contract.overageMinutes)} over the bundle
                    {contract.overageValueMinor !== null
                      ? ` · ${formatMinor(contract.overageValueMinor, contract.currency)} billable`
                      : ' · no overage rate set, so nothing is billed'}
                  </p>
                ) : (
                  <p className="mt-1.5 text-[11px] font-medium text-muted">
                    {contract.bundledMinutes > 0
                      ? `${formatMinutes(contract.remainingMinutes)} left`
                      : 'Time and materials'}
                  </p>
                )}
              </div>

              {contract.checksOverdue > 0 ? (
                <p className="mt-2 text-[11px] font-semibold text-bad-ink">
                  {contract.checksOverdue} check{contract.checksOverdue === 1 ? '' : 's'} overdue
                </p>
              ) : null}

              {can('amc.manage') ? (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-hairline pt-3">
                  <button
                    type="button"
                    onClick={() => setEditing(contract)}
                    className="btn-secondary h-10 px-3 text-xs"
                  >
                    Edit
                  </button>
                  {contract.hasSuccessor ? (
                    <span className="flex h-10 items-center text-[11px] font-medium text-muted">
                      Already renewed
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRenewing(contract)}
                      className="btn-secondary h-10 px-3 text-xs"
                    >
                      Renew
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setRemoving(contract)}
                    className="btn-danger h-10 px-3 text-xs"
                  >
                    Remove
                  </button>
                </div>
              ) : null}
            </article>
          ))}
        </div>

        <section className="card">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <h2 className="flex-1 text-[11px] font-bold uppercase tracking-[0.6px] text-muted">
              Recurring checks
            </h2>
            {overdueChecks.length > 0 ? (
              <span className="chip bg-bad-soft text-bad-ink">
                {overdueChecks.length} overdue
              </span>
            ) : null}
            {soonChecks.length > 0 ? (
              <span className="chip bg-warn-soft text-warn-ink">
                {soonChecks.length} due soon
              </span>
            ) : null}
            {can('amc.manage') ? (
              <button
                type="button"
                onClick={() => setAddingCheck(true)}
                className="btn-secondary h-9 px-2.5 text-xs"
              >
                <PlusIcon size={15} />
                Add
              </button>
            ) : null}
          </div>

          {(checks.data ?? []).length === 0 ? (
            <p className="px-4 py-8 text-center text-sm font-medium text-muted">
              {checks.isPending
                ? 'Loading…'
                : 'Nothing scheduled. SSL expiry, domain renewal and backup verification are the usual ones.'}
            </p>
          ) : (
            <ul className="divide-y divide-hairline">
              {(checks.data ?? []).map((check) => (
                <li key={check.id} className="flex items-start gap-3 px-4 py-3">
                  {can('amc.manage') ? (
                    <button
                      type="button"
                      disabled={complete.isPending || check.isDone || check.isPaused}
                      onClick={() => complete.mutate(check.id)}
                      aria-label={`Mark ${check.label} done`}
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                        check.isDone
                          ? 'border-ok bg-ok text-white'
                          : 'border-field bg-surface text-transparent hover:border-ok hover:text-ok'
                      }`}
                    >
                      <CheckIcon size={13} />
                    </button>
                  ) : null}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold">{check.label}</span>
                      <span className="chip bg-hold-soft text-hold-ink">
                        {CHECK_KIND_LABELS[check.kind]}
                      </span>
                    </div>
                    <p
                      className={`mt-1 text-[11px] font-medium ${
                        check.isOverdue
                          ? 'font-bold text-bad-ink'
                          : check.isDueSoon
                            ? 'font-semibold text-warn-ink'
                            : 'text-muted'
                      }`}
                    >
                      {check.isPaused
                        ? `Paused · project archived, nothing to do`
                        : check.isDone
                        ? `Done ${formatDay(check.lastCompletedAt)} · one-off, nothing further`
                        : `${
                            check.isOverdue
                              ? `Due ${formatDay(check.dueAt)} · ${check.daysOverdue}d overdue`
                              : `Due ${formatDay(check.dueAt)}`
                          }${check.isRecurring ? ` · every ${check.intervalDays}d` : ' · one-off'}${
                            check.lastCompletedAt
                              ? ` · last done ${formatDay(check.lastCompletedAt)}`
                              : ''
                          }`}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {can('amc.manage') ? (
        <button
          type="button"
          onClick={() => setEditing('new')}
          aria-label="Add a contract"
          className="fixed bottom-[88px] right-4 z-20 flex h-[52px] w-[52px] items-center
                     justify-center rounded-card bg-accent text-white shadow-fab lg:hidden"
        >
          <PlusIcon size={22} />
        </button>
      ) : null}

      <ConfirmDialog
        open={renewing !== null}
        title={`Renew ${renewing?.label ?? 'this contract'}?`}
        description={`A new period starts the day after this one ends, carrying the same bundle and rate. ${
          renewing ? `The current period ends ${formatDay(renewing.periodEnd)}.` : ''
        }`}
        confirmLabel="Renew"
        busy={renew.isPending}
        onConfirm={() => renewing && renew.mutate(renewing.id)}
        onCancel={() => setRenewing(null)}
      />

      <ConfirmDialog
        open={removing !== null}
        title={`Remove ${removing?.label ?? 'this contract'}?`}
        description="The contract is archived. Tickets and their logged time are untouched — only the period and its terms go."
        confirmLabel="Remove"
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onCancel={() => setRemoving(null)}
      />

      <ContractSheet
        target={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          refresh();
        }}
      />

      <CheckSheet
        open={addingCheck}
        onClose={() => setAddingCheck(false)}
        onSaved={() => {
          setAddingCheck(false);
          refresh();
        }}
      />
    </>
  );
}

function ContractSheet({
  target,
  onClose,
  onSaved,
}: {
  target: MaintenanceContractSummary | 'new' | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = target === 'new';
  const contract = target && target !== 'new' ? target : null;

  const [projectId, setProjectId] = useState('');
  const [label, setLabel] = useState('');
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [bundledHours, setBundledHours] = useState('');
  const [rateRupees, setRateRupees] = useState('');
  const [noticeDays, setNoticeDays] = useState('30');
  const [autoRenew, setAutoRenew] = useState(false);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const projects = useQuery({
    queryKey: ['projects', 'bucket=open'],
    queryFn: () => api<ProjectSummary[]>('/projects?bucket=open'),
    enabled: target !== null && isNew,
  });

  useEffect(() => {
    if (!target) return;
    setError(null);
    setProjectId('');
    setLabel(contract?.label ?? `AMC ${new Date().getFullYear()}-${String(new Date().getFullYear() + 1).slice(-2)}`);
    setPeriodStart(contract ? contract.periodStart.slice(0, 10) : '');
    setPeriodEnd(contract ? contract.periodEnd.slice(0, 10) : '');
    setBundledHours(contract && contract.bundledMinutes > 0 ? String(contract.bundledMinutes / 60) : '');
    setRateRupees(
      contract?.overageRateMinor != null ? String(Math.round(contract.overageRateMinor / 100)) : '',
    );
    setNoticeDays(String(contract?.renewalNoticeDays ?? 30));
    setAutoRenew(contract?.autoRenew ?? false);
    setNotes(contract?.notes ?? '');
  }, [target, contract]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        label: label.trim(),
        periodStart,
        periodEnd,
        // Hours in the form, minutes on the wire — the same unit tickets use.
        bundledMinutes: bundledHours.trim() ? Math.round(Number(bundledHours) * 60) : 0,
        overageRateMinor: rateRupees.trim() ? Math.round(Number(rateRupees) * 100) : null,
        renewalNoticeDays: Number(noticeDays) || 30,
        autoRenew,
        notes: notes.trim() || undefined,
      };
      return isNew
        ? api<MaintenanceContractSummary>('/maintenance/contracts', {
            method: 'POST',
            body: { ...body, projectId },
          })
        : api<MaintenanceContractSummary>(`/maintenance/contracts/${contract!.id}`, {
            method: 'PATCH',
            body,
          });
    },
    onSuccess: onSaved,
    onError: (cause) => setError(describe(cause)),
  });

  const missing = [
    isNew && !projectId && 'a project',
    !label.trim() && 'a label',
    !periodStart && 'a start date',
    !periodEnd && 'an end date',
  ].filter((item): item is string => Boolean(item));

  return (
    <Sheet
      open={target !== null}
      onClose={onClose}
      title={isNew ? 'New maintenance contract' : `Edit ${contract?.label ?? 'contract'}`}
      description="Bundled time is drawn down by billable tickets reported inside the period."
      footer={
        <div>
          {missing.length > 0 ? (
            <p className="mb-2 text-[11px] font-medium text-warn-ink">
              Still needed: {missing.join(', ')}.
            </p>
          ) : null}
          <button
            type="submit"
            form="contract-form"
            disabled={save.isPending || missing.length > 0}
            className="btn-primary w-full"
          >
            {save.isPending ? <Spinner /> : null}
            {save.isPending ? 'Saving' : isNew ? 'Add contract' : 'Save changes'}
          </button>
        </div>
      }
    >
      <form
        id="contract-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (save.isPending) return;
          setError(null);
          save.mutate();
        }}
        className="space-y-4"
        noValidate
      >
        {error ? <Alert tone="error">{error}</Alert> : null}

        {isNew ? (
          <div>
            <label htmlFor="mc-project" className="label label-required">
              Project
            </label>
            <select
              id="mc-project"
              required
              value={projectId}
              onChange={(event) => {
                setProjectId(event.target.value);
                setError(null);
              }}
              className="input mt-1.5"
            >
              <option value="">Choose a project…</option>
              {(projects.data ?? []).map((option) => (
                <option key={option.id} value={option.id}>
                  {option.code} · {option.client.name} · {option.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div>
          <label htmlFor="mc-label" className="label label-required">
            Label
          </label>
          <input
            id="mc-label"
            required
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            className="input mt-1.5"
            placeholder="AMC 2026-27"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="mc-start" className="label label-required">
              Starts
            </label>
            <input
              id="mc-start"
              type="date"
              required
              value={periodStart}
              onChange={(event) => setPeriodStart(event.target.value)}
              className="input mt-1.5"
            />
          </div>
          <div>
            <label htmlFor="mc-end" className="label label-required">
              Ends
            </label>
            <input
              id="mc-end"
              type="date"
              required
              value={periodEnd}
              onChange={(event) => setPeriodEnd(event.target.value)}
              className="input mt-1.5"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="mc-hours" className="label">
              Bundled hours
            </label>
            <input
              id="mc-hours"
              type="number"
              min={0}
              step={0.5}
              value={bundledHours}
              onChange={(event) => setBundledHours(event.target.value)}
              className="input mt-1.5 tnum"
              placeholder="40"
              aria-describedby="mc-hours-hint"
            />
            <p id="mc-hours-hint" className="mt-1.5 text-[11px] font-medium text-muted">
              Leave blank for time and materials.
            </p>
          </div>
          <div>
            <label htmlFor="mc-rate" className="label">
              Overage rate (₹ per hour)
            </label>
            <input
              id="mc-rate"
              type="number"
              min={0}
              step={1}
              value={rateRupees}
              onChange={(event) => setRateRupees(event.target.value)}
              className="input mt-1.5 tnum"
              aria-describedby="mc-rate-hint"
            />
            <p id="mc-rate-hint" className="mt-1.5 text-[11px] font-medium text-muted">
              Without this, overage shows as hours only and nothing is billed.
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="mc-notice" className="label">
              Renewal notice (days)
            </label>
            <input
              id="mc-notice"
              type="number"
              min={0}
              max={365}
              value={noticeDays}
              onChange={(event) => setNoticeDays(event.target.value)}
              className="input mt-1.5 tnum"
              aria-describedby="mc-notice-hint"
            />
            <p id="mc-notice-hint" className="mt-1.5 text-[11px] font-medium text-muted">
              How long before the end it starts showing as due.
            </p>
          </div>
          <div className="flex items-center gap-3 pt-6">
            <label htmlFor="mc-auto" className="flex-1 text-[13px] font-medium">
              Renews automatically
            </label>
            <input
              id="mc-auto"
              type="checkbox"
              checked={autoRenew}
              onChange={(event) => setAutoRenew(event.target.checked)}
              className="h-5 w-5 shrink-0 accent-accent"
            />
          </div>
        </div>

        <div>
          <label htmlFor="mc-notes" className="label">
            Notes
          </label>
          <textarea
            id="mc-notes"
            rows={2}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="input mt-1.5 h-auto resize-none py-2.5"
            placeholder="What the contract covers, and what it does not."
          />
        </div>
      </form>
    </Sheet>
  );
}

function CheckSheet({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [projectId, setProjectId] = useState('');
  const [kind, setKind] = useState<CheckKind>('SSL');
  const [label, setLabel] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [intervalDays, setIntervalDays] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const projects = useQuery({
    queryKey: ['projects', 'bucket=open'],
    queryFn: () => api<ProjectSummary[]>('/projects?bucket=open'),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    setError(null);
    setProjectId('');
    setKind('SSL');
    setLabel('');
    setDueAt('');
    setIntervalDays('');
    setNotes('');
  }, [open]);

  const save = useMutation({
    mutationFn: () =>
      api<MaintenanceCheckSummary>('/maintenance/checks', {
        method: 'POST',
        body: {
          projectId,
          kind,
          label: label.trim(),
          dueAt,
          intervalDays: intervalDays.trim() ? Number(intervalDays) : null,
          notes: notes.trim() || undefined,
        },
      }),
    onSuccess: onSaved,
    onError: (cause) => setError(describe(cause)),
  });

  const missing = [
    !projectId && 'a project',
    !label.trim() && 'what to check',
    !dueAt && 'a due date',
  ].filter((item): item is string => Boolean(item));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add a check"
      description="Something that comes round again, or a date that must not pass unnoticed."
      footer={
        <div>
          {missing.length > 0 ? (
            <p className="mb-2 text-[11px] font-medium text-warn-ink">
              Still needed: {missing.join(', ')}.
            </p>
          ) : null}
          <button
            type="submit"
            form="check-form"
            disabled={save.isPending || missing.length > 0}
            className="btn-primary w-full"
          >
            {save.isPending ? <Spinner /> : null}
            {save.isPending ? 'Saving' : 'Add check'}
          </button>
        </div>
      }
    >
      <form
        id="check-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (save.isPending) return;
          setError(null);
          save.mutate();
        }}
        className="space-y-4"
        noValidate
      >
        {error ? <Alert tone="error">{error}</Alert> : null}

        <div>
          <label htmlFor="ck-project" className="label label-required">
            Project
          </label>
          <select
            id="ck-project"
            required
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
            className="input mt-1.5"
          >
            <option value="">Choose a project…</option>
            {(projects.data ?? []).map((option) => (
              <option key={option.id} value={option.id}>
                {option.code} · {option.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="ck-kind" className="label">
              Kind
            </label>
            <select
              id="ck-kind"
              value={kind}
              onChange={(event) => setKind(event.target.value as CheckKind)}
              className="input mt-1.5"
            >
              {CHECK_KINDS.map((option) => (
                <option key={option} value={option}>
                  {CHECK_KIND_LABELS[option]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ck-due" className="label label-required">
              Next due
            </label>
            <input
              id="ck-due"
              type="date"
              required
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
              className="input mt-1.5"
            />
          </div>
        </div>

        <div>
          <label htmlFor="ck-label" className="label label-required">
            What needs checking
          </label>
          <input
            id="ck-label"
            required
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            className="input mt-1.5"
            placeholder="Production SSL certificate"
          />
        </div>

        <div>
          <label htmlFor="ck-interval" className="label">
            Repeats every (days)
          </label>
          <input
            id="ck-interval"
            type="number"
            min={1}
            value={intervalDays}
            onChange={(event) => setIntervalDays(event.target.value)}
            className="input mt-1.5 tnum sm:w-40"
            placeholder="one-off"
            aria-describedby="ck-interval-hint"
          />
          <p id="ck-interval-hint" className="mt-1.5 text-[11px] font-medium text-muted">
            Leave blank for a one-off, such as a certificate expiry. Completing a
            repeating check moves it on from today.
          </p>
        </div>

        <div>
          <label htmlFor="ck-notes" className="label">
            Notes
          </label>
          <textarea
            id="ck-notes"
            rows={2}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="input mt-1.5 h-auto resize-none py-2.5"
          />
        </div>
      </form>
    </Sheet>
  );
}

function describe(cause: unknown): string {
  if (cause instanceof ApiError) return cause.messages.join(' ');
  return 'Could not reach the server. Try again.';
}
