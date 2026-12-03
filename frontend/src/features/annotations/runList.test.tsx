import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  errorEnvelope,
  exportFixture,
  framePageFixture,
  profileFixture,
  runFixture,
  runSummaryFixture,
} from "../../test/fixtures";
import { RUN_POLL_INTERVAL_MS } from "../../api";
import type { RunSummary } from "../../api";
import { renderApp, stubFetch } from "../../test/harness";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("shows persisted review progress and distinguishes a completed export", async () => {
  stubFetch((url) => {
    if (url.includes("/runs?")) {
      return {
        status: 200,
        body: {
          items: [
            runSummaryFixture(),
            runSummaryFixture({
              id: "run-2",
              profile_name: "Arena",
              status: "completed",
              exported: true,
              review_counts: { pending: 0, accepted: 25, rejected: 0, total: 25 },
              annotation_counts: { proposed: 0, accepted: 120, deleted: 0 },
            }),
          ],
          page: 1,
          page_size: 20,
          total: 2,
        },
      };
    }
    return { status: 404, body: {} };
  });

  renderApp(["/annotations"]);

  const quake = (await screen.findByText("Quake Champions")).closest("li");
  expect(quake).not.toBeNull();
  // FE-046: the counts are label/value pairs on the run tile.
  expect(
    within(quake as HTMLElement).getByText("Rejected").closest(".df-data-list__item"),
  ).toHaveTextContent("Rejected3");
  expect(within(quake as HTMLElement).getByText("Pending annotations")).toBeInTheDocument();
  expect(within(quake as HTMLElement).getByText("120")).toBeInTheDocument();
  expect(within(quake as HTMLElement).getByRole("progressbar")).toHaveAttribute("value", "3");
  expect(within(quake as HTMLElement).queryByText("Exported")).toBeNull();

  const exported = screen.getByText("Arena").closest("li");
  expect(exported).not.toBeNull();
  expect(within(exported as HTMLElement).getByText("Completed")).toBeInTheDocument();
  expect(within(exported as HTMLElement).getByText("Exported")).toBeInTheDocument();
});

it("opens the existing annotation deep-link for the selected run", async () => {
  const user = userEvent.setup();
  stubFetch((url) => {
    if (url.includes("/runs?")) {
      return {
        status: 200,
        body: { items: [runSummaryFixture()], page: 1, page_size: 20, total: 1 },
      };
    }
    if (url.endsWith("/runs/run-1")) {
      return { status: 200, body: runFixture({ id: "run-1", status: "review_ready" }) };
    }
    if (url.includes("/runs/run-1/frames?")) {
      return { status: 200, body: framePageFixture({ items: [], total: 0 }) };
    }
    if (url.endsWith("/profiles/profile-1")) {
      return { status: 200, body: profileFixture() };
    }
    return { status: 404, body: {} };
  });

  const app = renderApp(["/annotations"]);
  await user.click(await screen.findByRole("button", { name: "Open review" }));

  expect(app.router.state.location.pathname).toBe("/annotations/run-1");
  expect(
    await screen.findByRole("group", { name: "Frame status filter" }),
  ).toBeInTheDocument();
});

