import { useQuery } from "@tanstack/react-query";

import {
  exportPollInterval,
  getExport,
  getLatestExport,
  getRun,
  listRunExports,
  queryKeys,
  RUN_POLL_INTERVAL_MS,
} from "../../api";

/** FE-048: the run's export history; polls while one of them still runs. */
export function useRunExports(runId: string | null) {
  return useQuery({
    enabled: runId !== null,
    queryKey: runId === null ? queryKeys.exports() : queryKeys.runExports(runId),
    queryFn: async ({ signal }) => {
      if (runId === null) {
        throw new Error("run_id is required when the export history query is enabled");
      }
      const items = await listRunExports(runId, signal);
      if (!Array.isArray(items)) {
        throw new Error("The export history is not a list.");
      }
      return items;
    },
    refetchInterval: (query) =>
      query.state.data?.some((item) => exportPollInterval(item.status) !== false) === true
        ? RUN_POLL_INTERVAL_MS
        : false,
  });
}

export function useLatestExport(runId: string | null) {
  return useQuery({
    enabled: runId !== null,
    queryKey: runId === null ? queryKeys.exports() : queryKeys.latestExport(runId),
    queryFn: ({ signal }) => {
      if (runId === null) {
        throw new Error("run_id is required when the latest export query is enabled");
      }
      return getLatestExport(runId, signal);
    },
  });
}

export function useTrackedExport(exportId: string | null) {
  return useQuery({
    enabled: exportId !== null,
    queryKey: exportId === null ? queryKeys.exports() : queryKeys.export(exportId),
    queryFn: ({ signal }) => {
      if (exportId === null) {
        throw new Error("export_id is required when the export query is enabled");
      }
      return getExport(exportId, signal);
    },
    refetchInterval: (query) => exportPollInterval(query.state.data?.status),
  });
}

export function useTrackedRun(runId: string | null) {
  return useQuery({
    enabled: runId !== null,
    queryKey: runId === null ? queryKeys.runs() : queryKeys.run(runId),
    queryFn: ({ signal }) => {
      if (runId === null) {
        throw new Error("run_id is required when the run query is enabled");
      }
      return getRun(runId, signal);
    },
  });
}
