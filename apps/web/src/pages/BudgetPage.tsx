import type {
  CostCategory,
  CostEntrySummary,
  InvoiceStatus,
  InvoiceSummary,
  MilestoneSummary,
  ProjectBudgetSummary,
  ProjectDetail,
  ProjectSummary,
} from '@pm-desk/types';
import {
  COST_CATEGORIES,
  COST_CATEGORY_LABELS,
  INVOICE_STATUS_LABELS,
  formatMinor,
  minorToRupees,
  rupeesToMinor,
  type BudgetState,
} from '@pm-desk/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { Alert } from '../components/Alert';
import { PageHeader } from '../components/AppShell';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Sheet } from '../components/Sheet';
import { Spinner } from '../components/Spinner';
import { PlusIcon } from '../components/icons';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDay } from '../lib/format';

const BUDGET_FILL: Record<BudgetState, string> = {
  HEALTHY: 'bg-ok',
  TIGHT: 'bg-warn',
  OVERSPENT: 'bg-bad',
  UNBUDGETED: 'bg-hold',
};

const INVOICE_TONES: Record<InvoiceStatus, string> = {
  DRAFT: 'bg-hold-soft text-hold-ink',
  RAISED: 'bg-accent-soft text-accent-strong',
  PAID: 'bg-ok-soft text-ok-ink',
  CANCELLED: 'bg-hold-soft text-hold-ink',
};

