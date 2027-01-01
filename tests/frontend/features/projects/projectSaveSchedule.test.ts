import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  createProjectSaveSchedule,
  LOCAL_PROJECT_SAVE_IDLE_MS,
  PROJECT_SAVE_IDLE_MS,
} from "../../../../src/features/projects/projectSaveSchedule";
import { observeProjectSyncLifecycle } from "../../../../src/features/projects/projectSyncLifecycle";

type VisibilityState = { visibilityState: DocumentVisibilityState };

afterEach(() => vi.useRealTimers());

describe("debounced cloud project saves", () => {
  it("coalesces bursts and uploads once after the idle delay", async () => {
    vi.useFakeTimers();
    const publish = vi.fn();
    const schedule = createProjectSaveSchedule<number>(publish);
    schedule.submit(1);
    await vi.advanceTimersByTimeAsync(100);
    schedule.submit(2);
    schedule.submit(3);
    expect(publish).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(PROJECT_SAVE_IDLE_MS - 1);
    expect(publish).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(publish.mock.calls).toEqual([[3, false]]);
    schedule.submit(4);
    await vi.advanceTimersByTimeAsync(PROJECT_SAVE_IDLE_MS);
    expect(publish.mock.calls).toEqual([
      [3, false],
      [4, false],
    ]);
    schedule.close();
  });

  it("flushes the latest pending snapshot with keepalive exactly once", async () => {
    vi.useFakeTimers();
    const publish = vi.fn();
    const schedule = createProjectSaveSchedule<number>(publish);
    schedule.submit(1);
    schedule.submit(2);
    schedule.flush(true);
    schedule.flush(true);
    await vi.advanceTimersByTimeAsync(PROJECT_SAVE_IDLE_MS + 500);
    expect(publish.mock.calls).toEqual([[2, true]]);
    schedule.close();
    schedule.submit(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("publishes pending work immediately on connectivity recovery", () => {
    vi.useFakeTimers();
    const publish = vi.fn();
    const schedule = createProjectSaveSchedule<number>(publish);
    schedule.submit(1);
    schedule.submit(2);
    expect(schedule.flushPending()).toBe(true);
    expect(publish.mock.calls).toEqual([[2, false]]);
    expect(schedule.flushPending()).toBe(false);
    schedule.close();
  });
});

describe("debounced local development project saves", () => {
  it("coalesces frequent edits and writes promptly after the editing pause", async () => {
    vi.useFakeTimers();
    const publish = vi.fn();
    const schedule = createProjectSaveSchedule<number>(publish, LOCAL_PROJECT_SAVE_IDLE_MS);
    schedule.submit(1);
    await vi.advanceTimersByTimeAsync(200);
    schedule.submit(2);
    await vi.advanceTimersByTimeAsync(LOCAL_PROJECT_SAVE_IDLE_MS - 1);
    expect(publish).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(publish.mock.calls).toEqual([[2, false]]);
    schedule.close();
  });
});

describe("project sync lifecycle events", () => {
  it("flushes on hidden and pagehide, retries on online, and removes its listeners", () => {
    const page = new EventTarget();
    const visibilityState: VisibilityState = { visibilityState: "visible" };
    const visibility = Object.assign(new EventTarget(), visibilityState);
    const flush = vi.fn();
    const retry = vi.fn();
    const cleanup = observeProjectSyncLifecycle(page, visibility, flush, retry);
    visibility.dispatchEvent(new Event("visibilitychange"));
    expect(flush).not.toHaveBeenCalled();
    visibility.visibilityState = "hidden";
    visibility.dispatchEvent(new Event("visibilitychange"));
    page.dispatchEvent(new Event("pagehide"));
    page.dispatchEvent(new Event("online"));
    expect(flush).toHaveBeenCalledTimes(2);
    expect(retry).toHaveBeenCalledTimes(1);
    cleanup();
    page.dispatchEvent(new Event("online"));
    page.dispatchEvent(new Event("pagehide"));
    visibility.dispatchEvent(new Event("visibilitychange"));
    expect(flush).toHaveBeenCalledTimes(2);
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
