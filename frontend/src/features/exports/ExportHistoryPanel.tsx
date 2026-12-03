import { describeApiError, describeExportStatus, isCompletedRunStatus, isRunningExportStatus } from "../../api";
import { Empty, FatalError, Loading } from "../../components/common/UiStates";
import type { Export, PipelineRun } from "../../api";
import { Button } from "../../components/common/Button";
import { Panel } from "../../components/common/Panel";
import { StatusBadge } from "../../components/common/StatusBadge";
import { useRunExports } from "./exportQueries";
import { formatExportedAt } from "./exportPresentation";

function variantOf(item: Export): string {
  if (item.manifest === null) return "Variant unavailable";
  return item.manifest.format === "roboflow_coco" ? "Roboflow COCO" : "COCO";
}

export function ExportHistoryPanel({ run, onShow, onConfigure }: {
  run: PipelineRun;
  onShow: (exportId: string) => void;
  onConfigure: () => void;
}) {
  const history = useRunExports(run.id);
  return (
    <Panel className="df-export-history" title="Exports of this run" aside={
      <Button disabled={isCompletedRunStatus(run.status) || history.data?.some(item => isRunningExportStatus(item.status))}
        onClick={onConfigure}>Configure a new export</Button>
    }>
      <code className="df-exports__path">Run {run.id}</code>
      {history.isPending ? <Loading label="Loading exports..." />
        : history.isError ? <FatalError title="Could not load exports" description={describeApiError(history.error).message} onRetry={() => void history.refetch()} />
        : history.data.length === 0 ? <Empty title="No exports yet" description="Configure an export to create the first snapshot of this run." />
        : (
        <ol className="df-export-history__items">
          {history.data.map((item) => {
            const status = describeExportStatus(item.status);
            return (
              <li
                className="df-export-history__item"
                key={item.id}
              >
                <span className="df-export-history__main">
                  <strong>Revision {item.input_revision}</strong>
                  <span>
                    {variantOf(item)}
                    {item.manifest === null ? "" : ` · ${formatExportedAt(item.manifest.exported_at)}`}
                  </span>
                </span>
                <StatusBadge srLabel="Export status:" tone={status.tone}>
                  {status.label}
                </StatusBadge>
                <code className="df-export-history__id" title={item.id}>
                  {item.id}
                </code>
                  <Button
                    aria-label={`Show export ${item.id}`}
                    onClick={() => {
                      onShow(item.id);
                    }}
                    size="sm"
                    variant="secondary"
                  >
                    Show
                  </Button>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}
