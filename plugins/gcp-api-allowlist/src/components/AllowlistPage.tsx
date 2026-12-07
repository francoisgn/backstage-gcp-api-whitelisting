import { useCallback, useEffect, useMemo, useState, ReactNode } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { useSearchParams } from 'react-router-dom';
import {
  ChangeRequestView,
  diffToggleBatch,
  MergedApiRow,
  ProjectApisResponse,
  ProjectsResponse,
} from '@gcp-backstage/backstage-plugin-gcp-api-allowlist-common';
import {
  AllowlistApiError,
  gcpApiAllowlistApiRef,
} from '../api/AllowlistClient';
import { BatchReviewDialog } from './BatchReviewDialog';
import { ChangeHistory } from './ChangeHistory';
import { ExceptionRequestDialog } from './ExceptionRequestDialog';
import { ProjectSelector } from './ProjectSelector';
import { ErrorPanel, httpsUrl, RADIUS } from './shared';
import { StagedToggles, Switchboard } from './Switchboard';

type DialogState =
  | { kind: 'review' }
  | { kind: 'exception'; row: MergedApiRow }
  | undefined;

function LastChange(props: { request: ChangeRequestView }) {
  const { request } = props;
  const mr = httpsUrl(request.mrUrl);
  let text: string;
  if (request.shadow) {
    text =
      'Dry run: nothing sent. Shadow mode is on: the audit log records the diff that would have been committed.';
  } else if (request.status === 'MR_OPEN') {
    text = 'Merge request opened';
  } else if (request.status === 'PENDING_APPROVAL') {
    text = 'Exception requested: waiting for an admin';
  } else {
    text = `Request ${request.status}`;
  }
  return (
    <div role="status" aria-label="Last change" style={{ margin: '8px 0' }}>
      {text}
      {mr && !request.shadow && (
        <>
          {' '}
          <a href={mr} target="_blank" rel="noreferrer noopener">
            open it
          </a>
        </>
      )}
    </div>
  );
}

function useProjects() {
  const api = useApi(gcpApiAllowlistApiRef);
  const [state, setState] = useState<{
    response?: ProjectsResponse;
    error?: unknown;
  }>({});
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState({});
    api.listProjects().then(
      response => live && setState({ response }),
      error => live && setState({ error }),
    );
    return () => {
      live = false;
    };
  }, [api, tick]);
  return { ...state, retry: () => setTick(t => t + 1) };
}

function useProjectApis(projectId: string | undefined) {
  const api = useApi(gcpApiAllowlistApiRef);
  const [state, setState] = useState<{
    projectId?: string;
    response?: ProjectApisResponse;
    error?: unknown;
  }>({});
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!projectId) return undefined;
    let live = true;
    api.getProjectApis(projectId).then(
      response => live && setState({ projectId, response }),
      error => live && setState({ projectId, error }),
    );
    return () => {
      live = false;
    };
  }, [api, projectId, tick]);
  const current = state.projectId === projectId ? state : {};
  return {
    ...current,
    reload: useCallback(() => setTick(t => t + 1), []),
  };
}

/**
 * The end-user page (spec §4.2): project selector, categorized switchboard, staged batch, review and "Apply via
 * GitOps", exception requests, change history. The selected project lives in the URL (`?project=`).
 */
