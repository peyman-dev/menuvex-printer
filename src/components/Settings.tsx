import { useEffect, useRef, useState } from 'react';
import { api, call, desktop, errorText, type Config } from '../lib/agent';
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Network,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Type,
  Usb,
  Upload,
  X,
} from 'lucide-react';

type LocalFont = {
  weight: 400 | 500 | 600 | 700;
  fileName: string;
  format: 'woff2' | 'woff' | 'ttf';
  bytes: ArrayBuffer;
  addedAt: number;
};
const FONT_DB = 'menuvex-hub-local-assets';
const FONT_STORE = 'brand-fonts';

function fontDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(FONT_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(FONT_STORE))
        request.result.createObjectStore(FONT_STORE, { keyPath: 'weight' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('ذخیره‌ساز قلم در دسترس نیست.'));
  });
}

async function allFonts(): Promise<LocalFont[]> {
  const db = await fontDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(FONT_STORE, 'readonly').objectStore(FONT_STORE).getAll();
    request.onsuccess = () => resolve(request.result as LocalFont[]);
    request.onerror = () => reject(request.error ?? new Error('فهرست قلم‌ها خوانده نشد.'));
  });
}

async function saveFont(font: LocalFont): Promise<void> {
  const db = await fontDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(FONT_STORE, 'readwrite');
    transaction.objectStore(FONT_STORE).put(font);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('قلم ذخیره نشد.'));
  });
}

async function deleteFont(weight: LocalFont['weight']): Promise<void> {
  const db = await fontDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(FONT_STORE, 'readwrite');
    transaction.objectStore(FONT_STORE).delete(weight);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('قلم حذف نشد.'));
  });
}

function validFontSignature(bytes: ArrayBuffer, format: LocalFont['format']) {
  const view = new DataView(bytes);
  if (bytes.byteLength < 4) return false;
  const tag = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3),
  );
  if (format === 'woff2') return tag === 'wOF2';
  if (format === 'woff') return tag === 'wOFF';
  return (
    tag === 'OTTO' ||
    tag === 'true' ||
    tag === 'typ1' ||
    (view.getUint8(0) === 0 &&
      view.getUint8(1) === 1 &&
      view.getUint8(2) === 0 &&
      view.getUint8(3) === 0)
  );
}

