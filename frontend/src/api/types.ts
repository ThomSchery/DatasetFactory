/*
 * Wire types for `/api/v1`, mirrored from TECH_PLAN §5 and verified against the
 * FastAPI response models in `backend/app/api/`. Every DTO on the backend is
 * `extra='forbid'`, so these are exhaustive rather than partial views.
 *
 * `GET /dashboard` was absent in FE-001-F1 because no backend router served it.
 * TK-008 added `backend/app/api/dashboard.py`, so `Dashboard` below is typed
 * from that router, not from the prose in TECH_PLAN §5.
 */

/** TECH_PLAN §4 `RunStatus`. */
export type RunStatus =
  | "queued"
  | "running"
  | "paused"
  | "review_ready"
  | "completed"
  | "failed"
  | "cancelled";

/** TECH_PLAN §4 `FrameStage`. */
export type FrameStage = "pending" | "sampled" | "cropped" | "ocr_complete" | "review_pending";

/** TECH_PLAN §4 `ReviewStatus`. */
export type ReviewStatus = "pending" | "accepted" | "rejected";

/** TECH_PLAN §4 `BBox`: top-left origin, pixels, width/height > 0. */
export interface BBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Page<TItem> {
  items: TItem[];
  page: number;
  page_size: number;
  total: number;
}

// --- system ---------------------------------------------------------------

export interface DependencyStatus {
  /** Stable reason; optional for older local backends. */
  code?: string;
  available: boolean;
  critical: boolean;
  detail: string;
}

/** The OCR dependency, named after whichever engine is installed. */
export interface OcrDependencyStatus extends DependencyStatus {
  engine: string;
  /** False when the engine finds the text itself and a region's text layout is moot. */
  uses_text_layout: boolean;
}

/** One OCR engine a run may be started with; the list comes from the engines' own probes. */
export interface OcrEngineStatus {
  id: string;
  name: string;
  available: boolean;
  code: string;
  detail: string;
  /** Whether the engine reads a region's text layout or finds the text itself. */
  uses_text_layout: boolean;
  default: boolean;
}

export interface Health {
  version: string;
  status: "ok" | "degraded" | "unavailable";
  database: DependencyStatus;
  workspace: DependencyStatus;
  ffmpeg: DependencyStatus;
  ocr: OcrDependencyStatus;
  ocr_engines: OcrEngineStatus[];
  gpu: DependencyStatus;
}

// --- profiles -------------------------------------------------------------

export type CategoryKind = "character" | "game";

export interface RegionInput {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  allowed_chars?: string | null;
  text_layout?: string | null;
}

export interface CategoryInput {
  name: string;
  kind: CategoryKind;
}

export interface RenameCategoryRequest extends CategoryInput {
  expected_version: number;
}

/**
 * One region appended to a profile that already exists.
 *
 * The version is the profile's, not the region's: appending bumps the profile,
 * and the response carries the new value for the next write.
 */
export interface AddRegionRequest extends RegionInput {
  allowed_chars: string;
  text_layout: string;
  expected_version: number;
}

export interface UpdateRegionOcrConfigRequest {
  allowed_chars: string;
  text_layout: string;
  expected_version: number;
}

/**
 * One region inside a whole-profile save.
 *
 * `id` is what decides the row's fate: present means "this existing region,
 * updated in place", absent means "a region that did not exist until now". It
 * is never position or name, so a rename and a reorder leave every
 * `region_sample` pointing where it did.
 */
export interface SavedRegionInput {
  id?: string | null;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  allowed_chars: string | null;
  text_layout: string | null;
}

export interface SavedCategoryInput {
  id?: string | null;
  name: string;
  kind: CategoryKind;
}

/**
 * The operator's whole draft, saved atomically.
 *
 * Absent on purpose: the name, the reference image and the dimensions. This
 * route rewrites the definition of the profile that is open; a different name
 * or image is a new profile, created through the `Save as` flow.
 */
export interface SaveProfileDefinitionRequest {
  regions: SavedRegionInput[];
  categories: SavedCategoryInput[];
  expected_version: number;
}

export interface CreateProfileRequest {
  name: string;
  reference_image_path?: string;
  reference_asset_id?: string;
  regions: RegionInput[];
  categories: CategoryInput[];
}

export interface ReferencePreviewRequest {
  reference_image_path: string;
}

export interface ReferenceFrameRequest {
  video_id: string;
  timestamp_ms: number;
}

export interface ReferencePreview {
  asset_id: string;
  width: number;
  height: number;
}

export interface Region extends RegionInput {
  id: string;
}

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
}

export interface GameProfile {
  id: string;
  name: string;
  reference_asset_id: string;
  /** Opaque `/api/v1/assets/references/{id}` URL; never a filesystem path. */
  reference_asset_url: string;
  source_width: number;
  source_height: number;
  version: number;
  regions: Region[];
  categories: Category[];
}

