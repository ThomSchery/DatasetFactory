import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type CSSProperties } from "react";
import { useNavigate } from "react-router";

import {
  createExport,
  deleteRun,
  describeApiError,
  describeRunStatus,
  invalidateFor,
  isProcessingRunStatus,
  listRuns,
  queryKeys,
  runListPollInterval,
} from "../../api";
import type { RunSummary } from "../../api";
import { annotationsPath, exportPath } from "../../app/navigation";
import { Button } from "../../components/common/Button";
import { DataList } from "../../components/common/DataList";
import { Dialog } from "../../components/common/Dialog";
import { Icon } from "../../components/common/Icon";
import { Panel } from "../../components/common/Panel";
import { StatusBadge } from "../../components/common/StatusBadge";
import {
  Empty,
  FatalError,
  InlineError,
  Loading,
} from "../../components/common/UiStates";
import "./RunListScreen.css";

const PAGE_SIZE = 20;

function formatCreatedAt(value: string): string {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );
}

interface RunRowProps {
  exportError: unknown;
  exportBusy: boolean;
  exporting: boolean;
  onDelete: (run: RunSummary) => void;
  onExport: (run: RunSummary) => void;
  run: RunSummary;
}

function RunRow({ exportBusy, exportError, exporting, onDelete, onExport, run }: RunRowProps) {
  const navigate = useNavigate();
  // The backend refuses a processing run (`409 run_in_progress`); the button
  // says so up front for the one status the list can see.
  const processing = isProcessingRunStatus(run.status);
  const status = describeRunStatus(run.status);
  const reviewed = run.review_counts.accepted + run.review_counts.rejected;
  const accepted = run.review_counts.accepted;
  // The backend exports only accepted frames and refuses a run without one
  // (`no_accepted_frames`); the button says so before the request.
  const exportFailure = exportError === null ? null : describeApiError(exportError);
  const total = run.review_counts.total;
  const reviewedLabel = `Reviewed ${String(reviewed)} of ${String(total)} frames`;
  const percentage = total > 0 ? Math.round((reviewed / total) * 100) : 0;

  /*
   * FE-046 (Option C, "kafel"): one tile per run — name, date and rate on
   * top; a progress ring beside the counts; the two actions side by side; the
   * review status, the run id and a quiet Delete at the foot.
   */
  return (
    <li className="df-run-card">
      <header className="df-run-card__header">
        <div className="df-run-card__title">
          <strong>{run.profile_name}</strong>
          <span>
            {formatCreatedAt(run.created_at)} · {String(run.interval_ms)} ms
          </span>
        </div>
        {run.exported ? (
          <StatusBadge srLabel="Export:" tone="success">
            Exported
          </StatusBadge>
        ) : null}
      </header>

      <div className="df-run-card__body">
        {/* The ring is the picture; the native progress carries the value. */}
        <div
          aria-hidden="true"
          className="df-run-card__ring"
          style={{ "--df-run-progress": `${String(percentage)}%` } as CSSProperties}
        >
          <span>
            <strong>{String(percentage)}%</strong>
            <small>reviewed</small>
          </span>
        </div>
        <progress aria-label={reviewedLabel} className="df-visually-hidden" max={Math.max(total, 1)} value={reviewed} />
        <DataList
          items={[
            {
              hint: "Frames that exist in the run, not the planned number.",
              label: "Frames",
              value: String(total),
            },
            { label: "Accepted", value: String(run.review_counts.accepted) },
            { label: "Rejected", value: String(run.review_counts.rejected) },
            { label: "Pending annotations", value: String(run.annotation_counts.proposed) },
          ]}
        />
      </div>

      <div className="df-run-card__actions">
        <Button
          aria-label={exporting ? undefined : `Export to COCO, run ${run.id}`}
          disabled={accepted === 0 || exportBusy}
          loading={exporting}
          loadingLabel="Starting the export…"
          onClick={() => {
            onExport(run);
          }}
          title={
            accepted === 0
              ? "Accept at least one frame to export it."
              : `Export the ${String(accepted)} accepted frames as COCO.`
          }
          variant="secondary"
        >
          Export to COCO
        </Button>
        <Button onClick={() => void navigate(annotationsPath(run.id))}>Open review</Button>
        {run.exported ? (
          <Button
            aria-label={`View exports of run ${run.id}`}
            className="df-run-card__exports"
            onClick={() => void navigate(`/exports?run_id=${encodeURIComponent(run.id)}`)}
            variant="muted"
          >
            <Icon name="folder" />
            <span>View exports</span>
          </Button>
        ) : null}
      </div>

      <footer className="df-run-card__footer">
        <StatusBadge srLabel="Run status:" tone={status.tone}>
          {status.label}
        </StatusBadge>
        <span className="df-run-card__id" title={`Run ${run.id}`}>
          Run {run.id}
        </span>
        <Button
          aria-label={`Delete run ${run.id}`}
          className="df-run-card__delete"
          disabled={processing}
          onClick={() => {
            onDelete(run);
          }}
          title={processing ? "Pause or cancel the run before deleting it." : "Delete the run"}
          variant="muted"
        >
          <Icon name="trash" />
        </Button>
      </footer>
      {exportFailure === null ? null : (
        <div className="df-run-list__error">
          <InlineError
            message={`${exportFailure.message} ${exportFailure.action} Code: ${exportFailure.code}.`}
          />
        </div>
      )}
    </li>
  );
}

