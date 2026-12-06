import type { ReactNode } from 'react';

/**
 * A message strip. Errors are announced at once (`alert`); info and success politely (`status`).
 * Pass `onDismiss` to let the user close it.
 */
export function Banner({
  kind,
  children,
  onDismiss,
}: {
  kind: 'error' | 'info' | 'success';
  children: ReactNode;
  onDismiss?: () => void;
}) {
  return (
    <div className={`banner banner-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <div className="banner-body">{children}</div>
      {onDismiss && (
        <button type="button" className="banner-close" aria-label="Dismiss message" onClick={onDismiss}>
          <span aria-hidden="true">×</span>
        </button>
      )}
    </div>
  );
}