export interface ProfileSummary {
  id: string;
  name: string;
  reference_asset_url: string;
  source_width: number;
  source_height: number;
  region_count: number;
  category_count: number;
  created_at: string;
  active: boolean;
}

// --- materials ------------------------------------------------------------

export interface CreateMaterialRequest {
  local_path: string;
}

export interface Material {
  id: string;
  basename: string;
  size_bytes: number;
  duration_ms: number;
  width: number;
  height: number;
  fingerprint: string;
  available: boolean;
  created_at: string;
}

// --- runs -----------------------------------------------------------------

export interface CreateRunRequest {
  profile_id: string;
  video_id: string;
  interval_ms?: number;
  /** An engine id from `Health.ocr_engines`; absent means the default engine. */
  ocr_engine?: string;
  /** Overrides only this run; saved profile values stay unchanged. */
  region_text_layouts?: Record<string, string>;
}

export interface VersionedMutationRequest {
  expected_version: number;
}

export interface OcrProvenance {
  engine_id: string;
  engine_version: string;
  runtime_sha256: string;
  model_sha256: string;
  config_hash: string;
  experimental: boolean;
  quality_gate: string;
  language: string;
  page_segmentation_mode: number;
}

export interface RegionOcrSnapshot {
  region_id: string;
  region_name: string;
  allowed_chars: string;
  /** What the operator asked for, in no engine's words. */
  text_layout: string;
  /** The engine's own setting for it, as the run recorded it. */
  page_segmentation_mode: number;
  uses_profile_fallback: boolean;
  provenance: OcrProvenance;
}

export interface OcrFallback {
  config_hash: string;
  page_segmentation_mode: number;
}

export interface PipelineRun {
  id: string;
  profile_id: string;
  video_id: string;
  interval_ms: number;
  status: RunStatus;
  error_code: string | null;
  last_heartbeat_at: string | null;
  attempt: number;
  total_frames: number;
  completed_frames: number;
  current_stage: string | null;
  current_frame_index: number | null;
  version: number;
  review_revision: number;
  ocr_engine: string;
  ocr_engine_version: string;
  ocr_runtime_sha256: string;
  ocr_model_sha256: string;
  ocr_language: string;
  ocr_fallback: OcrFallback | null;
  experimental: boolean;
  quality_gate: string;
  warning: string;
  ocr_regions: RegionOcrSnapshot[];
}

export interface RunSummary {
  id: string;
  profile_id: string;
  profile_name: string;
  interval_ms: number;
  status: RunStatus;
  total_frames: number;
  review_counts: {
    pending: number;
    accepted: number;
    rejected: number;
    total: number;
  };
  annotation_counts: {
    proposed: number;
    accepted: number;
    deleted: number;
  };
  exported: boolean;
  created_at: string;
  /** Optimistic lock for `DELETE /runs/{id}` (FE-031). */
  version: number;
}

export interface ListRunsQuery {
  page?: number;
  /** Backend caps this at 100. */
  page_size?: number;
}

export interface FrameSummary {
  id: string;
  frame_index: number;
  timestamp_ms: number;
  stage_status: FrameStage;
  review_status: ReviewStatus;
  width: number | null;
  height: number | null;
  version: number;
  ocr_engine: string;
  experimental: boolean;
  quality_gate: string;
  warning: string;
}

export interface ListFramesQuery {
  review_status?: ReviewStatus;
  page?: number;
  /** Backend caps this at 100. */
  page_size?: number;
}

export interface ListMaterialsQuery {
  page?: number;
  /** Backend caps this at 100. */
  page_size?: number;
}

// --- frames and annotations ----------------------------------------------

export type AnnotationSource = "ocr" | "manual";
export type AnnotationStatus = "proposed" | "accepted" | "deleted";

/**
 * Geometry is flat on the response — `x`/`y`/`width`/`height` — while requests
 * nest it under `bbox`. See `backend/app/api/annotations.py`.
 */
export interface Annotation {
  id: string;
  category_id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** `null` for manual boxes: a hand-drawn box has no OCR confidence. */
  confidence: number | null;
  source: AnnotationSource;
  observation_id: string | null;
  status: AnnotationStatus;
  version: number;
}

export interface FrameDetail {
  id: string;
  run_id: string;
  frame_index: number;
  timestamp_ms: number;
  stage_status: FrameStage;
  review_status: ReviewStatus;
  width: number;
  height: number;
  version: number;
  review_revision: number;
  annotations: Annotation[];
}

export interface CreateAnnotationRequest {
  category_id: string;
  bbox: BBox;
  expected_version: number;
}

export type CopyPreviousScope = "game" | "character" | "category" | "categories";

/**
 * `categories` carries an arbitrary subset of classes in a single request. It
 * exists so that a subset selected in the picker stays one transaction: a copy
 * is all-or-nothing, and a sequence of per-class requests could not promise
 * that.
 */
export interface CopyPreviousAnnotationsRequest {
  scope: CopyPreviousScope;
  category_id?: string;
  category_ids?: readonly string[];
  expected_version: number;
}

