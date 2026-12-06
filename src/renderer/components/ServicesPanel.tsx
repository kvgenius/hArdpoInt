import { useEffect, useState } from 'react';
import type { DashboardMount, Mount, MountTemplateInfo, ScanHit } from '../../shared/types';
import { blankMount } from '../../shared/mountSchema';
import { loopbackHostKey, loopbackPortFromUrl } from '../../shared/loopbackUrl';
import { hardpointClient } from '../utils/api';
import { Banner } from './Banner';
import { MountCard } from './MountCard';
import { MountStepper } from './MountStepper';
import {
  DEFAULT_VIEW,
  SORT_LABELS,
  applyMountView,
  countByState,
  isDefaultView,
  loadView,
  saveView,
  searchMounts,
  type MountView,
  type SortKey,
  type StatusFilter,
} from '../utils/mountView';

const FILTER_LABELS: Record<StatusFilter, string> = {
  all: 'All',
  up: 'Up',
  down: 'Down',
  unknown: 'Unknown',
};

export function ServicesPanel({
  loaded,
  mounts,
  busy,
  embedded,
  onBusy,
  onChanged,
}: {
  /** False until the first status arrives, so an empty list isn't mistaken for "no mounts yet". */
  loaded: boolean;
  mounts: DashboardMount[];
  busy: string | null;
  embedded: boolean;
  onBusy: (key: string | null) => void;
  onChanged: () => Promise<void>;
}) {
  const [templates, setTemplates] = useState<MountTemplateInfo[]>([]);
  const [scanHits, setScanHits] = useState<ScanHit[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);
  // Confirms a finished action ("Started Ollama") so a press never looks like it did nothing.
  const [notice, setNotice] = useState<string | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const [editing, setEditing] = useState<Mount | null>(null);
  const [view, setView] = useState<MountView>(loadView);

  useEffect(() => saveView(view), [view]);

  const counts = countByState(searchMounts(mounts, view.query));
  const visible = applyMountView(mounts, view);

  useEffect(() => {
    void hardpointClient.listMountTemplates().then(setTemplates).catch(() => setTemplates([]));
  }, []);

  // Clear a success note after a few seconds; errors stay until dismissed.
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(id);
  }, [notice]);

  async function run(key: string, fn: () => Promise<unknown>, success?: string) {
    onBusy(key);
    setPanelError(null);
    setNotice(null);
    try {
      await fn();
      await onChanged();
      if (success) setNotice(success);
    } catch (e) {
      setPanelError(e instanceof Error ? e.message : String(e));
    } finally {
      onBusy(null);
    }
  }

  async function handleScan() {
    setScanning(true);
    setPanelError(null);
    setNotice(null);
    try {
      setScanHits(await hardpointClient.scanServices());
    } catch (e) {
      setPanelError(e instanceof Error ? e.message : String(e));
    } finally {
      setScanning(false);
    }
  }

  function openFromScan(hit: ScanHit) {
    const port = hit.port;
    setEditing(
      blankMount({
        id: `mount-${Date.now().toString(36)}`,
        name: hit.suggestedName,
        hostUrl: hit.hostUrl,
        stop: {
          type: 'port',
          port,
          preview: `taskkill listeners on TCP ${port}`,
        },
      })
    );
  }

  async function addTemplate(tpl: MountTemplateInfo) {
    await run(
      `tpl-${tpl.id}`,
      async () => {
        const result = await hardpointClient.addFromTemplate(tpl.id);
        if (result.status === 'error') throw new Error(result.message);
        setShowTemplates(false);
      },
      `Added ${tpl.name}. Open its card to set the launch folder and start it.`
    );
  }

  function addBlankMount() {
    setEditing(
      blankMount({
        stop: {
          type: 'port',
          port: 8080,
          preview: 'taskkill listeners on TCP 8080',
        },
      })
    );
  }

  const addedUrls = new Set(
    mounts.map((s) => loopbackHostKey(s.hostUrl)).filter((k): k is string => Boolean(k))
  );
  const addedPorts = new Set(
    mounts.map((s) => loopbackPortFromUrl(s.hostUrl)).filter((p): p is number => p != null)
  );
  const newScanHits = (scanHits ?? []).filter((hit) => {
    const key = loopbackHostKey(hit.hostUrl);
    if (key && addedUrls.has(key)) return false;
    if (addedPorts.has(hit.port)) return false;
    return true;
  });

  if (editing) {
    return (
      <section className="card card-fill mount-editor">
        <MountStepper
          initial={editing}
          embedded={embedded}
          onCancel={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await onChanged();
          }}
        />
      </section>
    );
  }

  return (
    <section className="card card-fill">
      <div className="card-header">
        <h2>Mounts</h2>
        <div className="btn-row btn-row-flush">
          <button
            type="button"
            className="btn btn-sm"
            disabled={scanning || !!busy}
            onClick={() => void handleScan()}
          >
            {scanning ? 'Scanning…' : 'Scan localhost'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!!busy}
            aria-expanded={showTemplates}
            onClick={() => setShowTemplates((v) => !v)}
          >
            {showTemplates ? 'Hide templates' : 'Add from template'}
          </button>
          <button type="button" className="btn btn-sm" disabled={!!busy} onClick={addBlankMount}>
            Add mount
          </button>
        </div>
      </div>
      {panelError && (
        <Banner kind="error" onDismiss={() => setPanelError(null)}>
          {panelError}
        </Banner>
      )}
      {notice && (
        <Banner kind="success" onDismiss={() => setNotice(null)}>
          {notice}
        </Banner>
      )}
      <div className="scroll-body">

      {showTemplates && (
        <div className="preset-grid">
          {templates.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="preset-card"
              disabled={!!busy}
              onClick={() => void addTemplate(tpl)}
            >
              <strong>{tpl.name}</strong>
              <span className="muted">{tpl.description}</span>
              {tpl.defaultHostUrl && <code>{tpl.defaultHostUrl}</code>}
            </button>
          ))}
          {templates.length === 0 && (
            <p className="muted">No seed templates found (assets/mount-seeds.json).</p>
          )}
        </div>
      )}

      {scanHits && (
        <div className="scan-results" role="region" aria-label="Scan results">
          <div className="scan-head">
            <h3 className="scan-heading">Scan results</h3>
            <button type="button" className="btn btn-sm" onClick={() => setScanHits(null)}>
              Close results
            </button>
          </div>
          {newScanHits.length === 0 ? (
            <p className="muted" role="status">
              {scanHits.length === 0
                ? 'No known local servers are running right now. Start the one you want, then scan again.'
                : 'Everything found is already on the dashboard.'}
            </p>
          ) : (
            <ul className="scan-list">
              {newScanHits.map((hit) => (
                <li key={hit.port}>
                  <div>
                    <strong>{hit.suggestedName}</strong> <code>{hit.hostUrl}</code>
                    <span className="muted">
                      {' '}
                      · {hit.detail} · {hit.confidence} confidence
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!!busy}
                    aria-label={`Add ${hit.suggestedName} (${hit.hostUrl})`}
                    onClick={() => openFromScan(hit)}
                  >
                    Add
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!loaded ? (
        <p className="muted" role="status">
          Loading your mounts…
        </p>
      ) : mounts.length === 0 ? (
        // First run: say what a mount is and offer the three ways to make one.
        <div className="first-run">
          <h3>Nothing here yet</h3>
          <p>
            A <strong>mount</strong> is a card for a server on this PC (like Ollama or ComfyUI). It shows whether the
            server is running and gives you Start, Stop and Open buttons.
          </p>
          <div className="btn-row">
            <button type="button" className="btn" disabled={scanning || !!busy} onClick={() => void handleScan()}>
              {scanning ? 'Scanning…' : 'Find running servers'}
            </button>
            <button type="button" className="btn" disabled={!!busy} onClick={() => setShowTemplates(true)}>
              Pick from a template
            </button>
            <button type="button" className="btn" disabled={!!busy} onClick={addBlankMount}>
              Set one up by hand
            </button>
          </div>
        </div>
      ) : (
        <>
        {mounts.length > 1 && (
          <div className="mount-toolbar">
            <input
              className="mount-search"
              type="search"
              aria-label="Search mounts"
              placeholder="Search mounts…"
              value={view.query}
              onChange={(e) => setView({ ...view, query: e.target.value })}
            />
            <div className="mount-filters" role="group" aria-label="Filter by status">
              {(Object.keys(FILTER_LABELS) as StatusFilter[])
                .filter((f) => f !== 'unknown' || counts.unknown > 0 || view.filter === 'unknown')
                .map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`filter-chip${view.filter === f ? ' active' : ''}`}
                    aria-pressed={view.filter === f}
                    onClick={() => setView({ ...view, filter: f })}
                  >
                    {FILTER_LABELS[f]} <span className="muted">{counts[f]}</span>
                  </button>
                ))}
            </div>
            <label className="mount-sort">
              Sort
              <select
                value={view.sort}
                onChange={(e) => setView({ ...view, sort: e.target.value as SortKey })}
              >
                {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
                  <option key={key} value={key}>
                    {SORT_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {mounts.length > 1 && (
          <p className="sr-only" role="status">
            Showing {visible.length} of {mounts.length} mounts
          </p>
        )}
        {visible.length === 0 && (
          <p className="muted">
            No mounts match.{' '}
            {!isDefaultView(view) && (
              <button type="button" className="btn btn-sm" onClick={() => setView(DEFAULT_VIEW)}>
                Clear filters
              </button>
            )}
          </p>
        )}
        <div className="mount-grid">
        {visible.map((mount) => (
          <MountCard
            key={mount.id}
            mount={mount}
            busy={busy}
            embedded={embedded}
            onStart={() =>
              void run(
                `${mount.id}-start`,
                async () => {
                  const result = await hardpointClient.runMountAction(mount.id, 'start');
                  if (result.status === 'error') throw new Error(`Couldn't start ${mount.name}: ${result.message}`);
                },
                `Start sent to ${mount.name}. It can take a few seconds to show as running.`
              )
            }
            onStop={() =>
              void run(
                `${mount.id}-stop`,
                async () => {
                  const result = await hardpointClient.runMountAction(mount.id, 'stop');
                  if (result.status === 'error') throw new Error(`Couldn't stop ${mount.name}: ${result.message}`);
                },
                `Stopped ${mount.name}.`
              )
            }
            onPanelAction={(panelId, actionId, row) =>
              void run(`${mount.id}-${panelId}-${actionId}`, async () => {
                const result = await hardpointClient.runMountAction(mount.id, {
                  panelId,
                  actionId,
                  row,
                });
                if (result.status === 'error') throw new Error(result.message);
              })
            }
            onChooseDir={() =>
              void run(`dir-${mount.id}`, async () => {
                const pick = await hardpointClient.chooseMountDir();
                if (pick.status === 'cancelled') return;
                if (pick.status === 'error') throw new Error(pick.message);
                const next: Mount = {
                  ...mount,
                  launch: { mode: 'folder', cwd: pick.dir },
                };
                const result = await hardpointClient.saveMount(next);
                if (result.status === 'error') throw new Error(result.message);
              })
            }
            onUsePath={() =>
              void run(`path-${mount.id}`, async () => {
                const next: Mount = {
                  ...mount,
                  launch: { mode: 'path', cwd: null },
                };
                const result = await hardpointClient.saveMount(next);
                if (result.status === 'error') throw new Error(result.message);
              })
            }
            onEdit={() => setEditing(mount)}
            onRemove={() => {
              // Removing only forgets the card; it never touches the server's files or process.
              if (!window.confirm(`Remove “${mount.name}” from the dashboard?\n\nThis only deletes the card. The server itself is left alone.`)) return;
              void run(
                `del-${mount.id}`,
                async () => {
                  const result = await hardpointClient.deleteMount(mount.id);
                  if (result.status === 'error') throw new Error(result.message);
                },
                `Removed ${mount.name}.`
              );
            }}
          />
        ))}
        </div>
        </>
      )}
      </div>
    </section>
  );
}

