import React, { useState, useEffect, useCallback, useRef } from 'react';
import { EncryptView } from './components/EncryptView';
import { DecryptView } from './components/DecryptView';
import { InspectorView } from './components/InspectorView';
import { ToastContainer, type ToastMessage } from './components/ui/Toast';
import { HideXLogoMark, SunIcon, MoonIcon, AlertTriangleIcon } from './components/ui/Icons';

type Mode = 'hide' | 'reveal' | 'inspect';
type Theme = 'dark' | 'light';

const App: React.FC = () => {
  const [mode, setMode] = useState<Mode>('hide');
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return (localStorage.getItem('hidex-theme') as Theme) || 'dark';
    } catch {
      return 'dark';
    }
  });
  const [inspectFile, setInspectFile] = useState<File | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastIdRef = useRef(1);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('hidex-theme', theme);
    } catch {
      // Ignore storage quota errors
    }
  }, [theme]);

  // Subtle keyboard navigation: 1 Hide, 2 Reveal, 3 Inspector
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === '1') setMode('hide');
      else if (e.key === '2') setMode('reveal');
      else if (e.key === '3') setMode('inspect');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const notify = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'info') => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-1), { id, message, tone }]);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleInspectFile = useCallback((file: File) => {
    setInspectFile(file);
    setMode('inspect');
  }, []);

  const handleConsumeInspectFile = useCallback(() => {
    setInspectFile(null);
  }, []);

  const insecureContext =
    typeof window !== 'undefined' && (!window.isSecureContext || !window.crypto?.subtle);

  return (
    <div className="studio-shell">
      <header className="topbar">
        <button
          type="button"
          className="brand-btn"
          onClick={() => setMode('hide')}
          aria-label="HideX Home"
        >
          <HideXLogoMark size={21} />
          <span className="brand-wordmark">
            HideX<span className="brand-ver">2.0</span>
          </span>
        </button>

        <nav className="mode-tabs" aria-label="Workspace">
          <button
            type="button"
            className={`mode-tab ${mode === 'hide' ? 'active' : ''}`}
            aria-current={mode === 'hide' ? 'page' : undefined}
            onClick={() => setMode('hide')}
          >
            Hide
          </button>
          <button
            type="button"
            className={`mode-tab ${mode === 'reveal' ? 'active' : ''}`}
            aria-current={mode === 'reveal' ? 'page' : undefined}
            onClick={() => setMode('reveal')}
          >
            Reveal
          </button>
          <button
            type="button"
            className={`mode-tab ${mode === 'inspect' ? 'active' : ''}`}
            aria-current={mode === 'inspect' ? 'page' : undefined}
            onClick={() => setMode('inspect')}
          >
            Inspector
          </button>
        </nav>

        <div className="topbar-meta">
          <span className="local-note">Offline · Client-side</span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <SunIcon size={17} /> : <MoonIcon size={17} />}
          </button>
        </div>
      </header>

      {insecureContext && (
        <div className="sys-banner" role="alert">
          <AlertTriangleIcon size={15} style={{ flexShrink: 0 }} />
          <span>
            Web Crypto is disabled on <code className="mono">{window.location.origin}</code>. Open{' '}
            <a href={`http://localhost${window.location.port ? `:${window.location.port}` : ''}`}>
              http://localhost{window.location.port ? `:${window.location.port}` : ''}
            </a>{' '}
            or HTTPS to encrypt and decrypt.
          </span>
        </div>
      )}

      <main className="studio-main">
        {mode === 'hide' && (
          <EncryptView onNotify={notify} onInspectFile={handleInspectFile} />
        )}
        {mode === 'reveal' && <DecryptView onNotify={notify} />}
        {mode === 'inspect' && (
          <InspectorView
            externalFile={inspectFile}
            onConsumeExternal={handleConsumeInspectFile}
            onNotify={notify}
          />
        )}
      </main>

      <footer className="colophon">
        <span>AES-256-GCM · PBKDF2-600k · Keyed Feistel LSB · Zero uploads</span>
        <span>
          By <strong>Manish S P</strong> · MIT License
        </span>
      </footer>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};

export default App;
