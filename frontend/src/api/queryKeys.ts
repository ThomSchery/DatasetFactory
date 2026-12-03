import type { QueryClient } from "@tanstack/react-query";

import type { ListFramesQuery, ListMaterialsQuery, ListRunsQuery } from "./types";

/*
 * Every query key and every post-mutation invalidation in one module (FE-001-F1
 * §Logika.3). A feature that adds a query adds its key here rather than
 * spelling an array literal at the call site, so invalidation stays derivable
 * from one file.
 *
 * There are no optimistic updates for dataset data (FE-06): a mutation settles,
 * the affected keys are invalidated, and the refetched backend state is what
 * the user sees.
 */

export const queryKeys = {
  health: () => ["health"] as const,
  dashboard: () => ["dashboard"] as const,

  profiles: () => ["profiles"] as const,
  currentProfile: () => ["profiles", "current"] as const,
  profile: (profileId: string) => ["profiles", "detail", profileId] as const,

  materials: () => ["materials"] as const,
  materialList: (query: ListMaterialsQuery = {}) => ["materials", "list", query] as const,

  runs: () => ["runs"] as const,
  runList: (query: ListRunsQuery = {}) => ["runs", "list", query] as const,
  run: (runId: string) => ["runs", runId] as const,
  runFrames: (runId: string, query: ListFramesQuery = {}) =>
    ["runs", runId, "frames", query] as const,

  frames: () => ["frames"] as const,
  frame: (frameId: string) => ["frames", frameId] as const,
  // Deliberately under `frame(frameId)`, so the one invalidation an annotation
  // mutation already performs also refreshes what a copy from the previous
  // frame would find. Navigating to another frame uses a different key and
  // refetches on mount, so no event has to name this key on its own.
  framePreviousClasses: (frameId: string) => ["frames", frameId, "previous-classes"] as const,

  exports: () => ["exports"] as const,
  export: (exportId: string) => ["exports", exportId] as const,
  latestExport: (runId: string) => ["exports", "latest", runId] as const,
  // FE-048: under `exports()`, so every export event refreshes the history too.
  runExports: (runId: string) => ["exports", "run", runId] as const,
} as const;

/**
 * What changed on the backend. Named after the mutation, not after the keys —
 * the mapping from event to keys is this module's job.
 */
export type MutationEvent =
  | { type: "profile-created" }
  | { type: "profile-category-created"; profileId: string }
  | { type: "profile-category-renamed"; profileId: string }
  | { type: "profile-region-added"; profileId: string }
  | { type: "profile-region-ocr-updated"; profileId: string }
  | { type: "profile-definition-saved"; profileId: string }
  | { type: "profile-selected" }
  | { type: "material-imported" }
  | { type: "run-created" }
  | { type: "run-transitioned"; runId: string }
  | { type: "run-deleted"; runId: string }
  | { type: "annotation-changed"; frameId: string; runId?: string }
  | { type: "frames-reviewed"; runId: string }
  | { type: "frame-reviewed"; frameId: string; runId?: string }
  | { type: "pending-frames-annotated"; runId: string }
  | { type: "export-started" }
  | { type: "export-finished"; exportId: string };

function keysFor(event: MutationEvent): readonly (readonly unknown[])[] {
  switch (event.type) {
    case "profile-created":
      return [queryKeys.profiles(), queryKeys.dashboard()];
    case "profile-category-created":
    case "profile-category-renamed":
    case "profile-region-added":
    case "profile-region-ocr-updated":
    case "profile-definition-saved":
      // The base key is a deliberate prefix for the list, current shortcut
      // and every historical detail. One invalidation refreshes whichever of
      // those views are mounted without scheduling duplicate detail refetches.
      // A new region also moves `region_count` in the summary list, which the
      // same prefix covers.
      return [queryKeys.profiles()];
    case "profile-selected":
      return [queryKeys.profiles(), queryKeys.dashboard()];
    case "material-imported":
      return [queryKeys.materials()];
    case "run-created":
      // The new run becomes the dashboard's active run straight away.
      return [queryKeys.runs(), queryKeys.dashboard()];
    case "run-transitioned":
      // A transition moves the run's own version and can change its frames.
      return [queryKeys.run(event.runId), queryKeys.dashboard()];
    case "run-deleted":
      // The run leaves the list, may have been the dashboard's unfinished run,
      // and takes its exports with it. `runs()` is also the prefix of its detail
      // and frame keys.
      return [queryKeys.runs(), queryKeys.dashboard(), queryKeys.exports()];
    case "annotation-changed":
      // Annotating bumps the frame aggregate and the run's `review_revision`,
      // which the frame list reads back through its summaries.
      return event.runId === undefined
        ? [queryKeys.frame(event.frameId)]
        : [queryKeys.frame(event.frameId), queryKeys.run(event.runId)];
    case "frames-reviewed":
      return [queryKeys.frames(), queryKeys.run(event.runId), queryKeys.dashboard()];
    case "frame-reviewed":
      // A review decision moves the frame between the three `frame_counts`
      // buckets the dashboard groups by `review_status`.
      return event.runId === undefined
        ? [queryKeys.frame(event.frameId), queryKeys.dashboard()]
        : [queryKeys.frame(event.frameId), queryKeys.run(event.runId), queryKeys.dashboard()];
    case "pending-frames-annotated":
      // A repeat onto every pending frame touches frames other than the one on
      // screen, and what their successors would copy, so every frame read goes.
      return [queryKeys.frames(), queryKeys.run(event.runId)];
    case "export-started":
      return [queryKeys.exports()];
    case "export-finished":
      // A finished export freezes; the run itself is untouched by it.
      return [queryKeys.exports(), queryKeys.export(event.exportId)];
  }
}

/** Query keys an event invalidates. Exported so tests can assert the mapping. */
export function invalidationKeys(event: MutationEvent): readonly (readonly unknown[])[] {
  return keysFor(event);
}

/** Invalidates everything an event touches. Returns once refetches are queued. */
export async function invalidateFor(
  queryClient: QueryClient,
  event: MutationEvent,
): Promise<void> {
  await Promise.all(
    keysFor(event).map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}
