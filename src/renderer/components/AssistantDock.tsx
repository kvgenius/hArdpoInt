import { useCallback, useRef, useState } from 'react';
import { isEmbeddedHttpMode } from '../utils/api';
import { ChatPanel } from './ChatPanel';
import './chat.css';

const OPEN_KEY = 'hardpoint-assistant-open';

function readOpen(): boolean {
  try {
    return window.localStorage.getItem(OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Floating assistant, available on every view. The panel stays mounted while closed so the
 * conversation and any pending approval are not lost; the launcher shows when it needs attention.
 */
export function AssistantDock() {
  const agent = isEmbeddedHttpMode() ? undefined : window.hardpoint?.agent;
  const [open, setOpen] = useState(readOpen);
  const [status, setStatus] = useState({ running: false, needsApproval: false });

  const setOpenPersisted = useCallback((next: boolean) => {
    setOpen(next);
    try {
      window.localStorage.setItem(OPEN_KEY, next ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  }, []);

  const launcherRef = useRef<HTMLButtonElement>(null);
  // After closing, hand keyboard focus back to the launcher so it isn't lost on a hidden panel.
  const closeAndRefocus = useCallback(() => {
    setOpenPersisted(false);
    window.setTimeout(() => launcherRef.current?.focus(), 0);
  }, [setOpenPersisted]);

  if (!agent) return null;

  return (
    <div className="assistant-dock">
      <div className={`assistant-window${open ? '' : ' assistant-hidden'}`}>
        <ChatPanel agent={agent} open={open} onClose={closeAndRefocus} onStatus={setStatus} />
      </div>
      {!open && (
        <button
          ref={launcherRef}
          type="button"
          className={`btn assistant-launcher${status.needsApproval ? ' assistant-attention' : ''}`}
          aria-label={status.needsApproval ? 'Open the assistant, it needs your OK' : 'Open the assistant'}
          onClick={() => setOpenPersisted(true)}
        >
          Assistant
          {status.needsApproval ? ' · needs your OK' : status.running ? ' · working…' : ''}
        </button>
      )}
    </div>
  );
}
