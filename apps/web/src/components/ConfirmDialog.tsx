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
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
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
            Cancel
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
