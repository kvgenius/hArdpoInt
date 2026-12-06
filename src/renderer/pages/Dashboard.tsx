import { useCallback, useEffect, useState } from 'react';
import type {
  DashboardStatus,
  GpuProcess,
  McpScanResult,
  McpServerInfo,
  UpdateCheckResult,
} from '../../shared/types';
import {
  getPendingUpdateVersion,
  hardpointClient,
  isEmbeddedHttpMode,
  showHardpointWindow,
} from '../utils/api';
import { getEmbedOptions } from '../utils/themes';
import { McpPanel } from '../components/McpPanel';
import { ServicesPanel } from '../components/ServicesPanel';
import { CommandsPanel } from '../components/CommandsPanel';
import { Banner } from '../components/Banner';
import { TabList, panelDomId, tabDomId } from '../components/Tabs';
import { TailscalePanel } from '../components/TailscalePanel';
import { getCommandsApi, useFailedCommandCount } from '../utils/commandView';

const POLL_MS = 3000;

function formatMiB(value: number | null | undefined): string {
  if (value == null) return '—';
  if (value >= 1024) return `${(value / 1024).toFixed(1)} GiB`;
  return `${Math.round(value)} MiB`;
}

type GpuProcTab = 'active' | 'ui';

function formatProcessLine(p: GpuProcess): string {
  const bits = [`PID ${p.pid}`];
  if (p.type) bits.push(p.type);
  if (p.smPercent != null) bits.push(`SM ${p.smPercent}%`);
  if (p.memoryMiB != null) bits.push(formatMiB(p.memoryMiB));
  return `${p.name} (${bits.join(', ')})`;
}

function canKillGpuProcess(p: GpuProcess): boolean {
  return p.kind === 'active' && !/insufficient\s+permissions/i.test(p.name);
}

