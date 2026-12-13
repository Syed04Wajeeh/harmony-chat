import type { ActionSource, Button } from '@harmony/shared';
import { useState, type ReactNode } from 'react';
import { useAction } from '../../hooks/useAction.js';
import { ConfirmDialog } from '../Overlay.js';

interface Props {
  button: Button;
  /** The panel or message the button belongs to. */
  source: ActionSource;
  channelId: string;
  icon?: ReactNode;
  /** The bot cannot answer now. */
  disabled?: boolean;
}

const STYLE_CLASS = {
  primary: 'button button-primary',
  secondary: 'button',
  danger: 'button button-danger',
} as const;

/** A button a bot put on a panel or a message. */
export function ActionButton({ button, source, channelId, icon, disabled = false }: Props) {
  const { press, pending, missing } = useAction(button, source, channelId);
  const [confirming, setConfirming] = useState(false);

  const onClick = () => {
    if (button.confirm) setConfirming(true);
    else void press();
  };

  return (
    <>
      <button
        type="button"
        className={`${STYLE_CLASS[button.style ?? 'secondary']} action-button`}
        disabled={pending || missing || disabled}
        aria-busy={pending || undefined}
        title={missing ? `Requires the ${button.requiredPermission} permission` : undefined}
        onClick={onClick}
      >
        {pending ? <span className="spinner action-spinner" aria-hidden="true" /> : icon}
        {button.label}
      </button>
      {button.confirm && (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={button.confirm.title}
          description={button.confirm.body ?? ''}
          confirmLabel={button.confirm.confirmLabel ?? button.label}
          danger={button.style === 'danger'}
          onConfirm={() => void press()}
        />
      )}
    </>
  );
}

/** A row of buttons. */
export function ActionRow({
  buttons,
  source,
  channelId,
  disabled,
}: {
  buttons: readonly Button[];
  source: ActionSource;
  channelId: string;
  disabled?: boolean;
}) {
  return (
    <div className="action-row">
      {buttons.map((button) => (
        <ActionButton
          key={button.id}
          button={button}
          source={source}
          channelId={channelId}
          {...(disabled !== undefined && { disabled })}
        />
      ))}
    </div>
  );
}
