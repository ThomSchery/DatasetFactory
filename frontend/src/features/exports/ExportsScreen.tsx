import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import {
  canCompleteExportedRun,
  describeApiError,
  describeErrorCode,
  describeExportStatus,
  describeRunStatus,
  isCompletedExportStatus,
  isCompletedRunStatus,
  isFailedExportStatus,
  isRunningExportStatus,
} from "../../api";
import type { CreateExportRequest, Export, ExportFormat, PipelineRun } from "../../api";
import { Button } from "../../components/common/Button";
import { DataList } from "../../components/common/DataList";
import { Icon } from "../../components/common/Icon";
import { Notice } from "../../components/common/Notice";
import { Panel } from "../../components/common/Panel";
import { SelectField } from "../../components/common/SelectField";
import { StatusBadge } from "../../components/common/StatusBadge";
import { TextField } from "../../components/common/TextField";
import { Empty, FatalError, InlineError, Loading } from "../../components/common/UiStates";
import { useDashboard } from "../dashboard/dashboardQuery";
import { ExportHistoryPanel } from "./ExportHistoryPanel";
import { ExportManifestPanel } from "./ExportManifestPanel";
import { formatExportedAt } from "./exportPresentation";
import { useLatestExport, useTrackedExport, useTrackedRun } from "./exportQueries";
import { useCompleteRun, useCreateExport } from "./useExportActions";
import "./ExportsScreen.css";

function actionError(error: unknown) {
  const failure = describeApiError(error);
  return <InlineError message={`${failure.message} ${failure.action} Code: ${failure.code}.`} />;
}

function RunSummary({ run }: { run: PipelineRun }) {
  const status = describeRunStatus(run.status);
  return (
    <Panel
      aside={<StatusBadge srLabel="Run status:" tone={status.tone}>{status.label}</StatusBadge>}
      title="Export source"
    >
      <DataList
        items={[
          { label: "Run id", value: <code className="df-exports__path">{run.id}</code> },
          { label: "CAS version", value: run.version },
          { label: "Review revision", value: run.review_revision },
          {
            label: "Frames finished / planned",
            value: `${String(run.completed_frames)} / ${String(run.total_frames)}`,
          },
        ]}
        layout="columns"
      />
    </Panel>
  );
}

interface ExportStatusPanelProps {
  activeExport: Export;
  busy: boolean;
  completeError: unknown;
  completing: boolean;
  onComplete: () => void;
  run: PipelineRun;
}

function ExportStatusPanel({
  activeExport,
  busy,
  completeError,
  completing,
  onComplete,
  run,
}: ExportStatusPanelProps) {
  const presentation = describeExportStatus(activeExport.status);
  const canComplete = canCompleteExportedRun(run.status, activeExport.status);
  const runClosed = isCompletedRunStatus(run.status);
  const terminalFailure = isFailedExportStatus(activeExport.status)
    ? describeErrorCode(activeExport.error_code)
    : null;

  const runStatus = describeRunStatus(run.status);
  const manifest = isCompletedExportStatus(activeExport.status) ? activeExport.manifest : null;
  const sources = manifest?.annotation_sources;

  /*
   * FE-046 (Option A, "podsumowanie na górze"): the export, its source run and
   * the actions in one header; the four numbers that matter as tiles; the
   * snapshot rule as one line. Files and sources follow in their own panels.
   */
  return (
    <Panel
      aside={<StatusBadge srLabel="Export status:" tone={presentation.tone}>{presentation.label}</StatusBadge>}
      className="df-export-hero"
      title="Current export"
    >
      <div className="df-exports__status">
        <div className="df-export-hero__head">
          <div className="df-export-hero__identity">
            <p className="df-export-hero__title">Revision {activeExport.input_revision}</p>
            <section aria-label="Export source" className="df-export-hero__source">
              <StatusBadge srLabel="Run status:" tone={runStatus.tone}>
                {runStatus.label}
              </StatusBadge>
              <span>
                Run <code className="df-exports__path">{run.id}</code>
              </span>
              <span>
                Export <code className="df-exports__path">{activeExport.id}</code>
              </span>
              <span>CAS version {run.version}</span>
            </section>
          </div>
          <div className="df-exports__actions">
            {canComplete ? (
              <Button
                disabled={busy}
                loading={completing}
                loadingLabel="Closing the run…"
                onClick={onComplete}
              >
                Close run
              </Button>
            ) : null}
          </div>
        </div>

        <div className="df-export-hero__facts">
          <DataList
            items={[
              {
                label: "Frames finished",
                value: (
                  <>
                    {run.completed_frames} <small>/ {run.total_frames}</small>
                  </>
                ),
              },
              { label: "Input revision", value: activeExport.input_revision },
              {
                label: "Annotations",
                value: sources === undefined ? "—" : sources.ocr + sources.manual,
              },
              {
                label: "Exported at",
                value: manifest === null ? "—" : formatExportedAt(manifest.exported_at),
              },
            ]}
            layout="columns"
          />
        </div>

        {manifest === null ? null : (
          <p className="df-export-hero__snapshot">
            <Icon name="info" />
            <span>
              <strong>Immutable snapshot of revision {activeExport.input_revision}.</strong> A later
              frame change does not update it — the current state needs a new export.
            </span>
          </p>
        )}

        {terminalFailure === null ? null : (
          <Notice title={terminalFailure.message} tone="error">
            {terminalFailure.action} Code: {activeExport.error_code ?? "unknown_error"}.
          </Notice>
        )}

        {runClosed ? (
          <Notice title="The run is closed">
            The backend confirmed the final run status. The export and its manifest stay
            unchanged.
          </Notice>
        ) : null}

        {completeError === null ? null : actionError(completeError)}
      </div>
    </Panel>
  );
}

