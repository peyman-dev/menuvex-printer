import { useEffect, useMemo, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  Activity,
  AlertCircle,
  Bluetooth,
  Check,
  CircleHelp,
  Eye,
  Filter,
  HardDrive,
  LoaderCircle,
  Network,
  Plus,
  Radio,
  RefreshCw,
  Router,
  Search,
  Settings2,
  ShieldCheck,
  Usb,
  X,
} from 'lucide-react';
import {
  api,
  desktop,
  errorText,
  type Config,
  type DeviceCandidate,
  type DeviceTestResult,
  type DiscoveryEvent,
  type NetworkInterfaceInfo,
  type PrinterConfig,
  type RegisteredDevice,
} from '../lib/agent';

type Props = {
  config: Config;
  save: (config: Config) => Promise<void>;
  onRegistered: (device: RegisteredDevice) => Promise<void>;
};

const categoryLabels: Record<string, string> = {
  printer: 'چاپگر',
  scale: 'ترازو',
  scanner: 'اسکنر بارکد',
  hid: 'USB / HID',
  serial: 'درگاه سریال',
  industrial: 'تجهیزات صنعتی',
  gateway: 'درگاه شبکه',
  sensor: 'حسگر',
  unknown: 'تجهیز ناشناخته',
};

const statusLabel: Record<string, string> = {
  unknown: 'شناسایی‌نشده',
  candidate: 'نیازمند آزمون',
  identified: 'شناسایی‌شده',
  unsupported: 'پشتیبانی نمی‌شود',
  compatible: 'سازگار',
  detected: 'پیدا شد',
  reachable: 'پاسخ‌گو',
  'permission-required': 'نیازمند مجوز سیستم',
  tested: 'آزمون اتصال شد',
  unverified: 'اتصال آزموده شد · سازگاری نامشخص',
};

const phaseLabel: Record<string, string> = {
  local: 'دستگاه‌های متصل به رایانه',
  network: 'زیرشبکهٔ انتخاب‌شده',
  neighbors: 'شناسه‌های شبکه',
  ssdp: 'تجهیزات UPnP',
  mdns: 'چاپگرها و اسکنرهای mDNS',
  bluetooth: 'Bluetooth Low Energy',
};

