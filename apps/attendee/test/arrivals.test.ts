// @vitest-environment happy-dom
/**
 * Arrivals living background (packages/ui/src/theme/arrivals.ts + living.tsx):
 * - computeCalm preserves `prev` so setCalm redraws only changed cells (never clears whole canvas).
 * - stats.fps matches the 12 desktop / 10 phone target cap.
 * - LivingArrivals defers calm-mask measurement during active scrolling/typing (0 setCalm calls
 *   while holding), settles once after input stops, skips no-op DOM ticks, and does not bounce
 *   stop()/start() under prefers-reduced-motion.
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createArrivals } from "../../../packages/ui/src/theme/arrivals";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function installCanvasStub(width = 800, height = 600) {
  let clearWholeCount = 0;
  let drawImageCount = 0;
  const makeCtx = (cv: HTMLCanvasElement) => ({
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    font: "",
    textAlign: "start",
    textBaseline: "alphabetic",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn((x: number, y: number, w: number, h: number) => {
      if (x === 0 && y === 0 && w === cv.width && h === cv.height && w > 0 && h > 0) clearWholeCount++;
    }),
    drawImage: vi.fn(() => {
      drawImageCount++;
    }),
    fillText: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    putImageData: vi.fn(),
    getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),
    })),
  });

  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function getContext(this: HTMLCanvasElement) {
    return makeCtx(this) as unknown as CanvasRenderingContext2D;
  } as unknown as typeof HTMLCanvasElement.prototype.getContext;

  const origBcr = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return { left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  };

  class StubObserver {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  const origRO = globalThis.ResizeObserver;
  const origIO = globalThis.IntersectionObserver;
  globalThis.ResizeObserver = StubObserver as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver = StubObserver as unknown as typeof IntersectionObserver;

  return {
    resetCounts() {
      clearWholeCount = 0;
      drawImageCount = 0;
    },
    counts: () => ({ clearWholeCount, drawImageCount }),
    restore() {
      HTMLCanvasElement.prototype.getContext = origGetContext;
      HTMLElement.prototype.getBoundingClientRect = origBcr;
      globalThis.ResizeObserver = origRO;
      globalThis.IntersectionObserver = origIO;
    },
  };
}

describe("createArrivals renderer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports 12 fps desktop / 10 fps mobile and preserves dirty-cell cache across setCalm()", () => {
    const stub = installCanvasStub(1024, 768);
    const origMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia;
    const host = document.createElement("div");
    document.body.appendChild(host);
    try {
      const bg = createArrivals(host, { pointer: false });
      expect(bg.stats.fps).toBe(12);

      // Initial resize cleared & painted once; subsequent setCalm with unchanged/empty rects
      // must NOT wipe `prev` (no full-canvas clearRect) and must redraw 0 unchanged cells.
      stub.resetCounts();
      bg.setCalm([]);
      expect(stub.counts().clearWholeCount).toBe(0);
      expect(bg.stats.cellsRedrawnLastFrame).toBe(0);

      bg.destroy();
    } finally {
      host.remove();
      window.matchMedia = origMatchMedia;
      stub.restore();
    }
  });

  it("caps mobile widths (<640 px) at 10 fps", () => {
    const stub = installCanvasStub(390, 844);
    const origMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia;
    const host = document.createElement("div");
    document.body.appendChild(host);
    try {
      const bg = createArrivals(host, { pointer: false });
      expect(bg.stats.fps).toBe(10);
      bg.destroy();
    } finally {
      host.remove();
      window.matchMedia = origMatchMedia;
      stub.restore();
    }
  });
});

describe("LivingArrivals scroll/typing throttling", () => {
  const mockBg = {
    start: vi.fn(),
    stop: vi.fn(),
    setTheme: vi.fn(),
    setMotion: vi.fn(),
    setCalm: vi.fn(),
    destroy: vi.fn(),
  };
  let reduced = false;
  let origMatchMedia: typeof window.matchMedia;
  let origRaf: typeof window.requestAnimationFrame;
  let origCancelRaf: typeof window.cancelAnimationFrame;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    for (const fn of Object.values(mockBg)) fn.mockReset();
    reduced = false;
    origMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn(() => ({ matches: reduced, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia;
    origRaf = window.requestAnimationFrame;
    origCancelRaf = window.cancelAnimationFrame;
    window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(performance.now()), 16);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
  });

  afterEach(() => {
    vi.useRealTimers();
    window.matchMedia = origMatchMedia;
    window.requestAnimationFrame = origRaf;
    window.cancelAnimationFrame = origCancelRaf;
    vi.doUnmock("../../../packages/ui/src/theme/arrivals");
  });

  it("defers calm measurement during active scroll bursts and settles once afterwards", async () => {
    vi.doMock("../../../packages/ui/src/theme/arrivals", () => ({
      createArrivals: () => mockBg,
    }));
    const { default: LivingArrivals } = await import("../../../packages/ui/src/theme/living");

    const appRoot = document.createElement("div");
    appRoot.id = "root";
    const btn = document.createElement("button");
    btn.textContent = "Sign in";
    let top = 100;
    btn.getClientRects = () => [{ left: 20, top, right: 120, bottom: top + 40, width: 100, height: 40 }] as unknown as DOMRectList;
    appRoot.appendChild(btn);
    document.body.appendChild(appRoot);

    const mount = document.createElement("div");
    document.body.appendChild(mount);
    const root = createRoot(mount);

    try {
      act(() => root.render(createElement(LivingArrivals)));
      vi.advanceTimersByTime(32);
      expect(mockBg.setCalm).toHaveBeenCalledTimes(1);
      expect(mockBg.start).toHaveBeenCalledTimes(1);

      mockBg.setCalm.mockClear();
      mockBg.stop.mockClear();
      mockBg.start.mockClear();

      // Simulate 15 rapid scroll frames (every 16 ms): must stop once and NEVER call setCalm mid-scroll.
      for (let i = 0; i < 15; i++) {
        top += 20;
        window.dispatchEvent(new Event("scroll"));
        vi.advanceTimersByTime(16);
      }
      expect(mockBg.stop).toHaveBeenCalledTimes(1);
      expect(mockBg.setCalm).toHaveBeenCalledTimes(0);
      expect(mockBg.start).toHaveBeenCalledTimes(0);

      // Once scrolling stops, calm settles ONCE (~160 ms + 1 rAF) before animation resumes at 700 ms.
      vi.advanceTimersByTime(200);
      expect(mockBg.setCalm).toHaveBeenCalledTimes(1);
      expect(mockBg.start).toHaveBeenCalledTimes(0);

      // After 700 ms quiet, animation resumes cleanly.
      vi.advanceTimersByTime(600);
      expect(mockBg.start).toHaveBeenCalledTimes(1);
    } finally {
      act(() => root.unmount());
      mount.remove();
      appRoot.remove();
    }
  });

  it("does not toggle stop/start under prefers-reduced-motion", async () => {
    reduced = true;
    vi.doMock("../../../packages/ui/src/theme/arrivals", () => ({
      createArrivals: () => mockBg,
    }));
    const { default: LivingArrivals } = await import("../../../packages/ui/src/theme/living");

    const mount = document.createElement("div");
    document.body.appendChild(mount);
    const root = createRoot(mount);
    try {
      act(() => root.render(createElement(LivingArrivals)));
      vi.advanceTimersByTime(32);
      mockBg.start.mockClear();
      mockBg.stop.mockClear();

      window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
      vi.advanceTimersByTime(1000);
      expect(mockBg.stop).not.toHaveBeenCalled();
      expect(mockBg.start).not.toHaveBeenCalled();
    } finally {
      act(() => root.unmount());
      mount.remove();
    }
  });
});
