import { ReactNode, useEffect, useId, useRef } from 'react';
import {
  cssVar,
  gcpSuiteTokens,
} from '@gcp-backstage/backstage-plugin-gcp-core-react';

/** Accent of this plugin and the suite colours (SUITE §8), overridable through `--gcp-suite-*` variables. */
export const ACCENT = cssVar(
  '--gcp-suite-accent-gcp-api-allowlist',
  gcpSuiteTokens.accents['gcp-api-allowlist'],
);
export const RADIUS = cssVar('--gcp-suite-radius', gcpSuiteTokens.radius);
export const MUTED = cssVar('--gcp-suite-muted', gcpSuiteTokens.rag.grey);

/** A link is shown only when it is an absolute HTTPS URL (SUITE §5): never `javascript:` or a relative path. */
export function httpsUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).protocol === 'https:' ? url : undefined;
  } catch {
    return undefined;
  }
}

/** The message to show for a failed call: the backend's message (already sanitised) or the error's. */
export function errorText(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'unexpected error';
}

export function ErrorPanel(props: {
  title: string;
  error?: unknown;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      style={{
        border: `1px solid ${gcpSuiteTokens.rag.red}`,
        borderRadius: RADIUS,
        padding: 12,
        margin: '8px 0',
      }}
    >
      <strong>{props.title}</strong>
      {props.error !== undefined && <div>{errorText(props.error)}</div>}
      {props.onRetry && (
        <button type="button" onClick={props.onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A modal dialog named by its title. Escape closes it; focus moves into it when it opens, stays in it (Tab and
 * Shift+Tab cycle through its controls) and goes back to the control that opened it when it closes. The page hides
 * the content behind it from assistive technologies (`aria-hidden`).
 */
export function Dialog(props: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  // The latest onClose without re-running the effect: focus moves in once, when the dialog opens.
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useEffect(() => {
    // Given back on close, to the control that opened the dialog.
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : undefined;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose.current();
        return;
      }
      if (e.key !== 'Tab' || !ref.current) return;
      // Focus trap: Tab and Shift+Tab cycle through the dialog's controls.
      const focusable = Array.from(
        ref.current.querySelectorAll<HTMLElement>(FOCUSABLE),
      );
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === ref.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1300,
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{
          background: cssVar(
            '--gcp-suite-background',
            gcpSuiteTokens.background,
          ),
          color: cssVar('--gcp-suite-text', gcpSuiteTokens.text),
          borderRadius: RADIUS,
          padding: 24,
          maxWidth: 640,
          width: '90%',
          maxHeight: '90vh',
          overflowY: 'auto',
        }}
      >
        <h2 id={titleId} style={{ marginTop: 0 }}>
          {props.title}
        </h2>
        {props.children}
      </div>
    </div>
  );
}