function StatusPill({
  tone,
  children,
}: {
  tone: 'blue' | 'green' | 'amber' | 'red' | 'gray';
  children: React.ReactNode;
}) {
  const colors = {
    blue: 'bg-hub-blue-soft text-hub-blue',
    green: 'bg-hub-teal-soft text-hub-teal',
    amber: 'bg-hub-amber-soft text-hub-amber',
    red: 'bg-hub-red-soft text-hub-red',
    gray: 'bg-slate-100 text-slate-600',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${colors[tone]}`}
    >
      {children}
    </span>
  );
}

function categoryIcon(category: string) {
  if (category === 'printer' || category === 'scanner') return <HardDrive size={17} />;
  if (category === 'serial' || category === 'hid') return <Usb size={17} />;
  if (category === 'gateway' || category === 'industrial') return <Router size={17} />;
  if (category === 'sensor' || category === 'scale') return <Activity size={17} />;
  return <CircleHelp size={17} />;
}

function compatibilityTone(status: string): 'green' | 'amber' | 'red' | 'gray' {
  if (status === 'compatible') return 'green';
  if (status === 'identified' || status === 'candidate') return 'amber';
  if (status === 'unsupported') return 'red';
  return 'gray';
}

function emptyPrinter(name: string, host: string, port: number): PrinterConfig {
  return {
    id: `hub-printer:${crypto.randomUUID()}`,
    name,
    connection: { type: 'network', host, port },
    paperMm: 80,
    widthDots: 576,
    copies: 1,
    cut: true,
    fontFamily: 'Noto Sans Arabic',
    fontSize: 24,
  };
}

export function DiscoveryCenter({ config, save, onRegistered }: Props) {
  const [interfaces, setInterfaces] = useState<NetworkInterfaceInfo[]>([]);
  const [interfacesLoading, setInterfacesLoading] = useState(desktop);
  const [listenerReady, setListenerReady] = useState(!desktop);
  const [selectedInterface, setSelectedInterface] = useState('');
  const [subnet, setSubnet] = useState('');
  const [candidates, setCandidates] = useState<Record<string, DeviceCandidate>>({});
  const [tests, setTests] = useState<Record<string, DeviceTestResult>>({});
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<
    Record<string, { completed: number; total: number; message: string }>
  >({});
  const [sourceErrors, setSourceErrors] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [details, setDetails] = useState<DeviceCandidate | null>(null);
  const [configure, setConfigure] = useState<DeviceCandidate | null>(null);
  const [draftName, setDraftName] = useState('');
  const [paperMm, setPaperMm] = useState(80);
  const [widthDots, setWidthDots] = useState(576);
  const [testingId, setTestingId] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualHost, setManualHost] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualPort, setManualPort] = useState(9100);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(false);

  const activeInterface = interfaces.find((item) => item.id === selectedInterface) ?? null;
  const allCandidates = useMemo(() => Object.values(candidates), [candidates]);
  const visibleCandidates = useMemo(
    () => allCandidates.filter((candidate) => filter === 'all' || candidate.category === filter),
    [allCandidates, filter],
  );
  const scanAllowed = Boolean(activeInterface?.scanAllowed);
  const scanDisabled =
    !desktop ||
    running ||
    interfacesLoading ||
    !listenerReady ||
    Boolean(selectedInterface && (!scanAllowed || !subnet.trim()));
  const scanProgress = Object.values(progress).filter((item) => item.total > 0);
  const progressTotal = scanProgress.reduce((sum, item) => sum + item.total, 0);
  const progressDone = scanProgress.reduce(
    (sum, item) => sum + Math.min(item.completed, item.total),
    0,
  );
  const progressPercent = progressTotal ? Math.round((progressDone / progressTotal) * 100) : 0;

  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    void api
      .networkInterfaces()
      .then((items) => {
        if (!alive) return;
        setInterfaces(items);
      })
      .catch((problem) => {
        if (alive) setError(errorText(problem));
      })
      .finally(() => {
        if (alive) setInterfacesLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!desktop) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<DiscoveryEvent>('hub-discovery', (event) => {
      const payload = event.payload;
      if (payload.type === 'started') {
        setRunning(true);
        setSourceErrors([]);
      } else if (payload.type === 'device') {
        setCandidates((current) => ({ ...current, [payload.device.id]: payload.device }));
      } else if (payload.type === 'progress') {
        setProgress((current) => ({
          ...current,
          [payload.progress.phase]: {
            completed: payload.progress.completed,
            total: payload.progress.total,
            message: payload.progress.message,
          },
        }));
      } else if (payload.type === 'sourceError') {
        setSourceErrors((current) => [...current, `${payload.source}: ${payload.message}`]);
      } else if (payload.type === 'complete') {
        setRunning(false);
        setNotice(
          payload.stopped
            ? 'جستجو به درخواست شما متوقف شد.'
            : `جستجو تمام شد؛ ${payload.count.toLocaleString('fa-IR')} مورد پیدا شد.`,
        );
      }
    })
      .then((stop) => {
        if (disposed) stop();
        else {
          unlisten = stop;
          setListenerReady(true);
        }
      })
      .catch((problem) => {
        if (!disposed) setError(errorText(problem));
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  async function startScan() {
    if (!desktop) return;
    if (selectedInterface && !scanAllowed) {
      setError('برای جستجوی شبکه، یک رابط خصوصیِ متصل را انتخاب کنید.');
      return;
    }
    if (selectedInterface && !subnet.trim()) {
      setError('پیش از جستجو، زیرشبکهٔ دقیق را به‌شکل CIDR وارد کنید.');
      return;
    }
    setError('');
    setNotice('');
    setCandidates({});
    setTests({});
    setProgress({});
    setSourceErrors([]);
    setSelected(new Set());
    setRunning(true);
    try {
      await api.startDiscovery(
        selectedInterface || undefined,
        selectedInterface ? subnet.trim() : undefined,
      );
    } catch (problem) {
      setRunning(false);
      setError(errorText(problem));
    }
  }

  async function stopScan() {
    try {
      await api.stopDiscovery();
    } catch (problem) {
      setError(errorText(problem));
    }
  }

  async function testCandidate(candidate: DeviceCandidate) {
    setTestingId(candidate.id);
    setError('');
    setNotice('');
    try {
      const result = await api.testDiscoveredDevice(candidate.id);
      setTests((current) => ({ ...current, [candidate.id]: result }));
      setNotice(result.message);
    } catch (problem) {
      setTests((current) => {
        const next = { ...current };
        delete next[candidate.id];
        return next;
      });
      setError(errorText(problem));
    } finally {
      setTestingId('');
    }
  }

  function beginConfigure(candidate: DeviceCandidate) {
    setConfigure(candidate);
    setDraftName(candidate.name);
    setPaperMm(80);
    setWidthDots(576);
    setError('');
  }

  async function registerCandidate(candidate: DeviceCandidate, overrideName?: string) {
    const name = (overrideName ?? candidate.name).trim();
    const result = tests[candidate.id];
    if (!result?.reached) throw new Error('ابتدا آزمون اتصال این دستگاه را اجرا کنید.');
    const registered = await api.registerDiscoveredDevice(candidate.id, name, paperMm, widthDots);
    await onRegistered(registered);
    setNotice(
      registered.compatibilityStatus === 'compatible'
        ? 'دستگاه ثبت شد و پروفایل چاپگر سازگار به مرکز دستگاه‌ها اضافه شد. چاپ فیزیکی را جداگانه بررسی کنید.'
        : 'دستگاه در فهرست تجهیزات ثبت شد؛ تا تأیید پروتکل یا درایور، عملیات سخت‌افزاری روی آن فعال نیست.',
    );
    setConfigure(null);
    setSelected((current) => {
      const next = new Set(current);
      next.delete(candidate.id);
      return next;
    });
  }

  async function confirmConfigure(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!configure) return;
    setBusy(true);
    try {
      await registerCandidate(configure, draftName);
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  }

  async function ignoreCandidate(candidate: DeviceCandidate) {
    try {
      await api.ignoreDiscoveredDevice(candidate.id);
      setCandidates((current) => {
        const next = { ...current };
        delete next[candidate.id];
        return next;
      });
      setSelected((current) => {
        const next = new Set(current);
        next.delete(candidate.id);
        return next;
      });
      if (details?.id === candidate.id) setDetails(null);
    } catch (problem) {
      setError(errorText(problem));
    }
  }

  async function registerSelected() {
    const chosen = allCandidates.filter((item) => selected.has(item.id));
    if (!chosen.length) return;
    if (chosen.some((item) => !tests[item.id]?.reached)) {
      setError('برای ثبت گروهی، ابتدا اتصال همهٔ موارد انتخاب‌شده را جداگانه آزمایش کنید.');
      return;
    }
    setBusy(true);
    try {
      for (const candidate of chosen) await registerCandidate(candidate);
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  }

  async function saveManual(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const profile = emptyPrinter(manualName.trim(), manualHost.trim(), manualPort);
      await save({
        ...config,
        printers: [...config.printers.filter((item) => item.id !== profile.id), profile],
      });
      setManualOpen(false);
      setManualHost('');
      setManualName('');
      setNotice('پروفایل ذخیره شد؛ برای تأیید اتصال و چاپ، از مرکز دستگاه‌ها استفاده کنید.');
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  }

  const toggleSelected = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="space-y-7">
      <section className="overflow-hidden rounded-panel border border-hub-line bg-white shadow-panel">
        <div className="grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_330px] lg:p-8">
          <div className="flex flex-col justify-center">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-hub-blue">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-hub-blue-soft">
                <Search size={15} />
              </span>
              راه‌اندازی تجهیزات
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">
              جستجوی خودکار تجهیزات
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-7 text-hub-muted">
              شبکهٔ انتخاب‌شده، USB، HID، درگاه‌های سریال و Bluetooth LE بررسی می‌شوند. پیدا شدن یک
              دستگاه به معنی سازگاری یا اعتماد نیست؛ اتصال و ثبت فقط با اقدام شما انجام می‌شود.
            </p>
            {!desktop && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-hub-amber/20 bg-hub-amber-soft p-3 text-xs leading-6 text-hub-amber">
                <AlertCircle size={16} className="mt-1 shrink-0" />
                جستجوی سخت‌افزار فقط در برنامهٔ دسکتاپ Tauri اجرا می‌شود؛ پیش‌نمایش مرورگر هیچ
                دستگاهی را شبیه‌سازی نمی‌کند.
              </div>
            )}
            {error && (
              <div
                role="alert"
                className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-hub-red/20 bg-hub-red-soft p-3 text-sm text-hub-red"
              >
                <span>{error}</span>
                <button className="rounded p-1" onClick={() => setError('')} aria-label="بستن">
                  <X size={15} />
                </button>
              </div>
            )}
            {notice && (
              <div
                role="status"
                className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-hub-teal/20 bg-hub-teal-soft p-3 text-sm text-hub-teal"
              >
                <span>{notice}</span>
                <button className="rounded p-1" onClick={() => setNotice('')} aria-label="بستن">
                  <X size={15} />
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-col justify-center gap-3 rounded-xl bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-3">
              <label className="text-xs font-semibold text-slate-700" htmlFor="network-interface">
                شبکهٔ مورد جستجو
              </label>
              <button
                type="button"
                onClick={() =>
                  void api
                    .networkInterfaces()
                    .then(setInterfaces)
                    .catch((problem) => setError(errorText(problem)))
                }
                className="rounded-md p-1.5 text-hub-muted hover:bg-white hover:text-hub-blue"
                aria-label="تازه‌سازی شبکه"
              >
                <RefreshCw size={15} />
              </button>
            </div>
            <select
              id="network-interface"
              value={selectedInterface}
              onChange={(event) => {
                setSelectedInterface(event.target.value);
                setSubnet('');
              }}
              disabled={!desktop || interfacesLoading || interfaces.length === 0}
              className="hub-focus-ring w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 disabled:bg-slate-100"
            >
              <option value="">فقط تجهیزات متصل به رایانه</option>
              {interfaces.map((item) => (
                <option key={item.id} value={item.id} disabled={!item.scanAllowed}>
                  {item.name} · {item.localIp}
                  {item.scanAllowed ? '' : ' · اسکن محدود'}
                </option>
              ))}
            </select>
            {activeInterface && (
              <div className="space-y-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-hub-muted">
                <div className="flex justify-between gap-3">
                  <span>آدرس محلی</span>
                  <b dir="ltr" className="font-mono text-slate-700">
                    {activeInterface.localIp}
                  </b>
                </div>
                <div className="flex justify-between gap-3">
                  <span>زیرشبکه</span>
                  <b dir="ltr" className="font-mono text-slate-700">
                    {activeInterface.subnet}
                  </b>
                </div>
                <div className="flex justify-between gap-3">
                  <span>دروازهٔ پیش‌فرض</span>
                  <b dir="ltr" className="font-mono text-slate-700">
                    {activeInterface.defaultGateway ?? '—'}
                  </b>
                </div>
              </div>
            )}
            {activeInterface && (
              <div className="space-y-1">
                <label htmlFor="scan-subnet" className="text-xs font-medium text-slate-700">
                  زیرشبکهٔ دقیق برای جستجو · انتخاب الزامی
                </label>
                <input
                  id="scan-subnet"
                  dir="ltr"
                  value={subnet}
                  onChange={(event) => setSubnet(event.target.value)}
                  disabled={!scanAllowed || running}
                  placeholder={activeInterface.subnet}
                  autoComplete="off"
                  className="hub-focus-ring w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm"
                />
                <p className="text-[11px] leading-5 text-hub-muted">
                  وارد کردن CIDR لازم است. باید داخل شبکهٔ رابط انتخاب‌شده باشد و حداکثر ۵۱۲ نشانی
                  خصوصی را پوشش دهد؛ مقدار شبکهٔ محلی فقط نمونه است و اسکن پیش‌فرضی اجرا نمی‌شود.
                </p>
              </div>
            )}
            <div className="mt-1 flex flex-wrap gap-2">
              {running ? (
                <button
                  type="button"
                  onClick={() => void stopScan()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-hub-red/20 bg-white px-4 py-2.5 text-sm font-semibold text-hub-red hover:bg-hub-red-soft"
                >
                  <X size={16} /> توقف جستجو
                </button>
              ) : (
                <button
                  type="button"
                  disabled={scanDisabled}
                  onClick={() => void startScan()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-hub-blue px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-hub-blue-dark disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  <Search size={16} /> جستجوی خودکار تجهیزات
                </button>
              )}
              <button
                type="button"
                onClick={() => setManualOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-700 hover:border-hub-blue/30 hover:text-hub-blue"
              >
                <Plus size={15} /> ورود دستی IP
              </button>
            </div>
          </div>
        </div>
        {running && (
          <div className="border-t border-hub-line bg-white px-6 py-4 lg:px-8">
            <div className="mb-2 flex items-center justify-between gap-4 text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-slate-700">
                <LoaderCircle size={15} className="animate-spin text-hub-blue" /> جستجو در حال انجام
                است
              </span>
              {progressTotal > 0 && (
                <span className="font-mono text-hub-muted" dir="ltr">
                  {progressPercent}%
                </span>
              )}
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-hub-blue transition-all duration-300"
                style={{ width: progressTotal ? `${progressPercent}%` : '18%' }}
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
              {Object.entries(progress).map(([phase, info]) => (
                <span key={phase} className="text-[11px] text-hub-muted">
                  {phaseLabel[phase] ?? phase}
                  {info.total > 0 ? ` · ${info.completed}/${info.total}` : ' · در حال بررسی'}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="rounded-panel border border-hub-line bg-white shadow-panel">
        <div className="flex flex-col gap-4 border-b border-hub-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <Network size={17} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">تجهیزات پیدا‌شده</h2>
              <p className="text-xs text-hub-muted">
                {allCandidates.length.toLocaleString('fa-IR')} مورد · هیچ موردی بدون تأیید شما متصل
                یا ثبت نمی‌شود.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="discovery-filter" className="sr-only">
              دسته‌بندی
            </label>
            <span className="flex items-center gap-1 text-xs text-hub-muted">
              <Filter size={14} /> دسته
            </span>
            <select
              id="discovery-filter"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              <option value="all">همهٔ تجهیزات</option>
              {Object.entries(categoryLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void startScan()}
              disabled={scanDisabled}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw size={14} /> اسکن دوباره
            </button>
          </div>
        </div>
        {selected.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hub-blue/10 bg-hub-blue-soft/60 px-5 py-3">
            <span className="text-xs font-medium text-hub-blue">
              {selected.size.toLocaleString('fa-IR')} مورد انتخاب شد
            </span>
            <button
              type="button"
              onClick={() => void registerSelected()}
              disabled={busy}
              className="rounded-lg bg-hub-blue px-3 py-2 text-xs font-semibold text-white hover:bg-hub-blue-dark disabled:opacity-50"
            >
              ثبت گروهیِ موارد آزمایش‌شده
            </button>
          </div>
        )}
        {sourceErrors.length > 0 && (
          <div className="border-b border-hub-amber/15 bg-hub-amber-soft/60 px-5 py-3 text-xs leading-6 text-hub-amber">
            <div className="mb-1 flex items-center gap-1.5 font-semibold">
              <AlertCircle size={14} /> بعضی منابع در دسترس نبودند
            </div>
            {sourceErrors.map((item, index) => (
              <div key={`${item}-${index}`}>{item}</div>
            ))}
          </div>
        )}
        {visibleCandidates.length === 0 ? (
          <div className="flex flex-col items-center px-5 py-14 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
              <Radio size={24} />
            </div>
            <h3 className="text-sm font-semibold text-slate-800">
              {allCandidates.length ? 'در این دسته موردی پیدا نشد' : 'هنوز جستجویی انجام نشده است'}
            </h3>
            <p className="mt-1 max-w-lg text-xs leading-6 text-hub-muted">
              {allCandidates.length
                ? 'دستهٔ دیگری را انتخاب کنید یا شبکهٔ انتخاب‌شده را دوباره بررسی کنید.'
                : 'برای جستجوی شبکه، رابط خصوصی و CIDR دقیق را جداگانه انتخاب و وارد کنید. در حالت «فقط تجهیزات متصل به رایانه»، فقط منابع محلی و Bluetooth LE بررسی می‌شوند.'}
            </p>
            {!allCandidates.length && (
              <button
                type="button"
                disabled={scanDisabled}
                onClick={() => void startScan()}
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-hub-blue px-4 py-2.5 text-sm font-semibold text-white hover:bg-hub-blue-dark disabled:opacity-50"
              >
                <Search size={16} /> جستجوی خودکار تجهیزات
              </button>
            )}
          </div>
        ) : (
          <div className="hub-scrollbar overflow-x-auto">
            <table className="min-w-[920px] w-full border-collapse text-right">
              <thead>
                <tr className="bg-slate-50 text-[11px] font-medium text-hub-muted">
                  <th className="w-10 px-5 py-3">
                    <input
                      type="checkbox"
                      aria-label="انتخاب همهٔ موارد قابل مشاهده"
                      checked={
                        visibleCandidates.length > 0 &&
                        visibleCandidates.every((item) => selected.has(item.id))
                      }
                      onChange={(event) =>
                        setSelected((current) => {
                          const next = new Set(current);
                          for (const item of visibleCandidates)
                            event.target.checked ? next.add(item.id) : next.delete(item.id);
                          return next;
                        })
                      }
                      className="rounded border-slate-300 text-hub-blue"
                    />
                  </th>
                  <th className="px-3 py-3">دستگاه</th>
                  <th className="px-3 py-3">نشانی / شناسه</th>
                  <th className="px-3 py-3">سرویس</th>
                  <th className="px-3 py-3">سازگاری</th>
                  <th className="px-5 py-3">اقدام</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleCandidates.map((candidate) => {
                  const test = tests[candidate.id];
                  const isTesting = testingId === candidate.id;
                  const displayCompatibility = test?.identityVerified
                    ? candidate.category === 'printer' && candidate.connection
                      ? 'compatible'
                      : 'identified'
                    : test?.reached && candidate.transport === 'spooler'
                      ? 'identified'
                      : test?.reached
                        ? 'unverified'
                        : candidate.compatibilityStatus;
                  return (
                    <tr key={candidate.id} className="group hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <input
                          type="checkbox"
                          checked={selected.has(candidate.id)}
                          onChange={() => toggleSelected(candidate.id)}
                          aria-label={`انتخاب ${candidate.name}`}
                          className="rounded border-slate-300 text-hub-blue"
                        />
                      </td>
                      <td className="px-3 py-3.5">
                        <button
                          type="button"
                          onClick={() => setDetails(candidate)}
                          className="flex min-w-56 items-center gap-3 text-right"
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600">
                            {categoryIcon(candidate.category)}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-slate-800">
                              {candidate.name}
                            </span>
                            <span className="mt-0.5 block text-[11px] text-hub-muted">
                              {candidate.manufacturer ??
                                categoryLabels[candidate.category] ??
                                candidate.category}
                              {candidate.model ? ` · ${candidate.model}` : ''}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="px-3 py-3.5">
                        <span className="font-mono text-xs text-slate-700" dir="ltr">
                          {candidate.ipAddress
                            ? `${candidate.ipAddress}${candidate.port ? `:${candidate.port}` : ''}`
                            : (candidate.serialPort ??
                              candidate.macAddress ??
                              candidate.hardwareId ??
                              '—')}
                        </span>
                        {candidate.macAddress && candidate.ipAddress && (
                          <span
                            className="mt-1 block font-mono text-[10px] text-hub-muted"
                            dir="ltr"
                          >
                            {candidate.macAddress}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3.5">
                        <span className="block text-xs text-slate-700">
                          {candidate.detectedService ?? '—'}
                        </span>
                        <span className="mt-1 block text-[10px] text-hub-muted">
                          {candidate.discoveryMethod}
                        </span>
                      </td>
                      <td className="px-3 py-3.5">
                        <StatusPill tone={compatibilityTone(displayCompatibility)}>
                          {statusLabel[displayCompatibility] ?? 'شناسایی‌نشده'}
                        </StatusPill>
                        {test && (
                          <span
                            className="mt-1 block max-w-48 truncate text-[10px] text-hub-muted"
                            title={test.message}
                          >
                            {test.reached ? 'آزمون اتصال پاسخ داد' : 'آزمون ناموفق'}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            title="آزمون اتصال»"
                            disabled={isTesting}
                            onClick={() => void testCandidate(candidate)}
                            className="inline-flex items-center gap-1 rounded-md bg-hub-blue-soft px-2.5 py-1.5 text-xs font-semibold text-hub-blue hover:bg-hub-blue hover:text-white disabled:opacity-50"
                          >
                            {isTesting ? (
                              <LoaderCircle size={13} className="animate-spin" />
                            ) : (
                              <Activity size={13} />
                            )}{' '}
                            آزمایش
                          </button>
                          <button
                            type="button"
                            title="تنظیم و ثبت»"
                            onClick={() => beginConfigure(candidate)}
                            className="rounded-md p-2 text-hub-muted hover:bg-slate-100 hover:text-slate-800"
                            aria-label="پیکربندی"
                          >
                            <Settings2 size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDetails(candidate)}
                            className="rounded-md p-2 text-hub-muted hover:bg-slate-100 hover:text-slate-800"
                            aria-label="جزئیات"
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void ignoreCandidate(candidate)}
                            className="rounded-md p-2 text-hub-muted hover:bg-hub-red-soft hover:text-hub-red"
                            aria-label="نادیده گرفتن"
                          >
                            <X size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {allCandidates.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-hub-line px-5 py-3 text-[11px] text-hub-muted">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-hub-teal" /> پاسخ شبکه به‌تنهایی اعتماد یا
              سازگاری نیست.
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Bluetooth size={13} /> BLE فقط اعلان/سرویس را شناسایی می‌کند؛ جفت‌سازی خودکار انجام
              نمی‌شود.
            </span>
          </div>
        )}
      </section>

      <section className="grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-hub-line bg-white p-4">
          <div className="mb-2 flex items-center gap-2 text-slate-700">
            <Network size={16} className="text-hub-blue" />
            <h3 className="text-xs font-semibold">شبکهٔ محلی</h3>
          </div>
          <p className="text-xs leading-6 text-hub-muted">
            جستجو فقط روی رابط و زیرشبکهٔ خصوصی انتخاب‌شده انجام می‌شود؛ TCP فقط روی درگاه‌های مشخص
            چاپ، Modbus و سرویس‌های محلی بررسی می‌شود.
          </p>
        </div>
        <div className="rounded-xl border border-hub-line bg-white p-4">
          <div className="mb-2 flex items-center gap-2 text-slate-700">
            <Usb size={16} className="text-hub-blue" />
            <h3 className="text-xs font-semibold">USB، HID و سریال</h3>
          </div>
          <p className="text-xs leading-6 text-hub-muted">
            شناسه و کلاس سخت‌افزار خوانده می‌شود، نه اینکه هر USB به‌عنوان چاپگر یا ترازو فرض شود.
            آزمون سریال هیچ بایتی ارسال نمی‌کند.
          </p>
        </div>
        <div className="rounded-xl border border-hub-line bg-white p-4">
          <div className="mb-2 flex items-center gap-2 text-slate-700">
            <Bluetooth size={16} className="text-hub-blue" />
            <h3 className="text-xs font-semibold">محدودیت پشتیبانی</h3>
          </div>
          <p className="text-xs leading-6 text-hub-muted">
            Bluetooth LE و چند سرویس استاندارد شناسایی می‌شوند؛ Bluetooth Classic، پروتکل‌های
            اختصاصی و هر مدل دستگاه الزاماً پشتیبانی نمی‌شوند.
          </p>
        </div>
      </section>

      {details && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/35 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDetails(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="candidate-detail-title"
            className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-floating sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-hub-blue-soft text-hub-blue">
                  {categoryIcon(details.category)}
                </span>
                <div>
                  <p className="text-xs text-hub-muted">جزئیات تجهیزات</p>
                  <h2 id="candidate-detail-title" className="text-lg font-semibold text-slate-900">
                    {details.name}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetails(null)}
                aria-label="بستن"
                className="rounded-lg p-2 text-hub-muted hover:bg-slate-100"
              >
                <X size={17} />
              </button>
            </div>
            <dl className="mt-6 grid gap-x-8 gap-y-4 sm:grid-cols-2">
              {[
                ['دسته', categoryLabels[details.category] ?? details.category],
                ['سازنده', details.manufacturer ?? 'شناسایی نشده'],
                ['مدل', details.model ?? 'شناسایی نشده'],
                ['نشانی IP', details.ipAddress ?? '—'],
                ['MAC / شناسه', details.macAddress ?? details.hardwareId ?? '—'],
                [
                  'سرویس و درگاه',
                  `${details.detectedService ?? '—'}${details.port ? ` · ${details.port}` : ''}`,
                ],
                ['روش کشف', details.discoveryMethod],
                ['وضعیت اتصال', statusLabel[details.connectionStatus] ?? details.connectionStatus],
                [
                  'وضعیت سازگاری',
                  statusLabel[details.compatibilityStatus] ?? details.compatibilityStatus,
                ],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[11px] text-hub-muted">{label}</dt>
                  <dd
                    className="mt-1 break-words text-sm font-medium text-slate-800"
                    dir={label.includes('IP') || label.includes('MAC') ? 'ltr' : undefined}
                  >
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            {details.notes && (
              <p className="mt-5 rounded-lg bg-slate-50 p-3 text-xs leading-6 text-hub-muted">
                {details.notes}
              </p>
            )}
            {tests[details.id] && (
              <p className="mt-3 rounded-lg bg-hub-blue-soft p-3 text-xs leading-6 text-hub-blue">
                {tests[details.id].message}
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const item = details;
                  setDetails(null);
                  beginConfigure(item);
                }}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700"
              >
                پیکربندی
              </button>
              <button
                type="button"
                onClick={() => void testCandidate(details)}
                className="rounded-lg bg-hub-blue px-3 py-2 text-sm font-semibold text-white"
              >
                آزمایش اتصال
              </button>
            </div>
          </section>
        </div>
      )}

      {configure && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setConfigure(null);
          }}
        >
          <form
            onSubmit={(event) => void confirmConfigure(event)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="configure-title"
            className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-floating sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-hub-muted">ثبت با تأیید شما</p>
                <h2 id="configure-title" className="mt-1 text-lg font-semibold text-slate-900">
                  پیکربندی دستگاه
                </h2>
                <p className="mt-1 text-xs text-hub-muted">
                  {configure.name} · {categoryLabels[configure.category] ?? configure.category}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfigure(null)}
                aria-label="بستن"
                className="rounded-lg p-2 text-hub-muted hover:bg-slate-100"
              >
                <X size={17} />
              </button>
            </div>
            <label className="mt-5 block space-y-1.5 text-xs font-medium text-slate-700">
              نام نمایشی
              <input
                required
                maxLength={128}
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                className="hub-focus-ring mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
              />
            </label>
            {configure.category === 'printer' && configure.connection && (
              <div className="mt-4 grid grid-cols-2 gap-3">
                <label className="space-y-1.5 text-xs font-medium text-slate-700">
                  عرض رول
                  <select
                    value={paperMm}
                    onChange={(event) => setPaperMm(Number(event.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
                  >
                    <option value={58}>۵۸ میلی‌متر</option>
                    <option value={80}>۸۰ میلی‌متر</option>
                  </select>
                </label>
                <label className="space-y-1.5 text-xs font-medium text-slate-700">
                  عرض چاپگر (dot)
                  <select
                    value={widthDots}
                    onChange={(event) => setWidthDots(Number(event.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
                  >
                    <option value={384}>۳۸۴</option>
                    <option value={576}>۵۷۶</option>
                    <option value={640}>۶۴۰</option>
                    <option value={832}>۸۳۲</option>
                  </select>
                </label>
              </div>
            )}
            <div className="mt-4 rounded-lg border border-hub-amber/15 bg-hub-amber-soft p-3 text-xs leading-6 text-hub-amber">
              {tests[configure.id]?.identityVerified
                ? 'پروتکل یا هویت دستگاه در آزمون تأیید شد. ثبت هنوز عملیات سخت‌افزاری انجام نمی‌دهد؛ چاپ واقعی را بعداً جداگانه بررسی کنید.'
                : tests[configure.id]?.reached
                  ? 'اتصال پاسخ داد، اما سازگاری پروتکل تأیید نشده؛ دستگاه فقط به‌عنوان مورد شناسایی‌شده ثبت می‌شود و عملیات روی آن فعال نمی‌شود.'
                  : 'ابتدا «آزمایش اتصال» را اجرا کنید. تا وقتی پروتکل یا درایور تأیید نشود، ثبت دستگاه عملیات سخت‌افزاری را فعال نمی‌کند.'}
            </div>
            {error && (
              <p role="alert" className="mt-3 text-xs text-hub-red">
                {error}
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const item = configure;
                  setConfigure(null);
                  void testCandidate(item);
                }}
                disabled={testingId === configure.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 disabled:opacity-50"
              >
                <Activity size={14} />
                {testingId === configure.id ? 'در حال آزمون…' : 'آزمایش اتصال'}
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfigure(null)}
                  className="rounded-lg px-3 py-2 text-sm text-hub-muted"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={busy || !tests[configure.id]?.reached}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-hub-blue px-4 py-2 text-sm font-semibold text-white hover:bg-hub-blue-dark disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  <Check size={15} /> ثبت دستگاه
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {manualOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setManualOpen(false);
          }}
        >
          <form
            onSubmit={(event) => void saveManual(event)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-ip-title"
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-floating sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-hub-muted">برای دستگاه‌هایی که آگهی نمی‌فرستند</p>
                <h2 id="manual-ip-title" className="mt-1 text-lg font-semibold text-slate-900">
                  پیکربندی دستی شبکه
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                aria-label="بستن"
                className="rounded-lg p-2 text-hub-muted hover:bg-slate-100"
              >
                <X size={17} />
              </button>
            </div>
            <div className="mt-5 space-y-4">
              <label className="block space-y-1.5 text-xs font-medium text-slate-700">
                نام دستگاه
                <input
                  required
                  value={manualName}
                  onChange={(event) => setManualName(event.target.value)}
                  placeholder="چاپگر صندوق"
                  className="hub-focus-ring mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
                />
              </label>
              <label className="block space-y-1.5 text-xs font-medium text-slate-700">
                نشانی خصوصی شبکه
                <input
                  required
                  dir="ltr"
                  value={manualHost}
                  onChange={(event) => setManualHost(event.target.value)}
                  placeholder="192.168.1.50"
                  className="hub-focus-ring mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm font-normal"
                />
              </label>
              <label className="block space-y-1.5 text-xs font-medium text-slate-700">
                درگاه RAW
                <input
                  type="number"
                  required
                  min={1}
                  max={65535}
                  value={manualPort}
                  onChange={(event) => setManualPort(Number(event.target.value))}
                  className="hub-focus-ring mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm font-normal"
                />
              </label>
            </div>
            <p className="mt-4 text-xs leading-6 text-hub-muted">
              این مسیر فقط پروفایل چاپگر TCP/RAW می‌سازد. نشانی‌های عمومی رد می‌شوند؛ IPP/LPD و سایر
              پروتکل‌ها در موتور چاپ فعلی فعال نیستند.
            </p>
            {error && (
              <p role="alert" className="mt-2 text-xs text-hub-red">
                {error}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="rounded-lg px-3 py-2 text-sm text-hub-muted"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-hub-blue px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'در حال ذخیره…' : 'ذخیره و افزودن'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
