import type { Config } from '../lib/agent';
import type { Locale } from '../i18n';
import { useI18n } from '../i18n';
import { Settings } from '../components/Settings';
import { Field, Icon, PageHead } from '../components/ds';

export type Theme = 'light' | 'dark';

/**
 * Settings page: theme + interface language live here (and the header theme toggle);
 * everything else is the existing, security-sensitive Settings screen (ports, routes,
 * local RAW ESC/POS gates, pairing key) preserved verbatim and re-themed.
 */
export function SettingsPage({
  config,
  save,
  run,
  disabled,
  theme,
  onThemeChange,
  locale,
  onLocaleChange,
}: {
  config: Config;
  save: (c: Config) => Promise<void>;
  run: (action: () => Promise<void>) => void;
  disabled: boolean;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="page-enter">
      <PageHead eyebrow={t('nav.settings')} title={t('settings.title')} sub={t('settings.sub')} />
      <div className="panel">
        <h3 style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Icon name={theme === 'dark' ? 'moon' : 'sun'} size={18} /> {t('settings.appearance')}
        </h3>
        <div className="form-grid" style={{ maxWidth: 360 }}>
          <Field label={t('settings.theme')}>
            <select
              className="select"
              value={theme}
              onChange={(e) => onThemeChange(e.target.value as Theme)}
            >
              <option value="light">{t('settings.themeLight')}</option>
              <option value="dark">{t('settings.themeDark')}</option>
            </select>
          </Field>
          <Field label={t('settings.language')}>
            <select
              className="select"
              value={locale}
              onChange={(e) => onLocaleChange(e.target.value as Locale)}
            >
              <option value="fa">{t('settings.languageFa')}</option>
              <option value="en">{t('settings.languageEn')}</option>
            </select>
          </Field>
        </div>
        <p className="muted">{t('settings.themeNote')}</p>
        <p className="muted">{t('settings.languageNote')}</p>
      </div>
      <Settings config={config} save={save} run={run} disabled={disabled} />
    </div>
  );
}
