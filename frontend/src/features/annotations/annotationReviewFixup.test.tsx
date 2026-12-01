import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FrameDetail, FrameSummary, Page, PipelineRun } from "../../api";
import {
  annotationFixture,
  dashboardFixture,
  errorEnvelope,
  frameDetailFixture,
  framePageFixture,
  frameSummaryFixture,
  profileFixture,
  runFixture,
} from "../../test/fixtures";
import { renderApp, stubFetch, type StubbedResponse } from "../../test/harness";

/** FE-022: ← n/N → — the counter opens the frame picker. */
function frameCounter(): HTMLElement {
  return screen.getByRole("button", { name: /choose a frame/ });
}

async function chooseFrame(user: ReturnType<typeof userEvent.setup>, frameId: string) {
  await user.click(frameCounter());
  const option = document.querySelector(`[data-option-id="${frameId}"]`);
  if (!(option instanceof HTMLElement)) {
    throw new Error(`Frame option ${frameId} is missing`);
  }
  await user.click(option);
}

const PROFILE = profileFixture({
  id: "profile-history",
  categories: [
    { id: "category-1", kind: "character", name: "7" },
    { id: "category-2", kind: "game", name: "health" },
  ],
});

interface ReviewGetOptions {
  frame?: FrameDetail | ((frameId: string) => FrameDetail);
  frames?: Page<FrameSummary> | ((url: string) => Page<FrameSummary>);
  profile?: typeof PROFILE;
  run?: PipelineRun;
}

function reviewGet(options: ReviewGetOptions = {}) {
  const run = options.run ?? runFixture({ id: "run-1", profile_id: PROFILE.id });
  const profile = options.profile ?? PROFILE;
  return (url: string): StubbedResponse | undefined => {
    if (url === "/api/v1/runs/run-1") {
      return { body: run, status: 200 };
    }
    if (url === `/api/v1/profiles/${run.profile_id}`) {
      return { body: profile, status: 200 };
    }
    if (url.startsWith("/api/v1/runs/run-1/frames?")) {
      const frames =
        typeof options.frames === "function"
          ? options.frames(url)
          : (options.frames ?? framePageFixture());
      return { body: frames, status: 200 };
    }
    // Ahead of the frame-detail branch below, which would otherwise answer this
    // path with a frame body (FE-017 C).
    if (url.endsWith("/annotations/previous-classes")) {
      return {
        body: {
          classes: profile.categories.map((category) => ({
            category_id: category.id,
            count: 1,
          })),
          previous_frame_id: "frame-previous",
          previous_frame_index: 16,
        },
        status: 200,
      };
    }
    if (url.startsWith("/api/v1/frames/") && !url.endsWith("/image")) {
      const frameId = url.slice("/api/v1/frames/".length);
      const frame =
        typeof options.frame === "function"
          ? options.frame(frameId)
          : (options.frame ?? frameDetailFixture({ id: frameId }));
      return { body: frame, status: 200 };
    }
    if (url === "/api/v1/dashboard") {
      return { body: dashboardFixture({ profile }), status: 200 };
    }
    return undefined;
  };
}

function requireResponse(response: StubbedResponse | undefined, url: string): StubbedResponse {
  if (response === undefined) {
    throw new Error(`Nieobsłużone żądanie testowe: ${url}`);
  }
  return response;
}

function overlayOptions(): HTMLElement[] {
  return within(screen.getByRole("listbox", { name: "Annotation boxes on the frame" })).getAllByRole(
    "option",
  );
}

