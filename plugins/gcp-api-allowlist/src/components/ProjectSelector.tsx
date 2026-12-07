import type { ProjectListItem } from '@gcp-backstage/backstage-plugin-gcp-api-allowlist-common';
import {
  EmptyState,
  StatusChip,
} from '@gcp-backstage/backstage-plugin-gcp-core-react';
import { ACCENT, MUTED, RADIUS } from './shared';

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

function Summary(props: { project: ProjectListItem }) {
  const { summary } = props.project;
  if (summary === undefined || summary.status !== 'ok') {
    return (
      <StatusChip
        status="grey"
        label={summary?.status === 'unreadable' ? 'Not readable' : 'Not loaded'}
      />
    );
  }
  return (
    <>
      <span>{plural(summary.enabledCount, 'API enabled', 'APIs enabled')}</span>
      {summary.pendingCount > 0 && (
        <span>
          {plural(summary.pendingCount, 'open request', 'open requests')}
        </span>
      )}
      {summary.driftCount > 0 ? (
        <StatusChip status="amber" label={`${summary.driftCount} drift`} />
      ) : (
        <StatusChip status="green" label="No drift" />
      )}
    </>
  );
}

/**
 * The user's projects as gcp-core scopes them (spec §4.2 item 1): environment badge, enabled API count, open
 * requests and a drift warning. Selecting one is reported to the page, which keeps it in the URL.
 */
export function ProjectSelector(props: {
  projects: ProjectListItem[];
  value?: string;
  onSelect: (projectId: string) => void;
}) {
  if (props.projects.length === 0) {
    return (
      <EmptyState
        title="No GCP project"
        description="No project grants you read access through the gcp-core access resolver. Ask the owner of a project to add you (or your group) to it."
      />
    );
  }
  return (
    <nav aria-label="Projects">
      <ul
        style={{
          listStyle: 'none',
          padding: 0,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        {props.projects.map(project => {
          const selected = project.projectId === props.value;
          return (
            <li key={project.projectId}>
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => props.onSelect(project.projectId)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 4,
                  padding: 12,
                  borderRadius: RADIUS,
                  border: `2px solid ${selected ? ACCENT : MUTED}`,
                  background: 'transparent',
                  color: 'inherit',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <strong>{project.displayName}</strong>
                <code>{project.projectId}</code>
                <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {project.environment && (
                    <span
                      style={{
                        border: `1px solid ${MUTED}`,
                        borderRadius: 4,
                        padding: '0 4px',
                      }}
                    >
                      {project.environment}
                    </span>
                  )}
                  {project.accessLevel === 'read' && <span>read only</span>}
                  <Summary project={project} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
