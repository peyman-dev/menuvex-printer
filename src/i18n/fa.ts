/**
 * Persian (fa-IR) — the default and complete UI catalog.
 *
 * Every visible string in the desktop window comes from this catalog (or its English twin in
 * `en.ts`); components never hardcode labels. Backend/Rust messages stay English *technical*
 * text and are shown only inside expandable "details" sections, mapped by error code through
 * `src/i18n/errors.ts`.
 */
export const fa = {
  // ---- shell ----
  'app.tagline': 'دستیار چاپ محلی',
  'app.workspace': 'فضای چاپ شما',
  'app.localNote': 'محلی. امن. همیشه آماده.',
  'app.localNoteSub': 'چاپ مستقیم از MenuVex، بدون واسطهٔ ابری اجباری',
  'app.previewTitle': 'این صفحه پیش‌نمایش رابط است.',
  'app.previewBody':
    'اتصال به سخت‌افزار و کلید امن در مرورگر در دسترس نیست. برای استفادهٔ واقعی، برنامهٔ دسکتاپ MenuVex Printer را اجرا کنید؛ هیچ پرینتر یا چاپ ساختگی نمایش داده نمی‌شود.',
  'app.footer': 'تمام ارتباط سخت‌افزاری روی همین دستگاه انجام می‌شود.',
  'app.closeNotice': 'بستن',
  'app.technicalDetails': 'جزئیات فنی',

  // ---- navigation ----
  'nav.home': 'خانه',
  'nav.printers': 'پرینترها',
  'nav.queue': 'صف چاپ',
  'nav.diagnostics': 'عیب‌یابی',
  'nav.settings': 'تنظیمات',
  'nav.addPrinter': 'افزودن دستی پرینتر',
  'nav.details': 'جزئیات پرینتر',

  // ---- header ----
  'header.agentReady': 'دستیار آماده است',
  'header.agentNotReady': 'دستیار آماده نیست',
  'header.preview': 'پیش‌نمایش مرورگر',
  'header.themeLight': 'تم روشن',
  'header.themeDark': 'تم تیره',

  // ---- home / dashboard ----
  'home.eyebrow': 'خانه',
  'home.title': 'خانه',
  'home.sub':
    'همه‌چیز از اینجا شروع می‌شود: پرینترها خودکار پیدا می‌شوند و اتصال به منووکس آماده است — بدون جابه‌جایی بین صفحه‌ها. «متصل» فقط وقتی نمایش داده می‌شود که دستگاه واقعاً پاسخ داده باشد.',
  'home.refresh': 'به‌روزرسانی',
  'home.addManual': 'افزودن دستی',
  'home.agentStatus': 'وضعیت دستیار',
  'home.agentRunning': 'در حال اجرا',
  'home.agentStopped': 'اجرا نشده',
  'home.menuvexConnection': 'اتصال به MenuVex',
  'home.menuvexReady': 'آمادهٔ اتصال در مرورگر',
  'home.menuvexNotReady': 'آماده نیست',
  'home.printService': 'سرویس چاپ محلی',
  'home.printServiceValue': 'فعال روی همین دستگاه · پورت {port}',
  'home.discoveredCount': 'پرینتر پیدا‌شده',
  'home.connectedCount': 'پرینتر متصل',
  'home.registeredCount': 'پرینتر ثبت‌شده روی این دستگاه',
  'home.lastPrint': 'آخرین چاپ',
  'home.lastPrintNone': 'هنوز چاپی انجام نشده است',
  'home.lastPrintSuccess': 'موفق — برگه ارسال شد',
  'home.lastPrintFailed': 'ناموفق — برای جزئیات به صف چاپ نگاه کنید',
  'home.lastPrintPending': 'در صف چاپ',
  'home.discoveryTitle': 'پرینترهای پیدا‌شده',
  'home.discoverySub':
    'پرینترهای USB، شبکه، صف‌های نصب‌شدهٔ سیستم و بلوتوث به‌صورت خودکار شناسایی می‌شوند. هر دستگاهی را همین‌جا وصل کنید؛ نیازی به صفحهٔ دیگری نیست.',
  'home.scan': 'جستجوی خودکار',
  'home.scanning': 'در حال جستجو… ممکن است چند ثانیه طول بکشد.',
  'home.scanHint': 'اگر پرینتر پیدا نشد، روشن بودن و اتصال کابل/شبکه را بررسی کنید و دوباره جستجو کنید.',
  'home.noDevicesTitle': 'پرینتری پیدا نشد',
  'home.noDevicesBody':
    'پرینتر را روشن کنید و مطمئن شوید با کابل USB یا شبکه به این دستگاه وصل است. سپس دوباره جستجو کنید. اگر پرینتر صف نصب‌شده در سیستم دارد، در بخش «پرینترهای من» هم می‌توانید آن را اضافه کنید.',
  'home.connect': 'اتصال',
  'home.configured': 'قبلاً اضافه شده',
  'home.likelyPrinter': 'احتمالاً پرینتر است',
  'home.accessible': 'آمادهٔ چاپ مستقیم',
  'home.notAccessible': 'شناسایی شده، اما دسترسی مستقیم ندارد',
  'home.myPrinters': 'پرینترهای من',
  'home.openDetails': 'جزئیات',
  'home.testPrint': 'چاپ آزمایشی',
  'home.noPrintersTitle': 'هنوز پرینتری اضافه نشده است',
  'home.noPrintersBody':
    'با «جستجوی خودکار» در بالای صفحه، پرینترتان را پیدا و درجا وصل کنید؛ یا اگر در شبکهٔ محلی است، آن را با افزودن دستی و آدرس IP اضافه کنید.',
  'home.recentActivity': 'فعالیت اخیر چاپ',
  'home.viewQueue': 'مشاهدهٔ صف چاپ',
  'home.noJobs': 'هنوز چاپی ثبت نشده است.',
  'home.tableId': 'شناسه',
  'home.tablePrinter': 'پرینتر',
  'home.tableStatus': 'وضعیت',
  'home.tableTime': 'زمان',
  'home.quickActions': 'دسترسی سریع',
  'home.uncertainWarning':
    'هشدار: {count} چاپ با نتیجهٔ نامشخص وجود دارد — قبل از چاپ مجدد، رسیدن برگه را بررسی کنید. این چاپ‌ها خودکار تکرار نمی‌شوند.',

  // ---- pairing panel ----
  'pairing.title': 'اتصال MenuVex آماده است',
  'pairing.sub':
    'وقتی این برنامه باز است، MenuVex در مرورگر روی همین دستگاه به دستیار وصل می‌شود. کلید اتصال فقط روی همین دستگاه است و هرگز چاپ یا ارسال نمی‌شود.',
  'pairing.urlLabel': 'نشانی اتصال',
  'pairing.keyLabel': 'کلید اتصال (Access Key)',
  'pairing.showKey': 'نمایش کلید',
  'pairing.hideKey': 'پنهان‌کردن کلید',
  'pairing.copy': 'کپی کلید',
  'pairing.copied': 'کلید اتصال کپی شد.',
  'pairing.newKeyCopied': 'کلید اتصال جدید ساخته و در حافظهٔ موقت کپی شد. آن را در MenuVex وارد کنید.',
  'pairing.copyFailed': 'کپی خودکار انجام نشد؛ کلید را دستی از همین بخش کپی کنید.',
  'pairing.regenerate': 'ساخت کلید جدید',
  'pairing.regenerateConfirm': 'کلید جدید ساخته شود؟',
  'pairing.regenerateWarning':
    'کلید فعلی باطل می‌شود و همهٔ مرورگرهای وصل‌شده قطع خواهند شد. بعد از ساخت کلید جدید، باید آن را دوباره در MenuVex وارد کنید.',
  'pairing.confirm': 'بله، کلید جدید بساز',
  'pairing.cancel': 'انصراف',
  'pairing.preview': 'در پیش‌نمایش مرورگر کلیدی وجود ندارد. کلید واقعی فقط داخل برنامهٔ دسکتاپ ساخته و ذخیره می‌شود.',
  'pairing.rotated': 'کلید اتصال جدید ساخته و کپی شد. مرورگرهای قبلی قطع شدند.',

  // ---- connection wizard ----
  'wizard.title': 'اتصال پرینتر',
  'wizard.stepDevice': 'انتخاب دستگاه',
  'wizard.stepConfigure': 'پیکربندی خودکار',
  'wizard.stepTest': 'چاپ آزمایشی',
  'wizard.stepDone': 'تمام',
  'wizard.device': 'دستگاه انتخاب‌شده',
  'wizard.transport': 'روش اتصال شناسایی‌شده',
  'wizard.nameLabel': 'نام پرینتر در این دستگاه',
  'wizard.paperNote': 'عرض کاغذ: {paperMm} میلی‌متر (قابل تغییر در جزئیات پرینتر)',
  'wizard.configuring': 'در حال ذخیرهٔ تنظیمات پرینتر…',
  'wizard.configured': 'پرینتر روی این دستگاه ثبت شد.',
  'wizard.sendingTest': 'در حال ارسال چاپ آزمایشی…',
  'wizard.testSent': 'چاپ آزمایشی به صف ارسال شد؛ در حال انتظار برای نتیجهٔ واقعی پرینتر…',
  'wizard.testSuccess': 'چاپ آزمایشی موفق بود. پرینتر وصل است و آمادهٔ چاپ.',
  'wizard.testFailed': 'چاپ آزمایشی به پرینتر نرسید. جزئیات زیر را ببینید و پس از رفع مشکل دوباره تلاش کنید.',
  'wizard.testTimeout':
    'نتیجهٔ چاپ آزمایشی هنوز مشخص نیست. صف چاپ را بررسی کنید؛ ممکن است برگه چاپ شده باشد.',
  'wizard.uncertainWarning':
    'نتیجهٔ نامشخص است: ممکن است برگه چاپ شده باشد. قبل از تلاش دوباره، خروجی پرینتر را بررسی کنید.',
  'wizard.close': 'بستن',
  'wizard.viewQueue': 'مشاهدهٔ صف چاپ',
  'wizard.retry': 'تلاش دوباره',

  // ---- job / printer states ----
  'job.queued': 'در صف',
  'job.printing': 'در حال ارسال',
  'job.completed': 'ارسال شد',
  'job.failed': 'ناموفق',
  'job.cancelled': 'لغوشده',
  'state.connected': 'متصل',
  'state.disconnected': 'قطع شده',
  'state.connecting': 'در حال اتصال',
  'state.pairingRequired': 'نیازمند جفت‌سازی',
  'state.permissionRequired': 'نیازمند مجوز',
  'state.unavailable': 'در دسترس نیست',
  'state.error': 'خطا',
  'state.reconnecting': 'در حال اتصال مجدد',
  'kind.network': 'شبکه (LAN)',
  'kind.spooler': 'صف چاپ سیستم‌عامل',
  'kind.usb': 'USB مستقیم',
  'kind.bluetoothClassic': 'بلوتوث کلاسیک (SPP)',
  'kind.bluetoothLe': 'بلوتوث کم‌مصرف (BLE)',

  // ---- queue page ----
  'queue.title': 'صف چاپ',
  'queue.sub':
    '۵۰۰ چاپ اخیر. «ارسال شد» یعنی داده به مسیر چاپ تحویل داده شده است، نه تأیید چاپ فیزیکی روی کاغذ. چاپ‌های ناموفقِ بدون نتیجهٔ نامشخص را می‌توانید دوباره در صف بگذارید.',
  'queue.refresh': 'به‌روزرسانی',
  'queue.clear': 'پاک‌سازی صف',
  'queue.clearConfirm':
    'صف چاپ خالی شود؟ چاپ‌های در انتظار لغو و تاریخچه حذف می‌شود. چاپ در حال ارسال دست نمی‌خورد و شناسه‌های حذف‌شده در صورت ارسال دوباره، دوباره چاپ می‌شوند.',
  'queue.filterLabel': 'فیلتر وضعیت چاپ',
  'queue.all': 'همه',
  'queue.pending': 'در انتظار',
  'queue.completedFilter': 'ارسال‌شده',
  'queue.failedFilter': 'ناموفق',
  'queue.cancelledFilter': 'لغوشده',
  'queue.emptyTitle': 'هنوز چاپی ثبت نشده است',
  'queue.emptyFiltered': 'چاپی با این وضعیت وجود ندارد',
  'queue.emptyBody': 'درخواست‌های چاپ و نتیجهٔ ارسال آن‌ها اینجا نمایش داده می‌شود.',
  'queue.tableId': 'شناسه',
  'queue.tablePrinter': 'پرینتر',
  'queue.tableStatus': 'وضعیت',
  'queue.tableAttempts': 'تلاش',
  'queue.tableActions': 'عملیات',
  'queue.cancel': 'لغو',
  'queue.retry': 'تلاش دوباره',
  'queue.retried': 'چاپ {jobId} دوباره در صف قرار گرفت.',
  'queue.uncertainNote':
    'نتیجه نامشخص است: قبل از چاپ مجدد، رسیدن برگه را بررسی کنید و با شناسهٔ جدید ارسال کنید.',

  // ---- diagnostics page ----
  'diag.title': 'عیب‌یابی',
  'diag.sub':
    'تشخیص بر اساس آخرین بررسی واقعی دستیار و تاریخچهٔ چاپ‌ها ساخته می‌شود. هر مورد، علت محتمل و قدم بعدی مشخص دارد؛ جزئیات فنی فقط در بخش بازشونده نمایش داده می‌شود.',
  'diag.recheck': 'بررسی دوباره',
  'diag.checking': 'در حال بررسی…',
  'diag.desktopRequiredTitle': 'عیب‌یابی سخت‌افزار نیازمند برنامهٔ دسکتاپ است',
  'diag.desktopRequiredBody':
    'در پیش‌نمایش مرورگر هیچ پرینتر یا چاپ واقعی وجود ندارد و چیزی جعل نمی‌شود. برنامهٔ MenuVex Printer را اجرا کنید تا وضعیت USB، بلوتوث، شبکه و صف چاپ بررسی شود.',
  'diag.summaryTitle': 'خلاصهٔ وضعیت',
  'diag.summaryValue': 'پرینتر ثبت‌شده: {printers} · چاپ ناموفق در تاریخچه: {failed}',
  'diag.failedTitle': 'بررسی عیب‌یابی ناموفق بود',
  'diag.loading': 'در حال خواندن وضعیت پرینترها و تاریخچهٔ چاپ…',
  'diag.allOk': 'مشکلی پیدا نشد',
  'diag.allOkBody':
    'همهٔ پرینترهای ثبت‌شده در آخرین بررسی پاسخ داده‌اند و چاپ ناموفقی در تاریخچه نیست.',
  'diag.lastChecked': 'آخرین بررسی: {time}',
  'diag.nextStep': 'قدم بعدی:',
  'diag.openPrinter': 'مشاهدهٔ جزئیات پرینتر',
  'diag.bluetoothTitle': 'بلوتوث در این سیستم',
  'diag.classic': 'بلوتوث کلاسیک (SPP/RFCOMM)',
  'diag.ble': 'بلوتوث کم‌مصرف (BLE/GATT)',
  'diag.supported': 'پشتیبانی می‌شود',
  'diag.notSupported': 'در این build/OS در دسترس نیست',
  'diag.btNote':
    'جفت‌سازی (Pairing) همیشه توسط سیستم‌عامل انجام می‌شود؛ دستیار آن را دور نمی‌زند و «متصل» را فقط پس از پاسخ واقعی دستگاه نشان می‌دهد.',
  'diag.usbTitle': 'USB مستقیم در این نسخه',
  'diag.usbCompiled': 'فعال است (libusb)',
  'diag.usbNotCompiled': 'فعال نیست',
  'diag.hostTitle': 'این دستگاه',
  'diag.liveStatus': 'وضعیت لحظه‌ای پرینترها',
  'diag.noPrinters': 'پرینتری ثبت نشده است.',
  'diag.exportReport': 'دانلود گزارش عیب‌یابی',
  'diag.lastSuccess': 'آخرین چاپ موفق',
  'diag.lastFailure': 'آخرین چاپ ناموفق',
  'diag.none': 'ثبت نشده است',

  // ---- settings page ----
  'settings.title': 'تنظیمات',
  'settings.sub':
    'پورت اتصال محلی، مسیرهای چاپ و کنترل‌های اپراتور محلی. تنظیمات RAW فقط از همین پنجرهٔ دسکتاپ قابل تغییر است.',
  'settings.appearance': 'ظاهر و زبان',
  'settings.theme': 'تم روشن / تیره',
  'settings.themeLight': 'روشن',
  'settings.themeDark': 'تیره',
  'settings.themeNote': 'انتخاب تم روی همین دستگاه ذخیره می‌شود و روی چاپ یا اتصال‌ها اثری ندارد.',
  'settings.language': 'زبان رابط',
  'settings.languageFa': 'فارسی',
  'settings.languageEn': 'English',
  'settings.languageNote': 'فارسی زبان پیش‌فرض است؛ انتخاب شما روی همین دستگاه ذخیره می‌شود.',

  // ---- common ----
  'common.refresh': 'به‌روزرسانی',
  'common.close': 'بستن',
  'common.none': '—',
  'common.loading': 'در حال بارگذاری…',

  'common.checkConnection': 'بررسی اتصال',
  'common.copies': 'نسخه',
  'common.dots': 'نقطه',
  'common.paper': 'کاغذ',

  // ---- error catalog (title / cause / solution per agent error code) ----
  'error.generic.title': 'عملیات انجام نشد',
  'error.generic.cause': 'دستیار نتوانست این درخواست را کامل کند. جزئیات فنی در بخش زیر آمده است.',
  'error.generic.solution': 'دوباره تلاش کنید؛ اگر مشکل ادامه داشت، از صفحهٔ «عیب‌یابی» گزارش بگیرید و ارسال کنید.',

  'error.LIBUSB_FEATURE_DISABLED.title': 'امکان ارتباط مستقیم USB در این نسخه فعال نیست.',
  'error.LIBUSB_FEATURE_DISABLED.cause':
    'این نسخه بدون درایور مستقیم USB ساخته شده است، بنابراین داده به پرینتر USB ارسال نمی‌شود. پرینتر ممکن است در فهرست دستگاه‌ها دیده شود، اما شناسایی‌شدن به معنای قابل‌چاپ‌بودن نیست.',
  'error.LIBUSB_FEATURE_DISABLED.solution':
    'از نسخه‌ای که USB مستقیم در آن فعال است استفاده کنید (از نسخهٔ ۲٫۰٫۵ به بعد پیش‌فرض است)، یا پرینتر را از طریق صف نصب‌شدهٔ سیستم‌عامل یا شبکه اضافه کنید. در لینوکس وجود مجوز دسترسی USB (udev) را هم بررسی کنید.',

  'error.BLUETOOTH_FEATURE_DISABLED.title': 'بلوتوث در این نسخه فعال نیست.',
  'error.BLUETOOTH_FEATURE_DISABLED.cause':
    'این نسخه بدون پشتیبانی بلوتوث ساخته شده است و نمی‌تواند با پرینتر بلوتوثی ارتباط بگیرد.',
  'error.BLUETOOTH_FEATURE_DISABLED.solution':
    'از نسخه‌ای با بلوتوث فعال استفاده کنید، یا این پرینتر را با USB یا شبکه وصل کنید.',

  'error.USB_ACCESS_DENIED.title': 'دسترسی به پرینتر USB مجاز نیست.',
  'error.USB_ACCESS_DENIED.cause':
    'سیستم‌عامل اجازهٔ باز کردن دستگاه USB را به این برنامه نداده است؛ معمولاً به‌خاطر مجوزهای USB لینوکس یا درگیر بودن دستگاه توسط برنامهٔ دیگری.',
  'error.USB_ACCESS_DENIED.solution':
    'برنامهٔ دیگری را که پرینتر را باز کرده ببندید. در لینوکس قانون udev دسترسی USB را نصب کنید (در راهنمای نصب آمده) و کابل را دوباره وصل کنید.',

  'error.USB_BUSY.title': 'پرینتر USB در حال استفاده است.',
  'error.USB_BUSY.cause': 'دستگاه یا واسط USB توسط چاپ دیگری یا برنامهٔ دیگری نگه داشته شده است.',
  'error.USB_BUSY.solution': 'کمی صبر کنید و دوباره تلاش کنید؛ اگر ادامه داشت، کابل USB را جدا و دوباره وصل کنید.',

  'error.USB_TIMEOUT.title': 'پرینتر USB به‌موقع پاسخ نداد.',
  'error.USB_TIMEOUT.cause': 'دستگاه در مهلت تعیین‌شده پاسخی نداده است؛ ممکن است خاموش، قطع یا روی کابل/درگاه دیگری باشد.',
  'error.USB_TIMEOUT.solution':
    'روشن بودن پرینتر و کابل را بررسی کنید، کابل را جدا و دوباره وصل کنید و دوباره جستجو کنید. نتیجهٔ این چاپ نامشخص است؛ قبل از چاپ دوباره رسیدن برگه را بررسی کنید.',

  'error.USB_DEVICE_ERROR.title': 'ارتباط USB با پرینتر برقرار نشد.',
  'error.USB_DEVICE_ERROR.cause': 'در عملیات USB خطایی رخ داده است (جزئیات فنی در بخش بازشونده).',
  'error.USB_DEVICE_ERROR.solution': 'کابل و برق پرینتر را بررسی کنید و دوباره تلاش کنید. اگر ادامه داشت، گزارش عیب‌یابی را دانلود و ارسال کنید.',

  'error.PRINTER_OFFLINE.title': 'پرینتر در دسترس نیست.',
  'error.PRINTER_OFFLINE.cause': 'دستیار پرینتر را بررسی کرد و پاسخی نگرفت؛ دستگاه ممکن است خاموش یا قطع شده باشد.',
  'error.PRINTER_OFFLINE.solution': 'روشن بودن پرینتر و اتصال آن (کابل، شبکه یا فاصلهٔ بلوتوث) را بررسی کنید، سپس دوباره تلاش کنید.',

  'error.PRINTER_NOT_FOUND.title': 'این پرینتر روی این دستگاه ثبت نشده است.',
  'error.PRINTER_NOT_FOUND.cause': 'شناسهٔ پرینتر در تنظیمات محلی پیدا نشد؛ شاید حذف شده باشد.',
  'error.PRINTER_NOT_FOUND.solution': 'پرینتر را از بخش «پرینترها» دوباره اضافه کنید.',

  'error.NETWORK_TIMEOUT.title': 'پرینتر شبکه به‌موقع پاسخ نداد.',
  'error.NETWORK_TIMEOUT.cause': 'اتصال به آدرس پرینتر در شبکهٔ محلی در مهلت تعیین‌شده برقرار نشد.',
  'error.NETWORK_TIMEOUT.solution': 'روشن بودن پرینتر و یکسان بودن شبکهٔ دستگاه و پرینتر را بررسی کنید؛ آدرس IP را هم در تنظیمات پرینتر چک کنید.',

  'error.NETWORK_CONNECTION_FAILED.title': 'اتصال به پرینتر شبکه برقرار نشد.',
  'error.NETWORK_CONNECTION_FAILED.cause': 'پرینتر روی آدرس و درگاه تنظیم‌شده پاسخ نداد.',
  'error.NETWORK_CONNECTION_FAILED.solution': 'آدرس IP و روشن بودن پرینتر را بررسی کنید. از «جستجوی شبکه» در صفحهٔ پرینترها هم می‌توانید آدرس درست را پیدا کنید.',

  'error.PRINT_OUTCOME_UNKNOWN.title': 'نتیجهٔ این چاپ مشخص نیست.',
  'error.PRINT_OUTCOME_UNKNOWN.cause':
    'ممکن است داده به پرینتر رسیده باشد اما تأیید نهایی دریافت نشده است؛ چاپ دوباره می‌تواند رسید تکراری بسازد، پس دستیار آن را خودکار تکرار نمی‌کند.',
  'error.PRINT_OUTCOME_UNKNOWN.solution':
    'خروجی پرینتر را بررسی کنید. اگر برگه چاپ نشده بود، با یک شناسهٔ جدید دوباره ارسال کنید.',

  'error.AUTH_FAILED.title': 'اتصال وب‌سایت تأیید نشد.',
  'error.AUTH_FAILED.cause': 'کلید اتصال واردشده در مرورگر با کلید این دستگاه مطابقت ندارد.',
  'error.AUTH_FAILED.solution': 'کلید اتصال را از صفحهٔ «خانه» کپی و در MenuVex وارد کنید. اگر قبلاً وارد کرده‌اید، از تطابق آن با کلید فعلی این دستگاه مطمئن شوید.',

  'error.INVALID_CONFIG.title': 'تنظیمات پرینتر کامل یا درست نیست.',
  'error.INVALID_CONFIG.cause': 'یکی از مقادیر تنظیمات (مثلاً آدرس، عرض کاغذ یا درگاه) خارج از محدودهٔ مجاز است.',
  'error.INVALID_CONFIG.solution': 'تنظیمات پرینتر را از بخش «جزئیات پرینتر» بررسی و اصلاح کنید.',

  'error.SPOOLER_ERROR.title': 'صف چاپ سیستم‌عامل پاسخ نداد.',
  'error.SPOOLER_ERROR.cause': 'دستیار نتوانست با صف چاپ نصب‌شده روی سیستم‌عامل کار کند؛ ممکن است صف حذف شده یا سرویس چاپ سیستم متوقف باشد.',
  'error.SPOOLER_ERROR.solution': 'در تنظیمات چاپ سیستم‌عامل وجود صف پرینتر را بررسی کنید و روشن بودن پرینتر را چک کنید. در لینوکس مطمئن شوید CUPS نصب و فعال است.',

  'error.QUEUE_ERROR.title': 'صف چاپ داخلی با خطا مواجه شد.',
  'error.QUEUE_ERROR.cause': 'عملیات پایگاه‌دادهٔ صف چاپ ناموفق بود.',
  'error.QUEUE_ERROR.solution': 'دوباره تلاش کنید؛ اگر ادامه داشت، گزارش عیب‌یابی را ارسال کنید.',

  'error.AGENT_NOT_READY.title': 'دستیار هنوز آماده نیست.',
  'error.AGENT_NOT_READY.cause': 'بخشی از دستیار هنوز راه‌اندازی نشده یا پاسخ نداده است.',
  'error.AGENT_NOT_READY.solution': 'چند ثانیه صبر کنید و دوباره تلاش کنید. اگر پنجره باز نمی‌شود، برنامه را دوباره اجرا کنید.',

  'error.AGENT_INTERNAL_ERROR.title': 'در دستیار خطای داخلی رخ داد.',
  'error.AGENT_INTERNAL_ERROR.cause': 'فقط همین درخواست ناموفق بود؛ برنامه متوقف نشده است.',
  'error.AGENT_INTERNAL_ERROR.solution': 'دوباره تلاش کنید. اگر تکرار شد، گزارش عیب‌یابی را ارسال کنید.',

  'error.DISCOVERY_TIMEOUT.title': 'جستجوی پرینترها طول کشید.',
  'error.DISCOVERY_TIMEOUT.cause': 'یکی از روش‌های جستجو (USB، شبکه یا بلوتوث) در مهلت تعیین‌شده تمام نشد.',
  'error.DISCOVERY_TIMEOUT.solution': 'کابل‌های USB را جدا و دوباره وصل کنید، بلوتوث را روشن کنید و دوباره جستجو کنید.',

  'error.RAW_PASSTHROUGH_DISABLED.title': 'چاپ خام برای این پرینتر فعال نیست.',
  'error.RAW_PASSTHROUGH_DISABLED.cause': 'چاپ مستقیم ESC/POS خام فقط با اجازهٔ اپراتور محلی در تنظیمات فعال می‌شود.',
  'error.RAW_PASSTHROUGH_DISABLED.solution': 'اگر صاحب دستگاه هستید، هر دو کلید چاپ خام را در «تنظیمات» فعال کنید.',

  'error.SECURE_STORAGE_UNAVAILABLE.title': 'فضای امن ذخیره‌سازی در دسترس نیست.',
  'error.SECURE_STORAGE_UNAVAILABLE.cause': 'دستیار نتوانست کلید اتصال را در مخزن امن سیستم‌عامل (Keychain/جاساز) بخواند یا بنویسد.',
  'error.SECURE_STORAGE_UNAVAILABLE.solution': 'مطمئن شوید وارد حساب کاربری دسکتاپ شده‌اید و قفل سیستم باز است؛ سپس برنامه را دوباره اجرا کنید.',

  'error.PORT_IN_USE_OR_UNAVAILABLE.title': 'درگاه اتصال محلی آزاد نیست.',
  'error.PORT_IN_USE_OR_UNAVAILABLE.cause': 'یک برنامهٔ دیگر (احتمالاً نمونهٔ دیگری از دستیار) روی این درگاه در حال اجراست.',
  'error.PORT_IN_USE_OR_UNAVAILABLE.solution': 'برنامهٔ دیگر را ببندید، یا در «تنظیمات» درگاه دیگری انتخاب و برنامه را دوباره اجرا کنید. هر دو نسخهٔ دستیار را هم‌زمان اجرا نکنید.',

  'error.CONFIG_ERROR.title': 'تنظیمات ذخیره‌شده خوانده نشد.',
  'error.CONFIG_ERROR.cause': 'تنظیمات محلی با خطا خوانده شده‌اند.',
  'error.CONFIG_ERROR.solution': 'برنامه را دوباره اجرا کنید؛ اگر ادامه داشت گزارش عیب‌یابی را ارسال کنید.',

  'error.PERMISSION_REQUIRED.title': 'این دستگاه نیازمند مجوز است.',
  'error.PERMISSION_REQUIRED.cause': 'سیستم‌عامل برای دسترسی به دستگاه یا ارسال چاپ اجازه می‌خواهد.',
  'error.PERMISSION_REQUIRED.solution': 'مجوز خواسته‌شده را در سیستم‌عامل بدهید، سپس از صف چاپ دوباره تلاش کنید.',

  'error.PAIRING_REQUIRED.title': 'پرینتر هنوز جفت‌سازی نشده است.',
  'error.PAIRING_REQUIRED.cause': 'در بلوتوث، جفت‌سازی باید در تنظیمات سیستم‌عامل انجام شود تا پورت مجازی ساخته شود.',
  'error.PAIRING_REQUIRED.solution': 'پرینتر را در تنظیمات بلوتوث سیستم‌عامل جفت کنید، سپس دوباره تلاش کنید.',

  'error.UNSUPPORTED_PROTOCOL.title': 'پرینتر نتوانست داده را پردازش کند.',
  'error.UNSUPPORTED_PROTOCOL.cause': 'دادهٔ ارسالی با پروتکل یا عرض کاغذ تنظیم‌شده برای این پرینتر سازگار نیست.',
  'error.UNSUPPORTED_PROTOCOL.solution': 'عرض کاغذ و نوع اتصال را در جزئیات پرینتر بررسی کنید و با رسید رندرشدهٔ دستیار چاپ آزمایشی بگیرید.',

  'error.CONNECTION_TIMEOUT.title': 'اتصال به پرینتر برقرار نشد.',
  'error.CONNECTION_TIMEOUT.cause': 'پرینتر در مهلت تعیین‌شده پاسخی نداد.',
  'error.CONNECTION_TIMEOUT.solution': 'فاصله، برق و کابل/شبکه را بررسی کنید، سپس از صف چاپ دوباره تلاش کنید.',

  'error.PRINTER_UNREACHABLE.title': 'پرینتر در دسترس نیست.',
  'error.PRINTER_UNREACHABLE.cause': 'دستیار نتوانست به پرینتر برسد.',
  'error.PRINTER_UNREACHABLE.solution': 'پرینتر را آنلاین کنید و از صف چاپ دوباره تلاش کنید.',

  'error.PRINT_COMMUNICATION_FAILED.title': 'ارتباط با پرینتر ناموفق بود.',
  'error.PRINT_COMMUNICATION_FAILED.cause': 'ارسال داده به پرینتر کامل نشد.',
  'error.PRINT_COMMUNICATION_FAILED.solution': 'علت را در جزئیات پرینتر برطرف کنید و چاپ آزمایشی بگیرید.',

  'error.PRINTER_STATUS_UNKNOWN.title': 'وضعیت این پرینتر مشخص نیست.',
  'error.PRINTER_STATUS_UNKNOWN.cause': 'آخرین بررسی اتصال پاسخی نداده است؛ ممکن است مسیر ارتباط در این نسخه فعال نباشد یا بررسی طول کشیده باشد.',
  'error.PRINTER_STATUS_UNKNOWN.solution': 'از روی کارت پرینتر «بررسی دوباره» را بزنید. اگر ماند، کابل/فاصله/برق را برای نوع اتصالش بررسی کنید.',

  'error.PRINTER_ERROR.title': 'پرینتر خطا گزارش کرده است.',
  'error.PRINTER_ERROR.cause': 'آخرین بررسی پرینتر وضعیت خطا برگردانده است.',
  'error.PRINTER_ERROR.solution': 'جزئیات پرینتر را باز کنید، علت را برطرف کنید و دوباره بررسی کنید.',
} as const;

export type MessageKey = keyof typeof fa;
