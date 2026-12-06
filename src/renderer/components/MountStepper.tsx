import { useEffect, useMemo, useRef, useState } from 'react';
import type { Mount } from '../../shared/mountSchema';
import {
  blankMount,
  isHttpUrl,
  normalizeMount,
  parseMountJson,
  portFromHostUrl,
} from '../../shared/mountSchema';
import { hardpointClient } from '../utils/api';
import { Banner } from './Banner';
import { TabList, panelDomId, tabDomId } from './Tabs';

const STEPS = ['Identity', 'Launch', 'Start', 'Stop', 'Panels', 'Review'] as const;

export function MountStepper({
  initial,
  embedded,
  onCancel,
  onSaved,
}: {
  initial: Mount;
  embedded: boolean;
  onCancel: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [draft, setDraft] = useState<Mount>(() => normalizeMount(initial) ?? blankMount(initial));
  const [stepIndex, setStepIndex] = useState(0);
  const [mode, setMode] = useState<'visual' | 'json'>('visual');
  const [jsonText, setJsonText] = useState(() => JSON.stringify(draft, null, 2));
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState<boolean | null>(null);

  const step = STEPS[stepIndex];
  const rootRef = useRef<HTMLDivElement>(null);
  // On a phone the page is stacked, so the editor can open below the fold; bring it into view.
  useEffect(() => {
    rootRef.current?.scrollIntoView({ block: 'start' });
  }, []);
  const initialJson = useMemo(() => JSON.stringify(normalizeMount(initial) ?? blankMount(initial)), [initial]);
  const dirty = mode === 'json' ? jsonText.trim() !== JSON.stringify(JSON.parse(initialJson), null, 2) : JSON.stringify(draft) !== initialJson;

  function cancel() {
    if (dirty && !window.confirm('Discard your changes to this mount?')) return;
    onCancel();
  }

  useEffect(() => {
    if (mode === 'json') {
      setJsonText(JSON.stringify(draft, null, 2));
      setJsonError(null);
    }
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps -- sync when switching to JSON only

  useEffect(() => {
    let cancelled = false;
    const url = draft.probe ? null : draft.hostUrl?.trim();
    if (!url) {
      setProbe(null);
      return;
    }
    const t = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(2_000) });
          if (!cancelled) {
            setProbe(res.ok || (res.status >= 400 && res.status < 500));
          }
        } catch {
          if (!cancelled) setProbe(false);
        }
      })();
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [draft.hostUrl, draft.probe]);

  function applyJson(): boolean {
    const parsed = parseMountJson(jsonText);
    if (!parsed.ok) {
      setJsonError(parsed.error);
      return false;
    }
    setDraft(parsed.mount);
    setJsonError(null);
    return true;
  }

  function switchToVisual() {
    if (mode === 'json' && !applyJson()) return;
    setMode('visual');
  }

  function switchToJson() {
    setJsonText(JSON.stringify(draft, null, 2));
    setJsonError(null);
    setMode('json');
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      let mount = draft;
      if (mode === 'json') {
        const parsed = parseMountJson(jsonText);
        if (!parsed.ok) {
          setJsonError(parsed.error);
          setBusy(false);
          return;
        }
        mount = parsed.mount;
      }
      const result = await hardpointClient.saveMount(mount);
      if (result.status === 'error') throw new Error(result.message);
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function pickFolder() {
    setBusy(true);
    try {
      const pick = await hardpointClient.chooseMountDir();
      if (pick.status === 'cancelled') return;
      if (pick.status === 'error') throw new Error(pick.message);
      setDraft((d) => ({ ...d, launch: { mode: 'folder', cwd: pick.dir } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mount-stepper" ref={rootRef}>
      <div className="card-header">
        <h2>{initial.name ? `Edit mount` : 'Add mount'}</h2>
        <div className="btn-row btn-row-flush" role="group" aria-label="Editing mode">
          <button
            type="button"
            className={`btn btn-sm${mode === 'visual' ? ' active-tab' : ''}`}
            aria-pressed={mode === 'visual'}
            onClick={switchToVisual}
          >
            Form
          </button>
          <button
            type="button"
            className={`btn btn-sm${mode === 'json' ? ' active-tab' : ''}`}
            aria-pressed={mode === 'json'}
            title="Edit the raw settings (for advanced changes like resource tables)"
            onClick={switchToJson}
          >
            Advanced (JSON)
          </button>
        </div>
      </div>

      {error && (
        <Banner kind="error" onDismiss={() => setError(null)}>
          {error}
        </Banner>
      )}

      {mode === 'visual' && (
        <>
          <TabList
            className="stepper-tabs"
            tabClassName="gpu-proc-tab"
            label="Steps"
            idBase="step"
            value={step}
            onChange={(id) => setStepIndex(STEPS.indexOf(id as (typeof STEPS)[number]))}
            tabs={STEPS.map((s, i) => ({ id: s, label: `${i + 1}. ${s}` }))}
          />

          {step === 'Identity' && (
            <div className="stepper-body" role="tabpanel" id={panelDomId('step', step)} aria-labelledby={tabDomId('step', step)}>
              <label className="field">
                Name
                <input
                  value={draft.name}
                  autoComplete="off"
                  aria-invalid={!draft.name.trim() ? true : undefined}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </label>
              <label className="field">
                Host URL (where the server listens)
                <input
                  value={draft.hostUrl ?? ''}
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      hostUrl: e.target.value.trim() || null,
                    })
                  }
                  placeholder="http://127.0.0.1:11434"
                />
              </label>
              <label className="field">
                Open button URL (optional)
                <input
                  value={draft.open?.url ?? ''}
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => {
                    const url = e.target.value;
                    setDraft({
                      ...draft,
                      open: url.trim() ? { url, label: draft.open?.label } : null,
                    });
                  }}
                  placeholder="http://127.0.0.1:8188/"
                />
              </label>
              <div className="btn-row" style={{ margin: 0 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!draft.hostUrl}
                  onClick={() => setDraft({ ...draft, open: draft.hostUrl ? { url: draft.hostUrl, label: draft.open?.label } : null })}
                >
                  Use Host URL
                </button>
              </div>
              {draft.open && !isHttpUrl(draft.open.url.trim()) && (
                <p className="muted">The Open button needs a URL starting with http:// or https://.</p>
              )}
              <label className="field">
                Status check
                <select
                  value={draft.probe?.type ?? 'http'}
                  onChange={(e) => {
                    const type = e.target.value;
                    setDraft({
                      ...draft,
                      probe:
                        type === 'process'
                          ? { type: 'process' }
                          : type === 'tcp'
                            ? { type: 'tcp', port: portFromHostUrl(draft.hostUrl, 8080) }
                            : null,
                    });
                  }}
                >
                  <option value="http">HTTP request to Host URL</option>
                  <option value="tcp">TCP port open</option>
                  <option value="process">Process running from launch folder</option>
                </select>
              </label>
              {draft.probe?.type === 'tcp' && (
                <label className="field">
                  TCP port
                  <input
                    type="number"
                    inputMode="numeric"
                    value={draft.probe.port}
                    onChange={(e) => {
                      const port = Number(e.target.value);
                      setDraft({
                        ...draft,
                        probe: { type: 'tcp', port: Number.isFinite(port) ? port : 8080 },
                      });
                    }}
                  />
                </label>
              )}
              {draft.probe?.type === 'process' && (
                <p className="muted">
                  Up when any process&apos;s executable lives under the launch folder. Good for UDP
                  game servers that have no HTTP endpoint.
                </p>
              )}
              {!draft.probe && (
                <p className="muted" role="status">
                  Check of the Host URL: {probe == null ? 'not checked yet' : probe ? '● Reachable' : '○ Not reachable'}
                </p>
              )}
            </div>
          )}

          {step === 'Launch' && (
            <div className="stepper-body" role="tabpanel" id={panelDomId('step', step)} aria-labelledby={tabDomId('step', step)}>
              <p className="muted">
                The folder Hardpoint runs the start command from. Pick <strong>Use PATH</strong> if the program is
                installed system-wide (like <code>ollama</code>).
              </p>
              <div className="btn-row">
                <button
                  type="button"
                  className={`btn${draft.launch.mode === 'unset' ? '' : ' btn-sm'}`}
                  onClick={() => setDraft({ ...draft, launch: { mode: 'unset', cwd: null } })}
                >
                  Not set
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setDraft({ ...draft, launch: { mode: 'path', cwd: null } })}
                >
                  Use PATH
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={embedded || busy}
                  onClick={() => void pickFolder()}
                >
                  Choose folder
                </button>
              </div>
              <p className="card-meta">
                Current:{' '}
                {draft.launch.mode === 'path'
                  ? 'PATH'
                  : draft.launch.cwd ?? 'Not set'}
              </p>
            </div>
          )}

          {step === 'Start' && (
            <div className="stepper-body" role="tabpanel" id={panelDomId('step', step)} aria-labelledby={tabDomId('step', step)}>
              <label className="field">
                Start command
                <input
                  value={draft.start?.command ?? ''}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => {
                    const command = e.target.value;
                    setDraft({
                      ...draft,
                      start: command.trim()
                        ? {
                            type: 'shell',
                            command,
                            preview: draft.start?.preview,
                            cwdRequired: draft.start?.cwdRequired,
                          }
                        : null,
                    });
                  }}
                  placeholder="ollama serve"
                />
              </label>
              <label className="field">
                Preview (optional)
                <input
                  value={draft.start?.preview ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      start: draft.start
                        ? { ...draft.start, preview: e.target.value || undefined }
                        : null,
                    })
                  }
                />
              </label>
              <label className="field check">
                <input
                  type="checkbox"
                  checked={Boolean(draft.start?.cwdRequired)}
                  disabled={!draft.start}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      start: draft.start
                        ? { ...draft.start, cwdRequired: e.target.checked }
                        : null,
                    })
                  }
                />
                Don&apos;t allow Start until a launch folder is chosen
              </label>
            </div>
          )}

          {step === 'Stop' && (
            <div className="stepper-body" role="tabpanel" id={panelDomId('step', step)} aria-labelledby={tabDomId('step', step)}>
              <label className="field">
                Stop method
                <select
                  value={draft.stop?.type ?? 'port'}
                  onChange={(e) => {
                    const type = e.target.value;
                    setDraft({
                      ...draft,
                      stop:
                        type === 'process'
                          ? { type: 'process', preview: draft.stop?.preview }
                          : type === 'shell'
                            ? draft.stop?.type === 'shell'
                              ? draft.stop
                              : null
                            : {
                                type: 'port',
                                port: portFromHostUrl(draft.hostUrl, 8080),
                                preview: draft.stop?.preview,
                              },
                    });
                  }}
                >
                  <option value="port">Kill what is listening on a TCP port</option>
                  <option value="process">Kill processes running from launch folder</option>
                  {draft.stop?.type === 'shell' && <option value="shell">Shell command</option>}
                </select>
              </label>
              {draft.stop?.type === 'shell' && (
                <p className="muted">
                  Shell stop command: <code>{draft.stop.command}</code> (change it in Advanced (JSON)).
                </p>
              )}
              {draft.stop?.type !== 'process' && draft.stop?.type !== 'shell' && (
                <label className="field">
                  Stop port
                  <input
                    type="number"
                    inputMode="numeric"
                    value={
                      draft.stop?.type === 'port'
                        ? draft.stop.port ?? portFromHostUrl(draft.hostUrl, 8080)
                        : portFromHostUrl(draft.hostUrl, 8080)
                    }
                    onChange={(e) => {
                      const port = Number(e.target.value);
                      setDraft({
                        ...draft,
                        stop: {
                          type: 'port',
                          port: Number.isFinite(port) ? port : 8080,
                          preview: draft.stop?.preview,
                          afterShell: draft.stop?.afterShell,
                        },
                      });
                    }}
                  />
                </label>
              )}
              <label className="field">
                Preview (optional)
                <input
                  value={draft.stop?.preview ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      stop: draft.stop
                        ? { ...draft.stop, preview: e.target.value || undefined }
                        : {
                            type: 'port',
                            port: portFromHostUrl(draft.hostUrl, 8080),
                            preview: e.target.value || undefined,
                          },
                    })
                  }
                />
              </label>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setDraft({ ...draft, stop: null })}
              >
                Clear stop
              </button>
            </div>
          )}

          {step === 'Panels' && (
            <div className="stepper-body" role="tabpanel" id={panelDomId('step', step)} aria-labelledby={tabDomId('step', step)}>
              <p className="muted">
                Panels are optional tables on the card, like the list of loaded models on Ollama. They are easiest to
                edit in <strong>Advanced (JSON)</strong>. Here you can keep them as they are or clear them.
              </p>
              <p className="card-meta">
                {draft.panels.length === 0
                  ? 'No panels configured.'
                  : `${draft.panels.length} panel(s): ${draft.panels.map((p) => p.id).join(', ')}`}
              </p>
              {draft.panels.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setDraft({ ...draft, panels: [] })}
                >
                  Clear panels
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={switchToJson}>
                Edit panels in Advanced (JSON)
              </button>
            </div>
          )}

          {step === 'Review' && (
            <div className="stepper-body" role="tabpanel" id={panelDomId('step', step)} aria-labelledby={tabDomId('step', step)}>
              <p className="muted">This is what will be saved. Check it, then save.</p>
              <pre className="json-preview" tabIndex={0} aria-label="Mount settings that will be saved">
                {JSON.stringify(draft, null, 2)}
              </pre>
            </div>
          )}

          {/* Sticky on small screens so Next / Save never scrolls away. */}
          <div className="btn-row stepper-nav form-bar">
            <button
              type="button"
              className="btn"
              disabled={stepIndex === 0}
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            >
              Back
            </button>
            {stepIndex < STEPS.length - 1 ? (
              <button
                type="button"
                className="btn"
                onClick={() => setStepIndex((i) => Math.min(STEPS.length - 1, i + 1))}
              >
                Next
              </button>
            ) : (
              <button type="button" className="btn" disabled={busy} onClick={() => void save()}>
                {busy ? 'Saving…' : 'Save mount'}
              </button>
            )}
            <button type="button" className="btn" disabled={busy} onClick={cancel}>
              Cancel
            </button>
          </div>
        </>
      )}

      {mode === 'json' && (
        <div className="stepper-body">
          <label className="field">
            Mount settings (JSON)
            <textarea
              className="json-editor"
              value={jsonText}
              aria-invalid={jsonError ? true : undefined}
              onChange={(e) => {
                setJsonText(e.target.value);
                setJsonError(null);
              }}
              spellCheck={false}
            />
          </label>
          {jsonError && <Banner kind="error">{jsonError}</Banner>}
          <div className="btn-row form-bar">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                if (applyJson()) void save();
              }}
            >
              {busy ? 'Saving…' : 'Save mount'}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={cancel}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