export function ExportsScreen() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const selectedRunId = searchParams.get("run_id") || null;
  const startingFresh = searchParams.get("view") === "new";
  const [format, setFormat] = useState<ExportFormat>("coco");
  const [trainPercent, setTrainPercent] = useState("80");
  const [validPercent, setValidPercent] = useState("10");
  const [testPercent, setTestPercent] = useState("10");
  const [seed, setSeed] = useState("0");
  const [formError, setFormError] = useState<string | null>(null);
  const rawExportId = searchParams.get("export_id");
  const exportId = rawExportId?.trim() || null;
  const hasExportLocator = rawExportId !== null;
  const invalidExportLocator = hasExportLocator && exportId === null;
  const dashboard = useDashboard(!hasExportLocator && selectedRunId === null);
  const exportQuery = useTrackedExport(exportId);
  const trackedRunId = exportQuery.data?.run_id ?? null;
  const runQuery = useTrackedRun(hasExportLocator ? trackedRunId : selectedRunId);
  const dashboardRunId = dashboard.data?.run?.id ?? null;
  const latestExportQuery = useLatestExport(
    hasExportLocator || selectedRunId !== null || startingFresh ? null : dashboardRunId,
  );
  const createMutation = useCreateExport((created) => {
    setSearchParams({ export_id: created.id });
  });
  const completeMutation = useCompleteRun();

  useEffect(() => {
    if (!hasExportLocator && selectedRunId === null && !startingFresh && latestExportQuery.data != null) {
      setSearchParams({ export_id: latestExportQuery.data.id }, { replace: true });
    }
  }, [hasExportLocator, selectedRunId, latestExportQuery.data, setSearchParams, startingFresh]);

  if (invalidExportLocator) {
    return (
      <FatalError
        description="The export_id parameter must hold a non-empty export id. Open the screen without it to restore the latest export of the active run."
        title="Invalid export id"
      />
    );
  }

  if (hasExportLocator) {
    if (exportQuery.isError) {
      const failure = describeApiError(exportQuery.error);
      return (
        <FatalError
          description={`${failure.message} ${failure.action}`}
          onRetry={() => void exportQuery.refetch()}
          title="The export status could not be loaded"
        />
      );
    }
    if (exportQuery.isPending || exportQuery.data === undefined) {
      return <Loading label="Loading the export status…" />;
    }
  }

  if (hasExportLocator || selectedRunId !== null) {
    if (runQuery.isError) {
      const failure = describeApiError(runQuery.error);
      return (
        <FatalError
          description={`${failure.message} ${failure.action}`}
          onRetry={() => void runQuery.refetch()}
          title="The run could not be refreshed"
        />
      );
    }
    if (runQuery.isPending || runQuery.data === undefined) {
      return <Loading label="Loading the export run…" />;
    }
  }

  if (!hasExportLocator && selectedRunId === null && dashboard.isPending) {
    return <Loading label="Loading the run to export…" />;
  }
  if (!hasExportLocator && selectedRunId === null && dashboard.isError) {
    const failure = describeApiError(dashboard.error);
    return (
      <FatalError
        description={`${failure.message} ${failure.action}`}
        onRetry={() => void dashboard.refetch()}
        title="The export source could not be loaded"
      />
    );
  }

  const dashboardRun = dashboard.data?.run ?? null;
  const run = hasExportLocator || selectedRunId !== null ? (runQuery.data ?? null) : dashboardRun;

  if (run === null) {
    return (
      <Empty
        description="There is no active run to export. Run a material and accept at least one frame."
        title="No run to export"
      />
    );
  }

  if (!hasExportLocator && selectedRunId !== null && !startingFresh) {
    return (
      <div className="df-exports df-exports--history">
        <div className="df-exports__back">
          <Button variant="back" size="sm" onClick={() => void navigate("/annotations")}>
            Back to runs
          </Button>
        </div>
        <ExportHistoryPanel run={run}
          onShow={(id) => setSearchParams({ export_id: id })}
          onConfigure={() => {
            createMutation.reset();
            setFormError(null);
            setSearchParams({ run_id: run.id, view: "new" });
          }}
        />
      </div>
    );
  }

  if (!hasExportLocator && !startingFresh && latestExportQuery.isError) {
    const failure = describeApiError(latestExportQuery.error);
    return (
      <FatalError
        description={`${failure.message} ${failure.action}`}
        onRetry={() => void latestExportQuery.refetch()}
        title="The latest export could not be restored"
      />
    );
  }

  if (!hasExportLocator && !startingFresh && latestExportQuery.isPending) {
    return <Loading label="Checking the latest export…" />;
  }

  if (!hasExportLocator && !startingFresh && latestExportQuery.data !== null) {
    return <Loading label="Restoring the latest export…" />;
  }

  const startExport = () => {
    let request: CreateExportRequest = { run_id: run.id, format };
    if (format === "roboflow_coco") {
      const values = [trainPercent, validPercent, testPercent].map(Number);
      const seedValue = Number(seed);
      if (
        values.some((value) => !Number.isFinite(value) || value < 0 || value > 100) ||
        Math.abs(values.reduce((sum, value) => sum + value, 0) - 100) > Number.EPSILON
      ) {
        setFormError("Train, valid and test must be numbers from 0 to 100 that add up to 100%.");
        return;
      }
      if (!Number.isSafeInteger(seedValue)) {
        setFormError("The split seed must be a whole number.");
        return;
      }
      request = {
        ...request,
        seed: seedValue,
        split: { train: values[0] / 100, valid: values[1] / 100, test: values[2] / 100 },
      };
    }
    setFormError(null);
    createMutation.mutate(request);
  };
  const activeExport = hasExportLocator ? exportQuery.data : undefined;
  const busy = createMutation.isPending || completeMutation.isPending;

  return (
    <div className={hasExportLocator ? "df-exports df-exports--overview" : "df-exports"}>
      <div className="df-exports__back">
        <Button variant="back" size="sm" onClick={() => setSearchParams({ run_id: run.id })}>
          Back to exports
        </Button>
      </div>
      {/* FE-046: with an export open, the run sits in the export header. */}
      {hasExportLocator ? null : <RunSummary run={run} />}

      {!hasExportLocator ? (
        <Panel
          title="New export"
        >
          <div className="df-exports__start">
            <SelectField
              description="The DatasetFactory variant keeps the existing layout. Roboflow creates train, valid and test folders."
              disabled={busy}
              label="Export variant"
              onChange={(event) => {
                setFormat(event.target.value as ExportFormat);
                setFormError(null);
                createMutation.reset();
              }}
              options={[
                { label: "COCO — DatasetFactory", value: "coco" },
                { label: "Roboflow COCO — train / valid / test", value: "roboflow_coco" },
              ]}
              value={format}
            />
            {format === "roboflow_coco" ? (
              <div className="df-exports__split-fields">
                <div className="df-exports__split-ratios">
                  <TextField
                    disabled={busy}
                    label="Train (%)"
                    max={100}
                    min={0}
                    onChange={(event) => {
                      setTrainPercent(event.target.value);
                      setFormError(null);
                    }}
                    step={1}
                    type="number"
                    value={trainPercent}
                    width="short"
                  />
                  <TextField
                    disabled={busy}
                    label="Valid (%)"
                    max={100}
                    min={0}
                    onChange={(event) => {
                      setValidPercent(event.target.value);
                      setFormError(null);
                    }}
                    step={1}
                    type="number"
                    value={validPercent}
                    width="short"
                  />
                  <TextField
                    disabled={busy}
                    label="Test (%)"
                    max={100}
                    min={0}
                    onChange={(event) => {
                      setTestPercent(event.target.value);
                      setFormError(null);
                    }}
                    step={1}
                    type="number"
                    value={testPercent}
                    width="short"
                  />
                </div>
                <TextField
                  description="The same run, split and seed give the same frame assignment."
                  disabled={busy}
                  label="Split seed"
                  onChange={(event) => {
                    setSeed(event.target.value);
                    setFormError(null);
                  }}
                  step={1}
                  type="number"
                  value={seed}
                  width="short"
                />
                {formError === null ? null : <InlineError message={formError} />}
              </div>
            ) : null}
            <p>The backend chooses the output path inside the workspace.</p>
            {createMutation.error === null ? null : actionError(createMutation.error)}
            <Button
              disabled={busy}
              loading={createMutation.isPending}
              loadingLabel="Starting the export…"
              onClick={startExport}
            >
              Start export
            </Button>
          </div>
        </Panel>
      ) : activeExport === undefined ? null : (
        <>
          <ExportStatusPanel
            activeExport={activeExport}
            busy={busy}
            completeError={completeMutation.error}
            completing={completeMutation.isPending}
            onComplete={() =>
              completeMutation.mutate({ expectedVersion: run.version, runId: run.id })
            }
            run={run}
          />
          {isCompletedExportStatus(activeExport.status) ? (
            <ExportManifestPanel completedExport={activeExport} />
          ) : isRunningExportStatus(activeExport.status) ? (
            <Loading label="Preparing the export…" />
          ) : null}
        </>
      )}
    </div>
  );
}
