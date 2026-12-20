import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { createProjectSaveSchedule } from "../../../../src/features/projects/projectSaveSchedule";
import { observeProjectSyncLifecycle } from "../../../../src/features/projects/projectSyncLifecycle";

type VisibilityState = { visibilityState: DocumentVisibilityState };

afterEach(() => vi.useRealTimers());

describe("leading and trailing project saves", () => {
  it("uploads on the leading edge, coalesces the burst, and leads again after idle", async () => {
    vi.useFakeTimers();
    const publish = vi.fn();
    const schedule = createProjectSaveSchedule<number>(publish);
    schedule.submit(1);
    expect(publish.mock.calls).toEqual([[1, false]]);
    await vi.advanceTimersByTimeAsync(100);
    schedule.submit(2);
    schedule.submit(3);
    await vi.advanceTimersByTimeAsync(349);
    expect(publish).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(publish.mock.calls).toEqual([
      [1, false],
      [3, false],
    ]);
    schedule.submit(4);
    expect(publish.mock.calls[2]).toEqual([4, false]);
    schedule.close();
  });

  it("does not repeat an isolated leading-edge upload on the trailing edge", async () => {
    vi.useFakeTimers();
    const publish = vi.fn();
    const schedule = createProjectSaveSchedule<number>(publish);
    schedule.submit(1);
    await vi.advanceTimersByTimeAsync(350);
    expect(publish).toHaveBeenCalledTimes(1);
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
    await vi.advanceTimersByTimeAsync(500);
    expect(publish.mock.calls).toEqual([
      [1, false],
      [2, true],
    ]);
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
    expect(publish.mock.calls).toEqual([
      [1, false],
      [2, false],
    ]);
    expect(schedule.flushPending()).toBe(false);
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
