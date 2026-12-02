import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { RegionOverlay, type OverlayShape } from "./RegionOverlay";
import type { SourceRect, SourceSize } from "./geometry";

/*
 * Tests operate on DOM elements, never on pixels: the rectangles are ARIA
 * options, so a query by role is the same thing a keyboard user reaches.
 */

const SOURCE: SourceSize = { width: 1920, height: 1080 };

/** Pretends the surface is laid out at `width` CSS px, at the source aspect. */
function layOutSurface(surface: Element, width: number, left = 0, top = 0): void {
  const height = (width * SOURCE.height) / SOURCE.width;
  vi.spyOn(surface, "getBoundingClientRect").mockReturnValue({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect);
}

function layOutViewport(surface: Element, width: number, left = 0, top = 0): HTMLElement {
  const viewport = surface.closest(".df-region-overlay");
  if (!(viewport instanceof HTMLElement)) {
    throw new Error("Region overlay viewport is missing");
  }
  const height = (width * SOURCE.height) / SOURCE.width;
  vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect);
  return viewport;
}

/** Drags from one fraction of the surface to another, in surface-relative terms. */
function dragAcross(
  surface: Element,
  from: { xRatio: number; yRatio: number },
  to: { xRatio: number; yRatio: number },
): void {
  const box = surface.getBoundingClientRect();
  const at = (ratios: { xRatio: number; yRatio: number }) => ({
    clientX: box.left + box.width * ratios.xRatio,
    clientY: box.top + box.height * ratios.yRatio,
  });

  fireEvent.pointerDown(surface, { ...at(from), pointerId: 1 });
  fireEvent.pointerMove(surface, { ...at(to), pointerId: 1 });
  fireEvent.pointerUp(surface, { ...at(to), pointerId: 1 });
}

interface HarnessProps {
  cornerLabel?: string;
  disabled?: boolean;
  initialShapes?: OverlayShape[];
  initialSelectedId?: string | null;
  interactionMode?: "select" | "draw";
  onDraw?: (rect: SourceRect) => void;
  onRemove?: (id: string) => void;
  onSelect?: (id: string) => void;
  onShapeChange?: (id: string, rect: SourceRect) => void;
  onShapeChangeEnd?: (id: string, rect: SourceRect) => void;
  readOnly?: boolean;
}

/** The overlay driven the way a feature drives it: it owns the shape list. */
function Harness({
  cornerLabel,
  disabled = false,
  initialShapes = [],
  initialSelectedId = null,
  interactionMode = "select",
  onDraw,
  onRemove,
  onSelect,
  onShapeChange,
  onShapeChangeEnd,
  readOnly = false,
}: HarnessProps) {
  const [shapes, setShapes] = useState<OverlayShape[]>(initialShapes);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);
  const [source, setSource] = useState<SourceSize | null>(null);

  return (
    <RegionOverlay
      cornerLabel={cornerLabel}
      disabled={disabled}
      imageAlt="Obraz referencyjny"
      imageUrl="/api/v1/assets/references/asset-1"
      interactionMode={interactionMode}
      label="Regiony HUD"
      onDraw={
        readOnly
          ? undefined
          : (rect) => {
              onDraw?.(rect);
              setShapes((current) => [
                ...current,
                { ...rect, id: `region-${String(current.length + 1)}`, label: `Region ${String(current.length + 1)}` },
              ]);
            }
      }
      onRemove={
        readOnly
          ? undefined
          : (id) => {
              onRemove?.(id);
              setShapes((current) => current.filter((shape) => shape.id !== id));
              setSelectedId((current) => (current === id ? null : current));
            }
      }
      onSelect={(id) => {
        onSelect?.(id);
        setSelectedId(id);
      }}
      onShapeChange={
        onShapeChange === undefined && onShapeChangeEnd === undefined
          ? undefined
          : (id, rect) => {
              onShapeChange?.(id, rect);
              setShapes((current) =>
                current.map((shape) => (shape.id === id ? { ...shape, ...rect } : shape)),
              );
            }
      }
      onShapeChangeEnd={onShapeChangeEnd}
      onSourceResolved={setSource}
      selectedId={selectedId}
      shapes={shapes}
      source={source}
    />
  );
}

/** Renders the harness and completes the image load with real natural dimensions. */
function renderOverlay(props: HarnessProps = {}) {
  const result = render(<Harness {...props} />);
  const image = screen.getByAltText("Obraz referencyjny");
  Object.defineProperty(image, "naturalWidth", { configurable: true, value: SOURCE.width });
  Object.defineProperty(image, "naturalHeight", { configurable: true, value: SOURCE.height });
  fireEvent.load(image);
  return result;
}

function surfaceElement(): HTMLElement {
  return screen.getByRole("listbox", { name: "Regiony HUD" });
}

function shapeGeometry(option: Element): SourceRect {
  const rect = option.querySelector(".df-region-overlay__shape-fill");
  return {
    x: Number(rect?.getAttribute("x")),
    y: Number(rect?.getAttribute("y")),
    width: Number(rect?.getAttribute("width")),
    height: Number(rect?.getAttribute("height")),
  };
}

