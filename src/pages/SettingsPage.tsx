import type { Config } from '../lib/agent';
import { Settings } from '../components/Settings';
import { Field, Icon, PageHead } from '../components/ds';

export type Theme = 'light' | 'dark';

/**
 * Settings page: theme preference lives here (and in the header toggle); everything else is
 * the existing, security-sensitive Settings screen (ports, routes, local RAW ESC/POS gates,
 * pairing key) preserved verbatim and re-themed by the Design System tokens.
 */
export function SettingsPage({
  config,
  save,
  run,
  disabled,
  theme,
  onThemeChange,
}: {
  config: Config;
  save: (c: Config) => Promise<void>;
  run: (action: () => Promise<void>) => void;
  disabled: boolean;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
}) {
  return (
    <div className="page-enter">
      <PageHead
        eyebrow="SETTINGS"
        title="تنظیمات"
        sub="پورت اتصال محلی، مسیرهای چاپ و کنترل‌های اپراتور محلی. تنظیمات RAW فقط از همین پنجرهٔ دسکتاپ قابل تغییر است."
      />
      <div className="panel">
        <h3 style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Icon name={theme === 'dark' ? 'moon' : 'sun'} size={18} /> ظاهر برنامه
        </h3>
        <div className="form-grid" style={{ maxWidth: 360 }}>
          <Field label="تم روشن / تیره">
            <select className="select" value={theme} onChange={(e) => onThemeChange(e.target.value as Theme)}>
              <option value="light">روشن</option>
              <option value="dark">تیره</option>
            </select>
          </Field>
        </div>
        <p className="muted">انتخاب تم روی همین دستگاه ذخیره می‌شود و روی چاپ یا اتصال‌ها اثری ندارد.</p>
      </div>
      <Settings config={config} save={save} run={run} disabled={disabled} />
    </div>
  );
}
