import { useMutation } from "@tanstack/react-query";

import { describeApiError, openExportFolder } from "../../api";
import type { Export, ExportManifest } from "../../api";
import { Button } from "../../components/common/Button";
import { DataList } from "../../components/common/DataList";
import { Icon } from "../../components/common/Icon";
import { Panel } from "../../components/common/Panel";
import { InlineError } from "../../components/common/UiStates";
import { formatExportedAt, safeWorkspaceRelativePath } from "./exportPresentation";

/**
 * FE-047: the export folder with "Open folder" at the end of its row. The
 * browser cannot open a local folder, so the local backend shows it in the
 * desktop file manager; the path stays visible for copying either way.
 */
function ExportFolder({ exportId, path }: { exportId: string; path: string }) {
  const reveal = useMutation({ mutationFn: () => openExportFolder(exportId) });
  const failure = reveal.isError ? describeApiError(reveal.error) : null;
  return (
    <span className="df-export-folder">
      <span className="df-export-folder__row">
        <code className="df-exports__path">{path}</code>
        <Button
          aria-label="Open folder in the file manager"
          className="df-export-folder__open"
          loading={reveal.isPending}
          loadingLabel="Opening the folder…"
          onClick={() => {
            reveal.mutate();
          }}
          size="sm"
          variant="secondary"
        >
          <Icon name="folder" />
          <span>Open folder</span>
        </Button>
      </span>
      {failure === null ? null : (
        <InlineError message={`${failure.message} ${failure.action}`} />
      )}
    </span>
  );
}

type RoboflowManifest = ExportManifest &
  Required<Pick<ExportManifest, "format" | "seed" | "split_ratios" | "splits">>;

function isRoboflowManifest(manifest: ExportManifest): manifest is RoboflowManifest {
  return (
    manifest.schema === "datasetfactory-roboflow-coco-export-v1" &&
    manifest.format === "roboflow_coco" &&
    manifest.seed !== undefined &&
    manifest.split_ratios !== undefined &&
    manifest.splits !== undefined
  );
}

