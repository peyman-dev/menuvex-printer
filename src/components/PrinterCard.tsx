import { spoolerQueueName } from '../../sdk/src/compat';
import type { Printer } from '../../sdk/src/types';
import {
  connectionStateOf,
  effectiveKind,
  kindLabel,
  stateLabel,
  stateTone,
} from '../lib/devices';
import { useI18n, type TFunction } from '../i18n';

const TONE_CLASS = { ok: 'online', warn: 'warning', error: 'offline', muted: 'unknown' } as const;

function subtitle(p: Printer, t: TFunction): string {
  const kind = effectiveKind(p);
  const queueName = spoolerQueueName(p.connection);
  if (kind === 'network' && p.connection.type === 'network') {
    return `${p.connection.host}:${p.connection.port}`;
  }
  if (kind === 'bluetoothClassic') {
    return `Bluetooth Classic · ${p.device?.platformId ?? ''}`;
  }
  if (kind === 'bluetoothLe') {
    return `Bluetooth LE · ${p.device?.platformId ?? ''}`;
  }
  if (queueName !== undefined) {
    return `${t('kind.spooler')} · ${queueName}`;
  }
  if (p.connection.type === 'usb') {
    return `USB · ${p.connection.vendorId.toString(16)}:${p.connection.productId.toString(16)}`;
  }
  return String((p.connection as { queueName?: string }).queueName ?? kind);
}

export function PrinterCard({
  printer: p,
  onTest,
  onProbe,
  onEdit,
  onDetails,
  disabled,
}: {
  printer: Printer;
  onTest: () => void;
  onProbe: () => void;
  onEdit: () => void;
  onDetails?: () => void;
  disabled: boolean;
}) {
  const { t, formatNumber } = useI18n();
  const state = connectionStateOf(p);
  return (
    <article className="printer-card">
      <div className="card-heading">
        <span className="printer-icon">▤</span>
        <div>
          <h3>{p.name}</h3>
          <span className="mono muted" dir="ltr">
            {subtitle(p, t)}
          </span>
        </div>
        <span className={`tag ${TONE_CLASS[stateTone(state)]}`}>
          <span className="dot" />
          {stateLabel(state, t)}
        </span>
      </div>
      <div className="profile">
        <span>{kindLabel(p, t)}</span>
        <span>
          {formatNumber(p.paperMm)} {t('common.paper')}
        </span>
        <span>
          {formatNumber(p.widthDots)} {t('common.dots')}
        </span>
        <span>
          {formatNumber(p.copies)} {t('common.copies')}
        </span>
      </div>
      <div className="card-actions">
        <button disabled={disabled} onClick={onTest}>
          {t('home.testPrint')} ↗
        </button>
        <button className="subtle" disabled={disabled} onClick={onProbe}>
          {t('common.checkConnection')}
        </button>
        {onDetails && (
          <button className="subtle" disabled={disabled} onClick={onDetails}>
            {t('nav.details')}
          </button>
        )}
        <button className="subtle" disabled={disabled} onClick={onEdit}>
          {t('settings.title')}
        </button>
      </div>
    </article>
  );
}