function FontManager() {
  const [fonts, setFonts] = useState<LocalFont[]>([]);
  const [weight, setWeight] = useState<LocalFont['weight']>(400);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const faces = useRef<Map<number, FontFace>>(new Map());

  useEffect(() => {
    let active = true;
    void allFonts()
      .then(async (saved) => {
        const loaded: LocalFont[] = [];
        for (const item of saved) {
          try {
            const face = new FontFace('MenuVexCustom', item.bytes, {
              weight: String(item.weight),
              style: 'normal',
              display: 'swap',
            });
            await face.load();
            if (!active) return;
            document.fonts.add(face);
            faces.current.set(item.weight, face);
            loaded.push(item);
          } catch {
            /* A damaged or unsupported font file stays out of CSS. */
          }
        }
        if (active) setFonts(loaded);
      })
      .catch((problem) => {
        if (active) setError(errorText(problem));
      });
    return () => {
      active = false;
      for (const face of faces.current.values()) document.fonts.delete(face);
      faces.current.clear();
    };
  }, []);

  async function importFont(file?: File) {
    if (!file) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const extension = file.name.split('.').pop()?.toLowerCase();
      if (extension !== 'woff2' && extension !== 'woff' && extension !== 'ttf')
        throw new Error('فقط فایل WOFF2، WOFF یا TTF پذیرفته می‌شود.');
      if (file.size < 16 || file.size > 12 * 1024 * 1024)
        throw new Error('حجم فایل باید کمتر از ۱۲ مگابایت باشد.');
      const bytes = await file.arrayBuffer();
      if (!validFontSignature(bytes, extension))
        throw new Error('امضای فایل با قالب انتخاب‌شده مطابقت ندارد.');
      const prior = fonts.find((item) => item.weight === weight);
      if (prior && !confirm(`قلم ${weight} قبلی جایگزین شود؟`)) return;
      const face = new FontFace('MenuVexCustom', bytes, {
        weight: String(weight),
        style: 'normal',
        display: 'swap',
      });
      await face.load();
      const next: LocalFont = {
        weight,
        fileName: file.name,
        format: extension,
        bytes,
        addedAt: Date.now(),
      };
      await saveFont(next);
      if (prior) {
        const old = faces.current.get(weight);
        if (old) document.fonts.delete(old);
      }
      document.fonts.add(face);
      faces.current.set(weight, face);
      setFonts((current) =>
        [...current.filter((item) => item.weight !== weight), next].sort(
          (a, b) => a.weight - b.weight,
        ),
      );
      setMessage(`قلم ${weight} بارگذاری شد. پشتیبانی فارسی را در نمونهٔ زیر بررسی کنید.`);
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  async function removeFont(item: LocalFont) {
    if (!confirm(`قلم ${item.weight} حذف شود؟`)) return;
    setError('');
    setMessage('');
    try {
      await deleteFont(item.weight);
      const face = faces.current.get(item.weight);
      if (face) document.fonts.delete(face);
      faces.current.delete(item.weight);
      setFonts((current) => current.filter((font) => font.weight !== item.weight));
      setMessage('قلم انتخاب‌شده حذف شد؛ قلم جایگزین خودکار استفاده می‌شود.');
    } catch (problem) {
      setError(errorText(problem));
    }
  }

  return (
    <section className="rounded-panel border border-hub-line bg-white shadow-panel">
      <div className="flex items-start gap-3 border-b border-hub-line p-5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-hub-blue-soft text-hub-blue">
          <Type size={18} />
        </span>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">قلم رابط کاربری</h2>
          <p className="mt-1 text-xs leading-6 text-hub-muted">
            فایل‌های قلم فقط روی همین دستگاه ذخیره می‌شوند. هر وزن جداگانه و بدون ساخت وزن مصنوعی
            بارگذاری می‌شود.
          </p>
        </div>
      </div>
      <div className="space-y-4 p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block flex-1 space-y-1.5 text-xs font-medium text-slate-700">
            وزن واقعیِ درج‌شده در مشخصات فایل
            <select
              value={weight}
              onChange={(event) => setWeight(Number(event.target.value) as LocalFont['weight'])}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal"
            >
              <option value={400}>۴۰۰ · معمولی</option>
              <option value={500}>۵۰۰ · متوسط</option>
              <option value={600}>۶۰۰ · نیمه‌ضخیم</option>
              <option value={700}>۷۰۰ · ضخیم</option>
            </select>
          </label>
          <input
            ref={input}
            type="file"
            accept=".woff2,.woff,.ttf,font/woff2,font/woff,font/ttf"
            className="sr-only"
            aria-label="انتخاب فایل قلم"
            onChange={(event) => void importFont(event.target.files?.[0])}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-hub-blue px-4 py-2.5 text-xs font-semibold text-white hover:bg-hub-blue-dark disabled:opacity-50"
          >
            {busy ? <span className="animate-spin">◌</span> : <Upload size={14} />}انتخاب فایل قلم
          </button>
        </div>
        <p className="text-[10px] leading-5 text-hub-muted">
          قالب‌های محلی پشتیبانی‌شده: WOFF2، WOFF و TTF. در هر وزن فقط یک قلم ثبت می‌شود؛ وزن را از
          مشخصات خود فایل تعیین کنید. قلم‌های غیرعربی را با نمونهٔ فارسی بررسی کنید.
        </p>
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg bg-hub-red-soft p-3 text-xs text-hub-red"
          >
            <AlertCircle size={14} className="mt-0.5 shrink-0" />
            {error}
          </div>
        )}
        {message && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg bg-hub-teal-soft p-3 text-xs text-hub-teal"
          >
            <Check size={14} className="mt-0.5 shrink-0" />
            {message}
          </div>
        )}
        <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[10px] font-medium text-hub-muted">
              پیش‌نمایش فارسی، عربی و لاتین
            </span>
            <span className="font-mono text-[10px] text-hub-muted" dir="ltr">
              MenuVex Hub · 0123456789
            </span>
          </div>
          <p className="text-lg leading-9 text-slate-800">
            مرکز اتصال هوشمند تجهیزات منووکس — چاپگر، ترازو و دستگاه‌های شبکه
          </p>
        </div>
        {fonts.length > 0 ? (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-100">
            {fonts.map((font) => (
              <div
                key={font.weight}
                className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5"
              >
                <span className="min-w-0">
                  <b className="ml-2 text-xs text-slate-800">وزن {font.weight}</b>
                  <span className="truncate text-[11px] text-hub-muted">
                    {font.fileName} · {font.format.toUpperCase()}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => void removeFont(font)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-hub-red hover:bg-hub-red-soft"
                >
                  <Trash2 size={12} />
                  حذف
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-hub-muted">
            هنوز قلم برند وارد نشده است؛ از قلم جایگزین داخلی استفاده می‌شود.
          </p>
        )}
      </div>
    </section>
  );
}

export function Settings({
  config,
  save,
  run,
  disabled,
}: {
  config: Config;
  save: (config: Config) => Promise<void>;
  run: (action: () => Promise<void>) => void;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState(config);
  const [secret, setSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [ignoredError, setIgnoredError] = useState('');
  useEffect(() => setDraft(config), [config]);
  useEffect(() => {
    if (!desktop) return;
    void api
      .ignoredDevices()
      .then(setIgnored)
      .catch((problem) => setIgnoredError(errorText(problem)));
  }, []);
  useEffect(() => {
    if (!secret) return;
    const timer = setTimeout(() => {
      setSecret('');
      setShowSecret(false);
    }, 60000);
    return () => clearTimeout(timer);
  }, [secret]);

  return (
    <div className="space-y-6">
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[.14em] text-hub-blue">
          PREFERENCES
        </p>
        <h1 className="text-2xl font-semibold text-slate-900">تنظیمات</h1>
        <p className="mt-1 text-sm leading-7 text-hub-muted">
          کنترل‌های اتصال، قلم و مجوزها. موارد فنی پیشرفته به‌صورت اختیاری نمایش داده می‌شوند.
        </p>
      </div>
      <FontManager />
      <section className="rounded-panel border border-hub-line bg-white shadow-panel">
        <div className="border-b border-hub-line p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
              <RotateCcw size={17} />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">موارد نادیده‌گرفته‌شده</h2>
              <p className="mt-1 text-xs leading-6 text-hub-muted">
                اگر موردی را در مرکز جستجو نادیده گرفتید، می‌توانید دوباره اجازهٔ نمایش آن را بدهید.
              </p>
            </div>
          </div>
        </div>
        {ignoredError && (
          <p role="alert" className="px-5 pt-4 text-xs text-hub-red">
            {ignoredError}
          </p>
        )}
        {ignored.length === 0 ? (
          <p className="px-5 py-4 text-xs text-hub-muted">فهرست خالی است.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {ignored.map((id) => (
              <div key={id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <code
                  className="max-w-full break-all font-mono text-[10px] text-hub-muted"
                  dir="ltr"
                >
                  {id}
                </code>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    run(async () => {
                      await api.restoreIgnoredDevice(id);
                      setIgnored((current) => current.filter((item) => item !== id));
                    })
                  }
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  بازگردانی
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="rounded-panel border border-hub-line bg-white shadow-panel">
        <div className="flex items-start gap-3 border-b border-hub-line p-5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-hub-teal-soft text-hub-teal">
            <ShieldCheck size={18} />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">حریم خصوصی و ایمنی</h2>
            <p className="mt-1 text-xs leading-6 text-hub-muted">
              جستجوی شبکه به رابط محلی و زیرشبکهٔ خصوصیِ انتخاب‌شده محدود است. کشف دستگاه فرمانی
              برای آن نمی‌فرستد و هر اقدام نیازمند انتخاب و تأیید شماست.
            </p>
          </div>
        </div>
        <div className="grid gap-3 p-5 sm:grid-cols-3">
          <div className="rounded-lg bg-slate-50 p-3">
            <Network size={15} className="text-hub-blue" />
            <p className="mt-2 text-xs font-semibold text-slate-800">شبکهٔ محدود</p>
            <p className="mt-1 text-[10px] leading-5 text-hub-muted">
              حداکثر ۵۱۲ میزبان خصوصی در رابط انتخاب‌شده.
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <KeyRound size={15} className="text-hub-blue" />
            <p className="mt-2 text-xs font-semibold text-slate-800">کلید در keychain</p>
            <p className="mt-1 text-[10px] leading-5 text-hub-muted">
              راز اتصال در ذخیره‌ساز امن سیستم نگهداری می‌شود.
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <Usb size={15} className="text-hub-blue" />
            <p className="mt-2 text-xs font-semibold text-slate-800">انتخاب با شماست</p>
            <p className="mt-1 text-[10px] leading-5 text-hub-muted">
              هیچ دستگاهی بر پایهٔ پاسخ شبکه ثبت یا فعال نمی‌شود.
            </p>
          </div>
        </div>
      </section>
      <section className="rounded-panel border border-hub-line bg-white shadow-panel">
        <div className="border-b border-hub-line p-5">
          <h2 className="text-sm font-semibold text-slate-900">مسیرهای چاپ</h2>
          <p className="mt-1 text-xs text-hub-muted">
            تعیین چاپگر پیش‌فرض هر نقش. چاپ خودکار را فقط برای جریان‌های تأییدشده فعال کنید.
          </p>
        </div>
        <form
          className="space-y-4 p-5"
          onSubmit={(event) => {
            event.preventDefault();
            run(() => save(draft));
          }}
        >
          {['invoice', 'kitchen', 'bar'].map((role) => {
            const route = draft.routes.find((item) => item.role === role);
            const label = { invoice: 'صندوق', kitchen: 'آشپزخانه', bar: 'بار' }[role];
            return (
              <div
                key={role}
                className="grid gap-3 rounded-xl border border-slate-100 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
              >
                <label className="block space-y-1.5 text-xs font-medium text-slate-700">
                  چاپگر {label}
                  <select
                    value={route?.printerId ?? ''}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        routes: [
                          ...draft.routes.filter((item) => item.role !== role),
                          ...(event.target.value
                            ? [
                                {
                                  role,
                                  printerId: event.target.value,
                                  autoPrint: route?.autoPrint ?? false,
                                },
                              ]
                            : []),
                        ],
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal"
                  >
                    <option value="">انتخاب نشده</option>
                    {draft.printers.map((printer) => (
                      <option value={printer.id} key={printer.id}>
                        {printer.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 pb-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    disabled={!route}
                    checked={route?.autoPrint ?? false}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        routes: draft.routes.map((item) =>
                          item.role === role ? { ...item, autoPrint: event.target.checked } : item,
                        ),
                      })
                    }
                    className="rounded border-slate-300 text-hub-blue"
                  />
                  چاپ خودکار از سایت
                </label>
              </div>
            );
          })}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={disabled}
              className="rounded-lg bg-hub-blue px-4 py-2.5 text-xs font-semibold text-white hover:bg-hub-blue-dark disabled:opacity-50"
            >
              ذخیرهٔ مسیرها
            </button>
          </div>
        </form>
      </section>
      <details
        className="rounded-panel border border-hub-line bg-white shadow-panel"
        open={advanced}
        onToggle={(event) => setAdvanced(event.currentTarget.open)}
      >
        <summary className="cursor-pointer list-none p-5">
          <span className="flex items-center justify-between gap-3">
            <span>
              <b className="block text-sm font-semibold text-slate-900">تنظیمات پیشرفته</b>
              <span className="mt-1 block text-xs text-hub-muted">
                درگاه محلی، راه‌اندازی، تلاش مجدد و اتصال حساب
              </span>
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] text-slate-600">
              اختیاری
            </span>
          </span>
        </summary>
        <div className="border-t border-hub-line p-5">
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              run(() => save(draft));
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5 text-xs font-medium text-slate-700">
                درگاه سرویس محلی
                <input
                  type="number"
                  required
                  min={1024}
                  max={65535}
                  value={draft.port}
                  onChange={(event) => setDraft({ ...draft, port: Number(event.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm font-normal"
                />
              </label>
              <label className="block space-y-1.5 text-xs font-medium text-slate-700">
                حداکثر تلاش پیش از توقف
                <input
                  type="number"
                  required
                  min={1}
                  max={5}
                  value={draft.maxAttempts}
                  onChange={(event) =>
                    setDraft({ ...draft, maxAttempts: Number(event.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={draft.autostart}
                onChange={(event) => setDraft({ ...draft, autostart: event.target.checked })}
                className="rounded border-slate-300 text-hub-blue"
              />
              اجرای برنامه پس از ورود به سیستم
            </label>
            <p className="text-[10px] leading-5 text-hub-muted">
              پس از تغییر درگاه، برنامه را از منوی نوار ابزار مجدداً راه‌اندازی کنید و مقدار SDK
              سایت را هماهنگ کنید.
            </p>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={disabled}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                ذخیرهٔ تنظیمات پیشرفته
              </button>
            </div>
          </form>
        </div>
      </details>
      <section className="rounded-panel border border-hub-line bg-white shadow-panel">
        <div className="flex items-start gap-3 border-b border-hub-line p-5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <KeyRound size={18} />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">اتصال امن به MenuVex</h2>
            <p className="mt-1 text-xs leading-6 text-hub-muted">
              کلید را فقط در صفحهٔ اتصال رسمی MenuVex وارد کنید؛ آن را برای دیگران ارسال نکنید.
            </p>
          </div>
        </div>
        <div className="p-5">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                run(async () => {
                  setSecret(await call<string>('pairing_secret'));
                  setShowSecret(true);
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Eye size={14} />
              نمایش کلید برای ۶۰ ثانیه
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                if (confirm('دسترسی همهٔ مرورگرهای جفت‌شده لغو شود؟'))
                  run(async () => {
                    await call('rotate_secret');
                    setSecret('');
                    setShowSecret(false);
                  });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-hub-red/20 px-3 py-2 text-xs font-medium text-hub-red hover:bg-hub-red-soft disabled:opacity-50"
            >
              <RotateCcw size={14} />
              لغو دسترسی مرورگرها
            </button>
          </div>
          {secret && (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <code className="min-w-0 flex-1 break-all font-mono text-xs text-slate-800" dir="ltr">
                {showSecret ? secret : '••••••••••••••••••••••••••••••••'}
              </code>
              <button
                type="button"
                onClick={() => setShowSecret((visible) => !visible)}
                className="rounded p-1.5 text-hub-muted hover:bg-white"
                aria-label={showSecret ? 'پنهان کردن کلید' : 'نمایش کلید'}
              >
                {showSecret ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSecret('');
                  setShowSecret(false);
                }}
                className="rounded p-1.5 text-hub-muted hover:bg-white"
                aria-label="پاک کردن کلید"
              >
                <X size={15} />
              </button>
            </div>
          )}
          <p className="mt-3 text-[10px] leading-5 text-hub-muted">
            کلید اتصال در ذخیره‌ساز امن سیستم نگهداری می‌شود. هر پروفایل مرورگر یک‌بار جفت می‌شود و
            دسترسی را می‌توان از همین صفحه لغو کرد.
          </p>
        </div>
      </section>
    </div>
  );
}