function layOut(surface: Element): void {
  vi.spyOn(surface, "getBoundingClientRect").mockReturnValue({
    bottom: 100,
    height: 100,
    left: 0,
    right: 100,
    top: 0,
    width: 100,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("FE-001-F4-FIX1 interaction regressions", () => {
  it("draws a fresh draft after selecting B and never patches the prior annotation", async () => {
    const user = userEvent.setup();
    const second = annotationFixture({ id: "ann-2", category_id: "category-2", x: 400 });
    const get = reviewGet({
      frame: frameDetailFixture({ annotations: [annotationFixture(), second] }),
    });
    const fetchSpy = stubFetch((url, init) => {
      if (init?.method === "POST" && url.endsWith("/annotations")) {
        return { body: errorEnvelope("version_conflict"), status: 409 };
      }
      return requireResponse(get(url), url);
    });
    renderApp(["/annotations/run-1"]);

    await screen.findByRole("listbox", { name: "Annotation boxes on the frame" });
    await user.click(screen.getByRole("button", { name: "Class 7, 1 annotations" }));
    expect(screen.queryByRole("button", { name: "Przerysuj bbox" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Class health, 1 annotations" }));

    const surface = screen.getByRole("listbox", { name: "Annotation boxes on the frame" });
    layOut(surface);
    fireEvent.pointerDown(surface, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(surface, { clientX: 30, clientY: 30, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 30, clientY: 30, pointerId: 1 });

    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(
          ([url, init]) =>
            (url === "/api/v1/annotations/ann-1" || url === "/api/v1/annotations/ann-2") &&
            init?.method === "PATCH",
        ),
      ).toBe(false);
      expect(screen.getByRole("dialog", { name: "Choose a class for the new box" })).toBeVisible();
      expect(
        fetchSpy.mock.calls.some(
          ([url, init]) =>
            url === "/api/v1/frames/frame-1/annotations" && init?.method === "POST",
        ),
      ).toBe(false);
    });
  });

  it("keeps unresolved bbox IDs after one success and after a later 409", async () => {
    const user = userEvent.setup();
    const second = annotationFixture({ id: "ann-2", category_id: "category-2", x: 400 });
    const get = reviewGet({
      frame: frameDetailFixture({ annotations: [annotationFixture(), second] }),
    });
    let patchCount = 0;
    stubFetch((url, init) => {
      if (init?.method === "POST" && url.endsWith("/review")) {
        return {
          body: errorEnvelope("bbox_invalid", "Niepoprawny bbox.", {
            annotation_ids: ["ann-1", "ann-2"],
          }),
          status: 400,
        };
      }
      if (init?.method === "PATCH") {
        patchCount += 1;
        return patchCount === 1
          ? { body: annotationFixture({ version: 4 }), status: 200 }
          : { body: errorEnvelope("version_conflict"), status: 409 };
      }
      return requireResponse(get(url), url);
    });
    renderApp(["/annotations/run-1"]);

    await user.click(await screen.findByRole("button", { name: "Accept frame" }));
    await waitFor(() => {
      expect(overlayOptions()[0]).toHaveClass("df-region-overlay__shape--error");
      expect(overlayOptions()[1]).toHaveClass("df-region-overlay__shape--error");
    });

    const classButton = screen.getByRole("button", { name: "Class 7, 1 annotations" });
    await user.click(classButton);
    classButton.focus();
    await user.keyboard("{ArrowRight}{Enter}");
    await waitFor(() => {
      expect(overlayOptions()[0]).not.toHaveClass("df-region-overlay__shape--error");
      expect(overlayOptions()[1]).toHaveClass("df-region-overlay__shape--error");
    });

    classButton.focus();
    await user.keyboard("{ArrowRight}{Enter}");
    expect(await screen.findByText(/Code: version_conflict/)).toBeInTheDocument();
    expect(overlayOptions()[1]).toHaveClass("df-region-overlay__shape--error");
  });

  it("loads the exact historical profile after the run resolves", async () => {
    const user = userEvent.setup();
    const get = reviewGet();
    const fetchSpy = stubFetch((url) => requireResponse(get(url), url));
    renderApp(["/annotations/run-1"]);

    expect(
      await screen.findByRole("listbox", { name: "Annotation boxes on the frame" }),
    ).toBeInTheDocument();
    expect(
      fetchSpy.mock.calls.some(([url]) => url === `/api/v1/profiles/${PROFILE.id}`),
    ).toBe(true);
    expect(fetchSpy.mock.calls.some(([url]) => url === "/api/v1/profiles/current")).toBe(false);
    // FE-017 C put the source's occurrence count on the row, so it is part of
    // the option's accessible name. FE-041: the Repeat list opens on demand.
    await user.click(
      await screen.findByRole("button", {
        name: "Expand list Classes of the previous frame and their counts",
      }),
    );
    expect(await screen.findByRole("checkbox", { name: "health 1" })).toBeVisible();
  });

  it("shows central profile_not_found copy for a missing run profile", async () => {
    const get = reviewGet();
    stubFetch((url) => {
      if (url === `/api/v1/profiles/${PROFILE.id}`) {
        return { body: errorEnvelope("profile_not_found"), status: 404 };
      }
      return requireResponse(get(url), url);
    });
    renderApp(["/annotations/run-1"]);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Profile not found");
    expect(alert).toHaveTextContent("Code: profile_not_found");
  });

  it("aggregates every backend page into the frame dropdown", async () => {
    const user = userEvent.setup();
    const firstSummary = frameSummaryFixture({ id: "frame-page-1", frame_index: 1 });
    const lastSummary = frameSummaryFixture({ id: "frame-page-101", frame_index: 101 });
    const requestedPages: string[] = [];
    const get = reviewGet({
      frame: (frameId) =>
        frameDetailFixture({ frame_index: frameId === "frame-page-101" ? 101 : 1, id: frameId }),
      frames: (url) => {
        const query = new URL(url, "http://datasetfactory.test").searchParams;
        if (query.get("page_size") === "1") {
          return framePageFixture({ items: [], page_size: 1, total: 101 });
        }
        requestedPages.push(query.get("page") ?? "");
        return query.get("page") === "2"
          ? framePageFixture({ items: [lastSummary], page: 2, page_size: 100, total: 101 })
          : framePageFixture({ items: [firstSummary], page: 1, page_size: 100, total: 101 });
      },
    });
    stubFetch((url) => requireResponse(get(url), url));
    renderApp(["/annotations/run-1"]);

    await screen.findByRole("img", { name: "Frame 1 of run run-1" });
    await user.click(frameCounter());
    expect(
      within(screen.getByRole("listbox", { name: "Frames of this run" })).getAllByRole("option"),
    ).toHaveLength(2);
    expect(requestedPages).toEqual(["1", "2"]);
    await user.click(screen.getByRole("option", { name: /^Frame 101 / }));

    expect(await screen.findByRole("img", { name: "Frame 101 of run run-1" })).toBeVisible();
  });

  it("serializes the whole run screen while a write is pending", async () => {
    const user = userEvent.setup();
    const second = frameSummaryFixture({ id: "frame-2", frame_index: 18 });
    const frames = framePageFixture({
      items: [frameSummaryFixture(), second],
      total: 2,
    });
    const get = reviewGet({
      frame: (frameId) => frameDetailFixture({ id: frameId }),
      frames,
    });
    const fetchSpy = stubFetch((url) => requireResponse(get(url), url));
    const original = fetchSpy.getMockImplementation()!;
    let resolveMutation: ((response: Response) => void) | undefined;
    const pending = new Promise<Response>((resolve) => {
      resolveMutation = resolve;
    });
    fetchSpy.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        return pending;
      }
      return original(input, init);
    });
    renderApp(["/annotations/run-1"]);

    await screen.findByRole("listbox", { name: "Annotation boxes on the frame" });
    await user.click(screen.getByRole("button", { name: "Class 7, 1 annotations" }));
    const classField = screen.getByLabelText("Class");
    await user.clear(classField);
    await user.type(classField, "health");
    await user.click(screen.getByRole("option", { name: /^health( current)?$/ }));
    const save = screen.getByRole("button", { name: /^Change class( to .+)?: assign another class to this box$/ });
    await user.click(save);

    expect(save).toHaveAttribute("aria-busy", "true");
    for (const filterButton of within(
      screen.getByRole("group", { name: "Frame status filter" }),
    ).getAllByRole("button")) {
      expect(filterButton).toBeDisabled();
    }
    expect(screen.getByRole("button", { name: "Next frame" })).toBeDisabled();
    const frameSelect = frameCounter();
    expect(frameSelect).toBeDisabled();
    expect(frameSelect).toHaveAttribute("data-frame-id", "frame-1");
    expect(fetchSpy.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1);

    resolveMutation?.(
      new Response(JSON.stringify(annotationFixture({ category_id: "category-2", version: 4 })), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("retries the opaque image request and clears the error after load", async () => {
    const user = userEvent.setup();
    const get = reviewGet();
    stubFetch((url) => requireResponse(get(url), url));
    renderApp(["/annotations/run-1"]);

    const originalImage = await screen.findByRole("img", { name: /Frame 17 of run run-1/ });
    const originalSurface = screen.getByRole("listbox", { name: "Annotation boxes on the frame" });
    expect(originalSurface).toHaveAttribute("viewBox", "0 0 1920 1080");
    fireEvent.error(originalImage);
    expect(await screen.findByText(/Code: frame_image_not_found/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load the image again" }));
    const retryImage = screen.getByRole("img", { name: /Frame 17 of run run-1/ });
    expect(retryImage).not.toBe(originalImage);
    expect(retryImage).toHaveAttribute("src", "/api/v1/frames/frame-1/image?attempt=1");
    fireEvent.load(retryImage);

    expect(screen.queryByText(/Code: frame_image_not_found/)).not.toBeInTheDocument();
    expect(screen.getByRole("listbox", { name: "Annotation boxes on the frame" })).toHaveAttribute(
      "viewBox",
      "0 0 1920 1080",
    );
    expect(screen.getByRole("option", { name: /^7, source OCR:/ })).toBeInTheDocument();
  });

  it("uses the run profile until sampling finishes, then shows the frame and unlocks after OCR", async () => {
    let stage: FrameDetail["stage_status"] = "pending";
    const profile = { ...PROFILE, reference_asset_url: "/api/v1/assets/references/history-image" };
    const get = reviewGet({
      profile,
      run: runFixture({ profile_id: PROFILE.id, status: "running" }),
      frame: () => frameDetailFixture({
        stage_status: stage,
        annotations: stage === "review_pending" ? [annotationFixture()] : [],
      }),
      frames: () => framePageFixture({ items: [frameSummaryFixture({ stage_status: stage })] }),
    });
    stubFetch((url) => requireResponse(get(url), url));
    renderApp(["/annotations/run-1"]);

    const reference = await screen.findByRole("img", { name: /Reference screenshot of profile/ });
    expect(reference).toHaveAttribute("src", profile.reference_asset_url);
    expect(screen.queryByRole("img", { name: /Frame 17 of run/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("listbox", { name: "Annotation boxes on the frame" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Code: frame_image_not_found/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load the image again" })).not.toBeInTheDocument();

    stage = "sampled";
    const sampled = await screen.findByRole("img", { name: /Frame 17 of run run-1/ }, { timeout: 3500 });
    expect(sampled).toHaveAttribute("src", "/api/v1/frames/frame-1/image");
    expect(screen.queryByRole("img", { name: /Reference screenshot/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept frame" })).not.toBeInTheDocument();

    stage = "review_pending";
    expect(await screen.findByRole("button", { name: "Accept frame" }, { timeout: 3500 })).toBeEnabled();
    expect(screen.queryByText(/OCR is still running/)).not.toBeInTheDocument();
  }, 10000);

  it("shows the profile while the first frame is being reserved and picks up new frames automatically", async () => {
    let hasFrame = false;
    const get = reviewGet({
      run: runFixture({ profile_id: PROFILE.id, status: "running" }),
      frames: (url) => {
        const status = new URL(url, "http://datasetfactory.test").searchParams.get("review_status");
        const matches = hasFrame && (status === null || status === "pending");
        return framePageFixture({ items: matches ? [frameSummaryFixture()] : [], total: matches ? 1 : 0 });
      },
    });
    stubFetch((url) => requireResponse(get(url), url));
    renderApp(["/annotations/run-1"]);

    expect(await screen.findByRole("img", { name: /Reference screenshot of profile/ })).toHaveAttribute(
      "src", PROFILE.reference_asset_url,
    );
    expect(screen.getByText(/while the run prepares its first frame/)).toBeInTheDocument();

    hasFrame = true;
    expect(await screen.findByRole("img", { name: /Frame 17 of run run-1/ }, { timeout: 3500 })).toHaveAttribute(
      "src", "/api/v1/frames/frame-1/image",
    );
    expect(screen.queryByText(/while the run prepares its first frame/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pending 1" })).toBeInTheDocument();
  });

  it("does not pretend a pending frame of a stopped run is still being sampled", async () => {
    const get = reviewGet({
      run: runFixture({ profile_id: PROFILE.id, status: "failed" }),
      frame: () => frameDetailFixture({ stage_status: "pending", annotations: [] }),
      frames: () => framePageFixture({ items: [frameSummaryFixture({ stage_status: "pending" })] }),
    });
    stubFetch((url) => requireResponse(get(url), url));
    renderApp(["/annotations/run-1"]);

    expect(await screen.findByRole("img", { name: /Frame 17 of run run-1/ })).toHaveAttribute(
      "src", "/api/v1/frames/frame-1/image",
    );
    expect(screen.queryByRole("img", { name: /Reference screenshot/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/while this frame is being sampled/)).not.toBeInTheDocument();
  });

  it("keeps the empty state for a finished run with no matching frames", async () => {
    const get = reviewGet({
      run: runFixture({ profile_id: PROFILE.id, status: "completed" }),
      frames: framePageFixture({ items: [], total: 0 }),
    });
    stubFetch((url) => requireResponse(get(url), url));
    renderApp(["/annotations/run-1"]);

    expect(await screen.findByText("No frames for this filter")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Reference screenshot/ })).not.toBeInTheDocument();
  });
});

describe("success refetches authoritative versions", () => {
  it("uses the refetched annotation version when retrying after version_conflict", async () => {
    const user = userEvent.setup();
    const oldAnnotation = annotationFixture({ category_id: "category-1", version: 3 });
    const refetchedAnnotation = annotationFixture({ category_id: "category-1", version: 4 });
    const savedAnnotation = annotationFixture({ category_id: "category-2", version: 5 });
    const frameDtos = [
      frameDetailFixture({ annotations: [oldAnnotation] }),
      frameDetailFixture({ annotations: [refetchedAnnotation] }),
      frameDetailFixture({ annotations: [savedAnnotation] }),
    ];
    let frameRead = 0;
    let patchCount = 0;
    const get = reviewGet({
      frame: () => frameDtos[Math.min(frameRead++, frameDtos.length - 1)]!,
    });
    const fetchSpy = stubFetch((url, init) => {
      if (init?.method === "PATCH") {
        patchCount += 1;
        return patchCount === 1
          ? { body: errorEnvelope("version_conflict"), status: 409 }
          : { body: savedAnnotation, status: 200 };
      }
      return requireResponse(get(url), url);
    });
    renderApp(["/annotations/run-1"]);

    await screen.findByRole("listbox", { name: "Annotation boxes on the frame" });
    await user.click(screen.getByRole("button", { name: "Class 7, 1 annotations" }));
    const classField = screen.getByLabelText("Class");
    await user.clear(classField);
    await user.type(classField, "health");
    await user.click(screen.getByRole("option", { name: /^health( current)?$/ }));
    await user.click(screen.getByRole("button", { name: /^Change class( to .+)?: assign another class to this box$/ }));

    const conflict = await screen.findByRole("alert");
    expect(conflict).toHaveTextContent("Code: version_conflict");
    await waitFor(() => {
      expect(frameRead).toBeGreaterThanOrEqual(2);
      expect(screen.getByLabelText("Class")).toBeEnabled();
    });

    await user.clear(screen.getByLabelText("Class"));
    await user.type(screen.getByLabelText("Class"), "health");
    await user.click(screen.getByRole("option", { name: /^health( current)?$/ }));
    await user.click(screen.getByRole("button", { name: /^Change class( to .+)?: assign another class to this box$/ }));

    await waitFor(() => {
      const patchBodies = fetchSpy.mock.calls
        .filter(
          ([url, init]) => url === "/api/v1/annotations/ann-1" && init?.method === "PATCH",
        )
        .map(([, init]) => JSON.parse(String(init?.body)) as unknown);
      expect(patchBodies).toEqual([
        { category_id: "category-2", expected_version: 3 },
        { category_id: "category-2", expected_version: 4 },
      ]);
    });
  });

  it("uses annotation.version + 1 from refetch in the next delete", async () => {
    const user = userEvent.setup();
    const oldAnnotation = annotationFixture({ version: 3 });
    const updatedAnnotation = annotationFixture({ category_id: "category-2", version: 4 });
    const frameDtos = [
      frameDetailFixture({ annotations: [oldAnnotation] }),
      frameDetailFixture({ annotations: [updatedAnnotation] }),
      frameDetailFixture({ annotations: [] }),
    ];
    let frameRead = 0;
    const get = reviewGet({
      frame: () => frameDtos[Math.min(frameRead++, frameDtos.length - 1)]!,
    });
    const fetchSpy = stubFetch((url, init) => {
      if (init?.method === "PATCH") {
        return { body: updatedAnnotation, status: 200 };
      }
      if (init?.method === "DELETE") {
        return { status: 204 };
      }
      return requireResponse(get(url), url);
    });
    renderApp(["/annotations/run-1"]);

    await screen.findByRole("listbox", { name: "Annotation boxes on the frame" });
    await user.click(screen.getByRole("button", { name: "Class 7, 1 annotations" }));
    const classField = screen.getByLabelText("Class");
    await user.clear(classField);
    await user.type(classField, "health");
    await user.click(screen.getByRole("option", { name: /^health( current)?$/ }));
    const save = screen.getByRole("button", { name: /^Change class( to .+)?: assign another class to this box$/ });
    await user.click(save);
    await waitFor(() => {
      expect(frameRead).toBeGreaterThanOrEqual(2);
      expect(save).not.toHaveAttribute("aria-busy");
    });

    await user.click(screen.getByRole("button", { name: "Class health, 1 annotations" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(
          ([url, init]) =>
            url === "/api/v1/annotations/ann-1?expected_version=4" &&
            init?.method === "DELETE",
        ),
      ).toBe(true);
    });
  });

  it.each([
    ["Accept frame", "accept"],
    ["Reject frame", "reject"],
  ] as const)(
    "uses frame.version + 1 after create before %s",
    async (decisionButton, decision) => {
      const user = userEvent.setup();
      const created = annotationFixture({
        confidence: null,
        id: "ann-created",
        observation_id: null,
        source: "manual",
        version: 1,
      });
      const oldFrame = frameDetailFixture({ version: 7 });
      const refetchedFrame = frameDetailFixture({
        annotations: [...oldFrame.annotations, created],
        version: 8,
      });
      const decidedFrame = frameDetailFixture({
        ...refetchedFrame,
        review_status: decision === "accept" ? "accepted" : "rejected",
        version: 9,
      });
      const frameDtos = [oldFrame, refetchedFrame, decidedFrame];
      let frameRead = 0;
      const get = reviewGet({
        frame: () => frameDtos[Math.min(frameRead++, frameDtos.length - 1)]!,
      });
      const fetchSpy = stubFetch((url, init) => {
        if (init?.method === "POST" && url.endsWith("/annotations")) {
          return { body: created, status: 201 };
        }
        if (init?.method === "POST" && url.endsWith("/review")) {
          return { body: decidedFrame, status: 200 };
        }
        return requireResponse(get(url), url);
      });
      renderApp(["/annotations/run-1"]);

      const surface = await screen.findByRole("listbox", { name: "Annotation boxes on the frame" });
      layOut(surface);
      // FE-017 D: the draw is the create. No class is chosen here, and that is
      // the point — the default class is what the box is saved with.
      fireEvent.pointerDown(surface, { clientX: 10, clientY: 10, pointerId: 1 });
      fireEvent.pointerMove(surface, { clientX: 30, clientY: 30, pointerId: 1 });
      fireEvent.pointerUp(surface, { clientX: 30, clientY: 30, pointerId: 1 });
      await waitFor(() => {
        const create = fetchSpy.mock.calls.find(
          ([url, init]) =>
            url === "/api/v1/frames/frame-1/annotations" && init?.method === "POST",
        );
        expect(JSON.parse(String(create?.[1]?.body))).toEqual({
          bbox: { x: 192, y: 108, width: 384, height: 216 },
          // First class of the profile by `ordinal`; nothing has been used in
          // this session yet.
          category_id: "category-1",
          expected_version: 7,
        });
        expect(frameRead).toBeGreaterThanOrEqual(2);
      });

      await user.click(screen.getByRole("button", { name: decisionButton }));
      await waitFor(() => {
        const call = fetchSpy.mock.calls.find(
          ([url, init]) => url === "/api/v1/frames/frame-1/review" && init?.method === "POST",
        );
        expect(JSON.parse(String(call?.[1]?.body))).toEqual({
          decision,
          expected_version: 8,
        });
      });
    },
  );

  it("uses the rejected filter between reject and reopen with the refetched version", async () => {
    const user = userEvent.setup();
    const pendingFrame = frameDetailFixture({ review_status: "pending", version: 7 });
    const rejectedFrame = frameDetailFixture({ review_status: "rejected", version: 8 });
    const reopenedFrame = frameDetailFixture({ review_status: "pending", version: 9 });
    const frameDtos = [pendingFrame, rejectedFrame, rejectedFrame, reopenedFrame];
    let frameRead = 0;
    let pendingListRead = 0;
    let rejectedListRead = 0;
    const get = reviewGet({
      frame: () => frameDtos[Math.min(frameRead++, frameDtos.length - 1)]!,
      frames: (url) => {
        if (url.includes("review_status=rejected")) {
          if (new URL(url, "http://datasetfactory.test").searchParams.get("page_size") === "1") {
            return framePageFixture({ items: [], page_size: 1, total: 1 });
          }
          rejectedListRead += 1;
          return rejectedListRead === 1
            ? framePageFixture({
                items: [frameSummaryFixture({ review_status: "rejected", version: 8 })],
              })
            : framePageFixture({ items: [], total: 0 });
        }
        if (new URL(url, "http://datasetfactory.test").searchParams.get("page_size") === "1") {
          return framePageFixture({ items: [], page_size: 1, total: 1 });
        }
        pendingListRead += 1;
        return pendingListRead === 1
          ? framePageFixture()
          : framePageFixture({ items: [], total: 0 });
      },
    });
    const fetchSpy = stubFetch((url, init) => {
      if (init?.method === "POST" && url.endsWith("/review")) {
        const body = JSON.parse(String(init.body)) as { decision: string };
        return {
          body: body.decision === "reject" ? rejectedFrame : reopenedFrame,
          status: 200,
        };
      }
      return requireResponse(get(url), url);
    });
    renderApp(["/annotations/run-1"]);

    await user.click(await screen.findByRole("button", { name: "Reject frame" }));
    expect(await screen.findByText("No frames for this filter")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Rejected/ }));
    await user.click(await screen.findByRole("button", { name: "Reopen" }));

    await waitFor(() => {
      const decisions = fetchSpy.mock.calls
        .filter(
          ([url, init]) => url === "/api/v1/frames/frame-1/review" && init?.method === "POST",
        )
        .map(([, init]) => JSON.parse(String(init?.body)) as unknown);
      expect(decisions).toEqual([
        { decision: "reject", expected_version: 7 },
        { decision: "reopen", expected_version: 8 },
      ]);
    });
  });
});
