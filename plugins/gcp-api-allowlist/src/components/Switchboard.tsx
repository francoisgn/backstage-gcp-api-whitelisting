import { useId, useMemo, useState } from 'react';
import {
  ApiActionReason,
  ApiState,
  BatchWarning,
  DRIFT_SEVERITY,
  DriftKind,
  MergedApiRow,
} from '@gcp-backstage/backstage-plugin-gcp-api-allowlist-common';
import {
  EmptyState,
  StatusChip,
} from '@gcp-backstage/backstage-plugin-gcp-core-react';
import { httpsUrl, MUTED } from './shared';

/** Staged toggles: service → wanted state. A service absent from the map is unchanged. */
export type StagedToggles = Record<string, boolean>;

const UNCATALOGED = 'Uncataloged';

/** Why a control is disabled, as a tooltip (spec §4.2 item 2). */
const REASON_TEXT: Record<ApiActionReason, string> = {
  'read-only':
    'You have read access only on this project: changes need configure access and the toggle permission.',
  pending: 'A request for this API is already open.',
  'environment-not-allowed':
    'The catalog does not allow this API in the environment of this project.',
  restricted: 'Restricted: request an exception.',
  forbidden: 'This API is forbidden by the catalog: it cannot be enabled.',
  locked:
    'This API is part of the platform baseline: it is always enabled and cannot be disabled here.',
  uncataloged: 'This API is not in the catalog.',
  'unknown-tier':
    'The catalog gives this API a tier this version does not know: no change is offered.',
};

/** The live state of a row, as text (spec §4.2: live view of enabled vs. cataloged APIs). */
const STATE_TEXT: Record<ApiState, string> = {
  ENABLED: 'Enabled',
  DISABLED: 'Disabled',
  PENDING_ENABLE: 'Enabling (request open)',
  PENDING_DISABLE: 'Disabling (request open)',
};

/** The drift finding of a row (spec §4.3), as text. */
const DRIFT_TEXT: Record<DriftKind, string> = {
  FORBIDDEN_ENABLED: 'forbidden API enabled',
  UNAPPROVED_RESTRICTED: 'restricted API enabled without an approved exception',
  LOCKED_DISABLED: 'baseline API disabled',
  UNCATALOGED_ENABLED: 'enabled API not in the catalog',
};

/** `Drift (critical): forbidden API enabled`. */
export function driftText(kind: DriftKind): string {
  return `Drift (${DRIFT_SEVERITY[kind]}): ${DRIFT_TEXT[kind]}`;
}

/** One line per warning of the batch engine, as the row and the review dialog show it. */
export function warningText(warning: BatchWarning): string {
  switch (warning.code) {
    case 'dependents-enabled':
      return `Still needed by ${(warning.services ?? []).join(', ')}`;
    case 'missing-dependencies':
      return `Needs ${(warning.services ?? []).join(
        ', ',
      )} (not added automatically)`;
    case 'high-cost':
    default:
      return 'High cost impact';
  }
}

const isEnabled = (row: MergedApiRow) =>
  row.state === 'ENABLED' || row.state === 'PENDING_ENABLE';

function Control(props: {
  row: MergedApiRow;
  staged?: boolean;
  onStage: (service: string, enable: boolean | undefined) => void;
  onRequestException: (row: MergedApiRow) => void;
}) {
  const { row } = props;
  const why = row.reason ? REASON_TEXT[row.reason] : undefined;
  const whyId = useId();
  // A disabled control cannot take the focus, so a title alone is out of keyboard reach: the reason is text.
  const reason = (shown: boolean) =>
    shown && why ? (
      <div id={whyId} style={{ fontSize: '0.85em' }}>
        {why}
      </div>
    ) : null;
  // The control states the rule only when the live state follows it; drift is said as it is (state and drift
  // columns), never hidden behind the rule.
  if (row.tier === 'forbidden') {
    return isEnabled(row) ? (
      <span>No change here: ask the platform team.</span>
    ) : (
      <span title={REASON_TEXT.forbidden}>Locked off</span>
    );
  }
  if (row.tier === 'locked') {
    return row.state === 'DISABLED' ? (
      <span>
        {row.hint === 'locked-disabled'
          ? 'Disabled on this project: ask the platform team.'
          : 'No change here (platform baseline).'}
      </span>
    ) : (
      <span title={REASON_TEXT.locked}>Locked on</span>
    );
  }
  if (row.tier === 'uncataloged') {
    return null;
  }
  if (row.tier === 'restricted') {
    const enabled = isEnabled(row);
    if (enabled && row.action !== 'request-exception') {
      return (
        <span title="Restricted API enabled on this project (approved exception or drift); changes go through an admin.">
          Enabled{row.exception ? ' (exception)' : ''}
        </span>
      );
    }
    const offered = row.action === 'request-exception';
    return (
      <>
        <button
          type="button"
          disabled={!offered}
          title={offered ? row.approvalGuidance : why}
          aria-label={`Request exception: ${row.displayName}`}
          aria-describedby={!offered && why ? whyId : undefined}
          onClick={() => props.onRequestException(row)}
        >
          Request exception
        </button>
        {reason(!offered)}
      </>
    );
  }
  const live = isEnabled(row);
  const checked = props.staged ?? live;
  const offered = row.action === 'toggle';
  return (
    <>
      <input
        type="checkbox"
        role="switch"
        aria-label={row.displayName}
        checked={checked}
        aria-checked={checked}
        disabled={!offered}
        title={offered ? undefined : why}
        aria-describedby={!offered && why ? whyId : undefined}
        onChange={() =>
          props.onStage(
            row.service,
            props.staged === undefined ? !live : undefined,
          )
        }
      />
      {reason(!offered)}
    </>
  );
}