export function ExportManifestPanel({ completedExport }: { completedExport: Export }) {
  const manifest = completedExport.manifest;
  const outputPath = safeWorkspaceRelativePath(completedExport.output_relpath);

  if (manifest === null || outputPath === null) {
    return (
      <Panel title="Export result">
        <InlineError message="The finished export has no safe relative path or no complete manifest. Refresh the status; if the problem returns, check the backend logs." />
      </Panel>
    );
  }

  if (isRoboflowManifest(manifest)) {
    const splitPaths = Object.fromEntries(
      (["train", "valid", "test"] as const).map((name) => [
        name,
        {
          annotations: safeWorkspaceRelativePath(manifest.splits[name].annotations),
          images: safeWorkspaceRelativePath(manifest.splits[name].images),
        },
      ]),
    ) as Record<"train" | "valid" | "test", { annotations: string | null; images: string | null }>;
    if (
      Object.values(splitPaths).some(
        (paths) => paths.annotations === null || paths.images === null,
      )
    ) {
      return (
        <Panel title="Roboflow COCO export result">
          <InlineError message="The manifest holds an unsafe or incomplete dataset part path. Refresh the status; if the problem returns, check the backend logs." />
        </Panel>
      );
    }

    return (
      <>
        <Panel className="df-export-files" title="Roboflow COCO export result">
          <div className="df-exports__manifest">
            <DataList
              items={[
                {
                  label: "Folder",
                  value: <ExportFolder exportId={completedExport.id} path={outputPath} />,
                },
                { label: "Schema", value: manifest.schema },
                { label: "Split seed", value: manifest.seed },
                {
                  label: "Train / valid / test ratios",
                  value: `${String(manifest.split_ratios.train * 100)}% / ${String(manifest.split_ratios.valid * 100)}% / ${String(manifest.split_ratios.test * 100)}%`,
                },
                { label: "Run", value: <code className="df-exports__path">{manifest.run_id}</code> },
                {
                  label: "Profile",
                  value: <code className="df-exports__path">{manifest.profile_id}</code>,
                },
              ]}
            />

            <section aria-labelledby="dataset-splits-title" className="df-exports__sources">
              <h3 id="dataset-splits-title">Dataset split</h3>
              <DataList
                items={(["train", "valid", "test"] as const).map((name) => ({
                  hint: `${splitPaths[name].annotations} · images: ${splitPaths[name].images}`,
                  label: name,
                  value: `${String(manifest.splits[name].frame_count)} frames · ${String(manifest.splits[name].annotation_count)} annotations`,
                }))}
                layout="columns"
              />
              <p>Every frame and all its boxes are in exactly one part.</p>
            </section>
            <p className="df-export-files__note">
              Paths are relative to the configured workspace, as the API reports them. Exported{" "}
              {formatExportedAt(manifest.exported_at)}.
            </p>
          </div>
        </Panel>
        <AnnotationSourcesPanel sources={manifest.annotation_sources} />
      </>
    );
  }

  const annotationsPath = safeWorkspaceRelativePath(manifest.annotations ?? null);
  const imagesPath = safeWorkspaceRelativePath(manifest.images ?? null);
  if (annotationsPath === null || imagesPath === null) {
    return (
      <Panel title="COCO export result">
        <InlineError message="The finished export has no safe relative path or no complete manifest. Refresh the status; if the problem returns, check the backend logs." />
      </Panel>
    );
  }

  /*
   * FE-046 (Option A): the files as one label/value list, and the sources in
   * their own panel with a proportion bar. The snapshot rule and the export
   * time moved into the export header.
   */
  return (
    <>
      <Panel className="df-export-files" title="COCO export result">
        <div className="df-exports__manifest">
          <DataList
            items={[
              {
                label: "Folder",
                value: <ExportFolder exportId={completedExport.id} path={outputPath} />,
              },
              { label: "Annotations file", value: annotationsPath },
              { label: "Images folder", value: imagesPath },
              { label: "Schema", value: manifest.schema },
              { label: "Run", value: <code className="df-exports__path">{manifest.run_id}</code> },
              {
                label: "Profile",
                value: <code className="df-exports__path">{manifest.profile_id}</code>,
              },
            ]}
          />
          <p className="df-export-files__note">
            Paths are relative to the configured workspace, as the API reports them. Exported{" "}
            {formatExportedAt(manifest.exported_at)}.
          </p>
        </div>
      </Panel>
      <AnnotationSourcesPanel sources={manifest.annotation_sources} />
    </>
  );
}

function AnnotationSourcesPanel({ sources }: { sources: ExportManifest["annotation_sources"] }) {
  const total = sources.ocr + sources.manual;
  const ocrShare = total === 0 ? 0 : Math.round((sources.ocr / total) * 100);
  return (
    <Panel className="df-export-sources" title="Annotation sources">
      <div
        aria-label={`OCR ${String(sources.ocr)}, manual ${String(sources.manual)}`}
        className="df-export-sources__bar"
        role="img"
      >
        <span className="df-export-sources__ocr" style={{ width: `${String(ocrShare)}%` }} />
        <span className="df-export-sources__manual" style={{ width: `${String(100 - ocrShare)}%` }} />
      </div>
      <DataList
        items={[
          {
            label: "OCR",
            value: (
              <>
                {sources.ocr} <small>{total === 0 ? "" : `${String(ocrShare)}%`}</small>
              </>
            ),
          },
          {
            label: "manual",
            value: (
              <>
                {sources.manual} <small>{total === 0 ? "" : `${String(100 - ocrShare)}%`}</small>
              </>
            ),
          },
        ]}
        layout="columns"
      />
      <p className="df-export-files__note">
        A count of where boxes came from, not a measure of OCR accuracy.
      </p>
    </Panel>
  );
}
