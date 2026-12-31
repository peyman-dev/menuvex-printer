export type PageKey =
  | 'dashboard'
  | 'printers'
  | 'add'
  | 'details'
  | 'queue'
  | 'diagnostics'
  | 'settings';

/** i18n keys for page titles — rendered through `t(...)` so the breadcrumb follows the locale. */
export const PAGE_TITLE_KEYS: Record<PageKey, string> = {
  dashboard: 'nav.home',
  printers: 'nav.printers',
  add: 'nav.addPrinter',
  details: 'nav.details',
  queue: 'nav.queue',
  diagnostics: 'nav.diagnostics',
  settings: 'nav.settings',
};
