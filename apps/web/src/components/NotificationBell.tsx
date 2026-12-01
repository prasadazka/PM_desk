import type { NotificationFeed, NotificationSummary } from '@pm-desk/types';
import { NOTIFICATION_KIND_LABELS, unreadLabel } from '@pm-desk/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { Sheet } from './Sheet';
import { Spinner } from './Spinner';
import { BellIcon } from './icons';

/**
 * How often the bell asks again. The notices themselves are raised by a
 * nightly job, so there is nothing to catch up on minute by minute — this is
 * only so a tab left open since yesterday morning is not still showing
 * yesterday's count.
 */
const POLL_MS = 5 * 60 * 1000;

export function NotificationBell({ className = '' }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { can } = useAuth();

  const feed = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<NotificationFeed>('/notifications'),
    refetchInterval: POLL_MS,
    // A failed poll is not worth a message on screen: the bell simply keeps
    // showing the last count it knew.
    retry: 1,
  });

  const unread = feed.data?.unread ?? 0;

  const markRead = useMutation({
    mutationFn: (id: string) =>
      api<NotificationSummary>(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markAllRead = useMutation({
    mutationFn: () => api<{ read: number }>('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  /**
   * The sweep runs overnight, so anything fixed or broken during the day
   * shows up tomorrow. An admin can ask for it now instead of waiting, which
   * is also the only way to see the effect of fixing something.
   */
  const sweep = useMutation({
    mutationFn: () =>
      api<{ raised?: number; cleared?: number }>('/notifications/sweep', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  /** Tapping a notice is as good as acknowledging it, so it reads on the way. */
  const follow = (notice: NotificationSummary) => {
    if (!notice.isRead) markRead.mutate(notice.id);
    setOpen(false);
    navigate(notice.href);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={
          unread > 0 ? `Notifications, ${unread} unread` : 'Notifications, none unread'
        }
        className={`relative flex h-tap w-tap items-center justify-center rounded-field border border-line text-muted hover:text-ink ${className}`}
      >
        <BellIcon size={18} />
        {unread > 0 ? (
          <span
            // Decorative: the count is already in the button's label, so a
            // screen reader is not told it twice.
            aria-hidden
            className="tnum absolute right-0.5 top-0.5 min-w-[17px] rounded-full bg-bad px-1 text-[12px] font-bold leading-[17px] text-white"
          >
            {unreadLabel(unread)}
          </span>
        ) : null}
      </button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Notifications"
        description={
          unread > 0 ? `${unread} unread` : 'Nothing unread. Older notices stay for a while.'
        }
        closeOnBackdrop
        footer={
          unread > 0 || can('settings.manage') ? (
            <div className="flex gap-2.5">
              {can('settings.manage') ? (
                <button
                  type="button"
                  disabled={sweep.isPending}
                  onClick={() => sweep.mutate()}
                  className="btn-secondary flex-1"
                >
                  {sweep.isPending ? <Spinner /> : null}
                  Check now
                </button>
              ) : null}
              {unread > 0 ? (
                <button
                  type="button"
                  disabled={markAllRead.isPending}
                  onClick={() => markAllRead.mutate()}
                  className="btn-secondary flex-1"
                >
                  {markAllRead.isPending ? <Spinner /> : null}
                  Mark all read
                </button>
              ) : null}
            </div>
          ) : undefined
        }
      >
        {sweep.isSuccess && !sweep.isPending ? (
          <p className="mb-2 rounded-field bg-canvas px-3 py-2 text-[12px] font-medium text-muted">
            {sweep.data?.raised === 0 && sweep.data?.cleared === 0
              ? 'Checked just now — nothing has changed.'
              : `Checked just now — ${sweep.data?.raised ?? 0} raised, ${
                  sweep.data?.cleared ?? 0
                } cleared.`}
          </p>
        ) : null}

        {sweep.isError ? (
          <p className="mb-2 rounded-field bg-bad-soft px-3 py-2 text-[12px] font-medium text-bad-ink">
            That check could not run.
          </p>
        ) : null}

        {feed.isPending ? (
          <div className="flex justify-center py-8 text-muted">
            <Spinner className="h-5 w-5" />
          </div>
        ) : null}

        {feed.isError ? (
          <p className="py-6 text-center text-sm font-medium text-muted">
            Could not load these just now.
          </p>
        ) : null}

        {feed.isSuccess && feed.data.items.length === 0 ? (
          <p className="py-8 text-center text-sm font-medium text-muted">
            Nothing to tell you. Overdue milestones, tickets left sitting, maintenance
            coming up and money owed all turn up here.
          </p>
        ) : null}

        <ul className="divide-y divide-hairline">
          {(feed.data?.items ?? []).map((notice) => (
            <li key={notice.id}>
              <button
                type="button"
                onClick={() => follow(notice)}
                className="w-full px-1 py-3 text-left hover:bg-canvas"
              >
                <div className="flex items-start gap-2.5">
                  {/* An unread marker rather than a different background: the
                      list stays legible either way, including in dark mode. */}
                  <span
                    aria-hidden
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                      notice.isRead ? 'bg-transparent' : 'bg-accent'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-[13px] leading-snug ${
                        notice.isRead ? 'font-medium text-muted' : 'font-semibold text-ink'
                      }`}
                    >
                      {notice.title}
                      {notice.isRead ? null : <span className="sr-only"> (unread)</span>}
                    </p>
                    <p className="mt-0.5 text-[12px] font-medium text-muted">{notice.body}</p>
                    <p className="mt-1 text-[12px] font-semibold uppercase tracking-[0.4px] text-muted">
                      {NOTIFICATION_KIND_LABELS[notice.kind]} · {formatDateTime(notice.createdAt)}
                    </p>
                  </div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}
