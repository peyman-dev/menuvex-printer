import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  desktop,
  errorText,
  type BluetoothSupport,
  type Config,
  type PrinterConfig,
} from '../lib/agent';
import {
  configuredHardwareKeys,
  dedupeByKey,
  hardwareKey,
  KIND_LABELS,
} from '../lib/devices';
import { Alert, Badge, EmptyState, Field, Icon, PageHead, Spinner, type IconName } from '../components/ds';

type SourceId = 'installed' | 'usb' | 'network' | 'bluetooth';
type SourceStatus = 'idle' | 'loading' | 'ready' | 'error';
type Step = 0 | 1 | 2 | 3;

interface Candidate {
  key: string;
  title: string;
  subtitle: string;
  kindLabel: string;
  connection: PrinterConfig['connection'];
  badge?: string;
  badgeTone?: 'warn' | 'info' | 'error';
}

const SOURCES: { id: SourceId; label: string; icon: IconName; hint: string }[] = [
  { id: 'installed', label: 'پرینترهای نصب‌شده', icon: 'spooler', hint: 'صف‌های ویندوز / CUPS' },
  { id: 'usb', label: 'USB مستقیم', icon: 'usb', hint: 'دستگاه‌های USB شناسایی‌شده' },
  { id: 'network', label: 'شبکه محلی (LAN)', icon: 'network', hint: 'جستجوی پورت چاپ ۹۱۰۰' },
  { id: 'bluetooth', label: 'بلوتوث', icon: 'bluetooth', hint: 'کلاسیک SPP + BLE' },
];

const STEP_LABELS = ['روش اتصال', 'تنظیمات پرینتر', 'تأیید اتصال', 'آماده'];