describe("exporting accepted frames to COCO from the run list", () => {
  it("keeps the export off until the run has an accepted frame", async () => {
    stubFetch((url) =>
      url.includes("/runs?")
        ? {
            status: 200,
            body: { items: [runSummaryFixture()], page: 1, page_size: 20, total: 1 },
          }
        : { status: 404, body: {} },
    );

    renderApp(["/annotations"]);

    const button = await screen.findByRole("button", { name: "Export to COCO, run run-1" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("title", "Accept at least one frame to export it.");
  });

  it("starts a COCO export of the run and follows it on the Exports screen", async () => {
    const user = userEvent.setup();
    const accepted = runSummaryFixture({
      review_counts: { pending: 0, accepted: 24, rejected: 1, total: 25 },
    });
    const fetchSpy = stubFetch((url, init) => {
      if (url.endsWith("/api/v1/exports") && init?.method === "POST") {
        return { status: 202, body: exportFixture() };
      }
      if (url.endsWith("/api/v1/exports/export-1")) {
        return { status: 200, body: exportFixture() };
      }
      if (url.endsWith("/runs/run-1")) {
        return { status: 200, body: runFixture({ id: "run-1", status: "review_ready" }) };
      }
      if (url.includes("/runs?")) {
        return { status: 200, body: { items: [accepted], page: 1, page_size: 20, total: 1 } };
      }
      return { status: 404, body: {} };
    });

    const app = renderApp(["/annotations"]);
    const button = await screen.findByRole("button", { name: "Export to COCO, run run-1" });
    expect(button).toHaveAttribute("title", "Export the 24 accepted frames as COCO.");
    await user.click(button);

    await waitFor(() => {
      expect(app.router.state.location.pathname).toBe("/exports");
    });
    expect(app.router.state.location.search).toBe("?export_id=export-1");
    const posts = fetchSpy.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts).toHaveLength(1);
    expect(JSON.parse(String(posts[0]?.[1]?.body))).toEqual({ run_id: "run-1", format: "coco" });
  });

  it("keeps a refused export on the run's card with the reason", async () => {
    const user = userEvent.setup();
    stubFetch((url, init) => {
      if (url.endsWith("/api/v1/exports") && init?.method === "POST") {
        return { status: 409, body: errorEnvelope("export_running") };
      }
      if (url.includes("/runs?")) {
        return {
          status: 200,
          body: {
            items: [
              runSummaryFixture({
                review_counts: { pending: 0, accepted: 24, rejected: 1, total: 25 },
              }),
            ],
            page: 1,
            page_size: 20,
            total: 1,
          },
        };
      }
      return { status: 404, body: {} };
    });

    const app = renderApp(["/annotations"]);
    await user.click(await screen.findByRole("button", { name: "Export to COCO, run run-1" }));

    const card = screen.getByText("Quake Champions").closest("li") as HTMLElement;
    expect(await within(card).findByRole("alert")).toHaveTextContent("Code: export_running.");
    expect(app.router.state.location.pathname).toBe("/annotations");
  });
});

describe("deleting a run (FE-031)", () => {
  function stubRuns(
    onDelete: (url: string) => { status: number; body?: unknown },
    items = [runSummaryFixture()],
  ) {
    let listed = items;
    return stubFetch((url, init) => {
      if (init?.method === "DELETE") {
        const response = onDelete(url);
        if (response.status === 204) {
          listed = listed.filter((run) => !url.includes(`/runs/${run.id}?`));
        }
        return response;
      }
      if (url.includes("/runs?")) {
        return {
          status: 200,
          body: { items: listed, page: 1, page_size: 20, total: listed.length },
        };
      }
      return { status: 404, body: {} };
    });
  }

  it("asks first, sends the run's version and drops the run from the list", async () => {
    const user = userEvent.setup();
    const fetchSpy = stubRuns(() => ({ status: 204 }));

    renderApp(["/annotations"]);
    await user.click(await screen.findByRole("button", { name: "Delete run run-1" }));

    const dialog = screen.getByRole("dialog", { name: "Delete run" });
    expect(dialog).toHaveAccessibleDescription(
      "Run run-1 of Quake Champions is removed for good, with its 25 frames, their annotations and its exports. The video and the profile stay.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Delete run" }));

    expect(await screen.findByText("No runs yet")).toBeInTheDocument();
    const deletes = fetchSpy.mock.calls.filter(([, init]) => init?.method === "DELETE");
    expect(deletes).toHaveLength(1);
    expect(String(deletes[0]?.[0])).toContain("/runs/run-1?expected_version=3");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sends nothing when the dialog is cancelled", async () => {
    const user = userEvent.setup();
    const fetchSpy = stubRuns(() => ({ status: 204 }));

    renderApp(["/annotations"]);
    await user.click(await screen.findByRole("button", { name: "Delete run run-1" }));
    await user.click(
      within(screen.getByRole("dialog", { name: "Delete run" })).getByRole("button", {
        name: "Cancel",
      }),
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fetchSpy.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
    expect(screen.getByText("Quake Champions")).toBeInTheDocument();
  });

  it("keeps a refused delete in the dialog with the reason", async () => {
    const user = userEvent.setup();
    stubRuns(() => ({ status: 409, body: errorEnvelope("export_running") }));

    renderApp(["/annotations"]);
    await user.click(await screen.findByRole("button", { name: "Delete run run-1" }));
    const dialog = screen.getByRole("dialog", { name: "Delete run" });
    await user.click(within(dialog).getByRole("button", { name: "Delete run" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "An export of this run is already running. Wait for it to finish, then try again.",
    );
    expect(screen.getByText("Quake Champions")).toBeInTheDocument();
  });

  it("offers deletion once a processing run stops, without a reload", async () => {
    let status: RunSummary["status"] = "running";
    stubFetch((url) => {
      if (url.includes("/runs?")) {
        return {
          status: 200,
          body: {
            items: [runSummaryFixture({ status })],
            page: 1,
            page_size: 20,
            total: 1,
          },
        };
      }
      return { status: 404, body: {} };
    });

    renderApp(["/annotations"]);

    const button = await screen.findByRole("button", { name: "Delete run run-1" });
    expect(button).toBeDisabled();
    status = "review_ready";
    await waitFor(
      () => {
        expect(screen.getByRole("button", { name: "Delete run run-1" })).toBeEnabled();
      },
      { timeout: RUN_POLL_INTERVAL_MS + 2000 },
    );
  });
});

describe("FE-048 viewing the exports already made", () => {
  it("offers View exports only on an exported run and opens its history before choosing a result", async () => {
    const user = userEvent.setup();
    const older = exportFixture({ id: "export-0", input_revision: 3, run_id: "run-2" });
    const newest = exportFixture({ id: "export-1", run_id: "run-2" });
    stubFetch((url) => {
      if (url.includes("/api/v1/exports/latest?run_id=run-2")) {
        return { status: 200, body: newest };
      }
      if (url.includes("/api/v1/exports?run_id=run-2")) {
        return { status: 200, body: [newest, older] };
      }
      if (url.endsWith("/api/v1/exports/export-1")) {
        return { status: 200, body: newest };
      }
      if (url.endsWith("/api/v1/exports/export-0")) {
        return { status: 200, body: older };
      }
      if (url.endsWith("/runs/run-2")) {
        return { status: 200, body: runFixture({ id: "run-2", status: "review_ready" }) };
      }
      if (url.includes("/runs?")) {
        return {
          status: 200,
          body: {
            items: [
              runSummaryFixture(),
              runSummaryFixture({ id: "run-2", profile_name: "Arena", exported: true }),
            ],
            page: 1,
            page_size: 20,
            total: 2,
          },
        };
      }
      return { status: 404, body: {} };
    });

    const app = renderApp(["/annotations"]);
    await screen.findByText("Arena");
    expect(screen.queryByRole("button", { name: "View exports of run run-1" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "View exports of run run-2" }));

    await waitFor(() => {
      expect(app.router.state.location.search).toBe("?run_id=run-2");
    });
    const history = await screen.findByRole("region", { name: "Exports of this run" });
    expect(await within(history).findAllByRole("listitem")).toHaveLength(2);
    expect(within(history).getByRole("button", { name: "Show export export-0" })).toBeEnabled();
    expect(within(history).getByRole("button", { name: "Show export export-1" })).toBeEnabled();

    // An earlier export opens in place.
    await user.click(within(history).getByRole("button", { name: "Show export export-0" }));
    await waitFor(() => {
      expect(app.router.state.location.search).toBe("?export_id=export-0");
    });
    expect(await screen.findByRole("region", { name: "Current export" })).toHaveTextContent(
      "Revision 3",
    );
    await user.click(screen.getByRole("button", { name: "Back to exports" }));
    await user.click(await screen.findByRole("button", { name: "Configure a new export" }));
    expect(await screen.findByRole("button", { name: "Start export" })).toBeEnabled();
    expect(app.router.state.location.search).toBe("?run_id=run-2&view=new");
    await user.click(screen.getByRole("button", { name: "Back to exports" }));
    expect(await screen.findByRole("region", { name: "Exports of this run" })).toBeVisible();

    // FE-049: the history page leads back to the run list.
    await user.click(screen.getByRole("button", { name: "Back to runs" }));
    await waitFor(() => {
      expect(app.router.state.location.pathname).toBe("/annotations");
    });
    expect(await screen.findByText("Arena")).toBeVisible();
  });
});