export function AllowlistPage() {
  const projects = useProjects();
  const [params, setParams] = useSearchParams();
  const projectId = params.get('project') ?? undefined;
  const apis = useProjectApis(projectId);
  const [staged, setStaged] = useState<StagedToggles>({});
  const [dialog, setDialog] = useState<DialogState>();
  const [lastChange, setLastChange] = useState<ChangeRequestView>();
  const [historyKey, setHistoryKey] = useState(0);

  // A batch belongs to one project: selecting another drops it.
  useEffect(() => {
    setStaged({});
    setDialog(undefined);
    setLastChange(undefined);
  }, [projectId]);

  const rows = useMemo(
    () => (apis.response?.status === 'ok' ? apis.response.rows : []),
    [apis.response],
  );
  const toggles = useMemo(
    () =>
      Object.entries(staged).map(([service, enable]) => ({ service, enable })),
    [staged],
  );
  const diff = useMemo(() => diffToggleBatch(rows, toggles), [rows, toggles]);
  const shadowMode = projects.response?.shadowMode ?? false;

  const stage = (service: string, enable: boolean | undefined) =>
    setStaged(current => {
      const next = { ...current };
      if (enable === undefined) delete next[service];
      else next[service] = enable;
      return next;
    });

  const afterWrite = (request: ChangeRequestView) => {
    setDialog(undefined);
    setLastChange(request);
    apis.reload();
    setHistoryKey(k => k + 1);
  };

  let body: ReactNode;
  if (projects.error !== undefined) {
    const unreachable =
      !(projects.error instanceof AllowlistApiError) ||
      projects.error.code === 'UNAVAILABLE';
    body = (
      <ErrorPanel
        title={
          unreachable
            ? 'The GCP API allowlist backend cannot be reached'
            : 'The projects cannot be loaded'
        }
        error={projects.error}
        onRetry={projects.retry}
      />
    );
  } else if (!projects.response) {
    body = <p>Loading your projects…</p>;
  } else {
    body = (
      <>
        <ProjectSelector
          projects={projects.response.items}
          value={projectId}
          onSelect={id => setParams({ project: id })}
        />
        {projectId && (
          <ProjectView
            projectId={projectId}
            apis={apis}
            staged={staged}
            diff={diff}
            onStage={stage}
            onReview={() => setDialog({ kind: 'review' })}
            onDiscard={() => setStaged({})}
            onRequestException={row => setDialog({ kind: 'exception', row })}
            lastChange={lastChange}
            historyKey={historyKey}
          />
        )}
      </>
    );
  }

  return (
    <>
      {/* A div, not a main: the Backstage app shell already has the page's main landmark. */}
      <div aria-hidden={dialog ? true : undefined} style={{ padding: 24 }}>
        <h1>GCP API allowlist</h1>
        {shadowMode && (
          <p
            style={{
              border: '1px solid',
              borderRadius: RADIUS,
              padding: 8,
            }}
          >
            Dry run: nothing sent. Shadow mode is on: changes are recorded in
            the audit log, no merge request is opened.
          </p>
        )}
        {body}
      </div>
      {dialog?.kind === 'review' && projectId && (
        <BatchReviewDialog
          projectId={projectId}
          rows={rows}
          staged={staged}
          shadowMode={shadowMode}
          onApplied={result => {
            setStaged({});
            afterWrite(result.request);
          }}
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog?.kind === 'exception' && projectId && (
        <ExceptionRequestDialog
          projectId={projectId}
          row={dialog.row}
          onRequested={result => afterWrite(result.request)}
          onClose={() => setDialog(undefined)}
        />
      )}
    </>
  );
}

function ProjectView(props: {
  projectId: string;
  apis: ReturnType<typeof useProjectApis>;
  staged: StagedToggles;
  diff: ReturnType<typeof diffToggleBatch>;
  onStage: (service: string, enable: boolean | undefined) => void;
  onReview: () => void;
  onDiscard: () => void;
  onRequestException: (row: MergedApiRow) => void;
  lastChange?: ChangeRequestView;
  historyKey: number;
}) {
  const { apis, diff } = props;
  const count = Object.keys(props.staged).length;
  let board: ReactNode;
  if (apis.error !== undefined) {
    board = (
      <ErrorPanel
        title="The APIs of this project cannot be loaded"
        error={apis.error}
        onRetry={apis.reload}
      />
    );
  } else if (!apis.response) {
    board = <p>Loading the APIs of {props.projectId}…</p>;
  } else if (apis.response.status === 'unreadable') {
    board = (
      <ErrorPanel
        title={`The enabled APIs of ${props.projectId} cannot be read: the backend's service account needs ${apis.response.missingPermission} on this project (docs/iam-permissions.md).`}
      />
    );
  } else {
    board = (
      <>
        {!apis.response.catalogLoaded && (
          <ErrorPanel title="No API catalog is loaded yet: only the enabled APIs are shown. Ask an admin to sync the catalog." />
        )}
        {!apis.response.canToggle && (
          <p>
            You have read access to this project: changes need configure access.
          </p>
        )}
        <Switchboard
          rows={apis.response.rows}
          staged={props.staged}
          warnings={diff.warnings}
          onStage={props.onStage}
          onRequestException={props.onRequestException}
        />
      </>
    );
  }
  return (
    <>
      {props.lastChange && <LastChange request={props.lastChange} />}
      {count > 0 && (
        <section
          aria-label="Staged changes"
          style={{
            position: 'sticky',
            top: 0,
            border: '1px solid',
            borderRadius: RADIUS,
            padding: 8,
            display: 'flex',
            gap: 12,
            alignItems: 'center',
          }}
        >
          <span>
            +{diff.apisToEnable.length} to enable, -{diff.apisToDisable.length}{' '}
            to disable
          </span>
          <button type="button" onClick={props.onReview}>
            Review changes
          </button>
          <button type="button" onClick={props.onDiscard}>
            Discard
          </button>
        </section>
      )}
      <h2>APIs</h2>
      {board}
      <h2>Change history</h2>
      <ChangeHistory
        projectId={props.projectId}
        refreshKey={props.historyKey}
        onSettled={apis.reload}
      />
    </>
  );
}