export function AddPrinterPage({
  config,
  save,
  onOpenDetails,
  onGoPrinters,
}: {
  config: Config;
  save: (c: Config) => Promise<void>;
  onOpenDetails: (printerId: string) => void;
  onGoPrinters: () => void;
}) {
  const [step, setStep] = useState<Step>(0);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [sources, setSources] = useState<Record<SourceId, { status: SourceStatus; error: string }>>({
    installed: { status: 'idle', error: '' },
    usb: { status: 'idle', error: '' },
    network: { status: 'idle', error: '' },
    bluetooth: { status: 'idle', error: '' },
  });
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [draft, setDraft] = useState({ name: '', paperMm: 80 as 58 | 80, widthDots: 576, copies: 1, cut: true });
  const [savedId, setSavedId] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState('');
  const [verifyFailed, setVerifyFailed] = useState(false);
  const [btSupport, setBtSupport] = useState<BluetoothSupport | null>(null);
  const [manual, setManual] = useState({ host: '', port: 9100, open: false });
  const startedRef = useRef(false);
  const verifyRunRef = useRef(0);

  const configuredKeys = useMemo(() => configuredHardwareKeys(config.printers), [config.printers]);

  const runSource = useCallback(async (id: SourceId) => {
    setSources((s) => ({ ...s, [id]: { status: 'loading', error: '' } }));
    try {
      let found: Candidate[] = [];
      if (id === 'installed') {
        const queues = await api.installed();
        found = queues.map((q) => ({
          key: hardwareKey({ type: 'spooler', queueName: q.queueName }),
          title: q.queueName,
          subtitle: 'چاپ از طریق درایور نصب‌شده؛ نیازی به تعویض درایور USB نیست',
          kindLabel: KIND_LABELS.spooler,
          connection: { type: 'spooler', queueName: q.queueName },
        }));
      } else if (id === 'usb') {
        const devices = await api.discover();
        found = devices.map((d) => ({
          key: hardwareKey(d.connection),
          title: d.product ?? 'پرینتر USB',
          subtitle: `${d.manufacturer ?? ''} · ${
            d.accessible
              ? 'بازکردن مستقیم USB موفق؛ چاپ هنوز تأیید نشده است'
              : 'بازکردن مستقیم USB ناموفق؛ جزئیات زیر'
          }`,
          kindLabel: KIND_LABELS.usb,
          connection: d.connection,
          badge: d.accessError ? d.accessError.code : undefined,
          badgeTone: d.accessible ? undefined : 'error',
        }));
      } else if (id === 'network') {
        const foundNet = await api.discoverNetwork();
        found = foundNet.map((n) => ({
          key: hardwareKey({ type: 'network', host: n.host, port: n.port }),
          title: `پرینتر شبکه ${n.host}`,
          subtitle: 'پورت چاپ RAW/JetDirect پاسخ داده است؛ چاپ هنوز تأیید نشده است',
          kindLabel: KIND_LABELS.network,
          connection: { type: 'network', host: n.host, port: n.port },
        }));
      } else {
        const devices = await api.discoverBluetooth();
        found = devices.map((d) => {
          const connection: PrinterConfig['connection'] =
            d.kind === 'bluetoothClassic'
              ? {
                  type: 'bluetoothClassic',
                  address: d.address,
                  name: d.name ?? undefined,
                  devicePath: d.devicePath ?? d.address,
                }
              : {
                  type: 'bluetoothLe',
                  peripheralId: d.peripheralId ?? d.address,
                  address: d.address,
                  name: d.name ?? undefined,
                };
          return {
            key: hardwareKey(connection),
            title: d.name ?? d.address,
            subtitle:
              d.kind === 'bluetoothClassic'
                ? `${d.devicePath ?? d.address} — پورت سریال ساخته‌شده پس از جفت‌سازی با سیستم‌عامل`
                : `${d.address}${d.serviceUuids.length ? ` · ${d.serviceUuids.length.toLocaleString('fa-IR')} سرویس GATT` : ''}`,
            kindLabel: d.kind === 'bluetoothClassic' ? KIND_LABELS.bluetoothClassic : KIND_LABELS.bluetoothLe,
            connection,
            badge: d.likelyPrinter ? 'احتمالاً پرینتر' : undefined,
            badgeTone: 'info',
          };
        });
      }
      setCandidates((prev) => dedupeByKey([...prev, ...found], (c) => c.key));
      setSources((s) => ({ ...s, [id]: { status: 'ready', error: '' } }));
    } catch (e) {
      setSources((s) => ({ ...s, [id]: { status: 'error', error: errorText(e) } }));
    }
  }, []);

  const runAll = useCallback(async () => {
    await Promise.allSettled(SOURCES.map((s) => runSource(s.id)));
  }, [runSource]);

  useEffect(() => {
    if (!desktop || startedRef.current) return;
    startedRef.current = true;
    void runAll();
    void api
      .bluetoothStatus()
      .then(setBtSupport)
      .catch(() => setBtSupport(null));
  }, [runAll]);

  useEffect(() => {
    verifyRunRef.current += 1;
  }, [step]);

  const choose = (candidate: Candidate) => {
    setSelected(candidate);
    setDraft({
      name: candidate.title,
      paperMm: 80,
      widthDots: 576,
      copies: 1,
      cut: true,
    });
    setVerifyFailed(false);
    setVerifyMessage('');
    setStep(1);
  };

  const verifySaved = useCallback(
    async (printerId: string) => {
      const run = ++verifyRunRef.current;
      setVerifying(true);
      setVerifyFailed(false);
      try {
        setVerifyMessage('در حال بررسی اتصال واقعی به پرینتر…');
        const probe = await api.probe(printerId);
        if (run !== verifyRunRef.current) return;
        if (probe !== 'online') {
          setVerifyFailed(true);
          setVerifyMessage(
            `پروفایل ذخیره شد، اما اتصال هنوز تأیید نشده است (وضعیت بررسی: ${probe}). پرینتر را روشن کنید، کابل/شبکه/بلوتوث را بررسی کنید و دوباره تأیید بگیرید — چاپگر «متصل» نمایش داده نمی‌شود تا وقتی پاسخ واقعی بدهد.`,
          );
          return;
        }
        setVerifyMessage('اتصال برقرار است. در حال ارسال چاپ آزمایشی…');
        const job = await api.test(printerId);
        if (run !== verifyRunRef.current) return;
        for (let attempt = 0; attempt < 14; attempt += 1) {
          await new Promise((r) => setTimeout(r, 700));
          if (run !== verifyRunRef.current) return;
          const queue = await api.queue().catch(() => [] as Awaited<ReturnType<typeof api.queue>>);
          const current = queue.find((j) => j.jobId === job.jobId);
          if (!current) continue;
          if (current.status === 'completed') {
            setVerifyMessage('چاپ آزمایشی با موفقیت ارسال شد.');
            setStep(3);
            return;
          }
          if (current.status === 'failed') {
            setVerifyFailed(true);
            setVerifyMessage(
              `پروفایل ذخیره شد اما چاپ آزمایشی ناموفق بود: ${current.error ? `${current.error.code} — ${current.error.message}` : 'خطای نامشخص'}${current.error?.uncertain ? ' نتیجه نامشخص است؛ رسیدن برگه را بررسی کنید.' : ''}`,
            );
            return;
          }
        }
        setVerifyFailed(true);
        setVerifyMessage(
          'چاپ آزمایشی در صف مانده و هنوز نتیجه‌ای ندارد. ممکن است پرینتر مشغول یا خاموش باشد؛ از دکمهٔ تلاش دوباره استفاده کنید یا بعداً از جزئیات پرینتر چاپ آزمایشی بگیرید.',
        );
      } catch (e) {
        if (run !== verifyRunRef.current) return;
        setVerifyFailed(true);
        setVerifyMessage(`تأیید اتصال ناموفق بود: ${errorText(e)}`);
      } finally {
        if (run === verifyRunRef.current) setVerifying(false);
      }
    },
    [],
  );

  const saveAndVerify = async () => {
    if (!selected || !draft.name.trim()) return;
    const profile: PrinterConfig = {
      id: `printer:${crypto.randomUUID()}`,
      name: draft.name.trim(),
      connection: selected.connection,
      paperMm: draft.paperMm,
      widthDots: draft.widthDots,
      copies: draft.copies,
      cut: draft.cut,
      fontFamily: 'Noto Sans Arabic',
      fontSize: 24,
      rawPassthrough: false,
      usbFallbackTarget: null,
    };
    setStep(2);
    setVerifying(true);
    setVerifyFailed(false);
    setVerifyMessage('در حال ذخیرهٔ پروفایل…');
    try {
      const next: Config = {
        ...config,
        printers: [
          ...config.printers.filter((p) => hardwareKey(p.connection) !== selected.key),
          profile,
        ],
      };
      await save(next);
    } catch (e) {
      setVerifying(false);
      setVerifyFailed(true);
      setVerifyMessage(`ذخیرهٔ پروفایل ناموفق بود: ${errorText(e)}`);
      return;
    }
    setSavedId(profile.id);
    await verifySaved(profile.id);
  };

  const allReady = SOURCES.every((s) => sources[s.id].status === 'ready' || sources[s.id].status === 'error');

  return (
    <div className="page-enter">
      <PageHead
        eyebrow="ADD PRINTER"
        title="افزودن پرینتر"
        sub="جستجو خودکار همهٔ روش‌های پشتیبانی‌شده را امتحان می‌کند. فقط کافی است پرینتر را انتخاب کنید؛ جفت‌سازی بلوتوث با سیستم‌عامل است و اتصال با چاپ آزمایشی تأیید می‌شود."
      />

      {!desktop && (
        <Alert tone="warn" title="پیش‌نمایش مرورگر">
          کشف سخت‌افزار و چاپ در مرورگر در دسترس نیست. این صفحه در برنامه دسکتاپ فعال می‌شود و هیچ
          دستگاه ساختگی نشان نمی‌دهد.
        </Alert>
      )}

      <div className="stepper" aria-label="مراحل افزودن پرینتر">
        {STEP_LABELS.map((label, i) => (
          <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <span className={`step${step === i ? ' active' : step > i ? ' done' : ''}`}>
              <span className="n">{step > i ? '✓' : (i + 1).toLocaleString('fa-IR')}</span>
              {label}
            </span>
            {i < STEP_LABELS.length - 1 && <span className="sep">‹</span>}
          </span>
        ))}
      </div>

      {step === 0 && (
        <>
          <div className="card" style={{ marginTop: 0 }}>
            <div className="card-head">
              <h3 className="card-title">جستجوی خودکار دستگاه‌ها</h3>
              <button className="btn btn-secondary btn-sm" disabled={!desktop} onClick={() => void runAll()}>
                <Icon name="search" size={15} /> جستجوی دوبارهٔ همه
              </button>
            </div>
            {SOURCES.map((source) => {
              const state = sources[source.id];
              return (
                <div key={source.id}>
                  <div className="source-row">
                    <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Icon name={source.icon} size={19} />
                      <span>
                        <strong>{source.label}</strong>{' '}
                        <span className="muted-text">{source.hint}</span>
                      </span>
                    </span>
                    <span className="row-actions">
                      {state.status === 'loading' && <Spinner label="در حال جستجو…" />}
                      {state.status === 'ready' && <Badge tone="ok">تمام شد</Badge>}
                      {state.status === 'error' && <Badge tone="error">ناموفق</Badge>}
                      <button
                        className="btn btn-ghost btn-sm"
                        disabled={!desktop || state.status === 'loading'}
                        onClick={() => void runSource(source.id)}
                      >
                        جستجو
                      </button>
                    </span>
                  </div>
                  {state.status === 'error' && (
                    <p className="error-text" role="alert" style={{ fontSize: 12, margin: '6px 0 10px' }} dir="auto">
                      {state.error}
                    </p>
                  )}
                </div>
              );
            })}
            {btSupport && (
              <Alert tone="info" title="نکتهٔ بلوتوث">
                کلاسیک: {btSupport.classicDetail}
                <br />
                BLE: {btSupport.bleDetail}
              </Alert>
            )}
            <Alert tone="info" title="برای پرینتر بلوتوثی">
              ابتدا پرینتر را در تنظیمات بلوتوث سیستم‌عامل Pair کنید. پس از Pair شدن، در ویندوز یک
              پورت COM مجازی و در مک یک دستگاه /dev/cu ساخته می‌شود و در جستجوی بالا ظاهر می‌شود.
              Agent جفت‌سازی را دور نمی‌زند.
            </Alert>
          </div>

          <div className="card">
            <div className="card-head">
              <h3 className="card-title">
                دستگاه‌های پیدا‌شده{' '}
                <Badge tone="info">{candidates.length.toLocaleString('fa-IR')}</Badge>
              </h3>
            </div>
            {candidates.length === 0 ? (
              allReady ? (
                <EmptyState icon="search" title="دستگاهی پیدا نشد">
                  پرینتر را روشن کنید و دوباره جستجو کنید. برای بلوتوث اول Pair کنید، برای شبکه مطمئن
                  شوید روی همان شبکه محلی است، و برای USB کابل را بررسی کنید. در صورت نیاز، اتصال
                  دستی با IP پایین در دسترس است.
                </EmptyState>
              ) : (
                <p className="muted-text">
                  <Spinner label="در حال جستجوی خودکار همهٔ روش‌ها…" />
                </p>
              )
            ) : (
              <div className="candidate-list">
                {candidates.map((candidate) => {
                  const already = configuredKeys.has(candidate.key);
                  return (
                    <button
                      key={candidate.key}
                      className="candidate"
                      disabled={already || !desktop}
                      onClick={() => choose(candidate)}
                    >
                      <span>
                        <span className="cand-title">
                          {candidate.title}
                          <Badge tone="muted">{candidate.kindLabel}</Badge>
                          {candidate.badge && <Badge tone={candidate.badgeTone ?? 'info'}>{candidate.badge}</Badge>}
                          {already && <Badge tone="ok">قبلاً اضافه شده است</Badge>}
                        </span>
                        <span className="cand-sub" dir="auto">
                          {candidate.subtitle}
                        </span>
                      </span>
                      <Icon name={candidate.kindLabel.includes('بلوتوث') ? 'bluetooth' : 'printer'} size={20} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <h3 className="card-title">اتصال دستی (پشتیبان)</h3>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setManual((m) => ({ ...m, open: !m.open }))}
              >
                {manual.open ? 'بستن' : 'نمایش'}
              </button>
            </div>
            {manual.open && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!manual.host.trim()) return;
                  const connection: PrinterConfig['connection'] = {
                    type: 'network',
                    host: manual.host.trim(),
                    port: manual.port,
                  };
                  choose({
                    key: hardwareKey(connection),
                    title: `پرینتر شبکه ${manual.host.trim()}`,
                    subtitle: 'اتصال دستی با IP',
                    kindLabel: KIND_LABELS.network,
                    connection,
                  });
                }}
              >
                <div className="form-row">
                  <Field label="آدرس IP خصوصی شبکه">
                    <input
                      className="input mono-ltr"
                      dir="ltr"
                      required
                      placeholder="192.168.1.50"
                      value={manual.host}
                      onChange={(e) => setManual({ ...manual, host: e.target.value })}
                    />
                  </Field>
                  <Field label="پورت چاپ">
                    <input
                      className="input mono-ltr"
                      dir="ltr"
                      type="number"
                      min={1}
                      max={65535}
                      required
                      value={manual.port}
                      onChange={(e) => setManual({ ...manual, port: Number(e.target.value) })}
                    />
                  </Field>
                </div>
                <button className="btn btn-primary" disabled={!desktop} type="submit">
                  ادامه با این آدرس
                </button>
              </form>
            )}
          </div>
        </>
      )}

      {step === 1 && selected && (
        <div className="card" style={{ marginTop: 0 }}>
          <div className="card-head">
            <h3 className="card-title">تنظیمات پرینتر</h3>
            <Badge tone="info">{selected.kindLabel}</Badge>
          </div>
          <p className="muted-text" dir="auto">
            {selected.subtitle}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void saveAndVerify();
            }}
          >
            <Field label="نام پرینتر">
              <input
                className="input"
                required
                maxLength={128}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </Field>
            <div className="form-row">
              <Field label="عرض کاغذ">
                <select
                  className="select"
                  value={draft.paperMm}
                  onChange={(e) => {
                    const paperMm = Number(e.target.value) as 58 | 80;
                    setDraft({ ...draft, paperMm, widthDots: paperMm === 58 ? 384 : 576 });
                  }}
                >
                  <option value={58}>58 میلی‌متر</option>
                  <option value={80}>80 میلی‌متر</option>
                </select>
              </Field>
              <Field
                label="عرض واقعی — dots"
                hint="58mm معمولاً 384 و 80mm معمولاً 576 نقطه است؛ مشخصات مدل را بررسی کنید."
              >
                <input
                  className="input"
                  type="number"
                  required
                  min={128}
                  max={832}
                  step={8}
                  value={draft.widthDots}
                  onChange={(e) => setDraft({ ...draft, widthDots: Number(e.target.value) })}
                />
              </Field>
            </div>
            <div className="form-row">
              <Field label="تعداد نسخه">
                <input
                  className="input"
                  type="number"
                  required
                  min={1}
                  max={3}
                  value={draft.copies}
                  onChange={(e) => setDraft({ ...draft, copies: Number(e.target.value) })}
                />
              </Field>
              <Field label="برش خودکار">
                <label className="field check-line" style={{ marginBottom: 0 }}>
                  <input
                    type="checkbox"
                    checked={draft.cut}
                    onChange={(e) => setDraft({ ...draft, cut: e.target.checked })}
                  />
                  فقط پرینترهای دارای کاتر
                </label>
              </Field>
            </div>
            <div className="wizard-nav">
              <button type="button" className="btn btn-ghost" onClick={() => setStep(0)}>
                <Icon name="back" size={16} /> بازگشت به نتایج جستجو
              </button>
              <button className="btn btn-primary" disabled={!desktop || !draft.name.trim()}>
                ذخیره و چاپ آزمایشی
              </button>
            </div>
          </form>
        </div>
      )}

      {step === 2 && (
        <div className="card" style={{ marginTop: 0 }}>
          <div className="card-head">
            <h3 className="card-title">تأیید اتصال</h3>
            {verifying && <Spinner label="در حال تلاش…" />}
          </div>
          {selected && (
            <p className="muted-text">
              پرینتر: <strong>{draft.name}</strong> · {selected.kindLabel}
            </p>
          )}
          {verifyMessage && (
            <Alert tone={verifyFailed ? 'warn' : 'info'} title={verifyFailed ? 'هنوز تأیید نشده است' : undefined}>
              {verifyMessage}
            </Alert>
          )}
          <div className="wizard-nav">
            <button className="btn btn-ghost" disabled={verifying} onClick={() => setStep(0)}>
              بازگشت
            </button>
            <div className="row-actions">
              {savedId && (
                <button className="btn btn-secondary" disabled={verifying} onClick={() => void verifySaved(savedId)}>
                  <Icon name="refresh" size={15} /> تلاش دوبارهٔ تأیید و چاپ آزمایشی
                </button>
              )}
              {savedId && (
                <button className="btn btn-secondary" onClick={() => onOpenDetails(savedId)}>
                  مشاهده جزئیات پرینتر
                </button>
              )}
              <button className="btn btn-ghost" onClick={onGoPrinters}>
                رفتن به پرینترها
              </button>
            </div>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="card" style={{ marginTop: 0, textAlign: 'center' }}>
          <span style={{ color: 'var(--ds-ok)' }}>
            <Icon name="check" size={44} />
          </span>
          <h3 className="card-title" style={{ marginTop: 8 }}>
            پرینتر آماده است
          </h3>
          <p className="muted-text">
            «{draft.name}» ذخیره شد و چاپ آزمایشی واقعاً ارسال شد. از این پس در صفحهٔ پرینترهای من
            مدیریت می‌شود.
          </p>
          <div className="row-actions" style={{ justifyContent: 'center', marginTop: 14 }}>
            <button className="btn btn-primary" onClick={() => savedId && onOpenDetails(savedId)}>
              مشاهده جزئیات
            </button>
            <button className="btn btn-secondary" onClick={onGoPrinters}>
              پرینترهای من
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
