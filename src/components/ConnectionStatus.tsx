import type { AgentStatus } from '../../sdk/src/types';
import { useI18n } from '../i18n';

export function ConnectionStatus({
  status,
  desktop,
}: {
  status: AgentStatus | null;
  desktop: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className={`status-pill ${status?.ready ? 'online' : ''}`}>
      <span className="dot" />
      {!desktop ? t('header.preview') : status?.ready ? t('header.agentReady') : t('header.agentNotReady')}
    </div>
  );
}