function GpuProcessTabs({
  processes,
  busy,
  onKill,
}: {
  processes: GpuProcess[];
  busy: string | null;
  onKill: (process: GpuProcess) => void;
}) {
  const [tab, setTab] = useState<GpuProcTab>('active');
  const active = processes.filter((p) => p.kind === 'active');
  const ui = processes.filter((p) => p.kind === 'ui');
  const list = tab === 'active' ? active : ui;
  const hint =
    tab === 'active'
      ? 'Programs doing real GPU work (models, video encoding). Kill stops the whole program at once, so it cannot save or unload cleanly. Windows often hides per-program VRAM.'
      : 'Desktop, browser and overlay windows that keep a GPU connection open for drawing. Usually idle.';

  return (
    <div className="gpu-proc-panel">
      <TabList
        className="gpu-proc-tabs"
        tabClassName="gpu-proc-tab"
        label="GPU processes"
        idBase="gpu"
        value={tab}
        onChange={(id) => setTab(id as GpuProcTab)}
        tabs={[
          { id: 'active', label: `Active / compute (${active.length})` },
          { id: 'ui', label: `UI & overlays (${ui.length})` },
        ]}
      />
      <p className="muted gpu-proc-hint">{hint}</p>
      <div
        className="proc-scroll"
        role="tabpanel"
        id={panelDomId('gpu', tab)}
        aria-labelledby={tabDomId('gpu', tab)}
        tabIndex={0}
      >
        {list.length > 0 ? (
          <ul className="proc-list">
            {list.map((p) => (
              <li key={p.pid} className="proc-row" title={formatProcessLine(p)}>
                <span className="proc-label">{p.name}</span>
                <span className="proc-meta">
                  PID {p.pid}
                  {p.type ? ` · ${p.type}` : ''}
                  {p.smPercent != null ? ` · SM ${p.smPercent}%` : ''}
                  {p.memoryMiB != null ? ` · ${formatMiB(p.memoryMiB)}` : ''}
                </span>
                <span className="proc-action">
                  {tab === 'active' && canKillGpuProcess(p) && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!!busy}
                      aria-label={`Kill ${p.name} (PID ${p.pid})`}
                      title={`Force-kill PID ${p.pid} (${p.name})`}
                      onClick={() => onKill(p)}
                    >
                      {busy === `kill-gpu-${p.pid}` ? 'Killing…' : 'Kill'}
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted proc-empty">
            {tab === 'active'
              ? 'Nothing classified as active compute right now.'
              : 'No UI / overlay clients reported.'}
          </p>
        )}
      </div>
    </div>
  );
}

type DashTab = 'dashboard' | 'commands' | 'log' | 'remote' | 'updates';

type UpdateUiStatus = 'idle' | 'checking' | UpdateCheckResult['status'];

export function Dashboard() {
  const [status, setStatus] = useState<DashboardStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateUiStatus>('idle');
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);
  const [tab, setTab] = useState<DashTab>('dashboard');
  const [mcp, setMcp] = useState<McpScanResult | null>(null);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const embedded = isEmbeddedHttpMode();
  const showEmbedBanner = embedded && !getEmbedOptions().bare;
  const [pendingUpdate, setPendingUpdate] = useState<string | null>(null);
  // A failed button press (kill, clear log). Separate from the poll error, which clears itself.
  const [actionError, setActionError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await hardpointClient.getStatus();
      setStatus(next);
      setError(null);
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      setError(`Can't refresh the status right now (${detail}). Hardpoint keeps trying every few seconds.`);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(id);
  }, [refresh]);

  const refreshMcp = useCallback(async () => {
    try {
      setMcp(await hardpointClient.listMcpServers());
      setMcpError(null);
    } catch (e) {
      setMcpError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  // Each scan lists every process, so poll gently, and slower when the dashboard isn't showing.
  useEffect(() => {
    if (embedded) return;
    void refreshMcp();
    const id = window.setInterval(() => void refreshMcp(), tab === 'dashboard' ? 8000 : 30000);
    return () => window.clearInterval(id);
  }, [embedded, tab, refreshMcp]);

  async function changeMcpConfig(
    action: () => Promise<{ status: 'ok' } | { status: 'cancelled' } | { status: 'error'; message: string }>
  ) {
    const result = await action();
    if (result.status === 'error') setMcpError(result.message);
    else setMcpError(null);
    await refreshMcp();
  }

  async function stopMcp(servers: McpServerInfo[]) {
    setBusy('mcp-stop');
    try {
      for (const server of servers) {
        const result = await hardpointClient.stopMcpServer(server.pid);
        if (result.status === 'error') throw new Error(result.message);
      }
      setMcpError(null);
    } catch (e) {
      setMcpError(e instanceof Error ? e.message : String(e));
    } finally {
      await refreshMcp();
      setBusy(null);
    }
  }

  // The embed can't check or install updates itself; it only points at the desktop window.
  useEffect(() => {
    if (!embedded) return;
    void getPendingUpdateVersion().then(setPendingUpdate);
  }, [embedded]);

  useEffect(() => {
    void hardpointClient.getAppVersion().then(setAppVersion).catch(() => setAppVersion(null));
  }, []);

  async function handleCheckForUpdates() {
    setUpdateStatus('checking');
    setUpdateMessage(null);
    try {
      const result = await hardpointClient.checkForUpdates();
      setUpdateStatus(result.status);
      if (result.status === 'available') {
        setUpdateMessage(
          `Version ${result.version} is available — it will download and install on restart.`
        );
      } else if (result.status === 'error' || result.status === 'unsupported') {
        setUpdateMessage(result.message ?? null);
      }
    } catch (e) {
      setUpdateStatus('error');
      setUpdateMessage(e instanceof Error ? e.message : String(e));
    }
  }

  async function runAction(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    setActionError(null);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function killGpuProcess(p: GpuProcess) {
    if (!window.confirm(`Force-kill ${p.name} (PID ${p.pid})?\n\nIt stops immediately and can't save or unload cleanly.`)) return;
    void runAction(`kill-gpu-${p.pid}`, async () => {
      const result = await hardpointClient.killGpuProcess(p.pid);
      if (result.status === 'error') throw new Error(result.message);
    });
  }

  const gpu = status?.gpu;
  const cpu = status?.cpu;
  const vramPct =
    gpu?.memoryUsedMiB != null && gpu?.memoryTotalMiB != null && gpu.memoryTotalMiB > 0
      ? Math.min(100, Math.round((gpu.memoryUsedMiB / gpu.memoryTotalMiB) * 100))
      : null;
  const ramPct =
    cpu?.memoryUsedMiB != null && cpu?.memoryTotalMiB != null && cpu.memoryTotalMiB > 0
      ? Math.min(100, Math.round((cpu.memoryUsedMiB / cpu.memoryTotalMiB) * 100))
      : null;

  const logCount = status?.commandLog.length ?? 0;
  const logFailed = (status?.commandLog ?? []).some((e) => !e.ok);
  const updateAvailable = updateStatus === 'available';
  const commandsApi = embedded ? undefined : getCommandsApi();
  const tailscaleApi = embedded ? undefined : window.hardpoint?.tailscale;
  const failedCommands = useFailedCommandCount();
  const tabs: { id: DashTab; label: string; badge?: string; alert?: boolean; ariaLabel?: string }[] = [
    { id: 'dashboard', label: 'Dashboard' },
    // Saved commands run only from the desktop window, so the embed never shows them.
    ...(commandsApi
      ? [
          {
            id: 'commands' as const,
            label: 'Commands',
            badge: failedCommands > 0 ? String(failedCommands) : undefined,
            alert: failedCommands > 0,
            ariaLabel: failedCommands > 0 ? `Commands, ${failedCommands} failed last run` : undefined,
          },
        ]
      : []),
    {
      id: 'log',
      label: 'Command log',
      badge: logCount > 0 ? String(logCount) : undefined,
      alert: logFailed,
      ariaLabel: logCount > 0 ? `Command log, ${logCount} ${logCount === 1 ? 'entry' : 'entries'}${logFailed ? ', some failed' : ''}` : undefined,
    },
    // Tailscale access is changed only from the desktop window, never from the embed or the tailnet.
    ...(tailscaleApi ? [{ id: 'remote' as const, label: 'Remote' }] : []),
    // Updates are handled in the desktop window, not the embed.
    ...(embedded
      ? []
      : [
          {
            id: 'updates' as const,
            label: 'Updates',
            badge: updateAvailable ? 'New' : undefined,
            alert: updateAvailable,
            ariaLabel: updateAvailable ? 'Updates, a new version is available' : undefined,
          },
        ]),
  ];

  return (
    <div className="dashboard">
      <TabList
        as="nav"
        className="view-tabs"
        tabClassName="view-tab"
        label="Views"
        idBase="view"
        value={tab}
        onChange={(id) => setTab(id as DashTab)}
        tabs={tabs.map((t) => ({
          id: t.id,
          ariaLabel: t.ariaLabel,
          label: (
            <>
              {t.label}
              {t.badge && <span className={`tab-badge${t.alert ? ' alert' : ''}`}>{t.badge}</span>}
            </>
          ),
        }))}
      />

      {(showEmbedBanner || pendingUpdate || error || actionError) && (
        <div className="banners">
          {showEmbedBanner && (
            <Banner kind="info">
              You're viewing Hardpoint in a browser (this is also how Tailscale access works). Folder pickers, saved commands,
              settings and updates only work in the Hardpoint desktop window.
            </Banner>
          )}
          {pendingUpdate && (
            <Banner kind="info">
              Hardpoint {pendingUpdate} is available.{' '}
              <button type="button" className="btn btn-sm" onClick={() => void showHardpointWindow()}>
                Open Hardpoint to update
              </button>
            </Banner>
          )}
          {error && <Banner kind="error">{error}</Banner>}
          {actionError && (
            <Banner kind="error" onDismiss={() => setActionError(null)}>
              {actionError}
            </Banner>
          )}
        </div>
      )}

      {tab === 'dashboard' && (
        <div
          className="dashboard-columns"
          role="tabpanel"
          id={panelDomId('view', 'dashboard')}
          aria-labelledby={tabDomId('view', 'dashboard')}
        >
          <div className="dashboard-col dashboard-col-system">
            <section className={`card card-gpu${gpu?.available ? '' : ' card-gpu-empty'}`}>
              <div className="card-header">
                <h2>GPU</h2>
                {gpu?.available && <span className="card-meta card-meta-inline">{gpu.name}</span>}
              </div>
              {!status ? (
                <p className="muted" role="status">
                  {error ? 'No GPU data yet — see the message above.' : 'Reading GPU stats…'}
                </p>
              ) : !gpu?.available ? (
                <p className="muted">
                  No NVIDIA graphics card found. GPU stats need an NVIDIA card with its driver installed (Hardpoint reads
                  them from the driver's <code>nvidia-smi</code> tool).
                </p>
              ) : (
                <>
                  <div className="vram-row">
                    <span>VRAM (video memory)</span>
                    <span>
                      {vramPct != null && vramPct >= 90 && <strong className="hot-note">Nearly full · </strong>}
                      {formatMiB(gpu.memoryUsedMiB)} / {formatMiB(gpu.memoryTotalMiB)}
                    </span>
                  </div>
                  <div
                    className="progress-bar"
                    role={vramPct != null ? 'progressbar' : undefined}
                    aria-label="VRAM used"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={vramPct ?? undefined}
                    aria-valuetext={vramPct != null ? `${vramPct}%${vramPct >= 90 ? ', nearly full' : ''}` : undefined}
                  >
                    <div
                      className={`progress-fill${vramPct != null && vramPct >= 90 ? ' hot' : ''}`}
                      style={{ width: vramPct != null ? `${vramPct}%` : '0%' }}
                    />
                  </div>
                  <div className="stat-grid stat-grid-3">
                    <div className="stat-tile">
                      <span className="stat-label">Utilization</span>
                      <span className="stat-value">
                        {gpu.utilizationGpu != null ? `${gpu.utilizationGpu}%` : '—'}
                      </span>
                    </div>
                    <div className="stat-tile">
                      <span className="stat-label">Temperature</span>
                      <span className="stat-value">
                        {gpu.temperatureC != null ? `${gpu.temperatureC}°C` : '—'}
                      </span>
                    </div>
                    <div className="stat-tile">
                      <span className="stat-label">VRAM used</span>
                      <span className="stat-value">{vramPct != null ? `${vramPct}%` : '—'}</span>
                    </div>
                  </div>
                  <GpuProcessTabs processes={gpu.processes} busy={busy} onKill={killGpuProcess} />
                </>
              )}
            </section>

            <section className="card card-cpu">
              <div className="card-header">
                <h2>CPU / System RAM</h2>
                {cpu?.available && (
                  <span className="card-meta card-meta-inline">{cpu.name ?? 'CPU'}</span>
                )}
              </div>
              {!status ? (
                <p className="muted" role="status">
                  {error ? 'No CPU data yet — see the message above.' : 'Reading CPU and memory stats…'}
                </p>
              ) : !cpu?.available ? (
                <p className="muted">CPU and memory stats aren't available right now.</p>
              ) : (
                <>
                  <div className="vram-row">
                    <span>RAM (system memory)</span>
                    <span>
                      {ramPct != null && ramPct >= 90 && <strong className="hot-note">Nearly full · </strong>}
                      {formatMiB(cpu.memoryUsedMiB)} / {formatMiB(cpu.memoryTotalMiB)}
                    </span>
                  </div>
                  <div
                    className="progress-bar"
                    role={ramPct != null ? 'progressbar' : undefined}
                    aria-label="RAM used"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={ramPct ?? undefined}
                    aria-valuetext={ramPct != null ? `${ramPct}%${ramPct >= 90 ? ', nearly full' : ''}` : undefined}
                  >
                    <div
                      className={`progress-fill${ramPct != null && ramPct >= 90 ? ' hot' : ''}`}
                      style={{ width: ramPct != null ? `${ramPct}%` : '0%' }}
                    />
                  </div>
                  <div className="stat-grid">
                    <div className="stat-tile">
                      <span className="stat-label">CPU util</span>
                      <span className="stat-value">
                        {cpu.utilizationPercent != null ? `${cpu.utilizationPercent}%` : '—'}
                      </span>
                    </div>
                    <div className="stat-tile">
                      <span className="stat-label">RAM used</span>
                      <span className="stat-value">{ramPct != null ? `${ramPct}%` : '—'}</span>
                    </div>
                  </div>
                </>
              )}
            </section>
          </div>

          <div className="dashboard-col dashboard-col-services">
            <ServicesPanel
              loaded={status !== null}
              mounts={status?.mounts ?? []}
              busy={busy}
              embedded={embedded}
              onBusy={setBusy}
              onChanged={refresh}
            />
            {!embedded && (
              <McpPanel
                result={mcp}
                busy={busy}
                error={mcpError}
                onRefresh={() => void refreshMcp()}
                onStop={(server) => {
                  if (window.confirm(`Stop ${server.name} (PID ${server.pid})?`)) void stopMcp([server]);
                }}
                onStopOrphans={(servers) => {
                  if (window.confirm(`Stop ${servers.length} orphaned MCP server(s)?`)) void stopMcp(servers);
                }}
                onAddConfig={() => void changeMcpConfig(() => hardpointClient.addMcpConfigFile())}
                onRemoveConfig={(file) => void changeMcpConfig(() => hardpointClient.removeMcpConfigFile(file))}
              />
            )}
          </div>
        </div>
      )}

      {tab === 'commands' && commandsApi && (
        <div
          className="tab-panel"
          role="tabpanel"
          id={panelDomId('view', 'commands')}
          aria-labelledby={tabDomId('view', 'commands')}
        >
          <CommandsPanel api={commandsApi} />
        </div>
      )}

      {tab === 'remote' && tailscaleApi && (
        <div
          className="tab-panel tab-panel-scroll"
          role="tabpanel"
          id={panelDomId('view', 'remote')}
          aria-labelledby={tabDomId('view', 'remote')}
        >
          <TailscalePanel api={tailscaleApi} />
        </div>
      )}

      {tab === 'log' && (
        <section
          className="card card-fill"
          role="tabpanel"
          id={panelDomId('view', 'log')}
          aria-labelledby={tabDomId('view', 'log')}
        >
          <div className="card-header">
            <h2>Command log</h2>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!!busy || logCount === 0}
              onClick={() => void runAction('clear-log', () => hardpointClient.clearCommandLog())}
            >
              Clear log
            </button>
          </div>
          <p className="muted log-intro">The start, stop and other commands Hardpoint ran for your mounts this session.</p>
          {logCount === 0 ? (
            <p className="muted">Nothing has run yet this session. Start or stop a mount and it will show up here.</p>
          ) : (
            <ul className="cmd-log">
              {status!.commandLog.map((entry) => (
                <li key={entry.id} className={entry.ok ? 'cmd-ok' : 'cmd-fail'}>
                  <span className="cmd-time">{new Date(entry.at).toLocaleTimeString()}</span>
                  {/* Words and a symbol, not just colour, so a failure is clear to everyone. */}
                  <span className="cmd-state">{entry.ok ? '✓ OK' : '✕ Failed'}</span>
                  <code>{entry.command}</code>
                  {entry.detail && <span className="cmd-detail">{entry.detail}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'updates' && (
        <section
          className="card card-updates"
          role="tabpanel"
          id={panelDomId('view', 'updates')}
          aria-labelledby={tabDomId('view', 'updates')}
        >
          <h2>Updates</h2>
          <p className="card-meta">
            {appVersion ? `You're running version ${appVersion}.` : 'Loading version…'}
          </p>
          <div className="btn-row">
            <button
              type="button"
              className="btn"
              disabled={updateStatus === 'checking' || updateStatus === 'unsupported'}
              onClick={() => void handleCheckForUpdates()}
            >
              {updateStatus === 'checking' ? 'Checking…' : 'Check for updates'}
            </button>
          </div>
          {/* One live region so the result of the check is announced when it arrives. */}
          <div role="status" aria-live="polite">
            {updateStatus === 'checking' && <p className="muted">Looking for a newer version…</p>}
            {updateStatus === 'not-available' && <p className="muted">You're up to date.</p>}
            {updateStatus === 'available' && updateMessage && <p className="update-note">{updateMessage}</p>}
            {updateStatus === 'error' && updateMessage && (
              <p className="banner banner-error">
                Couldn't check for updates: {updateMessage} Check your internet connection and try again.
              </p>
            )}
            {updateStatus === 'unsupported' && (
              <p className="muted">
                {updateMessage ??
                  'Update checks only work in an installed Hardpoint, not in the browser embed or a development build.'}
              </p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