export interface CopyPreviousAnnotationsResult {
  copied: number;
  replaced: number;
  frame_version: number;
}

/** The same copy repeated on every pending frame of the run. */
export interface CopyPreviousToPendingResult {
  /** Pending frames that received the copy. */
  frames: number;
  copied: number;
  replaced: number;
  /** Pending frames left alone because a source box does not fit inside them. */
  skipped: number;
  frame_version: number;
}

export interface PreviousFrameClass {
  category_id: string;
  count: number;
}

/**
 * What a copy from the previous frame would find, read before anything is
 * written, so the picker can offer only classes the copy can actually deliver.
 *
 * `previous_frame_id === null` means this frame has no predecessor in its run.
 * A non-null id with an empty `classes` means the predecessor exists and
 * carries no annotations. Two distinct answers on purpose: the panel has to say
 * two different things, and the frontend cannot work either of them out on its
 * own — its frame list is filtered by review status, so it does not know the
 * run's real temporal neighbour.
 */
export interface PreviousFrameClasses {
  previous_frame_id: string | null;
  previous_frame_index: number | null;
  classes: readonly PreviousFrameClass[];
}

/**
 * At least one of `category_id` or `bbox` must be present; an empty patch is
 * rejected with `400 empty_patch`.
 */
export interface UpdateAnnotationRequest {
  category_id?: string;
  bbox?: BBox;
  expected_version: number;
}

export type ReviewDecision = "accept" | "reject" | "reopen";

export interface ReviewFrameRequest {
  decision: ReviewDecision;
  expected_version: number;
}

// --- dashboard ------------------------------------------------------------

export interface DashboardProject {
  id: string;
  name: string;
}

/**
 * A summary, not the whole profile: regions and categories stay on
 * `GET /profiles/current`. `backend/app/api/dashboard.py` builds this shape.
 */
export interface DashboardProfile {
  id: string;
  name: string;
  source_width: number;
  source_height: number;
  version: number;
  reference_asset_url: string;
}

/**
 * Rows that exist in `frames` for the active run, grouped by `review_status`.
 * `total` is the sum of the three, so it counts frames the backend has
 * created — it is *not* `PipelineRun.total_frames`, which is how many frames
 * the run plans to produce (TECH_PLAN §5, TK-008).
 */
export interface FrameCounts {
  pending: number;
  accepted: number;
  rejected: number;
  total: number;
}

/**
 * `GET /dashboard`. `project`, `profile` and `run` are independently nullable:
 * an empty install answers `200` with three nulls, which is a valid initial
 * state rather than an error.
 *
 * `run` is byte-identical to `GET /runs/{id}` and `system` to `GET /health`,
 * both rendered by the same backend functions, so the OCR warning reaches this
 * screen in exactly the form the run screen sees.
 *
 * The run carried here is "active" by the backend's state machine, where only
 * `completed` is terminal — a `failed` or `cancelled` run is unfinished work
 * and still appears, with its `error_code`. That is a different question from
 * `TERMINAL_RUN_STATUSES`, which decides when polling stops.
 */
export interface Dashboard {
  project: DashboardProject | null;
  profile: DashboardProfile | null;
  run: PipelineRun | null;
  frame_counts: FrameCounts;
  system: Health;
}

// --- exports --------------------------------------------------------------

export type ExportStatus = "running" | "completed" | "failed";

export type ExportFormat = "coco" | "roboflow_coco";

export interface ExportSplitRatios {
  train: number;
  valid: number;
  test: number;
}

export interface ExportSplitManifest {
  annotation_count: number;
  annotations: string;
  frame_count: number;
  images: string;
}

export interface ExportManifest {
  annotation_sources: {
    manual: number;
    ocr: number;
  };
  annotations?: string;
  exported_at: string;
  format?: "roboflow_coco";
  images?: string;
  input_revision: number;
  profile_id: string;
  run_id: string;
  schema: string;
  seed?: number;
  split_ratios?: ExportSplitRatios;
  splits?: Record<"train" | "valid" | "test", ExportSplitManifest>;
}

export interface CreateExportRequest {
  run_id: string;
  format?: ExportFormat;
  split?: ExportSplitRatios;
  seed?: number;
}

export interface Export {
  id: string;
  run_id: string;
  status: ExportStatus;
  input_revision: number;
  /**
   * Failure reason of a finished export, not an HTTP envelope code. Carries
   * `export_revision_conflict`, `export_source_missing` and
   * `export_process_interrupted`.
   */
  error_code: string | null;
  manifest: ExportManifest | null;
  /** Relative to the workspace; the backend never returns an absolute path. */
  output_relpath: string | null;
}

/** `POST /local-files/pick` (FE-022). */
export type LocalFileKind = "video" | "image";

export interface PickedLocalFile {
  /** Absolute path the user chose, or `null` when the dialog was cancelled. */
  path: string | null;
}
