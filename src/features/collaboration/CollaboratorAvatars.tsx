import type { PeerPresence } from "./collaboration-protocol";
import type { CollabConnectionStatus } from "./useCollaboration";

export function CollaboratorAvatars({
  peers,
  status,
  liveShareEnabled,
}: {
  peers: Array<PeerPresence>;
  status: CollabConnectionStatus;
  liveShareEnabled: boolean;
}) {
  if (peers.length === 0 && (!liveShareEnabled || status !== "connected")) {
    return null;
  }

  return (
    <div
      className="flex items-center gap-1.5"
      title={
        peers.length > 0
          ? `${peers.length} collaborator${peers.length === 1 ? "" : "s"} online`
          : "Live sharing connected"
      }
    >
      {peers.length > 0 && (
        <div className="flex -space-x-1.5">
          {peers.slice(0, 5).map((peer) => {
            const initial = (peer.name[0] ?? peer.email[0] ?? "?").toUpperCase();
            return (
              <span
                key={peer.sessionId}
                className="grid size-6 place-items-center rounded-full border-2 border-white text-[10px] font-bold text-white shadow-sm dark:border-(--surface-panel)"
                style={{ backgroundColor: peer.color }}
                title={peer.email ? `${peer.name} (${peer.email})` : peer.name}
              >
                {initial}
              </span>
            );
          })}
          {peers.length > 5 && (
            <span className="grid size-6 place-items-center rounded-full border-2 border-white bg-(--surface-hover) text-[10px] font-bold text-(--text-primary) dark:border-(--surface-panel)">
              +{peers.length - 5}
            </span>
          )}
        </div>
      )}
      {liveShareEnabled && status === "connected" && (
        <span
          className="inline-block size-2 rounded-full bg-emerald-500 shadow-[0_0_0_2px_rgba(16,185,129,0.2)]"
          aria-label="Live sharing connected"
        />
      )}
    </div>
  );
}
