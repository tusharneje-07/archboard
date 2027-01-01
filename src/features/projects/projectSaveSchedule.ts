export const PROJECT_SAVE_IDLE_MS = 2500;
export const LOCAL_PROJECT_SAVE_IDLE_MS = 500;

/** Debounce cloud saves until editing pauses, coalescing bursts into one trailing upload. */
export function createProjectSaveSchedule<T>(
  publish: (snapshot: T, keepalive: boolean) => void,
  idleMs = PROJECT_SAVE_IDLE_MS,
) {
  let latest: T | undefined;
  let flushed: T | undefined;
  let pending = false;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const flush = (keepalive = false) => {
    if (closed || latest === undefined) {
      return;
    }
    clear();
    if (keepalive && flushed === latest) {
      return;
    }
    publish(latest, keepalive);
    if (keepalive) {
      flushed = latest;
    }
    pending = false;
  };
  return {
    submit(snapshot: T) {
      if (closed) {
        return;
      }
      latest = snapshot;
      pending = true;
      clear();
      timer = setTimeout(() => {
        timer = undefined;
        if (pending) {
          flush();
        }
      }, idleMs);
    },
    flush,
    flushPending() {
      if (!pending) {
        return false;
      }
      flush();
      return true;
    },
    close() {
      closed = true;
      clear();
    },
  };
}
