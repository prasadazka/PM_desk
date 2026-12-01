import type {
  AttachmentSummary,
  LinkKind,
  ProjectLinkSummary,
  ProjectNoteSummary,
} from '@pm-desk/types';
import {
  LINK_KINDS,
  LINK_KIND_LABELS,
  MAX_UPLOAD_BYTES,
  SENSITIVE_BY_DEFAULT,
  formatBytes,
  isBlockedUpload,
} from '@pm-desk/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type KeyboardEvent, useRef, useState } from 'react';

import { ApiError, api, apiDownload, getAccessToken } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { Alert } from './Alert';
import { ConfirmDialog } from './ConfirmDialog';
import { Spinner } from './Spinner';
import { LockIcon, PlusIcon } from './icons';

/**
 * Notes, links and files for one project. Grouped into a single component
 * because they share a project and a set of permissions, and because on a
 * phone they read as one column rather than three panes.
 */
export function ProjectWorkspace({
  projectId,
  /** Set on an archived project: everything reads, nothing writes. */
  readOnly = false,
}: {
  projectId: string;
  readOnly?: boolean;
}) {
  const [tab, setTab] = useState<'notes' | 'links' | 'files'>('notes');
  const { can } = useAuth();

  const tabs = [
    { key: 'notes' as const, label: 'Notes', allowed: can('note.read') },
    { key: 'links' as const, label: 'Links', allowed: can('link.read') },
    { key: 'files' as const, label: 'Files', allowed: can('note.read') },
  ].filter((entry) => entry.allowed);

  if (tabs.length === 0) return null;

  /**
   * Left and right arrows move between the tabs, and only the current one is
   * in the tab order — the keyboard pattern a tablist is expected to follow.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();

    const at = tabs.findIndex((entry) => entry.key === tab);
    const next = tabs[(at + step + tabs.length) % tabs.length];
    setTab(next.key);
    document.getElementById(`workspace-tab-${next.key}`)?.focus();
  };

  return (
    <section className="card">
      <div
        role="tablist"
        aria-label="Project workspace"
        className="flex gap-1 border-b border-line px-2 py-2"
      >
        {tabs.map((entry) => (
          <button
            key={entry.key}
            id={`workspace-tab-${entry.key}`}
            type="button"
            role="tab"
            aria-selected={tab === entry.key}
            aria-controls={`workspace-panel-${entry.key}`}
            tabIndex={tab === entry.key ? 0 : -1}
            onClick={() => setTab(entry.key)}
            onKeyDown={onKeyDown}
            className={`h-10 rounded-field px-3.5 text-xs font-semibold ${
              tab === entry.key ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-canvas'
            }`}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <div
        id={`workspace-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`workspace-tab-${tab}`}
      >
        {tab === 'notes' ? <Notes projectId={projectId} readOnly={readOnly} /> : null}
        {tab === 'links' ? <Links projectId={projectId} readOnly={readOnly} /> : null}
        {tab === 'files' ? <Files projectId={projectId} readOnly={readOnly} /> : null}
      </div>
    </section>
  );
}

// --- notes -----------------------------------------------------------------

function Notes({ projectId, readOnly }: { projectId: string; readOnly: boolean }) {
  const { can, user } = useAuth();
  /** Writing needs the capability AND a project that still accepts changes. */
  const may = (capability: Parameters<typeof can>[0]) => can(capability) && !readOnly;
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editBody, setEditBody] = useState('');
  const [removing, setRemoving] = useState<ProjectNoteSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const notes = useQuery({
    queryKey: ['notes', projectId],
    queryFn: () => api<ProjectNoteSummary[]>(`/notes?projectId=${projectId}`),
  });

  const refresh = () => {
    setError(null);
    void queryClient.invalidateQueries({ queryKey: ['notes', projectId] });
  };

  const add = useMutation({
    mutationFn: (payload: { body: string; parentId?: string }) =>
      api<ProjectNoteSummary>('/notes', { method: 'POST', body: { projectId, ...payload } }),
    onSuccess: () => {
      setBody('');
      setReplyBody('');
      setReplyTo(null);
      refresh();
    },
    onError: (cause) => setError(describe(cause)),
  });

  const change = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { body?: string; pinned?: boolean } }) =>
      api<ProjectNoteSummary>(`/notes/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: () => {
      setEditing(null);
      refresh();
    },
    onError: (cause) => setError(describe(cause)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api<void>(`/notes/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setRemoving(null);
      refresh();
    },
    onError: (cause) => {
      setRemoving(null);
      setError(describe(cause));
    },
  });

  return (
    <div className="p-4">
      {error ? (
        <div className="mb-3">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      {may('note.create') ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (add.isPending || !body.trim()) return;
            add.mutate({ body: body.trim() });
          }}
          className="mb-4"
        >
          <label htmlFor="note-body" className="sr-only">
            Add a note
          </label>
          <textarea
            id="note-body"
            rows={2}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            className="input h-auto resize-none py-2.5"
            placeholder="What happened, what was decided, what to remember."
          />
          <button
            type="submit"
            disabled={add.isPending || !body.trim()}
            className="btn-primary mt-2 h-10 px-4 text-xs"
          >
            {add.isPending ? <Spinner /> : null}
            Add note
          </button>
        </form>
      ) : null}

      {notes.isPending ? (
        <div className="flex justify-center py-8 text-muted">
          <Spinner className="h-5 w-5" />
        </div>
      ) : null}
      {notes.isSuccess && notes.data.length === 0 ? (
        <p className="py-6 text-center text-sm font-medium text-muted">No notes yet.</p>
      ) : null}

      <ul className="space-y-3">
        {(notes.data ?? []).map((note) => (
          <li key={note.id} className={`rounded-field border p-3 ${note.pinned ? 'border-accent bg-accent-soft/40' : 'border-line'}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold">
                {note.author?.name ?? 'Someone since removed'}
              </span>
              <span className="text-[12px] font-medium text-muted">
                {formatDateTime(note.createdAt)}
                {note.editedAt ? ' · edited' : ''}
              </span>
              {note.pinned ? <span className="chip bg-accent-soft text-accent-strong">Pinned</span> : null}
            </div>

            {editing === note.id ? (
              <div className="mt-2">
                <label htmlFor={`edit-${note.id}`} className="sr-only">
                  Edit note
                </label>
                <textarea
                  id={`edit-${note.id}`}
                  rows={3}
                  value={editBody}
                  onChange={(event) => setEditBody(event.target.value)}
                  className="input h-auto resize-none py-2.5"
                />
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={change.isPending || !editBody.trim()}
                    onClick={() => change.mutate({ id: note.id, patch: { body: editBody.trim() } })}
                    className="btn-primary h-9 px-3 text-xs"
                  >
                    Save
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className="btn-secondary h-9 px-3 text-xs">
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed">{note.body}</p>
            )}

            <div className="mt-2 flex flex-wrap gap-2">
              {may('note.create') ? (
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(replyTo === note.id ? null : note.id);
                    setReplyBody('');
                  }}
                  className="text-[12px] font-semibold text-accent hover:underline"
                >
                  Reply
                </button>
              ) : null}
              {note.author?.id === user?.id && editing !== note.id && !readOnly ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditing(note.id);
                    setEditBody(note.body);
                  }}
                  className="text-[12px] font-semibold text-muted hover:text-ink"
                >
                  Edit
                </button>
              ) : null}
              {may('project.update') ? (
                <button
                  type="button"
                  onClick={() => change.mutate({ id: note.id, patch: { pinned: !note.pinned } })}
                  className="text-[12px] font-semibold text-muted hover:text-ink"
                >
                  {note.pinned ? 'Unpin' : 'Pin'}
                </button>
              ) : null}
              {(note.author?.id === user?.id || can('project.update')) && !readOnly ? (
                <button
                  type="button"
                  onClick={() => setRemoving(note)}
                  className="text-[12px] font-semibold text-bad-ink hover:underline"
                >
                  Remove
                </button>
              ) : null}
            </div>

            {replyTo === note.id ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (add.isPending || !replyBody.trim()) return;
                  add.mutate({ body: replyBody.trim(), parentId: note.id });
                }}
                className="mt-2.5 border-t border-hairline pt-2.5"
              >
                <label htmlFor={`reply-${note.id}`} className="sr-only">
                  Reply
                </label>
                <textarea
                  id={`reply-${note.id}`}
                  rows={2}
                  value={replyBody}
                  onChange={(event) => setReplyBody(event.target.value)}
                  className="input h-auto resize-none py-2.5"
                  placeholder="Reply…"
                />
                <button
                  type="submit"
                  disabled={add.isPending || !replyBody.trim()}
                  className="btn-primary mt-2 h-9 px-3 text-xs"
                >
                  Reply
                </button>
              </form>
            ) : null}

            {note.replies.length > 0 ? (
              <ul className="mt-2.5 space-y-2 border-l-2 border-line pl-3">
                {note.replies.map((reply) => (
                  <li key={reply.id}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[12px] font-semibold">
                        {reply.author?.name ?? 'Someone since removed'}
                      </span>
                      <span className="text-[12px] font-medium text-muted">
                        {formatDateTime(reply.createdAt)}
                        {reply.editedAt ? ' · edited' : ''}
                      </span>
                    </div>
                    {editing === reply.id ? (
                      <div className="mt-1.5">
                        <label htmlFor={`edit-${reply.id}`} className="sr-only">
                          Edit reply
                        </label>
                        <textarea
                          id={`edit-${reply.id}`}
                          rows={2}
                          value={editBody}
                          onChange={(event) => setEditBody(event.target.value)}
                          className="input h-auto resize-none py-2.5"
                        />
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            disabled={change.isPending || !editBody.trim()}
                            onClick={() =>
                              change.mutate({ id: reply.id, patch: { body: editBody.trim() } })
                            }
                            className="btn-primary h-9 px-3 text-xs"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditing(null)}
                            className="btn-secondary h-9 px-3 text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-0.5 whitespace-pre-wrap text-[12px] leading-relaxed">
                        {reply.body}
                      </p>
                    )}

                    {/* A reply is somebody's words too, so it can be
                        corrected and withdrawn like any other note. */}
                    {(reply.author?.id === user?.id || can('project.update')) &&
                    editing !== reply.id &&
                    !readOnly ? (
                      <div className="mt-1 flex gap-2">
                        {reply.author?.id === user?.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(reply.id);
                              setEditBody(reply.body);
                            }}
                            className="text-[12px] font-semibold text-muted hover:text-ink"
                          >
                            Edit
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setRemoving(reply)}
                          className="text-[12px] font-semibold text-bad-ink hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>

      {/* A reply has no replies of its own, so don't warn about losing them. */}
      <ConfirmDialog
        open={removing !== null}
        title={removing?.parentId ? 'Remove this reply?' : 'Remove this note?'}
        description={
          removing?.parentId
            ? 'It disappears from the thread.'
            : 'It disappears from the project along with any replies to it.'
        }
        confirmLabel="Remove"
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}

// --- links -----------------------------------------------------------------

function Links({ projectId, readOnly }: { projectId: string; readOnly: boolean }) {
  const { can } = useAuth();
  /** Writing needs the capability AND a project that still accepts changes. */
  const may = (capability: Parameters<typeof can>[0]) => can(capability) && !readOnly;
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<LinkKind>('REPO');
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [sensitive, setSensitive] = useState(false);
  const [removing, setRemoving] = useState<ProjectLinkSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  /**
   * Anyone on the project can add a repository or staging URL. Restricting a
   * link is a manager's call, so those kinds are not offered to everyone
   * else — the server refuses them too, but being asked for something and
   * then refused is no way to treat anybody.
   */
  const maySeeSecrets = can('credential.view');
  const kinds = maySeeSecrets
    ? LINK_KINDS
    : LINK_KINDS.filter((option) => !SENSITIVE_BY_DEFAULT.includes(option));

  const links = useQuery({
    queryKey: ['links', projectId],
    queryFn: () => api<ProjectLinkSummary[]>(`/links?projectId=${projectId}`),
  });

  const refresh = () => {
    setError(null);
    void queryClient.invalidateQueries({ queryKey: ['links', projectId] });
  };

  const add = useMutation({
    mutationFn: () =>
      api<ProjectLinkSummary>('/links', {
        method: 'POST',
        body: { projectId, kind, label: label.trim(), url: url.trim(), isSensitive: sensitive },
      }),
    onSuccess: () => {
      setLabel('');
      setUrl('');
      setSensitive(false);
      refresh();
    },
    onError: (cause) => setError(describe(cause)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api<void>(`/links/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setRemoving(null);
      refresh();
    },
    onError: (cause) => {
      setRemoving(null);
      setError(describe(cause));
    },
  });

  return (
    <div className="p-4">
      {error ? (
        <div className="mb-3">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      {(links.data ?? []).length === 0 && links.isSuccess ? (
        <p className="py-6 text-center text-sm font-medium text-muted">
          No links yet. Repository, staging, live site, designs — wherever the work lives.
        </p>
      ) : null}

      <ul className="space-y-2">
        {(links.data ?? []).map((link) => (
          <li key={link.id} className="flex items-start gap-3 rounded-field border border-line p-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-semibold">{link.label}</span>
                <span className="chip bg-hold-soft text-hold-ink">
                  {LINK_KIND_LABELS[link.kind]}
                </span>
                {link.isSensitive ? (
                  <span className="chip flex items-center gap-1 bg-bad-soft text-bad-ink">
                    <LockIcon size={11} />
                    Restricted
                  </span>
                ) : null}
              </div>

              {link.isWithheld ? (
                <p className="mt-1 text-[12px] font-medium text-muted">
                  The address is not shown to you. Ask a manager if you need it.
                </p>
              ) : (
                <a
                  href={link.url ?? '#'}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="mt-1 block break-all text-[12px] font-medium text-accent hover:underline"
                >
                  {link.url}
                </a>
              )}
            </div>

            {may('link.manage') && !link.isWithheld ? (
              <button
                type="button"
                onClick={() => setRemoving(link)}
                className="shrink-0 rounded-field px-2 py-1 text-xs font-semibold text-bad-ink hover:bg-bad-soft"
              >
                Remove
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      {may('link.manage') ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (add.isPending || !label.trim() || !url.trim()) return;
            add.mutate();
          }}
          className="mt-4 space-y-2.5 border-t border-hairline pt-4"
        >
          <div className="grid gap-2.5 sm:grid-cols-[150px_1fr]">
            <div>
              <label htmlFor="link-kind" className="label">
                Kind
              </label>
              <select
                id="link-kind"
                value={kind}
                onChange={(event) => {
                  const next = event.target.value as LinkKind;
                  setKind(next);
                  // Credentials and hosting default to restricted; the safe
                  // default is the quiet one.
                  setSensitive(maySeeSecrets && SENSITIVE_BY_DEFAULT.includes(next));
                }}
                className="input mt-1.5"
              >
                {kinds.map((option) => (
                  <option key={option} value={option}>
                    {LINK_KIND_LABELS[option]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="link-label" className="label label-required">
                Label
              </label>
              <input
                id="link-label"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                className="input mt-1.5"
                placeholder="Production repository"
              />
            </div>
          </div>

          <div>
            <label htmlFor="link-url" className="label label-required">
              Address
            </label>
            <input
              id="link-url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              className="input mt-1.5"
              placeholder="github.com/azkashine/project"
            />
          </div>

          {maySeeSecrets ? (
            <label className="flex items-center gap-2.5 text-[13px] font-medium">
              <input
                type="checkbox"
                checked={sensitive}
                onChange={(event) => setSensitive(event.target.checked)}
                className="h-4 w-4 accent-accent"
              />
              Restricted — hide the address from anyone without credential access
            </label>
          ) : null}

          <button
            type="submit"
            disabled={add.isPending || !label.trim() || !url.trim()}
            className="btn-primary h-10 px-4 text-xs"
          >
            {add.isPending ? <Spinner /> : <PlusIcon size={15} />}
            Add link
          </button>
        </form>
      ) : null}

      <ConfirmDialog
        open={removing !== null}
        title={`Remove "${removing?.label ?? 'this link'}"?`}
        description="The link goes from this project. Nothing it points at is affected."
        confirmLabel="Remove"
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}

// --- files -----------------------------------------------------------------

function Files({ projectId, readOnly }: { projectId: string; readOnly: boolean }) {
  const { can, user } = useAuth();
  /** Writing needs the capability AND a project that still accepts changes. */
  const may = (capability: Parameters<typeof can>[0]) => can(capability) && !readOnly;
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [removing, setRemoving] = useState<AttachmentSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const files = useQuery({
    queryKey: ['files', projectId],
    queryFn: () => api<AttachmentSummary[]>(`/files?projectId=${projectId}`),
  });

  const refresh = () => {
    setError(null);
    void queryClient.invalidateQueries({ queryKey: ['files', projectId] });
  };

  /**
   * Sent with fetch rather than the shared `api` helper: this is multipart,
   * and the helper sets a JSON content type. The boundary has to be the
   * browser's.
   */
  const onPick = async (chosen: File | undefined) => {
    if (!chosen) return;
    setError(null);

    if (chosen.size > MAX_UPLOAD_BYTES) {
      setError(`That file is larger than the ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB limit.`);
      return;
    }
    if (isBlockedUpload(chosen.name)) {
      setError('That kind of file cannot be uploaded. Zip it if you need to share it.');
      return;
    }

    const form = new FormData();
    form.append('projectId', projectId);
    form.append('file', chosen);

    setBusy(true);
    try {
      const response = await fetch('/api/v1/files', {
        method: 'POST',
        credentials: 'include',
        headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
        body: form,
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string | string[] } | null;
        const message = Array.isArray(body?.message) ? body.message.join(' ') : body?.message;
        throw new Error(message ?? 'Could not upload that file.');
      }
      refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not upload that file.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const remove = useMutation({
    mutationFn: (id: string) => api<void>(`/files/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setRemoving(null);
      refresh();
    },
    onError: (cause) => {
      setRemoving(null);
      setError(describe(cause));
    },
  });

  /**
   * Fetched with the access token, then handed to the browser as a blob.
   * A bare link cannot carry an Authorization header, so one just gets a
   * 401 — which is exactly what the Download button used to do.
   */
  const download = async (file: AttachmentSummary) => {
    setError(null);
    setDownloading(file.id);
    try {
      const { blob, filename } = await apiDownload(
        `/files/${file.id}/download`,
        file.filename,
      );
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      // Released on the next tick: revoking immediately can cancel the
      // save in some browsers.
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(describe(cause));
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="p-4">
      {error ? (
        <div className="mb-3">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      {may('file.upload') ? (
        <div className="mb-4">
          <label htmlFor="file-input" className="label">
            Add a file
          </label>
          <input
            id="file-input"
            ref={input}
            type="file"
            disabled={busy}
            onChange={(event) => void onPick(event.target.files?.[0])}
            className="mt-1.5 block w-full text-[13px] font-medium text-muted
                       file:mr-3 file:h-10 file:cursor-pointer file:rounded-field
                       file:border file:border-field file:bg-surface file:px-3
                       file:text-xs file:font-semibold file:text-ink"
          />
          <p className="mt-1.5 text-[12px] font-medium text-muted">
            Up to {Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB. Programs and scripts
            are refused; zip them if they need sharing.
          </p>
          {busy ? (
            <p className="mt-2 flex items-center gap-2 text-[12px] font-medium text-muted">
              <Spinner className="h-4 w-4" />
              Uploading…
            </p>
          ) : null}
        </div>
      ) : null}

      {files.isSuccess && files.data.length === 0 ? (
        <p className="py-6 text-center text-sm font-medium text-muted">No files yet.</p>
      ) : null}

      <ul className="space-y-2">
        {(files.data ?? []).map((file) => (
          <li key={file.id} className="flex items-center gap-3 rounded-field border border-line p-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold">{file.filename}</p>
              <p className="mt-0.5 text-[12px] font-medium text-muted">
                {formatBytes(file.sizeBytes)} · {formatDateTime(file.createdAt)}
                {file.uploadedBy ? ` · ${file.uploadedBy.name}` : ''}
              </p>
            </div>
            <button
              type="button"
              disabled={downloading === file.id}
              onClick={() => void download(file)}
              className="btn-secondary h-9 shrink-0 px-2.5 text-xs"
            >
              {downloading === file.id ? <Spinner className="h-4 w-4" /> : null}
              Download
            </button>
            {(file.uploadedBy?.id === user?.id || can('project.update')) && !readOnly ? (
              <button
                type="button"
                onClick={() => setRemoving(file)}
                className="shrink-0 rounded-field px-2 py-1 text-xs font-semibold text-bad-ink hover:bg-bad-soft"
              >
                Remove
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      <ConfirmDialog
        open={removing !== null}
        title={`Remove "${removing?.filename ?? 'this file'}"?`}
        description="The file is deleted from storage and cannot be recovered."
        confirmLabel="Remove"
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}

function describe(cause: unknown): string {
  if (cause instanceof ApiError) return cause.messages.join(' ');
  return 'Could not reach the server. Try again.';
}
