import { spoolerQueueName } from '../../sdk/src/compat';
import type { Printer } from '../../sdk/src/types';
import {
  connectionStateOf,
  effectiveKind,
  kindLabel,
  stateLabel,
  stateTone,
} from '../lib/devices';

const TONE_CLASS = { ok: 'online', warn: 'warning', error: 'offline', muted: 'unknown' } as const;

function subtitle(p: Printer): string {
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
    return `صف سیستم‌عامل · ${queueName}`;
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
  const state = connectionStateOf(p);
  return (
    <article className="printer-card">
      <div className="card-heading">
        <span className="printer-icon">▤</span>
        <div>
          <h3>{p.name}</h3>
          <span className="mono muted">{subtitle(p)}</span>
        </div>
        <span className={`tag ${TONE_CLASS[stateTone(state)]}`}>
          <span className="dot" />
          {stateLabel(state)}
        </span>
      </div>
      <div className="profile">
        <span>{kindLabel(p)}</span>
        <span>{p.paperMm} میلی‌متر</span>
        <span>{p.widthDots} dots</span>
        <span>{p.copies} نسخه</span>
      </div>
      <div className="card-actions">
        <button disabled={disabled} onClick={onTest}>
          چاپ آزمایشی ↗
        </button>
        <button className="subtle" disabled={disabled} onClick={onProbe}>
          بررسی اتصال
        </button>
        {onDetails && (
          <button className="subtle" disabled={disabled} onClick={onDetails}>
            جزئیات
          </button>
        )}
        <button className="subtle" disabled={disabled} onClick={onEdit}>
          تنظیمات
        </button>
      </div>
    </article>
  );
}
