import { useCallback, useEffect, useRef, useState } from 'react';
import { api, copyText, type PairingInfo } from '../lib/agent';
import { describeAgentError, toErrorLike } from '../i18n/errors';
import { useI18n } from '../i18n';
import { Alert, Badge, Icon } from './ds';

/**
 * Home-screen pairing panel: the connection URL and pairing key are always visible here —
 * no trip into Settings. A freshly generated key (first launch or rotation) is copied to
 * the clipboard exactly once and confirmed with a notice; an existing valid key is never
 * regenerated. Manual copy and a confirmed regenerate/revoke are always available. The
 * secret lives only in this window's memory: it is never logged and never sent anywhere.
 */
export function PairingPanel({ desktop }: { desktop: boolean }) {
  const { t, locale } = useI18n();
  const [info, setInfo] = useState<PairingInfo | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const autoCopied = useRef(false);

  const load = useCallback(
    async (afterRotate = false) => {
      const fresh = await api.pairingInfo();
      setInfo(fresh);
      if (fresh.generatedNew && !autoCopied.current) {
        autoCopied.current = true;
        const copied = await copyText(fresh.secret);
        setNotice(
          copied
            ? afterRotate
              ? t('pairing.rotated')
              : t('pairing.newKeyCopied')
            : t('pairing.copyFailed'),
        );
      }
      return fresh;
    },
    [t],
  );

  useEffect(() => {
    if (!desktop || autoCopied.current) return;
    autoCopied.current = true;
    void load().catch((e) => {
      const described = describeAgentError(toErrorLike(e), t, locale);
      setError(described.title);
    });
    // Load once on mount; `load` identity changes with language but must not re-copy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop]);

  const copy = async () => {
    if (!info) return;
    setNotice((await copyText(info.secret)) ? t('pairing.copied') : t('pairing.copyFailed'));
  };

  const rotate = async () => {
    setBusy(true);
    setError('');
    try {
      await api.rotateSecret();
      setConfirming(false);
      autoCopied.current = false;
      await load(true);
    } catch (e) {
      const described = describeAgentError(toErrorLike(e), t, locale);
      setError(described.title);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-label={t('pairing.title')}>
      <div className="card-head">
        <h3 className="card-title" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Icon name="check" size={18} /> {t('pairing.title')}
        </h3>
        {info && (
          <Badge tone="ok">
            <span className="mono-ltr">{info.url}</span>
          </Badge>
        )}
      </div>
      <p className="muted-text">{t('pairing.sub')}</p>

      {!desktop ? (
        <p className="muted-text">{t('pairing.preview')}</p>
      ) : (
        <>
          {notice && (
            <Alert tone="ok" onClose={() => setNotice('')}>
              {notice}
            </Alert>
          )}
          {error && (
            <Alert tone="error" onClose={() => setError('')}>
              {error}
            </Alert>
          )}
          <div className="kv-grid">
            <div className="kv">
              <span className="k">{t('pairing.urlLabel')}</span>
              <span className="v mono-ltr" dir="ltr">
                {info ? info.url : '…'}
              </span>
            </div>
            <div className="kv">
              <span className="k">{t('pairing.keyLabel')}</span>
              <span className="v mono-ltr" dir="ltr">
                {info ? (showKey ? info.secret : '••••••••••••••••••••••••••••••••') : '…'}
              </span>
            </div>
          </div>
          <div className="row-actions" style={{ marginTop: 12 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!info}
              onClick={() => setShowKey((v) => !v)}
            >
              {showKey ? t('pairing.hideKey') : t('pairing.showKey')}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!info}
              onClick={() => void copy()}
            >
              {t('pairing.copy')}
            </button>
            {!confirming ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                {t('pairing.regenerate')}
              </button>
            ) : (
              <>
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>{t('pairing.regenerateConfirm')}</span>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={busy}
                  onClick={() => void rotate()}
                >
                  {t('pairing.confirm')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => setConfirming(false)}
                >
                  {t('pairing.cancel')}
                </button>
              </>
            )}
          </div>
          {confirming && <p className="muted-text">{t('pairing.regenerateWarning')}</p>}
        </>
      )}
    </section>
  );
}
