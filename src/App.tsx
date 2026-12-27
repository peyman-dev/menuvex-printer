import { useCallback, useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import type { AgentStatus, Printer, PrintJob } from '../sdk/src/types';
import { api, desktop, errorText, type Config } from './lib/agent';
import { PAGE_TITLES, type PageKey } from './lib/nav';
import { ConnectionStatus } from './components/ConnectionStatus';
import { Icon, type IconName } from './components/ds';
import { DashboardPage } from './pages/DashboardPage';
import { PrintersPage } from './pages/PrintersPage';
import { AddPrinterPage } from './pages/AddPrinterPage';
import { PrinterDetailsPage } from './pages/PrinterDetailsPage';
import { QueuePage } from './pages/QueuePage';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { SettingsPage, type Theme } from './pages/SettingsPage';

const emptyConfig: Config = {
  port: 8765,
  maxAttempts: 3,
  autostart: true,
  raw_passthrough: { enabled: false, max_bytes: 1_048_576, printers: {} },
  printers: [],
  routes: [],
};

const NAV: { key: Exclude<PageKey, 'details'>; icon: IconName; label: string }[] = [
  { key: 'dashboard', icon: 'dashboard', label: 'داشبورد' },
  { key: 'printers', icon: 'printer', label: 'پرینترهای من' },
  { key: 'add', icon: 'plus', label: 'افزودن پرینتر' },
  { key: 'queue', icon: 'queue', label: 'صف چاپ' },
  { key: 'diagnostics', icon: 'diagnostics', label: 'عیب‌یابی' },
  { key: 'settings', icon: 'settings', label: 'تنظیمات' },
];

const PAGE_KEYS: PageKey[] = ['dashboard', 'printers', 'add', 'details', 'queue', 'diagnostics', 'settings'];

function initialTheme(): Theme {
  try {
    return localStorage.getItem('menuvex-theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export default function App() {
  const [page, setPage] = useState<PageKey>('dashboard');
  const [selectedPrinterId, setSelectedPrinterId] = useState('');
  const [config, setConfig] = useState<Config>(emptyConfig);
  const [printers, setPrinters] = useState<Printer[]>([]);
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState<Theme>(initialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('menuvex-theme', theme);
    } catch {
      /* storage unavailable (preview) — theme still applies to this session */
    }
  }, [theme]);

  const refresh = useCallback(async () => {
    if (!desktop) return;
    const [c, p, j, s] = await Promise.all([
      api.config(),
      api.printers(),
      api.queue(),
      api.status(),
    ]);
    setConfig(c);
    setPrinters(p);
    setJobs(j);
    setStatus(s);
  }, []);

  useEffect(() => {
    void refresh().catch((e) => setError(errorText(e)));
    if (!desktop) return;
    let disposed = false;
    let cleanup: (() => void)[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    void Promise.all([
      listen<string>('navigate', (e) => {
        // Tray/single-instance payloads: legacy tab names ('printers' | 'queue' |
        // 'settings') still map onto the new pages; 'open' lands on My Printers.
        const target = e.payload === 'open' ? 'printers' : e.payload;
        if ((PAGE_KEYS as string[]).includes(target)) setPage(target as PageKey);
      }),
      listen('agent-event', () => {
        clearTimeout(timer);
        timer = setTimeout(() => void refresh().catch((e) => setError(errorText(e))), 150);
      }),
    ]).then((f) => {
      if (disposed) f.forEach((fn) => fn());
      else cleanup = f;
    });
    const initial = setTimeout(() => void refresh().catch((e) => setError(errorText(e))), 1200);
    return () => {
      disposed = true;
      cleanup.forEach((f) => f());
      clearTimeout(timer);
      clearTimeout(initial);
    };
  }, [refresh]);

  function run(f: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    void f()
      .then(refresh)
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(false));
  }

  const save = async (c: Config) => {
    await api.save(c);
    setConfig(c);
  };

  const openDetails = (printerId: string) => {
    setSelectedPrinterId(printerId);
    setPage('details');
  };

  const pending = jobs.filter((j) => j.status === 'queued' || j.status === 'printing').length;
  const failed = jobs.filter((j) => j.status === 'failed').length;

  return (
    <div className="app">
      <aside>
        <div className="brand">
          <img className="brand-mark" src="/favicon.png" alt="MenuVex" />
          <div>
            MenuVex<small>PRINTER PLATFORM</small>
          </div>
        </div>
        <div className="workspace-label">فضای چاپ شما</div>
        <nav aria-label="صفحات اصلی">
          {NAV.map((item) => (
            <button
              className={page === item.key ? 'active' : ''}
              key={item.key}
              aria-current={page === item.key ? 'page' : undefined}
              onClick={() => setPage(item.key)}
            >
              <span className="nav-icon">
                <Icon name={item.icon} />
              </span>
              {item.label}
              {item.key === 'queue' && pending > 0 && <b>{pending.toLocaleString('fa-IR')}</b>}
              {item.key === 'diagnostics' && failed > 0 && <b>{failed.toLocaleString('fa-IR')}</b>}
              {item.key === 'printers' && printers.length > 0 && <b>{printers.length.toLocaleString('fa-IR')}</b>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-icon">⌁</div>
          <strong>محلی. امن. همیشه آماده.</strong>
          <p>
            چاپ مستقیم از MenuVex
            <br />
            بدون واسطهٔ ابری اجباری
          </p>
          <span className="mono">v1.0.0</span>
        </div>
      </aside>
      <main>
        <header>
          <span className="breadcrumb">
            MenuVex <span>/</span> {PAGE_TITLES[page]}
          </span>
          <div className="header-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm theme-toggle"
              aria-label={theme === 'dark' ? 'تم روشن' : 'تم تیره'}
              title={theme === 'dark' ? 'تم روشن' : 'تم تیره'}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
            </button>
            <ConnectionStatus status={status} desktop={desktop} />
          </div>
        </header>
        <div className="content">
          {!desktop && (
            <div className="notice">
              <strong>این صفحه پیش‌نمایش رابط است.</strong> اتصال به سخت‌افزار و keychain در مرورگر
              در دسترس نیست. برای استفاده واقعی برنامه Tauri را اجرا کنید؛ هیچ پرینتر یا job ساختگی
              نمایش داده نمی‌شود.
            </div>
          )}
          {error && (
            <div role="alert" className="notice error">
              {error}
              <button className="subtle" onClick={() => setError('')}>
                ×
              </button>
            </div>
          )}
          {status?.serverError && (
            <div role="alert" className="notice error" dir="ltr">
              {status.serverError}
            </div>
          )}

          {page === 'dashboard' && (
            <DashboardPage
              printers={printers}
              jobs={jobs}
              status={status}
              busy={busy}
              desktop={desktop}
              onNavigate={setPage}
              onRefresh={() => run(refresh)}
            />
          )}
          {page === 'printers' && (
            <PrintersPage
              printers={printers}
              config={config}
              save={save}
              disabled={!desktop || busy}
              run={run}
              onOpenDetails={openDetails}
            />
          )}
          {page === 'add' && (
            <AddPrinterPage
              config={config}
              save={save}
              onOpenDetails={openDetails}
              onGoPrinters={() => setPage('printers')}
            />
          )}
          {page === 'details' && (
            <PrinterDetailsPage
              printerId={selectedPrinterId}
              config={config}
              printers={printers}
              jobs={jobs}
              busy={busy}
              desktop={desktop}
              save={save}
              run={run}
              onBack={() => setPage('printers')}
              onRemoved={() => setPage('printers')}
            />
          )}
          {page === 'queue' && (
            <QueuePage
              jobs={jobs}
              printers={printers}
              busy={busy}
              desktop={desktop}
              run={run}
              refresh={refresh}
              onOpenPrinter={openDetails}
            />
          )}
          {page === 'diagnostics' && (
            <DiagnosticsPage
              printers={printers}
              jobs={jobs}
              desktop={desktop}
              busy={busy}
              onOpenPrinter={openDetails}
            />
          )}
          {page === 'settings' && (
            <SettingsPage
              config={config}
              save={save}
              run={run}
              disabled={!desktop || busy}
              theme={theme}
              onThemeChange={setTheme}
            />
          )}

          <footer>
            <span>تمام ارتباط سخت‌افزاری روی همین دستگاه انجام می‌شود.</span>
            <span className="mono">ESC/POS · USB · LAN · Bluetooth</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
