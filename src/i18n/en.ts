/**
 * English (en) — complete secondary locale. Must contain exactly the same keys as `fa.ts`;
 * `src/i18n/i18n.test.ts` fails CI if the two catalogs drift apart.
 */
import type { fa } from './fa';

export const en: Record<keyof typeof fa, string> = {
  'app.tagline': 'Local printing companion',
  'app.workspace': 'Your print workspace',
  'app.localNote': 'Local. Secure. Always ready.',
  'app.localNoteSub': 'Direct printing from MenuVex, with no mandatory cloud middleman',
  'app.previewTitle': 'This page is a UI preview.',
  'app.previewBody':
    'Hardware access and the secure keychain are not available in a browser. Run the MenuVex Printer desktop app for real use; no fake printers or jobs are shown.',
  'app.footer': 'All hardware communication happens on this device.',
  'app.closeNotice': 'Dismiss',
  'app.technicalDetails': 'Technical details',

  'nav.home': 'Home',
  'nav.printers': 'Printers',
  'nav.queue': 'Print queue',
  'nav.diagnostics': 'Diagnostics',
  'nav.settings': 'Settings',
  'nav.addPrinter': 'Add a printer manually',
  'nav.details': 'Printer details',

  'header.agentReady': 'Agent is ready',
  'header.agentNotReady': 'Agent is not ready',
  'header.preview': 'Browser preview',
  'header.themeLight': 'Light theme',
  'header.themeDark': 'Dark theme',

  'home.eyebrow': 'HOME',
  'home.title': 'Home',
  'home.sub':
    'Everything starts here: printers are discovered automatically and the MenuVex connection is ready — no jumping between pages. “Connected” only appears once a device has really answered.',
  'home.refresh': 'Refresh',
  'home.addManual': 'Add manually',
  'home.agentStatus': 'Agent status',
  'home.agentRunning': 'Running',
  'home.agentStopped': 'Not running',
  'home.menuvexConnection': 'MenuVex connection',
  'home.menuvexReady': 'Ready for the browser',
  'home.menuvexNotReady': 'Not ready',
  'home.printService': 'Local print service',
  'home.printServiceValue': 'Active on this device · port {port}',
  'home.discoveredCount': 'Printers found',
  'home.connectedCount': 'Printers connected',
  'home.registeredCount': 'Printers registered on this device',
  'home.lastPrint': 'Last print',
  'home.lastPrintNone': 'No print yet',
  'home.lastPrintSuccess': 'Succeeded — data sent',
  'home.lastPrintFailed': 'Failed — see the print queue',
  'home.lastPrintPending': 'In the print queue',
  'home.discoveryTitle': 'Discovered printers',
  'home.discoverySub':
    'USB, network, installed OS queues and Bluetooth printers are found automatically. Connect any device right here — no other page needed.',
  'home.scan': 'Search automatically',
  'home.scanning': 'Searching… this can take a few seconds.',
  'home.scanHint': 'If your printer was not found, check that it is powered on and connected (USB cable or same LAN), then search again.',
  'home.noDevicesTitle': 'No printer was found',
  'home.noDevicesBody':
    'Power the printer on and make sure it is connected to this device by USB cable or network, then search again. If the printer has an installed OS queue, you can also add it under My Printers.',
  'home.connect': 'Connect',
  'home.configured': 'Already added',
  'home.likelyPrinter': 'Likely a printer',
  'home.accessible': 'Ready for direct printing',
  'home.notAccessible': 'Detected, but no direct access',
  'home.myPrinters': 'My printers',
  'home.openDetails': 'Details',
  'home.testPrint': 'Test print',
  'home.noPrintersTitle': 'No printer has been added yet',
  'home.noPrintersBody':
    'Use “Search automatically” above to find your printer and connect it in place, or add it manually by IP address if it is on the local network.',
  'home.recentActivity': 'Recent print activity',
  'home.viewQueue': 'View print queue',
  'home.noJobs': 'No print has been recorded yet.',
  'home.tableId': 'ID',
  'home.tablePrinter': 'Printer',
  'home.tableStatus': 'Status',
  'home.tableTime': 'Time',
  'home.quickActions': 'Quick access',
  'home.uncertainWarning':
    'Warning: {count} print(s) have an uncertain outcome — check whether the paper came out before printing again. These jobs are never retried automatically.',

  'pairing.title': 'MenuVex connection is ready',
  'pairing.sub':
    'While this app is open, MenuVex in the browser on this device connects to the agent. The connection key exists only on this device and is never printed or sent anywhere else.',
  'pairing.urlLabel': 'Connection address',
  'pairing.keyLabel': 'Connection key (Access Key)',
  'pairing.showKey': 'Show key',
  'pairing.hideKey': 'Hide key',
  'pairing.copy': 'Copy key',
  'pairing.copied': 'Connection key copied.',
  'pairing.newKeyCopied': 'A new connection key was created and copied to the clipboard. Paste it into MenuVex.',
  'pairing.copyFailed': 'Automatic copy did not work; copy the key manually from this section.',
  'pairing.regenerate': 'Create a new key',
  'pairing.regenerateConfirm': 'Create a new key?',
  'pairing.regenerateWarning':
    'The current key will stop working and every connected browser will be disconnected. You will need to enter the new key into MenuVex again.',
  'pairing.confirm': 'Yes, create a new key',
  'pairing.cancel': 'Cancel',
  'pairing.preview': 'There is no key in the browser preview. The real key is created and stored only inside the desktop app.',
  'pairing.rotated': 'A new connection key was created and copied. Previous browsers were disconnected.',

  'wizard.title': 'Connect a printer',
  'wizard.stepDevice': 'Choose device',
  'wizard.stepConfigure': 'Automatic setup',
  'wizard.stepTest': 'Test print',
  'wizard.stepDone': 'Done',
  'wizard.device': 'Selected device',
  'wizard.transport': 'Detected connection method',
  'wizard.nameLabel': 'Printer name on this device',
  'wizard.paperNote': 'Paper width: {paperMm} mm (changeable in printer details)',
  'wizard.configuring': 'Saving printer settings…',
  'wizard.configured': 'The printer has been registered on this device.',
  'wizard.sendingTest': 'Sending the test print…',
  'wizard.testSent': 'Test print sent to the queue; waiting for the printer’s real result…',
  'wizard.testSuccess': 'The test print succeeded. The printer is connected and ready.',
  'wizard.testFailed': 'The test print did not reach the printer. See the details below, fix the cause, and try again.',
  'wizard.testTimeout': 'The test-print result is not known yet. Check the print queue; the paper may already have printed.',
  'wizard.uncertainWarning':
    'The outcome is uncertain: the paper may already have printed. Check the printer output before trying again.',
  'wizard.close': 'Close',
  'wizard.viewQueue': 'View print queue',
  'wizard.retry': 'Try again',

  'job.queued': 'Queued',
  'job.printing': 'Sending',
  'job.completed': 'Sent',
  'job.failed': 'Failed',
  'job.cancelled': 'Cancelled',
  'state.connected': 'Connected',
  'state.disconnected': 'Disconnected',
  'state.connecting': 'Connecting',
  'state.pairingRequired': 'Pairing required',
  'state.permissionRequired': 'Permission required',
  'state.unavailable': 'Unavailable',
  'state.error': 'Error',
  'state.reconnecting': 'Reconnecting',
  'kind.network': 'Network (LAN)',
  'kind.spooler': 'OS print queue',
  'kind.usb': 'Direct USB',
  'kind.bluetoothClassic': 'Bluetooth Classic (SPP)',
  'kind.bluetoothLe': 'Bluetooth Low Energy (BLE)',

  'queue.title': 'Print queue',
  'queue.sub':
    'The last 500 prints. “Sent” means the data was handed to the print path, not that paper physically came out. Failed jobs with a certain (not uncertain) outcome can be re-queued.',
  'queue.refresh': 'Refresh',
  'queue.clear': 'Clear queue',
  'queue.clearConfirm':
    'Clear the print queue? Queued jobs are cancelled and history is deleted. A job that is currently sending is untouched, and deleted IDs will print again if resubmitted.',
  'queue.filterLabel': 'Filter by print status',
  'queue.all': 'All',
  'queue.pending': 'Pending',
  'queue.completedFilter': 'Sent',
  'queue.failedFilter': 'Failed',
  'queue.cancelledFilter': 'Cancelled',
  'queue.emptyTitle': 'No print has been recorded yet',
  'queue.emptyFiltered': 'No print with this status',
  'queue.emptyBody': 'Print requests and their delivery results appear here.',
  'queue.tableId': 'ID',
  'queue.tablePrinter': 'Printer',
  'queue.tableStatus': 'Status',
  'queue.tableAttempts': 'Attempts',
  'queue.tableActions': 'Actions',
  'queue.cancel': 'Cancel',
  'queue.retry': 'Try again',
  'queue.retried': 'Print {jobId} was re-queued.',
  'queue.uncertainNote':
    'The outcome is uncertain: check whether the paper came out before printing again, and resubmit with a new job ID.',

  'diag.title': 'Diagnostics',
  'diag.sub':
    'Diagnosis is built from the agent’s latest real checks and the print history. Every item has a likely cause and a concrete next step; technical details stay in the expandable section.',
  'diag.recheck': 'Re-check',
  'diag.checking': 'Checking…',
  'diag.desktopRequiredTitle': 'Hardware diagnostics need the desktop app',
  'diag.desktopRequiredBody':
    'In the browser preview there are no real printers or jobs, and nothing is faked. Run the MenuVex Printer app to check USB, Bluetooth, network and queue status.',
  'diag.summaryTitle': 'Status summary',
  'diag.summaryValue': 'Registered printers: {printers} · Failed prints in history: {failed}',
  'diag.failedTitle': 'Diagnostics check failed',
  'diag.loading': 'Reading printer status and print history…',
  'diag.allOk': 'No problems found',
  'diag.allOkBody': 'Every registered printer answered the last check and there are no failed prints in the history.',
  'diag.lastChecked': 'Last checked: {time}',
  'diag.nextStep': 'Next step:',
  'diag.openPrinter': 'View printer details',
  'diag.bluetoothTitle': 'Bluetooth on this system',
  'diag.classic': 'Bluetooth Classic (SPP/RFCOMM)',
  'diag.ble': 'Bluetooth Low Energy (BLE/GATT)',
  'diag.supported': 'Supported',
  'diag.notSupported': 'Not available in this build/OS',
  'diag.btNote':
    'Pairing is always done by the operating system; the agent never bypasses it, and only shows “Connected” after the device really answers.',
  'diag.usbTitle': 'Direct USB in this build',
  'diag.usbCompiled': 'Enabled (libusb)',
  'diag.usbNotCompiled': 'Not enabled',
  'diag.hostTitle': 'This device',
  'diag.liveStatus': 'Live printer status',
  'diag.noPrinters': 'No printer is registered.',
  'diag.exportReport': 'Download diagnostics report',
  'diag.lastSuccess': 'Last successful print',
  'diag.lastFailure': 'Last failed print',
  'diag.none': 'Not recorded',

  'settings.title': 'Settings',
  'settings.sub':
    'Local connection port, print routes and local operator controls. RAW settings can only be changed from this desktop window.',
  'settings.appearance': 'Appearance & language',
  'settings.theme': 'Light / dark theme',
  'settings.themeLight': 'Light',
  'settings.themeDark': 'Dark',
  'settings.themeNote': 'The theme choice is stored on this device and does not affect printing or connections.',
  'settings.language': 'Interface language',
  'settings.languageFa': 'فارسی (Persian)',
  'settings.languageEn': 'English',
  'settings.languageNote': 'Persian is the default; your choice is stored on this device.',

  'common.refresh': 'Refresh',
  'common.close': 'Close',
  'common.none': '—',
  'common.loading': 'Loading…',

  'common.checkConnection': 'Check connection',
  'common.copies': 'copies',
  'common.dots': 'dots',
  'common.paper': 'paper',

  'error.generic.title': 'That did not work',
  'error.generic.cause': 'The agent could not complete this request. Technical details are below.',
  'error.generic.solution': 'Try again. If it keeps failing, download a report from the Diagnostics page and send it to support.',

  'error.LIBUSB_FEATURE_DISABLED.title': 'Direct USB is not enabled in this build.',
  'error.LIBUSB_FEATURE_DISABLED.cause':
    'This build was produced without the direct USB (libusb) transport, so bytes cannot be sent to a USB printer. The device may still be listed as detected — detection alone does not mean it can print.',
  'error.LIBUSB_FEATURE_DISABLED.solution':
    'Use a build with direct USB enabled (it is the default since v2.0.5), or add the printer through the installed OS print queue or the network. On Linux also check the USB permission (udev) rules.',

  'error.BLUETOOTH_FEATURE_DISABLED.title': 'Bluetooth is not enabled in this build.',
  'error.BLUETOOTH_FEATURE_DISABLED.cause': 'This build was produced without Bluetooth support, so it cannot talk to a Bluetooth printer.',
  'error.BLUETOOTH_FEATURE_DISABLED.solution': 'Use a build with Bluetooth enabled, or connect this printer over USB or the network.',

  'error.USB_ACCESS_DENIED.title': 'Access to the USB printer is not allowed.',
  'error.USB_ACCESS_DENIED.cause':
    'The operating system refused to let this app open the USB device — usually Linux USB permissions, or another program holding the device.',
  'error.USB_ACCESS_DENIED.solution':
    'Close any other program using the printer. On Linux install the USB access (udev) rule described in the installation guide, then replug the cable.',

  'error.USB_BUSY.title': 'The USB printer is busy.',
  'error.USB_BUSY.cause': 'The USB device or interface is held by another print or another program.',
  'error.USB_BUSY.solution': 'Wait a moment and try again; if it persists, unplug and reconnect the USB cable.',

  'error.USB_TIMEOUT.title': 'The USB printer did not answer in time.',
  'error.USB_TIMEOUT.cause': 'The device did not respond within the deadline; it may be off, unplugged, or on a different port.',
  'error.USB_TIMEOUT.solution':
    'Check the printer power and cable, unplug and reconnect, then search again. This print’s outcome is uncertain — check the paper before printing again.',

  'error.USB_DEVICE_ERROR.title': 'USB communication with the printer failed.',
  'error.USB_DEVICE_ERROR.cause': 'A USB operation failed (see technical details).',
  'error.USB_DEVICE_ERROR.solution': 'Check the cable and printer power and try again. If it persists, download the diagnostics report and send it to support.',

  'error.PRINTER_OFFLINE.title': 'The printer is not available.',
  'error.PRINTER_OFFLINE.cause': 'The agent checked the printer and got no answer; the device may be off or disconnected.',
  'error.PRINTER_OFFLINE.solution': 'Check that the printer is powered on and connected (cable, network, or Bluetooth range), then try again.',

  'error.PRINTER_NOT_FOUND.title': 'This printer is not registered on this device.',
  'error.PRINTER_NOT_FOUND.cause': 'The printer ID was not found in the local settings; it may have been removed.',
  'error.PRINTER_NOT_FOUND.solution': 'Add the printer again from the Printers page.',

  'error.NETWORK_TIMEOUT.title': 'The network printer did not answer in time.',
  'error.NETWORK_TIMEOUT.cause': 'Connecting to the printer’s local-network address timed out.',
  'error.NETWORK_TIMEOUT.solution': 'Check that the printer is on and that computer and printer share the same LAN; verify the printer’s IP address in its settings.',

  'error.NETWORK_CONNECTION_FAILED.title': 'Could not connect to the network printer.',
  'error.NETWORK_CONNECTION_FAILED.cause': 'Nothing answered at the configured address and port.',
  'error.NETWORK_CONNECTION_FAILED.solution': 'Verify the IP address and that the printer is powered on. “Discover on network” on the Printers page can find the right address.',

  'error.PRINT_OUTCOME_UNKNOWN.title': 'The outcome of this print is unknown.',
  'error.PRINT_OUTCOME_UNKNOWN.cause':
    'The data may have reached the printer without a final confirmation; printing again could create a duplicate receipt, so the agent never retries it automatically.',
  'error.PRINT_OUTCOME_UNKNOWN.solution': 'Check the printer output. If no paper came out, resubmit with a new job ID.',

  'error.AUTH_FAILED.title': 'The website connection was not verified.',
  'error.AUTH_FAILED.cause': 'The connection key entered in the browser does not match this device’s key.',
  'error.AUTH_FAILED.solution': 'Copy the connection key from the Home page and paste it into MenuVex. If you entered one before, make sure it matches the current key on this device.',

  'error.INVALID_CONFIG.title': 'The printer settings are incomplete or invalid.',
  'error.INVALID_CONFIG.cause': 'One of the settings (address, paper width, port, …) is outside its allowed range.',
  'error.INVALID_CONFIG.solution': 'Open the printer details and review/correct its settings.',

  'error.SPOOLER_ERROR.title': 'The OS print queue did not respond.',
  'error.SPOOLER_ERROR.cause': 'The agent could not work with the installed OS print queue; the queue may have been removed or the OS print service stopped.',
  'error.SPOOLER_ERROR.solution': 'Check the printer queue exists in the OS print settings and the printer is on. On Linux make sure CUPS is installed and running.',

  'error.QUEUE_ERROR.title': 'The internal print queue hit an error.',
  'error.QUEUE_ERROR.cause': 'A print-queue database operation failed.',
  'error.QUEUE_ERROR.solution': 'Try again; if it persists, send the diagnostics report to support.',

  'error.AGENT_NOT_READY.title': 'The agent is not ready yet.',
  'error.AGENT_NOT_READY.cause': 'Part of the agent has not finished starting or did not answer.',
  'error.AGENT_NOT_READY.solution': 'Wait a few seconds and try again. If the window never opens, relaunch the app.',

  'error.AGENT_INTERNAL_ERROR.title': 'An internal agent error occurred.',
  'error.AGENT_INTERNAL_ERROR.cause': 'Only this request failed; the app itself kept running.',
  'error.AGENT_INTERNAL_ERROR.solution': 'Try again. If it repeats, send the diagnostics report to support.',

  'error.DISCOVERY_TIMEOUT.title': 'Printer search took too long.',
  'error.DISCOVERY_TIMEOUT.cause': 'One of the search methods (USB, network, Bluetooth) did not finish within its deadline.',
  'error.DISCOVERY_TIMEOUT.solution': 'Replug USB cables, switch Bluetooth on, then search again.',

  'error.RAW_PASSTHROUGH_DISABLED.title': 'Raw printing is not enabled for this printer.',
  'error.RAW_PASSTHROUGH_DISABLED.cause': 'Direct raw ESC/POS printing is only enabled by the local operator in Settings.',
  'error.RAW_PASSTHROUGH_DISABLED.solution': 'If you own this device, enable both raw-printing switches in Settings.',

  'error.SECURE_STORAGE_UNAVAILABLE.title': 'Secure storage is not available.',
  'error.SECURE_STORAGE_UNAVAILABLE.cause': 'The agent could not read or write the connection key in the OS credential store (Keychain / Secret Service).',
  'error.SECURE_STORAGE_UNAVAILABLE.solution': 'Make sure you are signed in to the desktop account and the screen is unlocked, then relaunch the app.',

  'error.PORT_IN_USE_OR_UNAVAILABLE.title': 'The local connection port is not free.',
  'error.PORT_IN_USE_OR_UNAVAILABLE.cause': 'Another program (probably another copy of the agent) is already using this port.',
  'error.PORT_IN_USE_OR_UNAVAILABLE.solution': 'Close the other program, or pick another port in Settings and relaunch. Never run two agents at the same time.',

  'error.CONFIG_ERROR.title': 'Saved settings could not be read.',
  'error.CONFIG_ERROR.cause': 'The local settings failed to load.',
  'error.CONFIG_ERROR.solution': 'Relaunch the app; if it persists, send the diagnostics report to support.',

  'error.PERMISSION_REQUIRED.title': 'This device needs permission.',
  'error.PERMISSION_REQUIRED.cause': 'The operating system is asking for permission to access the device or send the print.',
  'error.PERMISSION_REQUIRED.solution': 'Grant the requested permission in the OS, then retry from the print queue.',

  'error.PAIRING_REQUIRED.title': 'The printer is not paired yet.',
  'error.PAIRING_REQUIRED.cause': 'For Bluetooth, pairing must happen in the OS Bluetooth settings so a virtual serial port is created.',
  'error.PAIRING_REQUIRED.solution': 'Pair the printer in the OS Bluetooth settings, then try again.',

  'error.UNSUPPORTED_PROTOCOL.title': 'The printer could not process the data.',
  'error.UNSUPPORTED_PROTOCOL.cause': 'The sent data does not match this printer’s protocol or configured paper width.',
  'error.UNSUPPORTED_PROTOCOL.solution': 'Check the paper width and connection type in the printer details, and run a test print with a rendered receipt.',

  'error.CONNECTION_TIMEOUT.title': 'Connecting to the printer timed out.',
  'error.CONNECTION_TIMEOUT.cause': 'The printer did not answer within the deadline.',
  'error.CONNECTION_TIMEOUT.solution': 'Check distance, power and cable/network, then retry from the print queue.',

  'error.PRINTER_UNREACHABLE.title': 'The printer cannot be reached.',
  'error.PRINTER_UNREACHABLE.cause': 'The agent could not reach the printer.',
  'error.PRINTER_UNREACHABLE.solution': 'Bring the printer online, then retry from the print queue.',

  'error.PRINT_COMMUNICATION_FAILED.title': 'Communication with the printer failed.',
  'error.PRINT_COMMUNICATION_FAILED.cause': 'Sending data to the printer did not complete.',
  'error.PRINT_COMMUNICATION_FAILED.solution': 'Fix the cause in the printer details and run a test print.',

  'error.PRINTER_STATUS_UNKNOWN.title': 'This printer’s status is unknown.',
  'error.PRINTER_STATUS_UNKNOWN.cause': 'The last connection check got no answer; the transport may be unavailable in this build or the probe timed out.',
  'error.PRINTER_STATUS_UNKNOWN.solution': 'Use “Re-check” on the printer card. If it stays unknown, check the cable/range/power for its connection type.',

  'error.PRINTER_ERROR.title': 'The printer reported an error.',
  'error.PRINTER_ERROR.cause': 'The last printer check returned an error state.',
  'error.PRINTER_ERROR.solution': 'Open the printer details, fix the cause, then re-check.',
};
