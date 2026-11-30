import { useEffect, useRef, type ReactNode } from 'react';

import { CloseIcon } from './icons';

/**
 * One overlay for both breakpoints: a bottom sheet on a phone, a centred panel
 * from `sm` up. Mobile-first means the sheet is the default and the desktop
 * dialog is the override, not the other way round.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  closeOnEscape = true,
  closeOnBackdrop = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Off for content that cannot be recovered, such as a one-time password. */
  closeOnEscape?: boolean;
  /**
   * Off by default. These sheets hold forms, and a mis-aimed tap on the
   * backdrop throwing away everything typed is not a trade worth making; the
   * X and Cancel are both right there.
   */
  closeOnBackdrop?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  /** Whatever had focus before the sheet opened, so it can be handed back. */
  const opener = useRef<HTMLElement | null>(null);

  /**
   * Held in a ref so the effects below depend only on `open`.
   *
   * Callers pass an inline arrow for `onClose`, which is a new function on
   * every render. With `onClose` in a dependency array, each keystroke in the
   * sheet re-ran the effect — and the focus call inside it yanked the cursor
   * out of the field mid-typing.
   */
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  /**
   * Escape, plus a Tab loop. Without the loop, tabbing walks straight out of
   * the sheet onto the page behind the overlay — sign out, the nav links —
   * which for a modal is both disorienting and a way to act on things the
   * overlay says are unavailable.
   */
  useEffect(() => {
    if (!open) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && closeOnEscape) {
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panel.current) return;

      const focusable = [
        ...panel.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((node) => node.offsetParent !== null);
      if (focusable.length === 0) return;

      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;

      if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || active === panel.current)) {
        event.preventDefault();
        last.focus();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, closeOnEscape]);

  useEffect(() => {
    if (!open) return;

    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  // Runs once per opening. Lands on the first field rather than the Close
  // button, which is earlier in the DOM and used to win this race. On the way
  // out, focus goes back to whatever opened the sheet.
  useEffect(() => {
    if (!open) return;

    opener.current = document.activeElement as HTMLElement | null;
    const firstField = panel.current?.querySelector<HTMLElement>(
      'input:not([type="hidden"]), select, textarea',
    );
    (firstField ?? panel.current)?.focus();

    return () => {
      const target = opener.current;
      if (target?.isConnected) target.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      {closeOnBackdrop ? (
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute inset-0 bg-ink/40"
        />
      ) : (
        <div className="absolute inset-0 bg-ink/40" />
      )}
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="relative flex max-h-[92vh] w-full flex-col rounded-t-card bg-surface
                   focus:outline-none sm:max-w-lg sm:rounded-card"
      >
        <header className="flex items-start gap-3 border-b border-line px-4 py-3.5 sm:px-5">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold -tracking-[0.2px]">{title}</h2>
            {description ? (
              <p className="mt-1 text-xs font-medium text-muted">{description}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 -mt-1 flex h-tap w-tap shrink-0 items-center justify-center
                       rounded-field text-muted hover:bg-canvas hover:text-ink"
          >
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>

        {footer ? (
          <footer className="border-t border-line px-4 py-3.5 pb-[max(14px,env(safe-area-inset-bottom))] sm:px-5">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>
  );
}
