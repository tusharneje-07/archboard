export const PROJECT_SAVE_IDLE_MS = 350;

/** Publish immediately after idle, then retain one trailing snapshot until the burst ends. */
export function createProjectSaveSchedule<T>(publish: (snapshot: T, keepalive: boolean) => void) {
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
      if (timer === undefined) {
        publish(snapshot, false);
        pending = false;
      }
      clear();
      timer = setTimeout(() => {
        timer = undefined;
        if (pending) {
          flush();
        }
      }, PROJECT_SAVE_IDLE_MS);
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
