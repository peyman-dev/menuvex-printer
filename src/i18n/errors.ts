/**
 * Localized error/diagnostic presentation.
 *
 * The agent (Rust) returns stable machine codes plus English *technical* messages. Users
 * must never see raw codes or untranslated developer text in the primary UI, so every code
 * is mapped here to a catalog entry: a plain-language title, a likely cause and a concrete
 * recovery step. The raw code + technical message remain available for the expandable
 * "Technical details" section and for support reports.
 */
import { hasMessage, storedLocale, translate, type Locale, type TFunction } from './index';

export interface AgentErrorLike {
  code?: string;
  message?: string;
  retryable?: boolean;
  uncertain?: boolean;
  actionRequired?: string;
}

export interface DescribedError {
  /** Stable machine code ('' when the thrown value carried none). */
  code: string;
  /** Localized, plain-language headline. */
  title: string;
  /** Localized likely cause. */
  cause: string;
  /** Localized recommended recovery step. */
  solution: string;
  /** Raw technical text for the expandable details section / support reports. */
  technical: string;
  /** Whether the code has a dedicated catalog entry (false → generic entry was used). */
  known: boolean;
}

function lookup(locale: Locale, t: TFunction, key: string): string | null {
  return hasMessage(locale, key) ? t(key) : null;
}

export function describeAgentError(
  error: AgentErrorLike | null | undefined,
  t: TFunction,
  locale: Locale = storedLocale(),
): DescribedError {
  const code = (error?.code ?? '').trim();
  const technical =
    code && error?.message ? `${code}: ${error.message}` : (error?.message ?? code);
  const title = code ? lookup(locale, t, `error.${code}.title`) : null;
  if (title) {
    return {
      code,
      title,
      cause: lookup(locale, t, `error.${code}.cause`) ?? t('error.generic.cause'),
      solution: lookup(locale, t, `error.${code}.solution`) ?? t('error.generic.solution'),
      technical,
      known: true,
    };
  }
  return {
    code,
    title: t('error.generic.title'),
    cause: t('error.generic.cause'),
    solution: t('error.generic.solution'),
    technical,
    known: false,
  };
}

export interface DiagnosticIssueLike {
  code: string;
  severity?: string;
  printerId?: string | null;
  title: string;
  detail: string;
  action: string;
  technicalDetail?: string | null;
}

export interface DescribedDiagnostic {
  title: string;
  detail: string;
  action: string;
  technical: string;
}

/**
 * Localize a diagnostics-engine issue by its code. Issues without a catalog entry fall back
 * to the agent's (technical English) title/detail/action, which the UI then shows inside the
 * expandable details section rather than as the headline.
 */
export function describeDiagnostic(
  issue: DiagnosticIssueLike,
  t: TFunction,
  locale: Locale = storedLocale(),
): DescribedDiagnostic {
  const technical = issue.technicalDetail || `${issue.code}: ${issue.detail}`;
  const title = lookup(locale, t, `error.${issue.code}.title`);
  if (!title) {
    return { title: issue.title, detail: issue.detail, action: issue.action, technical };
  }
  return {
    title,
    detail: lookup(locale, t, `error.${issue.code}.cause`) ?? issue.detail,
    action: lookup(locale, t, `error.${issue.code}.solution`) ?? issue.action,
    technical,
  };
}

/** Normalize any thrown value (Tauri rejection, Error, string) into an error-like shape. */
export function toErrorLike(e: unknown): AgentErrorLike {
  if (e && typeof e === 'object') {
    const value = e as Record<string, unknown>;
    const message = typeof value.message === 'string' ? value.message : undefined;
    if (message !== undefined || typeof value.code === 'string') {
      return {
        code: typeof value.code === 'string' ? value.code : '',
        message,
        retryable: value.retryable === true,
        uncertain: value.uncertain === true,
        actionRequired:
          typeof value.actionRequired === 'string' ? value.actionRequired : undefined,
      };
    }
  }
  if (e instanceof Error) return { code: '', message: e.message };
  if (typeof e === 'string') return { code: '', message: e };
  return { code: '', message: '' };
}

/** Localized one-line headline for a thrown value (used by legacy call sites). */
export function localizedErrorTitle(e: unknown): string {
  const locale = storedLocale();
  const t: TFunction = (key, params) => translate(locale, key, params);
  const described = describeAgentError(toErrorLike(e), t, locale);
  const like = toErrorLike(e);
  return like.actionRequired ? `${described.title} ${like.actionRequired}` : described.title;
}
