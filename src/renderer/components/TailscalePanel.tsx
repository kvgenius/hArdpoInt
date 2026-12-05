import { useEffect, useState } from 'react';
import type { TailscaleApi, TailscaleSettings } from '../../shared/tailscale';

type Loaded = TailscaleSettings & { serveCommand: string };

/** Desktop window only. Lets other devices on your tailnet use Hardpoint through `tailscale serve`. */
export function TailscalePanel({ api }: { api: TailscaleApi }) {
  const [settings, setSettings] = useState<Loaded | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [logins, setLogins] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .get()
      .then((s) => {
        if (!alive) return;
        setSettings(s);
        setEnabled(s.enabled);
        setLogins(s.allowedLogins.join('\n'));
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [api]);

  async function save() {
    setSaved(false);
    const allowedLogins = logins
      .split(/[\s,;]+/)
      .map((l) => l.trim())
      .filter(Boolean);
    try {
      const result = await api.set({ enabled, allowedLogins });
      if (result.status === 'error') {
        setError(result.message);
        return;
      }
      setError(null);
      setSaved(true);
      setSettings((prev) => (prev ? { ...prev, ...result.settings } : prev));
      setLogins(result.settings.allowedLogins.join('\n'));
      setEnabled(result.settings.enabled);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <section className="card">
      <h2>Tailscale access</h2>
      <p className="card-meta">
        Let your other devices open this dashboard through Tailscale. Hardpoint itself stays on
        127.0.0.1; <code>tailscale serve</code> on this PC forwards your tailnet to it and tells
        Hardpoint who is calling. Anyone allowed here can start and stop your servers and change
        mounts, so list only logins you trust.
      </p>

      <label className="field">
        <span>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Allow
          access over Tailscale
        </span>
      </label>

      <label className="field">
        Allowed Tailscale logins, one per line, written exactly as Tailscale shows them (a GitHub
        login is <code>name@github</code>, with no <code>.com</code>; a Google one is{' '}
        <code>name@gmail.com</code>). If a device is refused, its page prints the login to add.
        <textarea rows={3} value={logins} onChange={(e) => setLogins(e.target.value)} />
      </label>

      <div className="btn-row">
        <button type="button" className="btn" onClick={() => void save()} disabled={!settings}>
          Save
        </button>
      </div>
      {saved && <p className="muted">Saved.</p>}
      {error && <p className="banner banner-error">{error}</p>}

      {settings && (
        <>
          <h3>Turn on the tailnet side</h3>
          <p className="muted">Run this once in PowerShell on this PC, then open the address it prints:</p>
          <pre>
            <code>{settings.serveCommand}</code>
          </pre>
          <p className="muted">
            The page is reached by this PC's name ({settings.hostnames.join(', ')}). Funnel is not
            supported and is refused: only signed-in tailnet users on the list get in. Stop sharing with{' '}
            <code>tailscale serve reset</code>.
          </p>
        </>
      )}
    </section>
  );
}
