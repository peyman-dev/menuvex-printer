export type PageKey =
  | 'dashboard'
  | 'printers'
  | 'add'
  | 'details'
  | 'queue'
  | 'diagnostics'
  | 'settings';

export const PAGE_TITLES: Record<PageKey, string> = {
  dashboard: 'داشبورد',
  printers: 'پرینترهای من',
  add: 'افزودن پرینتر',
  details: 'جزئیات پرینتر',
  queue: 'صف چاپ',
  diagnostics: 'عیب‌یابی',
  settings: 'تنظیمات',
};
