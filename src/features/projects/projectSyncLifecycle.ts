type PageEvents = Pick<Window, "addEventListener" | "removeEventListener">;
type VisibilityEvents = Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;

/** Connect browser lifecycle events and return one cleanup for the project session. */
export function observeProjectSyncLifecycle(
  page: PageEvents,
  visibility: VisibilityEvents,
  flush: () => void,
  retry: () => void,
) {
  const onVisibilityChange = () => {
    if (visibility.visibilityState === "hidden") {
      flush();
    }
  };
  page.addEventListener("pagehide", flush);
  page.addEventListener("online", retry);
  visibility.addEventListener("visibilitychange", onVisibilityChange);
  return () => {
    page.removeEventListener("pagehide", flush);
    page.removeEventListener("online", retry);
    visibility.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
