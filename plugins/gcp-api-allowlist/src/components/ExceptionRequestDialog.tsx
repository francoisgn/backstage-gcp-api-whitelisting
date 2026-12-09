import { useState } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import {
  ExceptionSubmitResponse,
  MAX_REASON_LENGTH,
  MergedApiRow,
} from '@gcp-backstage/backstage-plugin-gcp-api-allowlist-common';
import { gcpApiAllowlistApiRef } from '../api/AllowlistClient';
import { Dialog, ErrorPanel } from './shared';

/**
 * Exception request for a `restricted` API (spec §4.2 item 5): the catalog's approval guidance, a mandatory
 * justification, then `POST /exceptions`. The row turns `PENDING_APPROVAL` once the page reloads it.
 */
export function ExceptionRequestDialog(props: {
  projectId: string;
  row: MergedApiRow;
  onRequested: (result: ExceptionSubmitResponse) => void;
  onClose: () => void;
}) {
  const api = useApi(gcpApiAllowlistApiRef);
  const [justification, setJustification] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const blank = justification.trim().length === 0;

  async function submit() {
    if (blank) return;
    setBusy(true);
    setError(undefined);
    try {
      props.onRequested(
        await api.requestException(props.projectId, {
          service: props.row.service,
          justification: justification.trim(),
        }),
      );
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={`Request exception: ${props.row.displayName}`}
      onClose={props.onClose}
    >
      <p>
        <code>{props.row.service}</code> is restricted: an admin approves or
        rejects the request, then a merge request enables it.
      </p>
      {props.row.approvalGuidance && (
        <p>
          <strong>What to include:</strong> {props.row.approvalGuidance}
        </p>
      )}
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        Justification
        <textarea
          value={justification}
          maxLength={MAX_REASON_LENGTH}
          required
          onChange={e => setJustification(e.target.value)}
        />
      </label>
      {error !== undefined && (
        <ErrorPanel title="The request was not recorded" error={error} />
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="button" disabled={blank || busy} onClick={submit}>
          Submit request
        </button>
        <button type="button" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}