describe("the drawing surface", () => {
  it("opens bbox removal only over a shape and uses the same remove callback", async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    renderOverlay({
      initialShapes: [{ id: "region-1", label: "Region 1", x: 100, y: 120, width: 40, height: 32 }],
      onRemove,
    });
    const surface = surfaceElement();
    const option = screen.getByRole("option", { name: /Region 1:/ });
    const fill = option.querySelector(".df-region-overlay__shape-fill");
    const focusSurface = vi.spyOn(surface, "focus");

    expect(fireEvent.contextMenu(surface)).toBe(true);
    expect(screen.queryByRole("menu", { name: "Box actions" })).not.toBeInTheDocument();
    expect(fireEvent.contextMenu(fill as Element, { clientX: 120, clientY: 140 })).toBe(false);
    const menu = screen.getByRole("menu", { name: "Box actions" });
    expect(within(menu).getByRole("menuitem", { name: "Delete" })).toHaveFocus();

    await user.click(within(menu).getByRole("menuitem", { name: "Delete" }));
    expect(onRemove).toHaveBeenCalledOnce();
    expect(onRemove).toHaveBeenCalledWith("region-1");
    expect(focusSurface).toHaveBeenCalledOnce();
    expect(surface).toHaveFocus();
  });

  it("moves focus to the next bbox when context-menu removal leaves one", async () => {
    const user = userEvent.setup();
    renderOverlay({
      initialShapes: [
        { id: "region-1", label: "Region 1", x: 100, y: 120, width: 40, height: 32 },
        { id: "region-2", label: "Region 2", x: 200, y: 220, width: 50, height: 42 },
      ],
    });
    const removed = screen.getByRole("option", { name: /Region 1:/ });
    const survivor = screen.getByRole("option", { name: /Region 2:/ });
    const focusSurvivor = vi.spyOn(survivor, "focus");
    fireEvent.contextMenu(removed.querySelector(".df-region-overlay__shape-fill") as Element, {
      clientX: 120,
      clientY: 140,
    });

    await user.click(screen.getByRole("menuitem", { name: "Delete" }));

    expect(removed).not.toBeInTheDocument();
    expect(focusSurvivor).toHaveBeenCalledOnce();
    expect(survivor).toHaveFocus();
  });

  it("opens the bbox menu from the keyboard and gives focus back on Escape", () => {
    renderOverlay({
      initialShapes: [{ id: "region-1", label: "Region 1", x: 100, y: 120, width: 40, height: 32 }],
    });
    const option = screen.getByRole("option", { name: /Region 1:/ });
    option.focus();

    expect(fireEvent.keyDown(option, { key: "F10", shiftKey: true })).toBe(false);
    const menu = screen.getByRole("menu", { name: "Box actions" });
    expect(within(menu).getByRole("menuitem", { name: "Delete" })).toHaveFocus();

    expect(fireEvent.keyDown(document, { key: "Escape" })).toBe(false);
    expect(screen.queryByRole("menu", { name: "Box actions" })).not.toBeInTheDocument();
    // Without this the keyboard operator lands on `body` and tabs in from the
    // start of the document to reach the bbox they were already on.
    expect(option).toHaveFocus();
  });

  it("gives focus back to the bbox when a pointer outside dismisses the menu", () => {
    renderOverlay({
      initialShapes: [{ id: "region-1", label: "Region 1", x: 100, y: 120, width: 40, height: 32 }],
    });
    const option = screen.getByRole("option", { name: /Region 1:/ });
    option.focus();
    fireEvent.keyDown(option, { key: "F10", shiftKey: true });

    fireEvent.pointerDown(document.body);

    expect(screen.queryByRole("menu", { name: "Box actions" })).not.toBeInTheDocument();
    /*
     * The handoff, not the final resting place: a browser follows this
     * `pointerdown` with a `mousedown` whose default action focuses whatever
     * was clicked, and that overrules us. What must not happen is the menu
     * dropping focus on the floor when the click lands on something that
     * takes no focus at all — the canvas, most of the time.
     */
    expect(option).toHaveFocus();
  });

  it("leaves focus where the operator moved it when the menu closes behind them", () => {
    renderOverlay({
      initialShapes: [{ id: "region-1", label: "Region 1", x: 100, y: 120, width: 40, height: 32 }],
    });
    const option = screen.getByRole("option", { name: /Region 1:/ });
    option.focus();
    fireEvent.keyDown(option, { key: "F10", shiftKey: true });

    /*
     * Asserted on the call, not on `document.activeElement`: jsdom dispatches
     * `focusout` before it writes the new active element, so it would record
     * the zoom button either way and the assertion would pass against a menu
     * that grabs focus back unconditionally. The spy is the behaviour — the
     * menu does not reach for a bbox the operator has already left.
     */
    const handBack = vi.spyOn(option, "focus");
    const zoomIn = screen.getByRole("button", { name: "Zoom in" });
    act(() => {
      zoomIn.focus();
    });

    expect(screen.queryByRole("menu", { name: "Box actions" })).not.toBeInTheDocument();
    expect(handBack).not.toHaveBeenCalled();
    expect(zoomIn).toHaveFocus();
  });

  it("zooms from visible controls around the viewport centre and disables the limits", async () => {
    const user = userEvent.setup();
    renderOverlay();
    const surface = surfaceElement();
    const viewport = layOutViewport(surface, 960);
    const stage = viewport.querySelector("[data-overlay-zoom-stage]");
    const zoomOut = screen.getByRole("button", { name: "Zoom out" });
    const zoomIn = screen.getByRole("button", { name: "Zoom in" });

    expect(zoomOut).toBeDisabled();
    await user.click(zoomIn);
    expect(screen.getByLabelText("Canvas zoom")).toHaveTextContent("125%");
    expect(stage).toHaveStyle({ transform: "translate(-120px, -67.5px) scale(1.25)" });
    expect(zoomOut).toBeEnabled();

    for (let step = 0; step < 12; step += 1) {
      await user.click(zoomIn);
    }
    expect(screen.getByLabelText("Canvas zoom")).toHaveTextContent("800%");
    expect(zoomIn).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Reset view" }));
    expect(screen.getByLabelText("Canvas zoom")).toHaveTextContent("100%");
    expect(stage).toHaveStyle({ transform: "translate(0px, 0px) scale(1)" });
  });

  it("waits for the natural dimensions before offering a coordinate system", () => {
    render(<Harness />);

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByAltText("Obraz referencyjny")).toHaveAttribute(
      "src",
      "/api/v1/assets/references/asset-1",
    );
  });

  it("derives its viewBox from the natural dimensions", () => {
    renderOverlay();

    expect(surfaceElement()).toHaveAttribute("viewBox", "0 0 1920 1080");
  });

  it("keeps the frame label inside the canvas without making it interactive", () => {
    renderOverlay({ cornerLabel: "Klatka 17" });

    const label = screen.getByText("Klatka 17");
    expect(label).toHaveClass("df-region-overlay__corner-label");
    expect(label).toHaveAttribute("aria-hidden", "true");
  });

  it("maps pointer movement through the shared source transform and hides the guide on leave", () => {
    const onDraw = vi.fn();
    renderOverlay({ onDraw });
    const surface = surfaceElement();
    layOutSurface(surface, 960, 100, 50);

    fireEvent.pointerMove(surface, { clientX: 340, clientY: 185, pointerId: 1 });

    const guide = surface.querySelector("[data-overlay-crosshair]");
    expect(guide).not.toBeNull();
    const [vertical, horizontal] = Array.from(guide?.querySelectorAll("line") ?? []);
    expect(vertical).toHaveAttribute("x1", "480");
    expect(vertical).toHaveAttribute("x2", "480");
    expect(vertical).toHaveAttribute("y1", "0");
    expect(vertical).toHaveAttribute("y2", "1080");
    expect(horizontal).toHaveAttribute("x1", "0");
    expect(horizontal).toHaveAttribute("x2", "1920");
    expect(horizontal).toHaveAttribute("y1", "270");
    expect(horizontal).toHaveAttribute("y2", "270");
    expect(onDraw).not.toHaveBeenCalled();
    expect(screen.queryAllByRole("option")).toHaveLength(0);

    fireEvent.pointerLeave(surface, { pointerId: 1 });
    expect(surface.querySelector("[data-overlay-crosshair]")).not.toBeInTheDocument();
  });

  it("does not render the guide when editing is disabled or unavailable", () => {
    const { rerender } = render(
      <RegionOverlay
        disabled
        imageAlt="Obraz referencyjny"
        imageUrl="/api/v1/assets/references/asset-1"
        label="Regiony HUD"
        onDraw={vi.fn()}
        source={SOURCE}
      />,
    );
    let surface = surfaceElement();
    layOutSurface(surface, 960);
    fireEvent.pointerMove(surface, { clientX: 240, clientY: 135, pointerId: 1 });
    expect(surface.querySelector("[data-overlay-crosshair]")).not.toBeInTheDocument();

    rerender(
      <RegionOverlay
        imageAlt="Obraz referencyjny"
        imageUrl="/api/v1/assets/references/asset-1"
        label="Regiony HUD"
        source={SOURCE}
      />,
    );
    surface = surfaceElement();
    layOutSurface(surface, 960);
    fireEvent.pointerMove(surface, { clientX: 240, clientY: 135, pointerId: 1 });
    expect(surface.querySelector("[data-overlay-crosshair]")).not.toBeInTheDocument();
  });

  it("zooms around the Ctrl-wheel cursor, caps at 8x and resets from a visible control", async () => {
    const user = userEvent.setup();
    renderOverlay();
    const surface = surfaceElement();
    layOutSurface(surface, 960, 100, 50);
    const viewport = layOutViewport(surface, 960, 100, 50);

    const handled = fireEvent.wheel(surface, {
      clientX: 340,
      clientY: 185,
      ctrlKey: true,
      deltaY: -100,
    });

    expect(handled).toBe(false);
    expect(screen.getByLabelText("Canvas zoom")).toHaveTextContent("125%");
    expect(viewport.querySelector("[data-overlay-zoom-stage]")).toHaveStyle({
      transform: "translate(-60px, -33.75px) scale(1.25)",
    });

    for (let step = 0; step < 12; step += 1) {
      fireEvent.wheel(surface, {
        clientX: 340,
        clientY: 185,
        ctrlKey: true,
        deltaY: -100,
      });
    }
    expect(screen.getByLabelText("Canvas zoom")).toHaveTextContent("800%");

    await user.click(screen.getByRole("button", { name: "Reset view" }));
    expect(screen.getByLabelText("Canvas zoom")).toHaveTextContent("100%");
    expect(viewport.querySelector("[data-overlay-zoom-stage]")).toHaveStyle({
      transform: "translate(0px, 0px) scale(1)",
    });
  });

  it("offers a visible hand mode that gives left drag to pan and returns it to drawing", async () => {
    const user = userEvent.setup();
    const onDraw = vi.fn();
    renderOverlay({
      initialSelectedId: "region-1",
      initialShapes: [
        { id: "region-1", label: "Region 1", x: 120, y: 90, width: 240, height: 180 },
      ],
      interactionMode: "draw",
      onDraw,
    });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const viewport = layOutViewport(surface, 960);
    const handButton = screen.getByRole("button", { name: "Pan" });

    expect(handButton).toBeVisible();
    expect(handButton).toBeDisabled();
    expect(handButton).toHaveAttribute("aria-pressed", "false");

    fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });
    expect(handButton).toBeEnabled();

    await user.click(handButton);
    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("option", { name: /Region 1:/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    fireEvent.pointerMove(surface, { clientX: 480, clientY: 270, pointerId: 12 });
    expect(surface.querySelector("[data-overlay-crosshair]")).not.toBeInTheDocument();
    fireEvent.pointerDown(surface, {
      button: 0,
      clientX: 480,
      clientY: 270,
      pointerId: 12,
    });
    fireEvent.pointerMove(surface, {
      button: 0,
      buttons: 1,
      clientX: 520,
      clientY: 300,
      pointerId: 12,
    });
    expect(viewport).toHaveAttribute("data-panning", "true");
    expect(viewport.querySelector("[data-overlay-zoom-stage]")).toHaveStyle({
      transform: "translate(-80px, -37.5px) scale(1.25)",
    });
    expect(onDraw).not.toHaveBeenCalled();
    fireEvent.pointerUp(surface, {
      button: 0,
      clientX: 520,
      clientY: 300,
      pointerId: 12,
    });

    await user.click(screen.getByRole("button", { name: "Pan" }));
    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    dragAcross(surface, { xRatio: 0.6, yRatio: 0.6 }, { xRatio: 0.8, yRatio: 0.8 });
    expect(onDraw).toHaveBeenCalledOnce();
  });

  it("clamps hand-mode pan to every image edge at 156 percent", async () => {
    const user = userEvent.setup();
    renderOverlay({ onDraw: vi.fn() });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const viewport = layOutViewport(surface, 960);
    const stage = viewport.querySelector("[data-overlay-zoom-stage]");

    for (let step = 0; step < 2; step += 1) {
      fireEvent.wheel(surface, {
        clientX: 480,
        clientY: 270,
        ctrlKey: true,
        deltaY: -100,
      });
    }
    expect(screen.getByLabelText("Canvas zoom")).toHaveTextContent("156%");
    await user.click(screen.getByRole("button", { name: "Pan" }));

    const panTo = (pointerId: number, dx: number, dy: number) => {
      fireEvent.pointerDown(surface, {
        button: 0,
        clientX: 480,
        clientY: 270,
        pointerId,
      });
      fireEvent.pointerMove(surface, {
        button: 0,
        buttons: 1,
        clientX: 480 + dx,
        clientY: 270 + dy,
        pointerId,
      });
      fireEvent.pointerUp(surface, {
        button: 0,
        clientX: 480 + dx,
        clientY: 270 + dy,
        pointerId,
      });
    };

    panTo(20, 5000, 5000);
    expect(stage).toHaveStyle({ transform: "translate(0px, 0px) scale(1.563)" });
    panTo(21, -5000, 0);
    expect(stage).toHaveStyle({ transform: "translate(-540.48px, 0px) scale(1.563)" });
    panTo(22, 0, -5000);
    expect(stage).toHaveStyle({ transform: "translate(-540.48px, -304.02px) scale(1.563)" });
    panTo(23, 5000, 0);
    expect(stage).toHaveStyle({ transform: "translate(0px, -304.02px) scale(1.563)" });
  });

  it("invalidates hand mode only when keyboard selection changes identity", async () => {
    const user = userEvent.setup();
    const onDraw = vi.fn();
    renderOverlay({
      initialSelectedId: "region-1",
      initialShapes: [
        { id: "region-1", label: "Region 1", x: 120, y: 90, width: 120, height: 90 },
        { id: "region-2", label: "Region 2", x: 400, y: 90, width: 120, height: 90 },
      ],
      interactionMode: "draw",
      onDraw,
    });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const viewport = layOutViewport(surface, 960);
    const stage = viewport.querySelector("[data-overlay-zoom-stage]");
    fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });
    await user.click(screen.getByRole("button", { name: "Pan" }));

    const first = screen.getByRole("option", { name: /Region 1:/ });
    first.focus();
    fireEvent.keyDown(first, { key: "Enter" });
    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const second = screen.getByRole("option", { name: /Region 2:/ });
    second.focus();
    fireEvent.keyDown(second, { key: "Enter" });
    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(second).toHaveAttribute("aria-selected", "true");

    const transform = stage?.getAttribute("style");
    dragAcross(surface, { xRatio: 0.6, yRatio: 0.6 }, { xRatio: 0.8, yRatio: 0.8 });
    expect(stage?.getAttribute("style")).toBe(transform);
    expect(second).toHaveAttribute("aria-selected", "true");
    expect(onDraw).toHaveBeenCalledOnce();
  });

  it("invalidates hand mode when another shape is selected by canvas click", async () => {
    const user = userEvent.setup();
    const onDraw = vi.fn();
    renderOverlay({
      initialSelectedId: "region-1",
      initialShapes: [
        { id: "region-1", label: "Region 1", x: 120, y: 90, width: 120, height: 90 },
        { id: "region-2", label: "Region 2", x: 400, y: 90, width: 120, height: 90 },
      ],
      interactionMode: "draw",
      onDraw,
    });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const viewport = layOutViewport(surface, 960);
    const stage = viewport.querySelector("[data-overlay-zoom-stage]");
    fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });
    await user.click(screen.getByRole("button", { name: "Pan" }));

    const second = screen.getByRole("option", { name: /Region 2:/ });
    const fill = second.querySelector(".df-region-overlay__shape-fill");
    expect(fill).not.toBeNull();
    fireEvent.click(fill as Element, { clientX: 230, clientY: 65 });

    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(second).toHaveAttribute("aria-selected", "true");
    const transform = stage?.getAttribute("style");
    dragAcross(surface, { xRatio: 0.6, yRatio: 0.6 }, { xRatio: 0.8, yRatio: 0.8 });
    expect(stage?.getAttribute("style")).toBe(transform);
    expect(second).toHaveAttribute("aria-selected", "true");
    expect(onDraw).toHaveBeenCalledOnce();
  });

  it.each(["pointerup", "pointercancel"])(
    "keeps 1x after reset invalidates a held pan followed by %s",
    async (release) => {
      const user = userEvent.setup();
      const onDraw = vi.fn();
      renderOverlay({ interactionMode: "draw", onDraw });
      const surface = surfaceElement();
      layOutSurface(surface, 960);
      const viewport = layOutViewport(surface, 960);
      const stage = viewport.querySelector("[data-overlay-zoom-stage]");
      for (let step = 0; step < 2; step += 1) {
        fireEvent.wheel(surface, {
          clientX: 480,
          clientY: 270,
          ctrlKey: true,
          deltaY: -100,
        });
      }
      await user.click(screen.getByRole("button", { name: "Pan" }));
      fireEvent.pointerDown(surface, {
        button: 0,
        clientX: 480,
        clientY: 270,
        pointerId: 31,
      });
      expect(viewport).toHaveAttribute("data-panning", "true");

      fireEvent.click(screen.getByRole("button", { name: "Reset view" }));
      expect(screen.getByLabelText("Canvas zoom")).toHaveTextContent("100%");
      expect(viewport).not.toHaveAttribute("data-panning");
      expect(stage).toHaveStyle({ transform: "translate(0px, 0px) scale(1)" });

      fireEvent.pointerMove(surface, {
        button: 0,
        buttons: 1,
        clientX: 560,
        clientY: 320,
        pointerId: 31,
      });
      if (release === "pointerup") {
        fireEvent.pointerUp(surface, { button: 0, pointerId: 31 });
      } else {
        fireEvent.pointerCancel(surface, { button: 0, pointerId: 31 });
      }

      expect(screen.getByLabelText("Canvas zoom")).toHaveTextContent("100%");
      expect(stage).toHaveStyle({ transform: "translate(0px, 0px) scale(1)" });
      expect(onDraw).not.toHaveBeenCalled();
    },
  );

  it("ends a held pan on lost pointer capture and keeps hand mode armed", async () => {
    const user = userEvent.setup();
    const onDraw = vi.fn();
    renderOverlay({ interactionMode: "draw", onDraw });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const viewport = layOutViewport(surface, 960);
    const stage = viewport.querySelector("[data-overlay-zoom-stage]");
    fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });
    await user.click(screen.getByRole("button", { name: "Pan" }));
    fireEvent.pointerDown(surface, {
      button: 0,
      buttons: 1,
      clientX: 480,
      clientY: 270,
      pointerId: 41,
    });
    fireEvent.pointerMove(surface, {
      button: 0,
      buttons: 1,
      clientX: 520,
      clientY: 300,
      pointerId: 41,
    });
    expect(viewport).toHaveAttribute("data-panning", "true");
    const transformAtCaptureLoss = stage?.getAttribute("style");

    fireEvent.lostPointerCapture(surface, { pointerId: 41 });

    expect(viewport).not.toHaveAttribute("data-panning");
    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.pointerMove(surface, {
      button: 0,
      buttons: 1,
      clientX: 600,
      clientY: 360,
      pointerId: 41,
    });
    expect(stage?.getAttribute("style")).toBe(transformAtCaptureLoss);
    expect(onDraw).not.toHaveBeenCalled();
  });

  it("ends a held pan and disarms hand mode when the window blurs", async () => {
    const user = userEvent.setup();
    const onDraw = vi.fn();
    renderOverlay({ interactionMode: "draw", onDraw });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const viewport = layOutViewport(surface, 960);
    const stage = viewport.querySelector("[data-overlay-zoom-stage]");
    fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });
    await user.click(screen.getByRole("button", { name: "Pan" }));
    fireEvent.pointerDown(surface, {
      button: 0,
      buttons: 1,
      clientX: 480,
      clientY: 270,
      pointerId: 42,
    });
    fireEvent.pointerMove(surface, {
      button: 0,
      buttons: 1,
      clientX: 520,
      clientY: 300,
      pointerId: 42,
    });
    expect(viewport).toHaveAttribute("data-panning", "true");
    const transformAtBlur = stage?.getAttribute("style");

    fireEvent(window, new Event("blur"));

    expect(viewport).not.toHaveAttribute("data-panning");
    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    fireEvent.pointerMove(surface, {
      button: 0,
      buttons: 1,
      clientX: 600,
      clientY: 360,
      pointerId: 42,
    });
    expect(stage?.getAttribute("style")).toBe(transformAtBlur);
    expect(onDraw).not.toHaveBeenCalled();
  });

  it("releases capture once when normal pointerup synchronously reports capture loss", async () => {
    const user = userEvent.setup();
    renderOverlay();
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const viewport = layOutViewport(surface, 960);
    Object.defineProperty(surface, "setPointerCapture", { value: vi.fn() });
    const releasePointerCapture = vi.fn((pointerId: number) => {
      fireEvent.lostPointerCapture(surface, { pointerId });
    });
    Object.defineProperty(surface, "releasePointerCapture", { value: releasePointerCapture });
    fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });
    await user.click(screen.getByRole("button", { name: "Pan" }));
    fireEvent.pointerDown(surface, {
      button: 0,
      buttons: 1,
      clientX: 480,
      clientY: 270,
      pointerId: 43,
    });

    expect(() => {
      fireEvent.pointerUp(surface, {
        button: 0,
        buttons: 0,
        clientX: 520,
        clientY: 300,
        pointerId: 43,
      });
    }).not.toThrow();
    expect(releasePointerCapture).toHaveBeenCalledTimes(1);
    expect(viewport).not.toHaveAttribute("data-panning");
  });

  it("ends an orphaned pan when pointermove no longer carries its initiating button", async () => {
    const user = userEvent.setup();
    const onDraw = vi.fn();
    renderOverlay({ interactionMode: "draw", onDraw });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const viewport = layOutViewport(surface, 960);
    const stage = viewport.querySelector("[data-overlay-zoom-stage]");
    fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });
    await user.click(screen.getByRole("button", { name: "Pan" }));
    fireEvent.pointerDown(surface, {
      button: 0,
      buttons: 1,
      clientX: 480,
      clientY: 270,
      pointerId: 44,
    });
    expect(viewport).toHaveAttribute("data-panning", "true");
    const transformBeforeMove = stage?.getAttribute("style");

    fireEvent.pointerMove(surface, {
      button: 0,
      buttons: 0,
      clientX: 560,
      clientY: 320,
      pointerId: 44,
    });

    expect(viewport).not.toHaveAttribute("data-panning");
    expect(stage?.getAttribute("style")).toBe(transformBeforeMove);
    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(onDraw).not.toHaveBeenCalled();
  });

  it("leaves an ordinary wheel gesture to the page", () => {
    renderOverlay();
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    layOutViewport(surface, 960);

    const unhandled = fireEvent.wheel(surface, { clientX: 480, clientY: 270, deltaY: 100 });

    expect(unhandled).toBe(true);
    expect(screen.getByLabelText("Canvas zoom")).toHaveTextContent("100%");
  });

  // FE-033 (user, 2026-11-26): at a limit the browser must not zoom the page.
  it("keeps Ctrl-wheel from the browser even when the zoom is already at a limit", () => {
    renderOverlay();
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    layOutViewport(surface, 960);

    const atMinimum = fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: 100,
    });
    expect(atMinimum).toBe(false);
    expect(screen.getByLabelText("Canvas zoom")).toHaveTextContent("100%");

    const withinRange = fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });
    expect(withinRange).toBe(false);

    for (let step = 0; step < 12; step += 1) {
      fireEvent.wheel(surface, {
        clientX: 480,
        clientY: 270,
        ctrlKey: true,
        deltaY: -100,
      });
    }
    expect(screen.getByLabelText("Canvas zoom")).toHaveTextContent("800%");

    const atMaximum = fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });
    expect(atMaximum).toBe(false);
    expect(screen.getByLabelText("Canvas zoom")).toHaveTextContent("800%");
  });

  it("pans the initially fitted frame with the middle button and resets its position", async () => {
    const user = userEvent.setup();
    const onDraw = vi.fn();
    renderOverlay({ onDraw });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const viewport = layOutViewport(surface, 960);
    const stage = viewport.querySelector("[data-overlay-zoom-stage]");

    fireEvent.pointerDown(surface, { button: 1, buttons: 4, clientX: 400, clientY: 210, pointerId: 7 });
    fireEvent.pointerMove(surface, { buttons: 4, clientX: 460, clientY: 180, pointerId: 7 });
    fireEvent.pointerUp(surface, { button: 1, clientX: 460, clientY: 180, pointerId: 7 });
    expect(stage).toHaveStyle({ transform: "translate(60px, -30px) scale(1)" });
    expect(onDraw).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Reset view" }));
    expect(stage).toHaveStyle({ transform: "translate(0px, 0px) scale(1)" });
  });

  it.each([
    ["middle button", 1, false],
    ["Space plus left button", 0, true],
  ] as const)("pans with the %s without starting a drawing", (_, button, holdSpace) => {
    const onDraw = vi.fn();
    renderOverlay({ onDraw });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const viewport = layOutViewport(surface, 960);
    fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });
    if (holdSpace) {
      fireEvent.keyDown(window, { key: " " });
    }

    fireEvent.pointerDown(surface, { button, clientX: 480, clientY: 270, pointerId: 7 });
    fireEvent.pointerMove(surface, {
      button,
      buttons: button === 1 ? 4 : 1,
      clientX: 520,
      clientY: 300,
      pointerId: 7,
    });

    expect(viewport).toHaveAttribute("data-panning", "true");
    expect(viewport.querySelector("[data-overlay-zoom-stage]")).toHaveStyle({
      transform: "translate(-80px, -37.5px) scale(1.25)",
    });
    expect(onDraw).not.toHaveBeenCalled();

    fireEvent.pointerUp(surface, { button, clientX: 520, clientY: 300, pointerId: 7 });
    if (holdSpace) {
      fireEvent.keyUp(window, { key: " " });
    }
    expect(viewport).not.toHaveAttribute("data-panning");
    expect(onDraw).not.toHaveBeenCalled();
  });

  it("consumes Space on keyup after it starts a canvas pan from a focused button", () => {
    const onDraw = vi.fn();
    renderOverlay({ onDraw });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const viewport = layOutViewport(surface, 960);
    fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });

    const resetButton = screen.getByRole("button", { name: "Reset view" });
    resetButton.focus();
    const keyDownAllowed = fireEvent.keyDown(resetButton, { code: "Space", key: " " });
    expect(keyDownAllowed).toBe(true);

    fireEvent.pointerEnter(surface, { clientX: 480, clientY: 270, pointerId: 8 });
    fireEvent.pointerDown(surface, {
      button: 0,
      clientX: 480,
      clientY: 270,
      pointerId: 8,
    });
    fireEvent.pointerMove(surface, {
      button: 0,
      buttons: 1,
      clientX: 520,
      clientY: 300,
      pointerId: 8,
    });

    expect(viewport).toHaveAttribute("data-panning", "true");
    expect(onDraw).not.toHaveBeenCalled();

    fireEvent.pointerUp(surface, {
      button: 0,
      clientX: 520,
      clientY: 300,
      pointerId: 8,
    });
    // Browser key repeat must not erase the fact that this press already
    // started a Space-pan before the one matching keyup is dispatched.
    fireEvent.keyDown(resetButton, { code: "Space", key: " ", repeat: true });
    const keyUpAllowed = fireEvent.keyUp(resetButton, { code: "Space", key: " " });
    expect(viewport).not.toHaveAttribute("data-panning");
    expect(onDraw).not.toHaveBeenCalled();
    expect(keyUpAllowed).toBe(false);
  });

  it("leaves Space native on a focused button over the canvas when no pan happens", () => {
    renderOverlay();
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    layOutViewport(surface, 960);
    fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });

    const resetButton = screen.getByRole("button", { name: "Reset view" });
    resetButton.focus();
    fireEvent.pointerEnter(surface, { clientX: 480, clientY: 270, pointerId: 9 });

    expect(fireEvent.keyDown(resetButton, { code: "Space", key: " " })).toBe(true);
    expect(fireEvent.keyUp(resetButton, { code: "Space", key: " " })).toBe(true);
  });

  it("consumes document Space over the canvas before it can scroll and still pans", () => {
    const onDraw = vi.fn();
    renderOverlay({ onDraw });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const viewport = layOutViewport(surface, 960);
    fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });
    expect(document.activeElement).toBe(document.body);

    fireEvent.pointerEnter(surface, { clientX: 480, clientY: 270, pointerId: 10 });
    expect(fireEvent.keyDown(document.body, { code: "Space", key: " " })).toBe(false);
    fireEvent.pointerDown(surface, {
      button: 0,
      clientX: 480,
      clientY: 270,
      pointerId: 10,
    });
    fireEvent.pointerMove(surface, {
      button: 0,
      buttons: 1,
      clientX: 520,
      clientY: 300,
      pointerId: 10,
    });

    expect(viewport.querySelector("[data-overlay-zoom-stage]")).toHaveStyle({
      transform: "translate(-80px, -37.5px) scale(1.25)",
    });
    expect(onDraw).not.toHaveBeenCalled();

    fireEvent.pointerUp(surface, {
      button: 0,
      clientX: 520,
      clientY: 300,
      pointerId: 10,
    });
    expect(fireEvent.keyUp(document.body, { code: "Space", key: " " })).toBe(false);
  });

  it("leaves document Space native while the pointer is outside the canvas", () => {
    renderOverlay();
    expect(document.activeElement).toBe(document.body);

    expect(fireEvent.keyDown(document.body, { code: "Space", key: " " })).toBe(true);
    expect(fireEvent.keyUp(document.body, { code: "Space", key: " " })).toBe(true);
  });

  it("keeps consuming Space auto-repeat after a pan ends with the pointer outside the canvas", () => {
    const onDraw = vi.fn();
    renderOverlay({ onDraw });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const viewport = layOutViewport(surface, 960);
    fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });
    expect(document.activeElement).toBe(document.body);

    fireEvent.pointerEnter(surface, { clientX: 480, clientY: 270, pointerId: 11 });
    expect(fireEvent.keyDown(document.body, { code: "Space", key: " " })).toBe(false);
    fireEvent.pointerDown(surface, {
      button: 0,
      clientX: 480,
      clientY: 270,
      pointerId: 11,
    });
    fireEvent.pointerMove(surface, {
      button: 0,
      buttons: 1,
      clientX: 520,
      clientY: 300,
      pointerId: 11,
    });
    expect(viewport).toHaveAttribute("data-panning", "true");

    // Natural release order: left button up first, past the canvas edge, then
    // Space. Pointer capture releases and onPointerLeave clears the inside flag.
    fireEvent.pointerUp(surface, {
      button: 0,
      clientX: 900,
      clientY: 700,
      pointerId: 11,
    });
    fireEvent.pointerLeave(surface);

    // The still-held Space keeps auto-repeating; it must stay consumed so the
    // document cannot scroll mid-hold.
    expect(
      fireEvent.keyDown(document.body, { code: "Space", key: " ", repeat: true }),
    ).toBe(false);
    expect(fireEvent.keyUp(document.body, { code: "Space", key: " " })).toBe(false);
  });

  it("leaves held Space auto-repeat native outside the canvas when no pan happened", () => {
    renderOverlay();
    expect(document.activeElement).toBe(document.body);

    expect(fireEvent.keyDown(document.body, { code: "Space", key: " " })).toBe(true);
    expect(
      fireEvent.keyDown(document.body, { code: "Space", key: " ", repeat: true }),
    ).toBe(true);
    expect(fireEvent.keyUp(document.body, { code: "Space", key: " " })).toBe(true);
  });

  it("keeps drawing in source pixels after zooming and panning the presentation", () => {
    const onDraw = vi.fn();
    renderOverlay({ onDraw });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    layOutViewport(surface, 960);
    fireEvent.wheel(surface, {
      clientX: 480,
      clientY: 270,
      ctrlKey: true,
      deltaY: -100,
    });

    // The DOM reports the one transformed SVG rectangle. The existing shared
    // clientPointToSource path must invert it without any zoom-specific math.
    layOutSurface(surface, 1200, -120, -67.5);
    dragAcross(surface, { xRatio: 0.25, yRatio: 0.25 }, { xRatio: 0.75, yRatio: 0.5 });

    expect(onDraw).toHaveBeenCalledWith({ x: 480, y: 270, width: 960, height: 270 });
  });

  it("turns a drag into a region in source coordinates", () => {
    const onDraw = vi.fn();
    renderOverlay({ onDraw });
    const surface = surfaceElement();
    layOutSurface(surface, 960);

    dragAcross(surface, { xRatio: 0.25, yRatio: 0.25 }, { xRatio: 0.75, yRatio: 0.5 });

    expect(onDraw).toHaveBeenCalledWith({ x: 480, y: 270, width: 960, height: 270 });
  });

  it("ignores a press that never moved", () => {
    const onDraw = vi.fn();
    renderOverlay({ onDraw });
    const surface = surfaceElement();
    layOutSurface(surface, 960);

    dragAcross(surface, { xRatio: 0.5, yRatio: 0.5 }, { xRatio: 0.5, yRatio: 0.5 });

    expect(onDraw).not.toHaveBeenCalled();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("draws nothing when the surface is read-only", () => {
    renderOverlay({ readOnly: true });
    const surface = surfaceElement();
    layOutSurface(surface, 960);

    dragAcross(surface, { xRatio: 0.1, yRatio: 0.1 }, { xRatio: 0.6, yRatio: 0.6 });

    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("preserves F3 selection mode by ignoring a drag that starts on a shape", () => {
    const onDraw = vi.fn();
    renderOverlay({
      initialShapes: [
        { id: "existing", label: "Istniejący", x: 100, y: 100, width: 900, height: 500 },
      ],
      onDraw,
    });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const box = surface.getBoundingClientRect();
    const fill = screen.getByRole("option").querySelector(".df-region-overlay__shape-fill");
    expect(fill).not.toBeNull();

    fireEvent.pointerDown(fill as Element, {
      clientX: box.left + box.width * 0.25,
      clientY: box.top + box.height * 0.25,
      pointerId: 1,
    });
    fireEvent.pointerMove(surface, {
      clientX: box.left + box.width * 0.75,
      clientY: box.top + box.height * 0.75,
      pointerId: 1,
    });
    fireEvent.pointerUp(surface, {
      clientX: box.left + box.width * 0.75,
      clientY: box.top + box.height * 0.75,
      pointerId: 1,
    });

    expect(onDraw).not.toHaveBeenCalled();
  });

  it("lets explicit draw mode start an overlapping gesture inside a shape", () => {
    const onDraw = vi.fn();
    renderOverlay({
      initialShapes: [
        { id: "existing", label: "Istniejący", x: 100, y: 100, width: 900, height: 500 },
      ],
      interactionMode: "draw",
      onDraw,
    });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const box = surface.getBoundingClientRect();
    const fill = screen.getByRole("option").querySelector(".df-region-overlay__shape-fill");
    expect(fill).not.toBeNull();

    fireEvent.pointerDown(fill as Element, {
      clientX: box.left + box.width * 0.25,
      clientY: box.top + box.height * 0.25,
      pointerId: 1,
    });
    fireEvent.pointerMove(surface, {
      clientX: box.left + box.width * 0.75,
      clientY: box.top + box.height * 0.5,
      pointerId: 1,
    });
    fireEvent.pointerUp(surface, {
      clientX: box.left + box.width * 0.75,
      clientY: box.top + box.height * 0.5,
      pointerId: 1,
    });

    expect(onDraw).toHaveBeenCalledWith({ x: 480, y: 270, width: 960, height: 270 });
  });

  it.each(["capturing SVG", "origin shape"] as const)(
    "selects a draw-mode shape exactly once when click reaches the %s",
    (clickTarget) => {
      const onDraw = vi.fn();
      const onSelect = vi.fn();
      renderOverlay({
        initialShapes: [
          { id: "existing", label: "Istniejący", x: 100, y: 100, width: 900, height: 500 },
        ],
        interactionMode: "draw",
        onDraw,
        onSelect,
      });
      const surface = surfaceElement();
      layOutSurface(surface, 960);
      const box = surface.getBoundingClientRect();
      const fill = screen.getByRole("option").querySelector(".df-region-overlay__shape-fill");
      expect(fill).not.toBeNull();
      const point = {
        clientX: box.left + box.width * 0.25,
        clientY: box.top + box.height * 0.25,
        pointerId: 1,
      };

      fireEvent.pointerDown(fill as Element, point);
      fireEvent.pointerUp(surface, point);
      fireEvent.click(clickTarget === "capturing SVG" ? surface : (fill as Element), {
        detail: 1,
      });

      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenCalledWith("existing");
      expect(onDraw).not.toHaveBeenCalled();
    },
  );
});

/*
 * The Done Criterion: a rectangle drawn at one viewport size keeps identical
 * source coordinates after a resize.
 */
describe("coordinates survive a resize", () => {
  it("keeps the drawn geometry byte-identical when the window changes size", () => {
    renderOverlay();
    const surface = surfaceElement();

    layOutSurface(surface, 1440);
    dragAcross(surface, { xRatio: 0.25, yRatio: 0.25 }, { xRatio: 0.75, yRatio: 0.75 });

    const drawnAtWide = shapeGeometry(screen.getByRole("option"));
    expect(drawnAtWide).toEqual({ x: 480, y: 270, width: 960, height: 540 });

    // The window shrinks. Nothing about the region may move.
    layOutSurface(surface, 640);

    expect(shapeGeometry(screen.getByRole("option"))).toEqual(drawnAtWide);
    expect(surface).toHaveAttribute("viewBox", "0 0 1920 1080");
  });

  it("gives the same source rectangle for the same gesture at a different size", () => {
    const wide = vi.fn();
    renderOverlay({ onDraw: wide });
    const wideSurface = surfaceElement();
    layOutSurface(wideSurface, 1440);
    dragAcross(wideSurface, { xRatio: 0.1, yRatio: 0.2 }, { xRatio: 0.6, yRatio: 0.8 });

    // A second overlay laid out at a very different width, and offset in the
    // viewport, so nothing can accidentally agree by sharing an origin.
    const narrow = vi.fn();
    render(<Harness onDraw={narrow} />);
    const narrowImage = screen.getAllByAltText("Obraz referencyjny")[1];
    Object.defineProperty(narrowImage, "naturalWidth", { configurable: true, value: SOURCE.width });
    Object.defineProperty(narrowImage, "naturalHeight", { configurable: true, value: SOURCE.height });
    fireEvent.load(narrowImage);
    const narrowSurface = screen.getAllByRole("listbox", { name: "Regiony HUD" })[1];
    layOutSurface(narrowSurface, 480, 137, 89);
    dragAcross(narrowSurface, { xRatio: 0.1, yRatio: 0.2 }, { xRatio: 0.6, yRatio: 0.8 });

    expect(narrow.mock.calls[0]).toEqual(wide.mock.calls[0]);
  });
});

/*
 * The other Done Criterion: a region is selectable and removable with the
 * keyboard alone. FE-001-F4 inherits this for boxes a dozen pixels wide.
 */
describe("keyboard reach", () => {
  const shapes: OverlayShape[] = [
    { id: "r1", label: "Pasek zdrowia", x: 10, y: 20, width: 100, height: 40 },
    { id: "r2", label: "Licznik amunicji", x: 200, y: 300, width: 120, height: 60 },
    { id: "r3", label: "Zegar rundy", x: 800, y: 40, width: 90, height: 30 },
  ];

  it("exposes the general error tone without changing source geometry", () => {
    renderOverlay({
      initialShapes: [
        { ...shapes[0]!, tone: "error" },
      ],
    });

    const option = screen.getByRole("option");
    expect(option).toHaveClass("df-region-overlay__shape--error");
    expect(shapeGeometry(option)).toEqual({ x: 10, y: 20, width: 100, height: 40 });
  });

  it("exposes every rectangle as an option with its geometry in the name", () => {
    renderOverlay({ initialShapes: shapes });

    expect(
      screen.getByRole("option", {
        name: "Pasek zdrowia: x 10, y 20, width 100, height 40",
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(3);
  });

  it("selects and removes a region without a single click", async () => {
    const user = userEvent.setup();
    renderOverlay({ initialShapes: shapes });

    // Tab reaches the set through its single roving stop.
    await user.tab();
    expect(screen.getAllByRole("option")[0]).toHaveFocus();

    await user.keyboard("{ArrowRight}{ArrowRight}");
    const third = screen.getAllByRole("option")[2];
    expect(third).toHaveFocus();
    expect(third).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{Delete}");

    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(
      screen.queryByRole("option", { name: /Zegar rundy/ }),
    ).not.toBeInTheDocument();
  });

  it("removes with Backspace as well, for keyboards without a Delete key", async () => {
    const user = userEvent.setup();
    renderOverlay({ initialShapes: shapes });

    await user.tab();
    await user.keyboard("{Backspace}");

    expect(screen.queryByRole("option", { name: /Pasek zdrowia/ })).not.toBeInTheDocument();
  });

  it("walks to the ends with Home and End", async () => {
    const user = userEvent.setup();
    renderOverlay({ initialShapes: shapes });

    await user.tab();
    await user.keyboard("{End}");
    expect(screen.getAllByRole("option")[2]).toHaveFocus();

    await user.keyboard("{Home}");
    expect(screen.getAllByRole("option")[0]).toHaveFocus();
  });

  it("keeps exactly one tab stop, so a large set does not trap the keyboard", async () => {
    const user = userEvent.setup();
    renderOverlay({ initialShapes: shapes });

    const tabbable = screen
      .getAllByRole("option")
      .filter((option) => option.getAttribute("tabindex") === "0");
    expect(tabbable).toHaveLength(1);

    await user.tab();
    await user.keyboard("{ArrowRight}");

    const afterMove = screen
      .getAllByRole("option")
      .filter((option) => option.getAttribute("tabindex") === "0");
    expect(afterMove).toHaveLength(1);
    expect(afterMove[0]).toHaveFocus();
  });

  it("marks selection with aria-selected rather than colour alone", async () => {
    const user = userEvent.setup();
    renderOverlay({ initialShapes: shapes });

    const [first] = screen.getAllByRole("option");
    expect(first).toHaveAttribute("aria-selected", "false");

    await user.click(first);

    expect(first).toHaveAttribute("aria-selected", "true");
  });

  it("selects the smaller bbox even when a larger overlapping bbox is painted last", () => {
    const onSelect = vi.fn();
    renderOverlay({
      initialShapes: [
        { id: "character", label: "Pojedyncza cyfra", x: 120, y: 110, width: 19, height: 40 },
        { id: "word", label: "Dwie cyfry", x: 100, y: 100, width: 101, height: 57 },
      ],
      onSelect,
    });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const largeOption = screen.getByRole("option", { name: /Dwie cyfry/ });
    const largeFill = largeOption.querySelector(".df-region-overlay__shape-fill");
    expect(largeFill).not.toBeNull();

    // Source (130, 130) lies inside both boxes. The event is deliberately sent
    // to the larger, later-painted element to prove DOM order is irrelevant.
    fireEvent.click(largeFill as Element, { clientX: 65, clientY: 65 });

    expect(onSelect).toHaveBeenCalledWith("character");
    expect(screen.getByRole("option", { name: /Pojedyncza cyfra/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

describe("direct editing in source coordinates", () => {
  const selected: OverlayShape = {
    id: "selected",
    label: "Wybrany bbox",
    x: 100,
    y: 120,
    width: 40,
    height: 32,
  };

  it("moves the selected bbox and keeps the edited geometry after a resize", () => {
    const onShapeChangeEnd = vi.fn();
    renderOverlay({
      initialSelectedId: selected.id,
      initialShapes: [selected],
      onShapeChangeEnd,
    });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const option = screen.getByRole("option");
    const overlappingHandle = option.querySelector(
      '[data-overlay-handle="south-east"] .df-region-overlay__shape-handle-hit',
    );
    expect(overlappingHandle).not.toBeNull();

    // The 32 CSS-pixel handle target overlaps this small bbox's centre. A real
    // browser therefore targets the handle element there, but the interior
    // gesture must still move instead of accidentally resizing south-east.
    fireEvent.pointerDown(overlappingHandle as Element, {
      clientX: 60,
      clientY: 68,
      pointerId: 1,
    });
    fireEvent.pointerMove(surface, { clientX: 155, clientY: 115, pointerId: 1 });

    expect(shapeGeometry(option)).toEqual({ x: 290, y: 214, width: 40, height: 32 });

    fireEvent.pointerUp(surface, { clientX: 155, clientY: 115, pointerId: 1 });
    expect(onShapeChangeEnd).toHaveBeenCalledWith("selected", {
      x: 290,
      y: 214,
      width: 40,
      height: 32,
    });

    layOutSurface(surface, 480, 137, 89);
    expect(shapeGeometry(option)).toEqual({ x: 290, y: 214, width: 40, height: 32 });
    expect(surface).toHaveAttribute("viewBox", "0 0 1920 1080");
  });

  it("resizes from a fixed-size south-east handle", () => {
    const onShapeChangeEnd = vi.fn();
    renderOverlay({
      initialSelectedId: selected.id,
      initialShapes: [selected],
      onShapeChangeEnd,
    });
    const surface = surfaceElement();
    layOutSurface(surface, 960);
    const option = screen.getByRole("option");
    const handle = option.querySelector(
      '[data-overlay-handle="south-east"] .df-region-overlay__shape-handle-hit',
    );
    expect(handle).not.toBeNull();

    fireEvent.pointerDown(handle as Element, { clientX: 70, clientY: 76, pointerId: 1 });
    fireEvent.pointerMove(surface, { clientX: 90, clientY: 90, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 90, clientY: 90, pointerId: 1 });

    expect(onShapeChangeEnd).toHaveBeenCalledWith("selected", {
      x: 100,
      y: 120,
      width: 80,
      height: 60,
    });
    expect(shapeGeometry(option)).toEqual({ x: 100, y: 120, width: 80, height: 60 });
  });

  /*
   * Every other resize test presses the handle's exact centre, so a zero grab
   * offset was the only case ever covered — which is how an absolute corner
   * assignment survived two review rounds. This one grabs beside the corner on
   * purpose and pins the bbox that comes out.
   */
  it("resizes by how far the pointer travelled, not by where the handle was grabbed", () => {
    const onShapeChange = vi.fn();
    const onShapeChangeEnd = vi.fn();
    renderOverlay({
      initialSelectedId: selected.id,
      initialShapes: [selected],
      onShapeChange,
      onShapeChangeEnd,
    });
    const surface = surfaceElement();
    // 960 CSS px for a 1920 px source: one CSS pixel is two source pixels.
    layOutSurface(surface, 960);
    const option = screen.getByRole("option");
    const handle = option.querySelector(
      '[data-overlay-handle="south-east"] .df-region-overlay__shape-handle-hit',
    );
    expect(handle).not.toBeNull();

    // The south-east corner is (140, 152); this grab misses it by 6 source
    // pixels on both axes.
    fireEvent.pointerDown(handle as Element, { clientX: 73, clientY: 79, pointerId: 1 });

    // Holding the handle is not an edit: nothing may change before the pointer
    // moves, least of all by the size of the miss.
    expect(onShapeChange).not.toHaveBeenCalled();
    expect(shapeGeometry(option)).toEqual({ x: 100, y: 120, width: 40, height: 32 });

    fireEvent.pointerMove(surface, { clientX: 78, clientY: 83, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 78, clientY: 83, pointerId: 1 });

    // The pointer travelled +10 and +8 source pixels, so the bbox grows by
    // exactly that. Dropping the offset would add the 6 px miss on top and
    // give 56×46.
    expect(onShapeChangeEnd).toHaveBeenCalledWith("selected", {
      x: 100,
      y: 120,
      width: 50,
      height: 40,
    });
    expect(shapeGeometry(option)).toEqual({ x: 100, y: 120, width: 50, height: 40 });
  });

  /*
   * A reading the size of the ones this screen actually edits. Both gestures
   * have to exist on it: the interior moves even when the event was aimed at a
   * handle, and the corner still resizes.
   */
  describe("a bbox the size of a real OCR reading", () => {
    const reading: OverlayShape = {
      id: "selected",
      label: "Odczyt OCR",
      x: 300,
      y: 260,
      width: 19,
      height: 40,
    };

    function renderReading() {
      const onShapeChangeEnd = vi.fn();
      renderOverlay({
        initialSelectedId: reading.id,
        initialShapes: [reading],
        onShapeChangeEnd,
      });
      const surface = surfaceElement();
      layOutSurface(surface, 960);
      const option = screen.getByRole("option");
      const handle = option.querySelector(
        '[data-overlay-handle="south-east"] .df-region-overlay__shape-handle-hit',
      );
      expect(handle).not.toBeNull();
      return { handle: handle as Element, onShapeChangeEnd, option, surface };
    }

    it("moves from a point inside it, even when the event reached a handle", () => {
      const { handle, onShapeChangeEnd, option, surface } = renderReading();

      // Source (309, 280): strictly inside the 19×40 box.
      fireEvent.pointerDown(handle, { clientX: 154.5, clientY: 140, pointerId: 1 });
      fireEvent.pointerMove(surface, { clientX: 162, clientY: 152.5, pointerId: 1 });
      fireEvent.pointerUp(surface, { clientX: 162, clientY: 152.5, pointerId: 1 });

      expect(onShapeChangeEnd).toHaveBeenCalledWith("selected", {
        x: 315,
        y: 285,
        width: 19,
        height: 40,
      });
      expect(shapeGeometry(option)).toEqual({ x: 315, y: 285, width: 19, height: 40 });
    });

    it("resizes from a point diagonally outside its south-east corner", () => {
      const { handle, onShapeChangeEnd, option, surface } = renderReading();

      // Source (322, 302): three and two pixels past the corner (319, 300),
      // inside the corner target that `handleTargetRect` puts there.
      fireEvent.pointerDown(handle, { clientX: 161, clientY: 151, pointerId: 1 });
      fireEvent.pointerMove(surface, { clientX: 165, clientY: 160, pointerId: 1 });
      fireEvent.pointerUp(surface, { clientX: 165, clientY: 160, pointerId: 1 });

      expect(onShapeChangeEnd).toHaveBeenCalledWith("selected", {
        x: 300,
        y: 260,
        width: 27,
        height: 58,
      });
      expect(shapeGeometry(option)).toEqual({ x: 300, y: 260, width: 27, height: 58 });
    });
  });

});

describe("the picture itself", () => {
  it("reports the natural dimensions it decoded, not the displayed size", () => {
    const onSourceResolved = vi.fn();
    render(
      <RegionOverlay
        imageAlt="Obraz referencyjny"
        imageUrl="/api/v1/assets/references/asset-1"
        label="Regiony HUD"
        onSourceResolved={onSourceResolved}
        source={null}
      />,
    );

    const image = screen.getByAltText("Obraz referencyjny");
    Object.defineProperty(image, "naturalWidth", { configurable: true, value: 2560 });
    Object.defineProperty(image, "naturalHeight", { configurable: true, value: 1440 });
    fireEvent.load(image);

    expect(onSourceResolved).toHaveBeenCalledWith({ width: 2560, height: 1440 });
  });

  it("reports a failed load so the screen can explain it", () => {
    const onImageError = vi.fn();
    render(
      <RegionOverlay
        imageAlt="Obraz referencyjny"
        imageUrl="/api/v1/assets/references/missing"
        label="Regiony HUD"
        onImageError={onImageError}
        source={null}
      />,
    );

    fireEvent.error(screen.getByAltText("Obraz referencyjny"));

    expect(onImageError).toHaveBeenCalledTimes(1);
  });

  it("stops accepting input while disabled", () => {
    const onDraw = vi.fn();
    render(
      <RegionOverlay
        disabled
        imageAlt="Obraz referencyjny"
        imageUrl="/api/v1/assets/references/asset-1"
        label="Regiony HUD"
        onDraw={onDraw}
        shapes={[{ id: "r1", label: "Pasek zdrowia", x: 10, y: 20, width: 100, height: 40 }]}
        source={SOURCE}
      />,
    );
    const surface = surfaceElement();
    layOutSurface(surface, 960);

    dragAcross(surface, { xRatio: 0.1, yRatio: 0.1 }, { xRatio: 0.5, yRatio: 0.5 });

    expect(onDraw).not.toHaveBeenCalled();
    expect(within(surface).getByRole("option")).toHaveAttribute("tabindex", "-1");
  });
});

describe("fill: the whole frame fits the field (FE-025, replaces the FE-022 crop)", () => {
  function squareViewport(this: Element): DOMRect {
    const size = this.classList.contains("df-region-overlay") ? 400 : 0;
    return {
      left: 0,
      top: 0,
      width: size,
      height: size,
      right: size,
      bottom: size,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
  }

  it("starts with the whole frame in the field, centred, and zoom still works", async () => {
    const user = userEvent.setup();
    const spy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(squareViewport);
    try {
      render(
        <RegionOverlay
          fill
          imageAlt="Frame"
          imageUrl="/frame.png"
          label="Boxes"
          shapes={[]}
          source={SOURCE}
        />,
      );

      // 1920 × 1080 in a 400 × 400 field: the whole frame is 400 × 225,
      // centred 87.5 px from the top — nothing is cropped. FE-033: the value
      // is against source pixels, 400 / 1920 = 21 %.
      const zoom = screen.getByRole("status", { name: "Canvas zoom" });
      expect(zoom).toHaveTextContent("21%");
      const stage = document.querySelector<HTMLElement>(".df-region-overlay__zoom-stage");
      expect(stage?.style.width).toBe("400px");
      expect(stage?.style.height).toBe("225px");
      expect(stage?.style.top).toBe("87.5px");
      expect(stage?.style.left).toBe("0px");
      expect(stage?.style.transform).toBe("translate(0px, 0px) scale(1)");
      expect(screen.getByRole("button", { name: "Reset view" })).toBeDisabled();

      await user.click(screen.getByRole("button", { name: "Zoom in" }));
      expect(zoom).toHaveTextContent("26%");
      await user.click(screen.getByRole("button", { name: "Reset view" }));
      expect(zoom).toHaveTextContent("21%");
      expect(stage?.style.transform).toBe("translate(0px, 0px) scale(1)");
    } finally {
      spy.mockRestore();
    }
  });

  // FE-033 (user, 2026-11-26): never upscale at the start — like Roboflow.
  it("starts a frame smaller than the field at 1:1, centred, and zooms out to half", async () => {
    const user = userEvent.setup();
    const wideField = function (this: Element): DOMRect {
      const width = this.classList.contains("df-region-overlay") ? 1600 : 0;
      const height = this.classList.contains("df-region-overlay") ? 900 : 0;
      return {
        left: 0,
        top: 0,
        width,
        height,
        right: width,
        bottom: height,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect;
    };
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(wideField);
    try {
      render(
        <RegionOverlay
          fill
          imageAlt="Frame"
          imageUrl="/frame.png"
          label="Boxes"
          shapes={[]}
          source={{ width: 1280, height: 720 }}
        />,
      );

      const zoom = screen.getByRole("status", { name: "Canvas zoom" });
      const stage = document.querySelector<HTMLElement>(".df-region-overlay__zoom-stage");
      expect(stage?.style.width).toBe("1280px");
      expect(stage?.style.height).toBe("720px");
      expect(stage?.style.left).toBe("160px");
      expect(stage?.style.top).toBe("90px");
      expect(zoom).toHaveTextContent("100%");

      const zoomOut = screen.getByRole("button", { name: "Zoom out" });
      for (let step = 0; step < 6; step += 1) {
        if (!zoomOut.hasAttribute("disabled")) {
          await user.click(zoomOut);
        }
      }
      expect(zoom).toHaveTextContent("50%");
      expect(zoomOut).toBeDisabled();
      expect(screen.getByRole("button", { name: "Pan" })).toBeDisabled();

      // Ctrl-wheel at the floor stays the picture's gesture.
      const surface = document.querySelector(".df-region-overlay__surface") as Element;
      expect(fireEvent.wheel(surface, { clientX: 800, clientY: 450, ctrlKey: true, deltaY: 100 })).toBe(
        false,
      );
      expect(zoom).toHaveTextContent("50%");

      await user.click(screen.getByRole("button", { name: "Reset view" }));
      expect(zoom).toHaveTextContent("100%");
    } finally {
      spy.mockRestore();
    }
  });

  it("keeps the tools in a row under the picture, never over it", () => {
    render(
      <RegionOverlay
        fill
        imageAlt="Frame"
        imageUrl="/frame.png"
        label="Boxes"
        shapes={[]}
        source={SOURCE}
        trailing={<span>Run slot</span>}
      />,
    );
    const viewport = document.querySelector(".df-region-overlay");
    const toolbar = document.querySelector(".df-region-overlay__toolbar");
    expect(viewport).not.toContainElement(toolbar as HTMLElement);
    expect(toolbar).toHaveTextContent("Run slot");
  });
});


describe("active annotation labels", () => {
  const shapes: OverlayShape[] = [
    { id: "ocr", label: "1, source OCR", displayLabel: "1 · 100%", detailLabel: "OCR confidence 100%", sourceKind: "ocr", x: 100, y: 100, width: 20, height: 30 },
    { id: "manual", label: "9, source manual", displayLabel: "9", sourceKind: "manual", x: 200, y: 100, width: 20, height: 30 },
  ];
  it("keeps every box accessible while showing one label for selection, pointer or keyboard focus", () => {
    const { container, rerender } = render(
      <RegionOverlay imageUrl="/frame.png" imageAlt="Frame" label="Boxes" source={SOURCE} shapes={shapes} selectedId="ocr" labelVisibility="active" />,
    );
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(screen.getByRole("option", { name: /1, source OCR.*OCR confidence 100%/ })).toBeInTheDocument();
    const visibleLabels = () => [...container.querySelectorAll("[data-overlay-label-for]")].map((e) => e.getAttribute("data-overlay-label-for"));
    expect(visibleLabels()).toEqual(["ocr"]);
    expect(screen.getByLabelText("Annotation details")).toHaveTextContent("1 · 100% · OCR");
    fireEvent.focus(screen.getByRole("option", { name: /1, source OCR/ }));
    fireEvent.pointerOver(screen.getByRole("option", { name: /9, source manual/ }));
    expect(visibleLabels()).toEqual(["manual"]);
    expect(screen.getByLabelText("Annotation details")).toHaveTextContent("1 · 100% · OCR");
    fireEvent.pointerLeave(screen.getByRole("listbox", { name: "Boxes" }));
    expect(visibleLabels()).toEqual(["ocr"]);
    fireEvent.focus(screen.getByRole("option", { name: /9, source manual/ }));
    expect(visibleLabels()).toEqual(["manual"]);
    rerender(<RegionOverlay imageUrl="/frame.png" imageAlt="Frame" label="Boxes" source={SOURCE} shapes={[shapes[0]]} selectedId="ocr" labelVisibility="active" />);
    expect(visibleLabels()).toEqual(["ocr"]);
  });
  it("keeps Setup labels visible by default and always displays an unsaved draft", () => {
    const { container, rerender } = render(<RegionOverlay imageUrl="/frame.png" imageAlt="Frame" label="Boxes" source={SOURCE} shapes={shapes} />);
    expect(container.querySelectorAll("[data-overlay-label-for]")).toHaveLength(2);
    rerender(<RegionOverlay imageUrl="/frame.png" imageAlt="Frame" label="Boxes" source={SOURCE} shapes={[...shapes, { ...shapes[0], id: "draft", tone: "draft", displayLabel: "Box" }]} labelVisibility="active" />);
    expect(container.querySelectorAll("[data-overlay-label-for]")).toHaveLength(1);
    expect(container.querySelector('[data-overlay-label-for="draft"]')).toBeInTheDocument();
  });
});

it("resolves hover to the smallest nested box, even when the enclosing box is rendered last", () => {
  const { container } = render(<RegionOverlay imageUrl="/frame.png" imageAlt="Frame" label="Nested boxes" source={SOURCE} labelVisibility="active" shapes={[
    { id: "small", label: "Small", displayLabel: "Small", x: 100, y: 100, width: 20, height: 30 },
    { id: "large", label: "Large", displayLabel: "Large", x: 0, y: 0, width: 500, height: 500 },
  ]} />);
  const surface = screen.getByRole("listbox", { name: "Nested boxes" });
  layOutSurface(surface, 1920);
  const enclosing = screen.getByRole("option", { name: /Large/ });
  fireEvent.pointerMove(enclosing, { clientX: 110, clientY: 110 });
  expect(container.querySelector('[data-overlay-label-for="small"]')).toBeInTheDocument();
  fireEvent.pointerMove(enclosing, { clientX: 300, clientY: 300 });
  expect(container.querySelector('[data-overlay-label-for="large"]')).toBeInTheDocument();
  fireEvent.focus(screen.getByRole("option", { name: /Small/ }));
  fireEvent.pointerOver(enclosing, { clientX: 300, clientY: 300 });
  fireEvent.pointerLeave(surface);
  expect(container.querySelector('[data-overlay-label-for="small"]')).toBeInTheDocument();
});