export function RunListScreen() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [pendingDelete, setPendingDelete] = useState<RunSummary | null>(null);
  const query = { page, page_size: PAGE_SIZE };
  const runs = useQuery({
    queryKey: queryKeys.runList(query),
    queryFn: ({ signal }) => listRuns(query, signal),
    // While a run processes, its Delete stays disabled; polling lets it turn
    // on when the run stops, without a reload.
    refetchInterval: (current) =>
      runListPollInterval(current.state.data?.items.map((item) => item.status)),
  });
  const pageCount = Math.max(1, Math.ceil((runs.data?.total ?? 0) / PAGE_SIZE));
  const removal = useMutation({
    mutationFn: (run: RunSummary) => deleteRun(run.id, run.version),
    onSuccess: async (_, run) => {
      // The last run of a later page leaves that page empty; show the one before.
      if (page > 1 && runs.data?.items.length === 1) {
        setPage(page - 1);
      }
      setPendingDelete(null);
      await invalidateFor(queryClient, { type: "run-deleted", runId: run.id });
    },
  });
  const removalError = removal.isError ? describeApiError(removal.error) : null;
  // Exports the run's accepted frames as COCO and follows the export on the
  // Exports screen, which tracks it until the manifest is ready.
  const exporting = useMutation({
    mutationFn: (run: RunSummary) => createExport({ run_id: run.id, format: "coco" }),
    onSuccess: async (created) => {
      await invalidateFor(queryClient, { type: "export-started" });
      void navigate(exportPath(created.id));
    },
  });
  const exportingRunId = exporting.variables?.id ?? null;
  const openDelete = (run: RunSummary) => {
    removal.reset();
    setPendingDelete(run);
  };
  const closeDelete = () => {
    if (!removal.isPending) setPendingDelete(null);
  };

  return (
    <div className="df-run-list">
      <Panel title="Runs to review">
        <p className="df-run-list__note">Frames count the frames that exist in the run, not the planned number.</p>
        {runs.isPending ? <Loading label="Loading runs…" /> : null}
        {runs.isError ? (
          <FatalError
            description={(() => {
              const failure = describeApiError(runs.error);
              return `${failure.message} ${failure.action}`;
            })()}
            onRetry={() => void runs.refetch()}
            title="The run list could not be loaded"
          />
        ) : null}
        {runs.isSuccess && runs.data.items.length === 0 ? (
          <Empty
            description="Start a run in Review for scan. It appears here with its review progress."
            title="No runs yet"
          />
        ) : null}
        {runs.isSuccess && runs.data.items.length > 0 ? (
          <ul className="df-run-list__items">
            {runs.data.items.map((run) => (
              <RunRow
                exportBusy={exporting.isPending}
                exportError={
                  exporting.isError && exportingRunId === run.id ? exporting.error : null
                }
                exporting={exporting.isPending && exportingRunId === run.id}
                key={run.id}
                onDelete={openDelete}
                onExport={(target) => {
                  exporting.mutate(target);
                }}
                run={run}
              />
            ))}
          </ul>
        ) : null}
        {runs.isSuccess && runs.data.total > PAGE_SIZE ? (
          <nav aria-label="Run list pages" className="df-run-list__pagination">
            <Button
              disabled={page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              variant="secondary"
            >
              Previous
            </Button>
            <span>
              Page {String(page)} of {String(pageCount)}
            </span>
            <Button
              disabled={page >= pageCount}
              onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
              variant="secondary"
            >
              Next
            </Button>
          </nav>
        ) : null}
      </Panel>

      <Dialog
        actions={
          <>
            <Button disabled={removal.isPending} onClick={closeDelete} variant="secondary">
              Cancel
            </Button>
            <Button
              disabled={pendingDelete === null || removal.isPending}
              loading={removal.isPending}
              loadingLabel="Deleting the run…"
              onClick={() => {
                if (pendingDelete !== null) removal.mutate(pendingDelete);
              }}
            >
              Delete run
            </Button>
          </>
        }
        description={
          pendingDelete === null
            ? undefined
            : `Run ${pendingDelete.id} of ${pendingDelete.profile_name} is removed for good, with its ${String(pendingDelete.review_counts.total)} frames, their annotations and its exports. The video and the profile stay.`
        }
        onClose={closeDelete}
        open={pendingDelete !== null}
        title="Delete run"
      >
        {removalError === null ? null : (
          <InlineError message={`${removalError.message} ${removalError.action}`} />
        )}
      </Dialog>
    </div>
  );
}