function PendingChip(props: { row: MergedApiRow }) {
  if (!props.row.pendingStatus) return null;
  return props.row.pendingStatus === 'PENDING_APPROVAL' ? (
    <StatusChip status="amber" label="PENDING_APPROVAL" />
  ) : (
    <StatusChip status="amber" label="Pending MR" />
  );
}

interface Filters {
  search: string;
  tier: string;
  state: string;
  cost: string;
}

function matches(row: MergedApiRow, f: Filters): boolean {
  const q = f.search.trim().toLowerCase();
  if (
    q &&
    !row.service.toLowerCase().includes(q) &&
    !row.displayName.toLowerCase().includes(q)
  ) {
    return false;
  }
  if (f.tier && row.tier !== f.tier) return false;
  if (f.state && row.state !== f.state) return false;
  if (f.cost && row.costImpact !== f.cost) return false;
  return true;
}

function Select(props: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column' }}>
      {props.label}
      <select
        value={props.value}
        onChange={e => props.onChange(e.target.value)}
      >
        <option value="">All</option>
        {props.options.map(o => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * The categorized switchboard (spec §4.2 item 2): a switch for `allowed`, "Request exception" for `restricted`,
 * locked off for `forbidden`, locked on for `locked`, `UNCATALOGED / DRIFT` for an enabled API absent from the
 * catalog. Every row says its live state and its drift finding as text, so a forbidden API that is enabled never
 * reads as locked off. Staged toggles show in their new position; dependency and cost warnings show on the row.
 */
export function Switchboard(props: {
  rows: MergedApiRow[];
  staged: StagedToggles;
  warnings: BatchWarning[];
  onStage: (service: string, enable: boolean | undefined) => void;
  onRequestException: (row: MergedApiRow) => void;
}) {
  const [filters, setFilters] = useState<Filters>({
    search: '',
    tier: '',
    state: '',
    cost: '',
  });
  const set = (key: keyof Filters) => (value: string) =>
    setFilters(f => ({ ...f, [key]: value }));

  const groups = useMemo(() => {
    const byCategory = new Map<string, MergedApiRow[]>();
    for (const row of props.rows.filter(r => matches(r, filters))) {
      const category = row.tier === 'uncataloged' ? UNCATALOGED : row.category;
      byCategory.set(category, [...(byCategory.get(category) ?? []), row]);
    }
    return [...byCategory.entries()];
  }, [props.rows, filters]);

  const warningsOf = (service: string) =>
    props.warnings.filter(w => w.service === service);

  return (
    <div>
      <div
        style={{ display: 'flex', gap: 12, flexWrap: 'wrap', margin: '8px 0' }}
      >
        <label style={{ display: 'flex', flexDirection: 'column' }}>
          Search
          <input
            type="search"
            value={filters.search}
            onChange={e => set('search')(e.target.value)}
          />
        </label>
        <Select
          label="Tier"
          value={filters.tier}
          options={[
            'allowed',
            'restricted',
            'forbidden',
            'locked',
            'uncataloged',
          ]}
          onChange={set('tier')}
        />
        <Select
          label="State"
          value={filters.state}
          options={['ENABLED', 'DISABLED', 'PENDING_ENABLE', 'PENDING_DISABLE']}
          onChange={set('state')}
        />
        <Select
          label="Cost impact"
          value={filters.cost}
          options={['low', 'medium', 'high']}
          onChange={set('cost')}
        />
      </div>
      {groups.length === 0 && (
        <EmptyState
          title="No API matches the filters"
          description="Clear the search or a filter to see more APIs."
        />
      )}
      {groups.map(([category, rows]) => (
        <section key={category}>
          <h3>{category}</h3>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th scope="col">API</th>
                <th scope="col">Tier</th>
                <th scope="col">State</th>
                <th scope="col">Request</th>
                <th scope="col" style={{ textAlign: 'right' }}>
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => {
                const staged = props.staged[row.service];
                const docs = httpsUrl(row.docsUrl);
                const rowWarnings = warningsOf(row.service);
                return (
                  <tr
                    key={row.service}
                    data-service={row.service}
                    style={{ borderBottom: `1px solid ${MUTED}` }}
                  >
                    <td>
                      <div>
                        <strong>{row.displayName}</strong>{' '}
                        {row.displayName !== row.service && (
                          <code>{row.service}</code>
                        )}
                      </div>
                      {row.description && <div>{row.description}</div>}
                      {row.dependencies.length > 0 && (
                        <div style={{ color: MUTED }}>
                          Depends on {row.dependencies.join(', ')}
                        </div>
                      )}
                      {docs && (
                        <a
                          href={docs}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          Documentation
                        </a>
                      )}
                      {rowWarnings.length > 0 && (
                        <div role="alert">
                          {rowWarnings.map(w => (
                            <div key={w.code}>{warningText(w)}</div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td>
                      {row.tier === 'uncataloged' ? (
                        <StatusChip status="red" label="UNCATALOGED / DRIFT" />
                      ) : (
                        <span>{row.tier}</span>
                      )}
                      {row.costImpact && <span> · cost {row.costImpact}</span>}
                    </td>
                    <td>
                      <div>{STATE_TEXT[row.state]}</div>
                      {row.drift && <div>{driftText(row.drift)}</div>}
                    </td>
                    <td>
                      <PendingChip row={row} />
                      {staged !== undefined && <span> staged</span>}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <Control
                        row={row}
                        staged={staged}
                        onStage={props.onStage}
                        onRequestException={props.onRequestException}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