export function BudgetPage() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [addingCost, setAddingCost] = useState(false);
  const [addingInvoice, setAddingInvoice] = useState(false);
  const [removingCost, setRemovingCost] = useState<CostEntrySummary | null>(null);
  const [editingInvoice, setEditingInvoice] = useState<InvoiceSummary | null>(null);
  const [raising, setRaising] = useState<InvoiceSummary | null>(null);
  const [paying, setPaying] = useState<InvoiceSummary | null>(null);
  const [cancelling, setCancelling] = useState<InvoiceSummary | null>(null);
  const [removingInvoice, setRemovingInvoice] = useState<InvoiceSummary | null>(null);
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10));

  const bucket = params.get('bucket') ?? 'open';

  const summary = useQuery({
    queryKey: ['budget-summary'],
    queryFn: () => api<ProjectBudgetSummary[]>('/budget/summary'),
  });
  const invoices = useQuery({
    queryKey: ['invoices', bucket],
    queryFn: () => api<InvoiceSummary[]>(`/budget/invoices?bucket=${bucket}`),
  });
  const costs = useQuery({
    queryKey: ['costs'],
    queryFn: () => api<CostEntrySummary[]>('/budget/costs'),
  });

  const refresh = () => {
    setError(null);
    void queryClient.invalidateQueries({ queryKey: ['budget-summary'] });
    void queryClient.invalidateQueries({ queryKey: ['invoices'] });
    void queryClient.invalidateQueries({ queryKey: ['costs'] });
    void queryClient.invalidateQueries({ queryKey: ['project'] });
  };

  const advance = useMutation({
    mutationFn: ({
      id,
      status,
      when,
    }: {
      id: string;
      status: InvoiceStatus;
      when?: string;
    }) =>
      api<InvoiceSummary>(`/budget/invoices/${id}`, {
        method: 'PATCH',
        // The payment date is the caller's, not today's — money often
        // arrives before anyone gets round to recording it.
        body: { status, ...(when ? { paidOn: when } : {}) },
      }),
    onSuccess: () => {
      setRaising(null);
      setPaying(null);
      setCancelling(null);
      refresh();
    },
    onError: (cause) => {
      setRaising(null);
      setPaying(null);
      setCancelling(null);
      setError(describe(cause));
    },
  });

  const removeInvoice = useMutation({
    mutationFn: (id: string) => api<void>(`/budget/invoices/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setRemovingInvoice(null);
      refresh();
    },
    onError: (cause) => {
      setRemovingInvoice(null);
      setError(describe(cause));
    },
  });

  const removeCost = useMutation({
    mutationFn: (id: string) => api<void>(`/budget/costs/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setRemovingCost(null);
      refresh();
    },
    onError: (cause) => {
      setRemovingCost(null);
      setError(describe(cause));
    },
  });

  const rows = summary.data ?? [];
  const overdue = (invoices.data ?? []).filter((i) => i.isOverdue);
  const owed = (invoices.data ?? [])
    .filter((i) => i.status === 'RAISED')
    .reduce((total, i) => total + i.totalMinor, 0);

  return (
    <>
      <PageHeader
        title="Budget"
        subtitle={
          summary.isSuccess
            ? `${rows.length} project${rows.length === 1 ? '' : 's'} · ${formatMinor(owed)} outstanding · ${overdue.length} invoice${overdue.length === 1 ? '' : 's'} overdue`
            : undefined
        }
        action={
          can('invoice.manage') ? (
            <button
              type="button"
              onClick={() => setAddingInvoice(true)}
              className="btn-primary hidden lg:inline-flex"
            >
              <PlusIcon size={18} />
              New invoice
            </button>
          ) : undefined
        }
      />

      <div className="space-y-4 px-4 pt-4 lg:px-6">
        {error ? <Alert tone="error">{error}</Alert> : null}

        {summary.isPending ? (
          <div className="flex justify-center py-12 text-muted">
            <Spinner className="h-5 w-5" />
          </div>
        ) : null}
        {summary.isError ? <Alert tone="error">{describe(summary.error)}</Alert> : null}
        {summary.isSuccess && rows.length === 0 ? (
          <p className="py-8 text-center text-sm font-medium text-muted">
            No projects to report on yet.
          </p>
        ) : null}

        <div className="grid gap-2.5 lg:grid-cols-2">
          {rows.map((row) => (
            <article key={row.projectId} className="card p-4">
              <div className="flex items-center gap-2">
                <Link
                  to={`/projects/${row.projectId}`}
                  className="min-w-0 flex-1 truncate text-[11px] font-semibold text-accent hover:underline"
                >
                  {row.code} · {row.client.name}
                </Link>
                {row.overdueMinor > 0 ? (
                  <span className="chip bg-bad-soft text-bad-ink">
                    {formatMinor(row.overdueMinor, row.currency)} overdue
                  </span>
                ) : null}
              </div>
              <h2 className="mt-1 text-[15px] font-semibold -tracking-[0.2px]">{row.name}</h2>

              <div className="mt-3 flex items-baseline gap-2">
                <span className="tnum text-lg font-bold -tracking-[0.4px]">
                  {formatMinor(row.spentMinor, row.currency)}
                </span>
                <span className="text-[11px] font-medium text-muted">
                  spent of{' '}
                  {row.allocatedMinor !== null
                    ? formatMinor(row.allocatedMinor, row.currency)
                    : 'no budget set'}
                  {row.burnPercent !== null ? ` · ${row.burnPercent}%` : ''}
                </span>
              </div>

              {row.allocatedMinor !== null && row.allocatedMinor > 0 ? (
                <div
                  className="mt-1.5 h-2 overflow-hidden rounded-full bg-track"
                  role="progressbar"
                  aria-valuenow={row.burnPercent ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${row.burnPercent}% of budget spent`}
                >
                  {/* The figure can exceed 100; the bar cannot. */}
                  <div
                    className={`h-full rounded-full ${BUDGET_FILL[row.state]}`}
                    style={{ width: `${Math.min(100, row.burnPercent ?? 0)}%` }}
                  />
                </div>
              ) : null}

              <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-hairline pt-3">
                <Figure
                  label="Invoiced"
                  value={formatMinor(row.invoicedMinor, row.currency)}
                />
                <Figure label="Received" value={formatMinor(row.receivedMinor, row.currency)} />
                <Figure
                  label={row.varianceMinor !== null && row.varianceMinor < 0 ? 'Over by' : 'Left'}
                  value={
                    row.varianceMinor !== null
                      ? formatMinor(Math.abs(row.varianceMinor), row.currency)
                      : '—'
                  }
                  tone={row.varianceMinor !== null && row.varianceMinor < 0 ? 'bad' : undefined}
                />
              </dl>

              {/* The one line that ties maintenance to money. */}
              {row.draftedMinor > 0 ? (
                <p className="mt-2 text-[11px] font-medium text-muted">
                  {formatMinor(row.draftedMinor, row.currency)} still in draft, not yet
                  sent.
                </p>
              ) : null}

              {row.unbilledOverageMinor > 0 ? (
                <p className="mt-2.5 text-[11px] font-semibold text-warn-ink">
                  {formatMinor(row.unbilledOverageMinor, row.currency)} of maintenance
                  overage looks uninvoiced.
                </p>
              ) : null}
            </article>
          ))}
        </div>

        <section className="card">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <h2 className="flex-1 text-[11px] font-bold uppercase tracking-[0.6px] text-muted">
              Invoices
            </h2>
            {(['open', 'overdue', 'settled', 'all'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => {
                  const next = new URLSearchParams(params);
                  if (option === 'open') next.delete('bucket');
                  else next.set('bucket', option);
                  setParams(next, { replace: true });
                }}
                aria-pressed={bucket === option}
                className={`h-9 rounded-field px-2.5 text-xs font-semibold capitalize ${
                  bucket === option
                    ? 'bg-ink text-white'
                    : 'border border-line bg-surface text-muted'
                }`}
              >
                {option}
              </button>
            ))}
          </div>

          {(invoices.data ?? []).length === 0 ? (
            <p className="px-4 py-8 text-center text-sm font-medium text-muted">
              {invoices.isPending ? 'Loading…' : 'Nothing here.'}
            </p>
          ) : (
            <ul className="divide-y divide-hairline">
              {(invoices.data ?? []).map((invoice) => (
                <li key={invoice.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="tnum text-[11px] font-semibold text-muted">
                      {invoice.number}
                    </span>
                    <span className={`chip ${INVOICE_TONES[invoice.status]}`}>
                      {INVOICE_STATUS_LABELS[invoice.status]}
                    </span>
                    {invoice.isOverdue ? (
                      <span className="chip bg-bad-soft text-bad-ink">
                        {invoice.daysOverdue}d overdue
                      </span>
                    ) : null}
                    <span className="tnum ml-auto text-[13px] font-bold">
                      {formatMinor(invoice.totalMinor, invoice.currency)}
                    </span>
                  </div>

                  <p className="mt-1 text-[13px] font-semibold">{invoice.title}</p>
                  <p className="mt-0.5 text-[11px] font-medium text-muted">
                    {invoice.project.code} · {invoice.client.name}
                    {invoice.taxMinor > 0
                      ? ` · ${formatMinor(invoice.amountMinor, invoice.currency)} + ${formatMinor(invoice.taxMinor, invoice.currency)} tax`
                      : ''}
                    {invoice.dueOn ? ` · due ${formatDay(invoice.dueOn)}` : ''}
                    {invoice.paidOn ? ` · paid ${formatDay(invoice.paidOn)}` : ''}
                    {invoice.milestone ? ` · ${invoice.milestone.title}` : ''}
                  </p>

                  {can('invoice.manage') && invoice.status !== 'PAID' && invoice.status !== 'CANCELLED' ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {invoice.status === 'DRAFT' ? (
                        <>
                          {/* A draft is still ours to correct, so it can be
                              edited or thrown away without burning a number. */}
                          <button
                            type="button"
                            onClick={() => setEditingInvoice(invoice)}
                            className="btn-secondary h-9 px-2.5 text-xs"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setRaising(invoice)}
                            className="btn-secondary h-9 px-2.5 text-xs"
                          >
                            Mark raised
                          </button>
                          <button
                            type="button"
                            onClick={() => setRemovingInvoice(invoice)}
                            className="btn-danger h-9 px-2.5 text-xs"
                          >
                            Delete
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setPaidOn(new Date().toISOString().slice(0, 10));
                              setPaying(invoice);
                            }}
                            className="btn-secondary h-9 px-2.5 text-xs"
                          >
                            Mark paid
                          </button>
                          <button
                            type="button"
                            onClick={() => setCancelling(invoice)}
                            className="btn-danger h-9 px-2.5 text-xs"
                          >
                            Cancel
                          </button>
                        </>
                      )}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <h2 className="flex-1 text-[11px] font-bold uppercase tracking-[0.6px] text-muted">
              Costs
            </h2>
            {can('budget.manage') ? (
              <button
                type="button"
                onClick={() => setAddingCost(true)}
                className="btn-secondary h-9 px-2.5 text-xs"
              >
                <PlusIcon size={15} />
                Record a cost
              </button>
            ) : null}
          </div>

          {(costs.data ?? []).length === 0 ? (
            <p className="px-4 py-8 text-center text-sm font-medium text-muted">
              {costs.isPending ? 'Loading…' : 'Nothing recorded yet.'}
            </p>
          ) : (
            <ul className="divide-y divide-hairline">
              {(costs.data ?? []).map((cost) => (
                <li key={cost.id} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold">{cost.description}</span>
                      <span className="chip bg-hold-soft text-hold-ink">
                        {COST_CATEGORY_LABELS[cost.category]}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] font-medium text-muted">
                      {formatDay(cost.incurredOn)}
                      {cost.vendor ? ` · ${cost.vendor}` : ''}
                      {cost.recordedBy ? ` · recorded by ${cost.recordedBy.name}` : ''}
                    </p>
                  </div>
                  <span className="tnum shrink-0 text-[13px] font-bold">
                    {formatMinor(cost.amountMinor, cost.currency)}
                  </span>
                  {can('budget.manage') ? (
                    <button
                      type="button"
                      onClick={() => setRemovingCost(cost)}
                      className="shrink-0 rounded-field px-2 py-1 text-xs font-semibold text-bad-ink hover:bg-bad-soft"
                    >
                      Remove
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {can('invoice.manage') ? (
        <button
          type="button"
          onClick={() => setAddingInvoice(true)}
          aria-label="Draft an invoice"
          className="fixed bottom-[88px] right-4 z-20 flex h-[52px] w-[52px] items-center
                     justify-center rounded-card bg-accent text-white shadow-fab lg:hidden"
        >
          <PlusIcon size={22} />
        </button>
      ) : null}

      <ConfirmDialog
        open={removingCost !== null}
        title={`Remove "${removingCost?.description ?? ''}"?`}
        description="The cost comes off this project's spend. Invoices are unaffected."
        confirmLabel="Remove"
        busy={removeCost.isPending}
        onConfirm={() => removingCost && removeCost.mutate(removingCost.id)}
        onCancel={() => setRemovingCost(null)}
      />

      <ConfirmDialog
        open={raising !== null}
        title={`Raise ${raising?.number ?? 'this invoice'}?`}
        description={
          raising?.dueOn && new Date(raising.dueOn) < new Date()
            ? `Its due date, ${formatDay(raising.dueOn)}, has already passed, so it will show as overdue straight away. Edit the draft first if that is not what you want. Once raised, the amount is fixed.`
            : 'Once raised, the amount can no longer be changed — it is what the client has been told.'
        }
        confirmLabel="Mark raised"
        busy={advance.isPending}
        onConfirm={() => raising && advance.mutate({ id: raising.id, status: 'RAISED' })}
        onCancel={() => setRaising(null)}
      />

      <ConfirmDialog
        open={cancelling !== null}
        title={`Cancel ${cancelling?.number ?? 'this invoice'}?`}
        description="It stops counting towards what has been billed, and cannot be reopened. The number is not reused."
        confirmLabel="Cancel invoice"
        cancelLabel="Keep it"
        busy={advance.isPending}
        onConfirm={() => cancelling && advance.mutate({ id: cancelling.id, status: 'CANCELLED' })}
        onCancel={() => setCancelling(null)}
      />

      <ConfirmDialog
        open={removingInvoice !== null}
        title={`Delete ${removingInvoice?.number ?? 'this draft'}?`}
        description="It has not been sent, so the draft can go. Its number is not reused."
        confirmLabel="Delete draft"
        busy={removeInvoice.isPending}
        onConfirm={() => removingInvoice && removeInvoice.mutate(removingInvoice.id)}
        onCancel={() => setRemovingInvoice(null)}
      />

      {/* Marking paid asks when, because money rarely arrives on the day
          somebody gets round to recording it. */}
      <Sheet
        open={paying !== null}
        onClose={() => setPaying(null)}
        title={`Mark ${paying?.number ?? 'invoice'} paid`}
        description={paying ? `${formatMinor(paying.totalMinor, paying.currency)} from ${paying.client.name}` : undefined}
        footer={
          <button
            type="button"
            disabled={advance.isPending || !paidOn}
            onClick={() => paying && advance.mutate({ id: paying.id, status: 'PAID', when: paidOn })}
            className="btn-primary w-full"
          >
            {advance.isPending ? <Spinner /> : null}
            {advance.isPending ? 'Saving' : 'Mark paid'}
          </button>
        }
      >
        <div>
          <label htmlFor="pay-date" className="label label-required">
            Payment received on
          </label>
          <input
            id="pay-date"
            type="date"
            max={new Date().toISOString().slice(0, 10)}
            value={paidOn}
            onChange={(event) => setPaidOn(event.target.value)}
            className="input mt-1.5"
            aria-describedby="pay-date-hint"
          />
          <p id="pay-date-hint" className="mt-1.5 text-[11px] font-medium text-muted">
            Part payments are not recorded separately — this marks the whole
            invoice settled.
          </p>
        </div>
      </Sheet>

      <InvoiceSheet
        open={editingInvoice !== null}
        invoice={editingInvoice}
        onClose={() => setEditingInvoice(null)}
        onSaved={() => {
          setEditingInvoice(null);
          refresh();
        }}
      />

      <CostSheet open={addingCost} onClose={() => setAddingCost(false)} onSaved={() => { setAddingCost(false); refresh(); }} />
      <InvoiceSheet open={addingInvoice} onClose={() => setAddingInvoice(false)} onSaved={() => { setAddingInvoice(false); refresh(); }} />
    </>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: 'bad' }) {
  return (
    <div>
      <dt className="text-[10px] font-semibold uppercase tracking-[0.5px] text-muted">
        {label}
      </dt>
      <dd className={`tnum mt-0.5 text-[13px] font-semibold ${tone === 'bad' ? 'text-bad-ink' : ''}`}>
        {value}
      </dd>
    </div>
  );
}

function CostSheet({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [projectId, setProjectId] = useState('');
  const [category, setCategory] = useState<CostCategory>('MANPOWER');
  const [description, setDescription] = useState('');
  const [vendor, setVendor] = useState('');
  const [rupees, setRupees] = useState('');
  const [incurredOn, setIncurredOn] = useState(new Date().toISOString().slice(0, 10));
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
    setCategory('MANPOWER');
    setDescription('');
    setVendor('');
    setRupees('');
    setIncurredOn(new Date().toISOString().slice(0, 10));
  }, [open]);

  const save = useMutation({
    mutationFn: () =>
      api<CostEntrySummary>('/budget/costs', {
        method: 'POST',
        body: {
          projectId,
          category,
          description: description.trim(),
          vendor: vendor.trim() || undefined,
          // Rupees in the field, paise on the wire.
          amountMinor: rupeesToMinor(rupees),
          incurredOn,
        },
      }),
    onSuccess: onSaved,
    onError: (cause) => setError(describe(cause)),
  });

  const missing = [
    !projectId && 'a project',
    !description.trim() && 'what it was for',
    !rupees.trim() && 'an amount',
  ].filter((item): item is string => Boolean(item));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Record a cost"
      description="Money out against a project: people, subscriptions, vendors, hosting."
      footer={
        <div>
          {missing.length > 0 ? (
            <p className="mb-2 text-[11px] font-medium text-warn-ink">
              Still needed: {missing.join(', ')}.
            </p>
          ) : null}
          <button
            type="submit"
            form="cost-form"
            disabled={save.isPending || missing.length > 0}
            className="btn-primary w-full"
          >
            {save.isPending ? <Spinner /> : null}
            {save.isPending ? 'Saving' : 'Record cost'}
          </button>
        </div>
      }
    >
      <form
        id="cost-form"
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
          <label htmlFor="co-project" className="label label-required">
            Project
          </label>
          <select
            id="co-project"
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

        <div>
          <label htmlFor="co-description" className="label label-required">
            What it was for
          </label>
          <input
            id="co-description"
            required
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="input mt-1.5"
            placeholder="Two weeks of frontend work"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="co-category" className="label">
              Category
            </label>
            <select
              id="co-category"
              value={category}
              onChange={(event) => setCategory(event.target.value as CostCategory)}
              className="input mt-1.5"
            >
              {COST_CATEGORIES.map((option) => (
                <option key={option} value={option}>
                  {COST_CATEGORY_LABELS[option]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="co-vendor" className="label">
              Vendor
            </label>
            <input
              id="co-vendor"
              value={vendor}
              onChange={(event) => setVendor(event.target.value)}
              className="input mt-1.5"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="co-amount" className="label label-required">
              Amount (₹)
            </label>
            <input
              id="co-amount"
              type="number"
              min={0}
              step="0.01"
              value={rupees}
              onChange={(event) => setRupees(event.target.value)}
              className="input mt-1.5 tnum"
            />
          </div>
          <div>
            <label htmlFor="co-date" className="label">
              Incurred on
            </label>
            <input
              id="co-date"
              type="date"
              value={incurredOn}
              onChange={(event) => setIncurredOn(event.target.value)}
              className="input mt-1.5"
            />
          </div>
        </div>
      </form>
    </Sheet>
  );
}

function InvoiceSheet({
  open,
  invoice,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** Given, the sheet edits that draft instead of creating one. */
  invoice?: InvoiceSummary | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = Boolean(invoice);
  const [projectId, setProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [rupees, setRupees] = useState('');
  const [taxRupees, setTaxRupees] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [milestoneId, setMilestoneId] = useState('');
  const [notes, setNotes] = useState('');
  /** Set when the amount came from the overage prompt. */
  const [contractId, setContractId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const projects = useQuery({
    queryKey: ['projects', 'bucket=open'],
    queryFn: () => api<ProjectSummary[]>('/projects?bucket=open'),
    enabled: open,
  });
  const detail = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => api<ProjectDetail>(`/projects/${projectId}`),
    enabled: open && Boolean(projectId),
  });
  const summary = useQuery({
    queryKey: ['budget-summary', projectId],
    queryFn: () => api<ProjectBudgetSummary[]>(`/budget/summary?projectId=${projectId}`),
    enabled: open && Boolean(projectId),
  });

  const milestones: MilestoneSummary[] = detail.data?.milestones ?? [];
  const overage = summary.data?.[0]?.unbilledOverageMinor ?? 0;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setProjectId(invoice?.project.id ?? '');
    setTitle(invoice?.title ?? '');
    setRupees(invoice ? minorToRupees(invoice.amountMinor) : '');
    setTaxRupees(invoice && invoice.taxMinor > 0 ? minorToRupees(invoice.taxMinor) : '');
    setDueOn(invoice?.dueOn ? invoice.dueOn.slice(0, 10) : '');
    setMilestoneId(invoice?.milestone?.id ?? '');
    setNotes(invoice?.notes ?? '');
    setContractId(invoice?.contractId ?? null);
  }, [open, invoice]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: title.trim(),
        amountMinor: rupeesToMinor(rupees),
        taxMinor: taxRupees.trim() ? rupeesToMinor(taxRupees) : 0,
        dueOn: dueOn || null,
        milestoneId: milestoneId || null,
        notes: notes.trim() || undefined,
      };
      return isEdit
        ? api<InvoiceSummary>(`/budget/invoices/${invoice!.id}`, {
            method: 'PATCH',
            body,
          })
        : api<InvoiceSummary>('/budget/invoices', {
            method: 'POST',
            body: { ...body, projectId, contractId, dueOn: dueOn || undefined },
          });
    },
    onSuccess: onSaved,
    onError: (cause) => setError(describe(cause)),
  });

  const missing = [
    !projectId && 'a project',
    !title.trim() && 'a title',
    !rupees.trim() && 'an amount',
  ].filter((item): item is string => Boolean(item));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={isEdit ? `Edit ${invoice?.number ?? 'draft'}` : 'Draft an invoice'}
      description="It starts as a draft. Amounts can only be changed before it is raised."
      footer={
        <div>
          {missing.length > 0 ? (
            <p className="mb-2 text-[11px] font-medium text-warn-ink">
              Still needed: {missing.join(', ')}.
            </p>
          ) : null}
          <button
            type="submit"
            form="invoice-form"
            disabled={save.isPending || missing.length > 0}
            className="btn-primary w-full"
          >
            {save.isPending ? <Spinner /> : null}
            {save.isPending ? 'Saving' : isEdit ? 'Save draft' : 'Create draft'}
          </button>
        </div>
      }
    >
      <form
        id="invoice-form"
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
          <label htmlFor="in-project" className="label label-required">
            Project
          </label>
          <select
            id="in-project"
            required
            value={projectId}
            onChange={(event) => {
              setProjectId(event.target.value);
              setMilestoneId('');
            }}
            className="input mt-1.5"
            disabled={isEdit}
          >
            <option value="">Choose a project…</option>
            {(projects.data ?? []).map((option) => (
              <option key={option.id} value={option.id}>
                {option.code} · {option.client.name} · {option.name}
              </option>
            ))}
          </select>
        </div>

        {/* Offered rather than applied: the amount is the person's call. */}
        {overage > 0 ? (
          <Alert tone="info">
            {formatMinor(overage)} of maintenance overage on this project looks
            uninvoiced.{' '}
            <button
              type="button"
              onClick={() => {
                setRupees(minorToRupees(overage));
                if (!title.trim()) setTitle('Maintenance overage');
                // Recorded so this invoice, and only this one, counts
                // against the contract's unbilled overage.
                setContractId(summary.data?.[0]?.contractIdForOverage ?? null);
              }}
              className="font-semibold underline"
            >
              Use that amount
            </button>
          </Alert>
        ) : null}

        <div>
          <label htmlFor="in-title" className="label label-required">
            Title
          </label>
          <input
            id="in-title"
            required
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="input mt-1.5"
            placeholder="Phase 2 — on handover"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="in-amount" className="label label-required">
              Amount (₹)
            </label>
            <input
              id="in-amount"
              type="number"
              min={0}
              step="0.01"
              value={rupees}
              onChange={(event) => setRupees(event.target.value)}
              className="input mt-1.5 tnum"
            />
          </div>
          <div>
            <label htmlFor="in-tax" className="label">
              Tax (₹)
            </label>
            <input
              id="in-tax"
              type="number"
              min={0}
              step="0.01"
              value={taxRupees}
              onChange={(event) => setTaxRupees(event.target.value)}
              className="input mt-1.5 tnum"
              aria-describedby="in-tax-hint"
            />
            <p id="in-tax-hint" className="mt-1.5 text-[11px] font-medium text-muted">
              Kept apart from the net, so GST does not have to be re-derived.
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="in-due" className="label">
              Due on
            </label>
            <input
              id="in-due"
              type="date"
              value={dueOn}
              onChange={(event) => setDueOn(event.target.value)}
              className="input mt-1.5"
            />
          </div>
          <div>
            <label htmlFor="in-milestone" className="label">
              Against a milestone
            </label>
            <select
              id="in-milestone"
              value={milestoneId}
              onChange={(event) => setMilestoneId(event.target.value)}
              className="input mt-1.5"
              disabled={!projectId}
            >
              <option value="">Not tied to one</option>
              {milestones.map((milestone) => (
                <option key={milestone.id} value={milestone.id}>
                  {milestone.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="in-notes" className="label">
            Notes
          </label>
          <textarea
            id="in-notes"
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
