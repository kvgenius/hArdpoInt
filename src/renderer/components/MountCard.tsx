import type { DashboardMount, MountPanel } from '../../shared/mountSchema';
import { canStartMount, getByPath, resolveHelpText, statusLabel } from '../../shared/mountSchema';

function formatMiB(value: number | null | undefined): string {
  if (value == null) return '—';
  if (value >= 1024) return `${(value / 1024).toFixed(1)} GiB`;
  return `${Math.round(value)} MiB`;
}

function formatCell(value: unknown, format?: 'bytes' | 'text'): string {
  if (value == null || value === '') return '—';
  if (format === 'bytes' && typeof value === 'number') {
    return formatMiB(value / (1024 * 1024));
  }
  return String(value);
}

// A symbol as well as a colour, so up and down are never told apart by colour alone.
function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`status-pill ${ok ? 'status-ok' : 'status-down'}`}>
      <span aria-hidden="true">{ok ? '●' : '○'}</span> {label}
    </span>
  );
}

export function MountCard({
  mount,
  busy,
  embedded,
  onStart,
  onStop,
  onPanelAction,
  onChooseDir,
  onUsePath,
  onEdit,
  onRemove,
}: {
  mount: DashboardMount;
  busy: string | null;
  embedded: boolean;
  onStart: () => void;
  onStop: () => void;
  onPanelAction: (panelId: string, actionId: string, row?: Record<string, unknown>) => void;
  onChooseDir: () => void;
  onUsePath: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const up = mount.reachable === true;
  const startOk = canStartMount(mount);
  const help = resolveHelpText(mount);

  const showStart = Boolean(mount.start) && startOk && !up;
  const showStop = Boolean(mount.stop) && up;
  // Open needs a reachable service; unknown status (no probe) still gets the button.
  const showOpen = Boolean(mount.open) && mount.reachable !== false;

  const launchLabel =
    mount.launch.mode === 'path'
      ? 'PATH'
      : mount.launch.mode === 'folder' && mount.launch.cwd
        ? mount.launch.cwd
        : 'Not set';

  const starting = busy === `${mount.id}-start`;
  const stopping = busy === `${mount.id}-stop`;

  return (
    <div className="service-card" role="group" aria-label={mount.name}>
      <div className="card-header">
        <h3 title={mount.name}>{mount.name}</h3>
        {mount.reachable != null && (
          <StatusPill ok={mount.reachable} label={statusLabel(mount, mount.reachable)} />
        )}
      </div>
      {mount.hostUrl && <p className="card-meta">{mount.hostUrl}</p>}

      <p className="card-meta folder-line">
        Launch from:{' '}
        {mount.launch.mode === 'folder' && mount.launch.cwd ? (
          <code className="install-path">{launchLabel}</code>
        ) : mount.launch.mode === 'path' ? (
          <strong>{launchLabel}</strong>
        ) : (
          <span className="muted">{launchLabel}</span>
        )}
        <button
          type="button"
          className="btn btn-sm"
          disabled={!!busy || embedded}
          title={embedded ? 'Use the Hardpoint desktop window to choose folders' : undefined}
          onClick={onChooseDir}
        >
          {mount.launch.mode === 'folder' ? 'Change folder' : 'Choose folder'}
        </button>
        {mount.launch.mode !== 'path' && (
          <button
            type="button"
            className="btn btn-sm"
            disabled={!!busy}
            title="Run the start command from anywhere, using programs found on your PATH"
            onClick={onUsePath}
          >
            Use PATH
          </button>
        )}
      </p>

      {help && <p className="muted mount-help">{help}</p>}

      {(showStart || (showStop && up) || showOpen) && (
      <div className="btn-row">
        {showStart && (
          <div className="action-with-cmd">
            <button type="button" className="btn" disabled={!!busy} aria-label={`Start ${mount.name}`} onClick={onStart}>
              {starting ? 'Starting…' : 'Start'}
            </button>
            <code className="cmd-preview" title={mount.start?.preview ?? mount.start?.command}>
              {mount.start?.preview ?? mount.start?.command}
            </code>
          </div>
        )}
        {showStop && up && (
          <div className="action-with-cmd">
            <button type="button" className="btn" disabled={!!busy} aria-label={`Stop ${mount.name}`} onClick={onStop}>
              {stopping ? 'Stopping…' : 'Stop'}
            </button>
            <code className="cmd-preview" title={mount.stop?.preview}>
              {mount.stop?.preview ??
                (mount.stop?.type === 'port' ? `port ${mount.stop.port}` : mount.stop?.type)}
            </code>
          </div>
        )}
        {showOpen && mount.open && (
          <div className="action-with-cmd">
            <button
              type="button"
              className="btn"
              aria-label={`${mount.open.label ?? 'Open'} (${mount.name}, opens in your browser)`}
              onClick={() => window.open(mount.open!.url, '_blank', 'noopener')}
            >
              {mount.open.label ?? 'Open'}
            </button>
            <code className="cmd-preview">{mount.open.url}</code>
          </div>
        )}
      </div>
      )}

      {mount.panels.map((panel) => (
        <MountPanelView
          key={panel.id}
          panel={panel}
          mount={mount}
          busy={busy}
          onPanelAction={onPanelAction}
        />
      ))}

      <div className="card-footer">
        <button type="button" className="btn btn-sm" disabled={!!busy} aria-label={`Edit ${mount.name}`} onClick={onEdit}>
          Edit
        </button>
        <button type="button" className="btn btn-sm" disabled={!!busy} aria-label={`Remove ${mount.name}`} onClick={onRemove}>
          Remove
        </button>
      </div>
    </div>
  );
}

function MountPanelView({
  panel,
  mount,
  busy,
  onPanelAction,
}: {
  panel: MountPanel;
  mount: DashboardMount;
  busy: string | null;
  onPanelAction: (panelId: string, actionId: string, row?: Record<string, unknown>) => void;
}) {
  const data = mount.panelData[panel.id] ?? { rows: [] };
  const rows = data.rows;
  const panelActions = panel.actions.filter((a) => a.scope === 'panel');
  const rowActions = panel.actions.filter((a) => a.scope === 'row');

  return (
    <div className="mount-panel">
      {panelActions.length > 0 && (
        <div className="btn-row panel-actions">
          {panelActions.map((a) => (
            <button
              key={a.id}
              type="button"
              className="btn"
              disabled={
                !!busy || (a.enabledWhen === 'panelHasRows' && rows.length === 0)
              }
              onClick={() => onPanelAction(panel.id, a.id)}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
      {/* data-label feeds the stacked, card-like layout the table switches to on phones. */}
      <table className="data-table">
        <thead>
          <tr>
            {panel.list.columns.map((c) => (
              <th key={c.header}>{c.header}</th>
            ))}
            {rowActions.length > 0 && (
              <th>
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={idx}>
              {panel.list.columns.map((c) => (
                <td key={c.header} data-label={c.header}>
                  {formatCell(getByPath(row, c.from), c.format)}
                </td>
              ))}
              {rowActions.length > 0 && (
                <td className="row-actions">
                  {rowActions.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      className="btn btn-sm"
                      disabled={!!busy}
                      aria-label={`${a.label} ${formatCell(getByPath(row, panel.list.columns[0]?.from ?? ''), panel.list.columns[0]?.format)}`}
                      onClick={() => onPanelAction(panel.id, a.id, row)}
                    >
                      {a.label}
                    </button>
                  ))}
                </td>
              )}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td
                colSpan={panel.list.columns.length + (rowActions.length > 0 ? 1 : 0)}
                className="muted"
              >
                {data.error ?? panel.list.emptyText ?? 'No rows'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
