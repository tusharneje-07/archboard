import { Data, Effect, Fiber } from "effect";
import { Check, Copy, Link2, Radio, RefreshCw, ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Select } from "@/components/ui/Select";
import { Text } from "@/components/ui/Text";
import type { PeerPresence } from "@/features/collaboration/collaboration-protocol";
import type { CollabConnectionStatus } from "@/features/collaboration/useCollaboration";

import {
  addProjectCollaborator,
  getProjectCollabLink,
  getProjectCollaborators,
  removeProjectCollaborator,
  updateProjectCollabLink,
  updateProjectCollaborator,
} from "./project-api";
import type { ProjectCollabLink, ProjectCollaborator, ProjectCollaboratorRole } from "./project-api";

class CopyProjectLinkError extends Data.TaggedError("CopyProjectLinkError") {}

const ROLE_OPTIONS: ReadonlyArray<{ value: ProjectCollaboratorRole; label: string }> = [
  { value: "viewer", label: "Can view" },
  { value: "editor", label: "Can edit" },
];

function parseRole(value: string): ProjectCollaboratorRole {
  return value === "editor" ? "editor" : "viewer";
}

function RoleSelect({
  ariaLabel,
  value,
  disabled,
  onChange,
}: {
  ariaLabel: string;
  value: ProjectCollaboratorRole;
  disabled: boolean;
  onChange: (role: ProjectCollaboratorRole) => void;
}) {
  return (
    <div className="w-24 shrink-0">
      <Select
        aria-label={ariaLabel}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(parseRole(event.target.value))}
      >
        {ROLE_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

function PeerList({ peers }: { peers: Array<PeerPresence> }) {
  if (peers.length === 0) {
    return null;
  }
  return (
    <ul className="m-0 mt-2.5 grid list-none gap-1.5 p-0">
      {peers.map((peer) => {
        const initial = (peer.name[0] ?? "?").toUpperCase();
        return (
          <li
            key={peer.sessionId}
            className="flex items-center justify-between gap-2 rounded-(--ui-radius) border border-(--color-ui-teal-330) bg-(--surface-panel) px-2.5 py-1.5 dark:border-(--border-subtle)"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="grid size-6 shrink-0 place-items-center rounded-full text-ui-10 font-bold text-white"
                style={{ backgroundColor: peer.color }}
                aria-hidden="true"
              >
                {initial}
              </span>
              <span className="truncate text-ui-11 text-(--text-primary)">{peer.name}</span>
            </div>
            <span className="rounded-(--ui-radius) bg-(--color-ui-teal-100) px-1.5 py-0.5 text-ui-9 font-bold tracking-[0.04em] text-(--color-ui-teal-880) uppercase dark:bg-(--surface-hover) dark:text-(--text-secondary)">
              Live
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function CollaboratorsSharePanel({
  projectId,
  getAccessToken,
  onAclVersionChange,
  peers = [],
  status = "disconnected",
  isDev,
  isShareGuest = false,
}: {
  projectId: string;
  getAccessToken: () => Promise<string | null>;
  onAclVersionChange?: ((projectId: string, aclVersion: number) => void) | undefined;
  peers?: Array<PeerPresence>;
  status?: CollabConnectionStatus;
  isDev: boolean;
  isShareGuest?: boolean;
}) {
  const [collaborators, setCollaborators] = useState<Array<ProjectCollaborator>>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(!isShareGuest);
  const [link, setLink] = useState<ProjectCollabLink>({
    enabled: false,
    role: "viewer",
    token: "",
    sharePath: "",
  });
  const [linkBusy, setLinkBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<ProjectCollaboratorRole>("viewer");
  const [busy, setBusy] = useState(false);
  const [updatingEmail, setUpdatingEmail] = useState("");
  const [removingEmail, setRemovingEmail] = useState("");
  const [error, setError] = useState("");
  const [copiedKey, setCopiedKey] = useState<"edit" | "share" | null>(null);

  const editUrl = `${window.location.origin}/project/${encodeURIComponent(projectId)}`;
  const shareUrl = link.sharePath ? `${window.location.origin}${link.sharePath}` : "";

  useEffect(() => {
    if (isShareGuest) {
      return;
    }
    let active = true;
    const fiber = Effect.runFork(
      Effect.all([
        getProjectCollaborators(getAccessToken, projectId),
        getProjectCollabLink(getAccessToken, projectId),
      ]).pipe(
        Effect.match({
          onSuccess: ([collabResult, linkResult]) => {
            if (!active) {
              return;
            }
            setCollaborators(collabResult.collaborators);
            setCanManage(collabResult.canManage);
            setLink(linkResult.link);
            const aclVersion = collabResult.aclVersion ?? linkResult.aclVersion;
            if (aclVersion !== undefined) {
              onAclVersionChange?.(projectId, aclVersion);
            }
            setError("");
            setLoading(false);
          },
          onFailure: () => {
            if (!active) {
              return;
            }
            setError("Could not load sharing settings.");
            setLoading(false);
          },
        }),
      ),
    );
    return () => {
      active = false;
      Effect.runFork(Fiber.interrupt(fiber));
    };
  }, [getAccessToken, onAclVersionChange, projectId, isShareGuest]);

  const copyValue = (value: string, key: "edit" | "share") => {
    Effect.runFork(
      Effect.tryPromise({
        try: () => navigator.clipboard.writeText(value),
        catch: () => new CopyProjectLinkError(),
      }).pipe(
        Effect.withSpan("project.copyLink"),
        Effect.match({
          onSuccess: () => {
            setCopiedKey(key);
            window.setTimeout(() => setCopiedKey(null), 1800);
          },
          onFailure: () => setError("Could not copy the link."),
        }),
      ),
    );
  };

  const handleLinkUpdate = (enabled: boolean, role: ProjectCollaboratorRole = link.role, regenerate = false) => {
    setLinkBusy(true);
    setError("");
    Effect.runFork(
      updateProjectCollabLink(getAccessToken, { projectId, enabled, role, regenerate }).pipe(
        Effect.match({
          onSuccess: (result) => {
            setLink(result.link);
            if (result.aclVersion !== undefined) {
              onAclVersionChange?.(projectId, result.aclVersion);
            }
            setLinkBusy(false);
          },
          onFailure: (failure) => {
            setError(failure.message || "Could not update share link.");
            setLinkBusy(false);
          },
        }),
      ),
    );
  };

  const handleInvite = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = email.trim().toLowerCase();
    if (!normalized) {
      setError("Enter an email address.");
      return;
    }
    setBusy(true);
    setError("");
    Effect.runFork(
      addProjectCollaborator(getAccessToken, projectId, normalized, inviteRole).pipe(
        Effect.match({
          onSuccess: ({ collaborator, aclVersion }) => {
            setCollaborators((current) => {
              const filtered = current.filter((item) => item.email !== collaborator.email);
              return [...filtered, collaborator];
            });
            if (aclVersion !== undefined) {
              onAclVersionChange?.(projectId, aclVersion);
            }
            setEmail("");
            setBusy(false);
          },
          onFailure: (failure) => {
            setError(failure.message || "Could not share this project.");
            setBusy(false);
          },
        }),
      ),
    );
  };

  const handleRoleChange = (targetEmail: string, role: ProjectCollaboratorRole) => {
    setUpdatingEmail(targetEmail);
    setError("");
    Effect.runFork(
      updateProjectCollaborator(getAccessToken, projectId, targetEmail, role).pipe(
        Effect.match({
          onSuccess: ({ collaborator, aclVersion }) => {
            setCollaborators((current) =>
              current.map((person) => (person.email === targetEmail ? collaborator : person)),
            );
            if (aclVersion !== undefined) {
              onAclVersionChange?.(projectId, aclVersion);
            }
            setUpdatingEmail("");
          },
          onFailure: (failure) => {
            setError(failure.message || "Could not update access level.");
            setUpdatingEmail("");
          },
        }),
      ),
    );
  };

  const handleRemove = (targetEmail: string) => {
    setRemovingEmail(targetEmail);
    setError("");
    Effect.runFork(
      removeProjectCollaborator(getAccessToken, projectId, targetEmail).pipe(
        Effect.match({
          onSuccess: ({ aclVersion }) => {
            setCollaborators((current) => current.filter((item) => item.email !== targetEmail));
            if (aclVersion !== undefined) {
              onAclVersionChange?.(projectId, aclVersion);
            }
            setRemovingEmail("");
          },
          onFailure: (failure) => {
            setError(failure.message || "Could not remove collaborator.");
            setRemovingEmail("");
          },
        }),
      ),
    );
  };

  if (isShareGuest) {
    return (
      <div className="mb-4 border-b border-(--color-ui-slate-40) pb-4 dark:border-(--border-subtle)">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-ui-11 font-bold text-(--color-ui-blue-170) dark:text-(--text-primary)">
            <ShieldCheck size={14} />
            <span>Shared project session</span>
          </div>
          <span
            className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-ui-9 font-bold tracking-[0.04em] text-emerald-800 uppercase dark:bg-emerald-950/60 dark:text-emerald-300"
            role="status"
          >
            <Radio size={10} aria-hidden="true" />
            {status === "connected" ? "Live" : "Connecting"}
          </span>
        </div>
        <p className="m-0 text-ui-10 leading-[1.45] text-(--color-ui-slate-160) dark:text-(--text-secondary)">
          You have access only to this shared project. Sharing settings can only be changed by the owner.
        </p>
        <PeerList peers={peers} />
      </div>
    );
  }

  return (
    <div className="mb-4 border-b border-(--color-ui-slate-40) pb-4 dark:border-(--border-subtle)">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-ui-11 font-bold text-(--color-ui-blue-170) dark:text-(--text-primary)">
          <Link2 size={14} />
          <span>Share link (anyone with link)</span>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-ui-9 font-bold tracking-[0.04em] uppercase ${
            link.enabled
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
              : "bg-(--surface-hover) text-(--text-secondary)"
          }`}
          role="status"
        >
          <Radio size={10} aria-hidden="true" />
          {link.enabled ? (status === "connected" ? "Live" : "Enabled") : "Off"}
        </span>
      </div>

      {canManage && (
        <label className="mb-2.5 flex cursor-pointer items-center gap-2 rounded-(--ui-radius) border border-(--color-ui-teal-340) bg-(--color-ui-teal-20) px-2.5 py-2 dark:border-(--border-subtle) dark:bg-(--surface-panel)">
          <Checkbox
            checked={link.enabled}
            disabled={loading || linkBusy}
            onChange={(checked) => handleLinkUpdate(checked, link.role)}
          />
          <span className="grid min-w-0 gap-0.5">
            <span className="text-ui-11 font-bold text-(--text-primary)">Enable live share link</span>
            <span className="text-ui-10 text-(--color-ui-slate-160) dark:text-(--text-secondary)">
              Defaults to view-only. Switch to edit when needed — no account required.
            </span>
          </span>
        </label>
      )}

      {link.enabled && shareUrl && (
        <div className="mb-3 grid gap-1.5 rounded-(--ui-radius) border border-(--color-ui-teal-370) bg-(--color-ui-teal-100) p-2.5 dark:border-(--border-subtle) dark:bg-(--surface-panel)">
          <code className="block max-h-14 overflow-auto font-mono text-ui-10 [overflow-wrap:anywhere] text-(--color-ui-teal-900) dark:text-(--text-primary)">
            {shareUrl}
          </code>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1.5">
              <Button variant="secondary" size="compact" type="button" onClick={() => copyValue(shareUrl, "share")}>
                {copiedKey === "share" ? <Check size={12} /> : <Copy size={12} />}
                {copiedKey === "share" ? "Copied" : "Copy link"}
              </Button>
              {canManage && (
                <>
                  <RoleSelect
                    ariaLabel="Share link access level"
                    value={link.role}
                    disabled={linkBusy}
                    onChange={(role) => handleLinkUpdate(true, role)}
                  />
                  <Button
                    variant="quiet"
                    size="compact"
                    type="button"
                    disabled={linkBusy}
                    onClick={() => handleLinkUpdate(true, link.role, true)}
                  >
                    <RefreshCw size={12} /> Rotate
                  </Button>
                </>
              )}
            </div>
            <span className="inline-flex items-center gap-1 text-ui-10 text-(--color-ui-slate-160) dark:text-(--text-secondary)">
              <Users size={12} aria-hidden="true" />
              {peers.length === 0 ? "Waiting for peers" : `${peers.length} connected`}
            </span>
          </div>
        </div>
      )}

      <PeerList peers={peers} />

      <div className="mt-4 mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-ui-11 font-bold text-(--color-ui-blue-170) dark:text-(--text-primary)">
          <Users size={14} />
          <span>Share with people</span>
        </div>
        <Button variant="secondary" size="compact" type="button" onClick={() => copyValue(editUrl, "edit")}>
          {copiedKey === "edit" ? <Check size={12} /> : <Copy size={12} />}
          {copiedKey === "edit" ? "Copied" : "Copy project link"}
        </Button>
      </div>
      <p className="m-0 mb-2.5 text-ui-10 leading-[1.45] text-(--color-ui-slate-160) dark:text-(--text-secondary)">
        Invited people can sign in to view or edit this project based on the role you assign.
      </p>
      {isDev && (
        <p className="m-0 mb-2.5 text-ui-10 leading-[1.45] text-(--color-ui-slate-160) dark:text-(--text-secondary)">
          In the local version, sharing works only for people who can reach this application over your local network.
        </p>
      )}
      {canManage && (
        <form onSubmit={handleInvite} className="mb-2.5 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <Text
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="teammate@example.com"
              aria-label="Collaborator email address"
              disabled={busy}
            />
          </div>
          <RoleSelect
            ariaLabel="Access level for invited collaborator"
            value={inviteRole}
            disabled={busy}
            onChange={setInviteRole}
          />
          <Button variant="primary" type="submit" disabled={busy || !email.trim()}>
            <UserPlus size={13} /> {busy ? "Adding…" : "Add"}
          </Button>
        </form>
      )}
      {error && (
        <p className="m-0 mb-2 text-ui-10 text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="m-0 text-ui-10 text-(--color-ui-slate-160) dark:text-(--text-secondary)">
          Loading collaborators…
        </p>
      ) : collaborators.length > 0 ? (
        <ul className="m-0 grid list-none gap-1.5 p-0">
          {collaborators.map((person) => {
            const initial = (person.email[0] ?? "?").toUpperCase();
            return (
              <li
                key={person.email}
                className="flex items-center justify-between gap-2 rounded-(--ui-radius) border border-(--color-ui-teal-330) bg-(--surface-panel) px-2.5 py-1.5 dark:border-(--border-subtle)"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="grid size-6 shrink-0 place-items-center rounded-full bg-(--color-ui-teal-150) text-ui-10 font-bold text-(--color-ui-teal-880) dark:bg-(--surface-hover) dark:text-(--text-primary)"
                    aria-hidden="true"
                  >
                    {initial}
                  </span>
                  <span className="truncate text-ui-11 text-(--text-primary)">{person.email}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {canManage ? (
                    <RoleSelect
                      ariaLabel={`Access level for ${person.email}`}
                      value={person.role}
                      disabled={updatingEmail === person.email || removingEmail === person.email}
                      onChange={(role) => handleRoleChange(person.email, role)}
                    />
                  ) : (
                    <span className="rounded-(--ui-radius) bg-(--color-ui-teal-100) px-1.5 py-0.5 text-ui-9 font-bold tracking-[0.04em] text-(--color-ui-teal-880) uppercase dark:bg-(--surface-hover) dark:text-(--text-secondary)">
                      {person.role === "editor" ? "Editor" : "Viewer"}
                    </span>
                  )}
                  {canManage && (
                    <Button
                      variant="quiet"
                      type="button"
                      aria-label={`Remove ${person.email}`}
                      disabled={removingEmail === person.email}
                      onClick={() => handleRemove(person.email)}
                    >
                      <Trash2 size={12} />
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 text-ui-10 text-(--color-ui-slate-160) dark:text-(--text-secondary)">
          No collaborators added yet.
        </p>
      )}
    </div>
  );
}
