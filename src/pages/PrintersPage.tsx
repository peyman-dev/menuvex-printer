import type { Printer } from '../../sdk/src/types';
import type { Config } from '../lib/agent';
import { PrinterList } from '../components/PrinterList';

/**
 * My Printers page. Reuses the battle-tested PrinterList (discovery panels, edit modal,
 * USB-fallback editor) unchanged in behavior; cards additionally deep-link into the new
 * Printer Details page.
 */
export function PrintersPage({
  printers,
  config,
  disabled,
  run,
  save,
  onOpenDetails,
}: {
  printers: Printer[];
  config: Config;
  disabled: boolean;
  run: (action: () => Promise<void>) => void;
  save: (c: Config) => Promise<void>;
  onOpenDetails: (printerId: string) => void;
}) {
  return (
    <div className="page-enter">
      <PrinterList
        printers={printers}
        config={config}
        disabled={disabled}
        run={run}
        save={save}
        onOpenDetails={onOpenDetails}
      />
    </div>
  );
}
