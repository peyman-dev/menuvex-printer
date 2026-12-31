import { useEffect, useRef, useState } from 'react';
import type { PrintJob } from '../../sdk/src/types';
import { api, type Config, type PrinterConfig } from '../lib/agent';
import { describeAgentError, toErrorLike, type DescribedError } from '../i18n/errors';
import { kindLabelOf, type ConnectableDevice } from '../lib/devices';
import { useI18n } from '../i18n';
import { Alert, Field, Icon, Spinner } from './ds';

type Phase = 'device' | 'configuring' | 'testing' | 'done' | 'failed' | 'timeout';

/**
 * Inline connection wizard (Home screen, no page change): the device and its transport are
 * already detected; the wizard only names the profile, saves it through the normal local
 * config path, sends a real test print and waits for that job's true outcome before calling
 * the printer connected. A failed or uncertain test is shown honestly with the localized
 * cause and the technical detail collapsed underneath — never a fake “connected”.
 */
export function ConnectWizard({
  device,
  config,
  onClose,
  onSaved,
  onViewQueue,
}: {
  device: ConnectableDevice;
  config: Config;
  onClose: () => void;
  onSaved: () => void;
  onViewQueue: () => void;
}) {
  const { t, locale } = useI18n();
  const [phase, setPhase] = useState<Phase>('device');
  const [name, setName] = useState(device.suggestedName);
  const [error, setError] = useState<DescribedError | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const printerIdRef = useRef('');
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const stepIndex = phase === 'device' ? 0 : phase === 'configuring' ? 1 : phase === 'testing' || phase === 'failed' || phase === 'timeout' ? 2 : 3;
  const steps = [t('wizard.stepDevice'), t('wizard.stepConfigure'), t('wizard.stepTest'), t('wizard.stepDone')];

  async function pollJob(job: PrintJob): Promise<void> {
    // The test command enqueues and returns immediately; completion means the transport
    // accepted the bytes. Poll briefly for the worker's verdict instead of guessing.
    for (let attempt = 0; attempt < 16 && !cancelledRef.current; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (cancelledRef.current) return;
      try {
        const jobs = await api.queue();
        const current = jobs.find((j) => j.jobId === job.jobId);
        if (!current) continue;
        if (current.status === 'completed') {
          setPhase('done');
          return;
        }
        if (current.status === 'failed' || current.status === 'cancelled') {
          setUncertain(current.error?.uncertain === true);
          setError(
            current.error
              ? describeAgentError(current.error, t, locale)
              : { code: '', title: t('wizard.testFailed'), cause: '', solution: '', technical: '', known: false },
          );
          setPhase('failed');
          return;
        }
      } catch {
        /* transient read failure — keep polling until the deadline */
      }
    }
    if (!cancelledRef.current) setPhase('timeout');
  }

  async function sendTest(): Promise<void> {
    setPhase('testing');
    setError(null);
    setUncertain(false);
    try {
      const job = await api.test(printerIdRef.current);
      await pollJob(job);
    } catch (e) {
      if (!cancelledRef.current) {
        setError(describeAgentError(toErrorLike(e), t, locale));
        setPhase('failed');
      }
    }
  }

  async function connect(): Promise<void> {
    setPhase('configuring');
    setError(null);
    try {
      const printerId = `printer:${crypto.randomUUID()}`;
      printerIdRef.current = printerId;
      const profile: PrinterConfig = {
        id: printerId,
        name: name.trim() || device.suggestedName,
        connection: device.connection,
        paperMm: device.paperMm,
        widthDots: device.widthDots,
        copies: 1,
        cut: true,
        fontFamily: 'Noto Sans Arabic',
        fontSize: 24,
        rawPassthrough: false,
        usbFallbackTarget: null,
      };
      await api.save({ ...config, printers: [...config.printers, profile] });
      onSaved();
      await sendTest();
    } catch (e) {
      if (!cancelledRef.current) {
        setError(describeAgentError(toErrorLike(e), t, locale));
        setPhase('failed');
      }
    }
  }

  const busy = phase === 'configuring' || phase === 'testing';

  return (
    <div
      className="modal-backdrop"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('wizard.title')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="card-head">
          <h3 className="card-title">{t('wizard.title')}</h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={onClose}
            aria-label={t('wizard.close')}
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        <div className="stepper" aria-label={t('wizard.title')}>
          {steps.map((label, i) => (
            <span key={label} style={{ display: 'contents' }}>
              <span className={`step${i === stepIndex ? ' active' : i < stepIndex ? ' done' : ''}`}>
                <span className="n">{i + 1}</span> {label}
              </span>
              {i < steps.length - 1 && <span className="sep">←</span>}
            </span>
          ))}
        </div>

        <div className="kv-grid" style={{ marginBottom: 16 }}>
          <div className="kv">
            <span className="k">{t('wizard.device')}</span>
            <span className="v">{device.title}</span>
          </div>
          <div className="kv">
            <span className="k">{t('wizard.transport')}</span>
            <span className="v">{kindLabelOf(device.kind, t)}</span>
          </div>
        </div>

        {phase === 'device' && (
          <>
            <Field label={t('wizard.nameLabel')}>
              <input
                className="input"
                value={name}
                maxLength={128}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <p className="muted-text">{t('wizard.paperNote', { paperMm: device.paperMm })}</p>
            <div className="wizard-nav">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                {t('wizard.close')}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void connect()}>
                {t('home.connect')}
              </button>
            </div>
          </>
        )}

        {phase === 'configuring' && (
          <p>
            <Spinner label={t('wizard.configuring')} />
          </p>
        )}

        {phase === 'testing' && (
          <>
            <p className="muted-text">{t('wizard.configured')}</p>
            <p>
              <Spinner label={t('wizard.sendingTest')} />
            </p>
            <p className="muted-text">{t('wizard.testSent')}</p>
          </>
        )}

        {phase === 'done' && (
          <>
            <Alert tone="ok">{t('wizard.testSuccess')}</Alert>
            <div className="wizard-nav">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                {t('wizard.close')}
              </button>
              <button type="button" className="btn btn-primary" onClick={onViewQueue}>
                {t('wizard.viewQueue')}
              </button>
            </div>
          </>
        )}

        {(phase === 'failed' || phase === 'timeout') && (
          <>
            <Alert tone="error" title={phase === 'timeout' ? t('wizard.testTimeout') : t('wizard.testFailed')}>
              {error && (
                <>
                  <p style={{ margin: '4px 0' }}>
                    <strong>{error.title}</strong>
                    {error.cause ? <> — {error.cause}</> : null}
                  </p>
                  {error.solution && <p style={{ margin: '4px 0' }}>{error.solution}</p>}
                  {error.technical && (
                    <details>
                      <summary>{t('app.technicalDetails')}</summary>
                      <span className="mono-ltr" dir="ltr">
                        {error.technical}
                      </span>
                    </details>
                  )}
                </>
              )}
              {uncertain && <p style={{ margin: '4px 0' }}>{t('wizard.uncertainWarning')}</p>}
            </Alert>
            <div className="wizard-nav">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                {t('wizard.close')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void sendTest()}
                disabled={!printerIdRef.current}
              >
                {t('wizard.retry')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
