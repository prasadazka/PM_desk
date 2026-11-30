import { Sheet } from './Sheet';
import { Spinner } from './Spinner';

/**
 * A confirmation step for actions that are hard to walk back.
 *
 * Archiving a team has no undo anywhere in the UI, and deactivating someone
 * cuts off their live sessions immediately — neither should happen on a single
 * stray tap, least of all on a phone.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  /**
   * Worth setting whenever the action is itself a kind of cancelling: a
   * dialog offering "Cancel" beside "Cancel invoice" asks people to read
   * carefully at the one moment they are least likely to.
   */
  cancelLabel = 'Cancel',
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Sheet
      open={open}
      onClose={onCancel}
      title={title}
      footer={
        <div className="flex gap-2.5">
          <button type="button" onClick={onCancel} className="btn-secondary flex-1">
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="btn-danger flex-1"
          >
            {busy ? <Spinner /> : null}
            {confirmLabel}
          </button>
        </div>
      }
    >
      <p className="text-[13px] font-medium leading-relaxed text-muted">{description}</p>
    </Sheet>
  );
}
