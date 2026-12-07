import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import type {
  GitOpsTrackingStatus,
  HistoryItem,
} from '@gcp-backstage/backstage-plugin-gcp-api-allowlist-common';
import {
  EmptyState,
  RagStatus,
  StatusChip,
} from '@gcp-backstage/backstage-plugin-gcp-core-react';
import { gcpApiAllowlistApiRef } from '../api/AllowlistClient';
import { ErrorPanel, httpsUrl, MUTED } from './shared';

/** Refresh interval of the history while a request is still moving (merge request, pipeline, approval). */
export const HISTORY_REFRESH_MS = 30_000;

/** Statuses after which a request no longer changes: no refresh needed. */
const FINAL: ReadonlySet<GitOpsTrackingStatus> = new Set<GitOpsTrackingStatus>([
  'MERGED',
  'APPLIED',
  'REJECTED',
  'FAILED',
  'DRY_RUN',
]);

const COLOUR: Record<GitOpsTrackingStatus, RagStatus> = {
  APPLIED: 'green',
  // Merged and no longer blocking; the live state does not show the batch yet.
  MERGED: 'green',
  MR_OPEN: 'amber',
  PIPELINE_RUNNING: 'amber',
  PENDING_APPROVAL: 'amber',
  REJECTED: 'red',
  FAILED: 'red',
  // Unknown is not a failure: the GitOps provider could not be asked.
  UNKNOWN: 'grey',
  DRY_RUN: 'grey',
};

const LABEL: Partial<Record<GitOpsTrackingStatus, string>> = {
  DRY_RUN: 'DRY RUN (nothing sent)',
  MERGED: 'MERGED (apply not observed yet)',
  APPLIED: 'APPLIED (seen in the live state)',
};

const label = (status: GitOpsTrackingStatus) => LABEL[status] ?? status;

/** `2026-12-06 10:00 UTC`: the same on every browser, whatever its locale. */
export function formatUtc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function Link(props: { href?: string; children: string }) {
  const href = httpsUrl(props.href);
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noreferrer noopener">
      {props.children}
    </a>
  );
}

/**
 * Change history and pipeline tracker of a project (spec §4.2 item 4): date, actor, APIs, the GitOps status as the
 * backend tracks it (MR, pipeline, merged, applied as seen in the live state), and the MR/PR, pipeline and ITSM links. Refreshes every
 * `HISTORY_REFRESH_MS` while a request is still moving; `refreshKey` forces a reload (after a submission).
 * `onSettled` is called when a request shown as moving becomes final (it no longer blocks its APIs: the switchboard
 * reloads).
 */
export function ChangeHistory(props: {
  projectId: string;
  refreshKey?: number;
  onSettled?: () => void;
}) {
  const api = useApi(gcpApiAllowlistApiRef);
  const [items, setItems] = useState<HistoryItem[]>();
  const moving = useRef(new Set<string>());
  const onSettled = useRef(props.onSettled);
  onSettled.current = props.onSettled;
  const [error, setError] = useState<unknown>();
  const [tick, setTick] = useState(0);

  const load = useCallback(() => setTick(t => t + 1), []);

  useEffect(() => {
    let live = true;
    api.getHistory(props.projectId).then(
      response => {
        if (!live) return;
        const settled = response.items.some(
          i => moving.current.has(i.id) && FINAL.has(i.gitopsStatus),
        );
        moving.current = new Set(
          response.items.filter(i => !FINAL.has(i.gitopsStatus)).map(i => i.id),
        );
        if (settled) onSettled.current?.();
        setItems(response.items);
        setError(undefined);
      },
      e => {
        if (live) setError(e);
      },
    );
    return () => {
      live = false;
    };
  }, [api, props.projectId, props.refreshKey, tick]);

  const anyMoving = (items ?? []).some(i => !FINAL.has(i.gitopsStatus));
  useEffect(() => {
    if (!anyMoving) return undefined;
    const timer = setTimeout(load, HISTORY_REFRESH_MS);
    return () => clearTimeout(timer);
  }, [anyMoving, items, load]);

  if (error !== undefined) {
    return (
      <ErrorPanel
        title="The change history cannot be loaded"
        error={error}
        onRetry={load}
      />
    );
  }
  if (!items) return <p>Loading the change history…</p>;
  if (items.length === 0) {
    return (
      <EmptyState
        title="No change request yet"
        description="Requests applied via GitOps and exception requests appear here."
      />
    );
  }
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">By</th>
          <th scope="col">APIs</th>
          <th scope="col">Reason</th>
          <th scope="col">Status</th>
          <th scope="col">Links</th>
        </tr>
      </thead>
      <tbody>
        {items.map(item => (
          <tr key={item.id} style={{ borderBottom: `1px solid ${MUTED}` }}>
            <td>{formatUtc(item.createdAt)}</td>
            <td>
              {item.actorEmail}
              {item.kind === 'EXCEPTION' && <div>exception request</div>}
            </td>
            <td>
              {item.apisToEnable.map(s => (
                <div key={`+${s}`}>+{s}</div>
              ))}
              {item.apisToDisable.map(s => (
                <div key={`-${s}`}>-{s}</div>
              ))}
            </td>
            {/* Shown here only: the merge request description does not carry the requester's text. */}
            <td style={{ whiteSpace: 'pre-wrap' }}>{item.justification}</td>
            <td>
              <StatusChip
                status={COLOUR[item.gitopsStatus] ?? 'grey'}
                label={label(item.gitopsStatus)}
              />
            </td>
            <td style={{ display: 'flex', gap: 8 }}>
              <Link href={item.mrUrl}>MR/PR</Link>
              <Link href={item.pipelineUrl}>Pipeline</Link>
              {item.itsmTicketKey && (
                <Link href={item.itsmTicketUrl}>{item.itsmTicketKey}</Link>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
