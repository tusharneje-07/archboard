import {
  Check,
  ChevronRight,
  Copy,
  FileJson,
  Folder,
  FolderInput,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import md5 from "md5";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import logoSrc from "../../../logo.png";
import GradientWaves from "../../components/react-bits/GradientWaves/GradientWaves";
import TechText from "../../components/react-bits/TechText/TechText";
import { ARCHBOARD_VERSION } from "../../version";
import { AssistantSettings } from "../assistant/AssistantSettings";
import { normalizeDiagramEdges, normalizeDiagramNodes, useInitialFocus } from "../diagram/editorModel";
import type { Project } from "../diagram/types";
import { authenticatedProjectRequest, deleteRemoteProjects, saveRemoteProject } from "./project-api";
import {
  compressProject,
  createProjectRecord,
  createWorkspaceRecord,
  deleteProjectRecords,
  deleteWorkspaceRecord,
  downloadSkillFile,
  duplicateProjectRecord,
  moveProjectsToWorkspace,
  navigate,
  projectRouteHash,
  readProject,
  readWorkspaces,
  renameProjectRecord,
  renameWorkspaceRecord,
  storeProjectRecords,
} from "./projectStorage";
import type { ProjectDialog, ProjectSummary, WorkspaceState } from "./types";

function formatStorageSize(bytes: number) {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes,
    unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1).replace(/\.0$/, "")} ${units[unit]}`;
}
function relativeUpdatedLabel(timestamp: number) {
  const days = Math.floor(Math.max(0, Date.now() - timestamp) / 86_400_000);
  if (days === 0) return "Updated recently";
  if (days === 1) return "1 day ago";
  if (days < 7) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks} ${weeks === 1 ? "week" : "weeks"} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} ${months === 1 ? "month" : "months"} ago`;
  const years = Math.floor(days / 365);
  return `${years} ${years === 1 ? "year" : "years"} ago`;
}
export function PremiumAuthScreen({ onStart }: { onStart: () => void }) {
  return (
    <main className="auth-shell">
      <section className="auth-showcase" aria-labelledby="auth-showcase-title">
        <GradientWaves
          className="auth-waves"
          horizonColor="#071b2d"
          waveColor="#0a5968"
          crestColor="#a7e4e5"
          backgroundColor="#071b2d"
          speed={0.24}
          amplitude={2.1}
          waveScale={0.72}
          waveRatio={0.78}
          swell={24}
          turbulence={13}
          tilt={62}
          zoom={1.08}
          fogDepth={18}
          relief={0.92}
          lightAngle={132}
          sheen={0.48}
          brightness={0.96}
          opacity={0.94}
          grain={0.12}
          quality="medium"
          mouseInteraction
          parallaxStrength={0.42}
          mouseStrength={0.48}
          swellOnClick
        />
        <div className="auth-showcase-wash" />
        <div className="auth-showcase-inner">
          <BrandMark />
          <div className="auth-showcase-copy">
            <div className="tech-heading-wrap">
              <h1 id="auth-showcase-title" className="sr-only">
                Shape Systems Clearly
              </h1>
              <TechText
                text={"Shape\nSystems Clearly"}
                fontFamily="Manrope, sans-serif"
                fontWeight={800}
                fontSize={142}
                letterSpacing={-0.065}
                color="#f4ffff"
                accentColor="#9ce5e6"
                align="left"
                reach={190}
                softness={0.72}
                dashLength={4}
                dashGap={3}
                strokeWidth={1.35}
                reveal="letter"
                specks={10}
                selection
                labels={false}
                draggable={false}
                bounce={0.22}
                sweep={false}
                speed={0.7}
                clickKick
                intro="none"
                guides={false}
                className="auth-tech-text"
              />
            </div>
            <p>Turn complex architecture into a shared visual language for the people building what comes next.</p>
          </div>
        </div>
      </section>
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-mobile-brand">
          <BrandMark />
        </div>
        <div className="auth-card-content">
          <div className="auth-accent" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <span className="auth-card-eyebrow">Your architecture workspace</span>
          <h2 id="auth-title">
            Welcome to
            <br />
            <em>Archboard.</em>
          </h2>
          <p>Sign in to keep your diagrams close, your thinking clear, and every project backed up.</p>
          <div className="auth-actions">
            <button className="primary auth-cta" type="button" onClick={onStart}>
              <span>Sign in to workspace</span>
              <svg viewBox="0 0 20 20" width="19" height="19" aria-hidden="true">
                <path
                  d="M3.5 10h11M10.5 5.5 15 10l-4.5 4.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.55"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
          <span className="auth-version">Version {ARCHBOARD_VERSION}</span>
        </div>
      </section>
    </main>
  );
}
export function ProfileScreen({
  userName,
  userEmail,
  profileHash,
  getAccessToken,
  signOut,
  isDev,
}: {
  userName: string;
  userEmail: string;
  profileHash: string;
  getAccessToken: () => Promise<string | null>;
  signOut: () => Promise<void> | void;
  isDev: boolean;
}) {
  const [authToken, setAuthToken] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [assistantNotice, setAssistantNotice] = useState("");
  useEffect(() => {
    if (isDev) {
      setAuthToken("");
      setLoading(false);
      return;
    }
    let cancelled = false;
    setError("");
    setLoading(true);
    void authenticatedProjectRequest<{ ok: true; profile: { authToken: string | null } }>(
      getAccessToken,
      `/${profileHash}/profile`,
      { headers: { "X-Archboard-Email": userEmail } },
    )
      .then((response) => {
        if (!cancelled) setAuthToken(response.profile.authToken ?? "");
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Could not load your profile.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [getAccessToken, profileHash, userEmail, isDev]);
  const createToken = async () => {
    setCreating(true);
    setError("");
    try {
      const response = await authenticatedProjectRequest<{ ok: true; authToken: string }>(
        getAccessToken,
        `/${profileHash}/profile`,
        { method: "POST", headers: { "X-Archboard-Email": userEmail } },
      );
      setAuthToken(response.authToken);
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Could not create your auth token.");
    } finally {
      setCreating(false);
    }
  };
  const copyToken = async () => {
    if (!authToken) return;
    try {
      await navigator.clipboard.writeText(authToken);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("Could not copy the auth token.");
    }
  };
  const deleteToken = async () => {
    if (!authToken || !window.confirm("Revoke your auth token? Integrations using it will stop working.")) return;
    setDeleting(true);
    setError("");
    try {
      await authenticatedProjectRequest<{ ok: true; deleted: boolean }>(getAccessToken, `/${profileHash}/profile`, {
        method: "DELETE",
        headers: { "X-Archboard-Email": userEmail },
      });
      setAuthToken("");
      setCopied(false);
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Could not revoke your auth token.");
    } finally {
      setDeleting(false);
    }
  };
  useEffect(() => {
    const scrollToAssistantSettings = () => {
      if (window.location.hash !== "#assistant-settings") return;
      document.getElementById("assistant-settings")?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    const timer = window.setTimeout(scrollToAssistantSettings, 60);
    window.addEventListener("hashchange", scrollToAssistantSettings);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("hashchange", scrollToAssistantSettings);
    };
  }, []);
  const forgetAssistantHistory = async () => {
    if (!window.confirm("Delete saved assistant conversations for every project? API keys and provider settings stay."))
      return;
    setAssistantNotice("");
    try {
      const module = await import("../assistant/assistantAgent");
      const removed = await module.forgetAllAssistantHistory();
      setAssistantNotice(
        removed
          ? `Cleared ${removed} saved conversation${removed === 1 ? "" : "s"}.`
          : "No saved assistant conversations were found.",
      );
    } catch (reason) {
      setAssistantNotice(reason instanceof Error ? reason.message : "Assistant history could not be deleted.");
    }
  };
  const maskedToken = authToken ? `sk_${"*".repeat(32)}` : "";
  return (
    <main className="profile-page">
      <header className="profile-page-header">
        <BrandMark onClick={() => navigate(profileHash ? `/${profileHash}` : "/")} />
        <div className="profile-page-actions">
          <button
            className="profile-back-button"
            type="button"
            onClick={() => navigate(profileHash ? `/${profileHash}` : "/")}
          >
            <ChevronRight size={15} style={{ transform: "rotate(180deg)" }} /> Workspace
          </button>
          {!isDev && (
            <button className="profile-page-signout" type="button" onClick={() => void signOut()}>
              <LogOut size={14} /> Sign out
            </button>
          )}
        </div>
      </header>
      <section className="profile-page-content">
        <div className="profile-page-intro">
          <span className="eyebrow">Account</span>
          <h1>Your profile</h1>
          <p>Manage your Archboard identity and the credentials used by your diagram integrations.</p>
        </div>
        <div className="profile-page-grid">
          <section className="profile-identity-card">
            <span className="profile-page-avatar">{userName.trim().charAt(0).toUpperCase() || "U"}</span>
            <div>
              <h2>{userName}</h2>
              <p>{userEmail}</p>
            </div>
          </section>
          {!isDev && (
            <section className="profile-token-card" aria-labelledby="profile-token-heading">
              <div className="profile-token-heading">
                <div>
                  <span className="eyebrow">Developer access</span>
                  <h2 id="profile-token-heading">Auth token</h2>
                </div>
                <span className="profile-token-status">{authToken ? "Active" : "Not created"}</span>
              </div>
              <p>
                Use this token with <code>/view-archboard-dig</code> to upload diagrams into presentation mode.
              </p>
              {authToken ? (
                <div className="profile-token-value">
                  <code>{maskedToken}</code>
                  <div className="profile-token-actions">
                    <button
                      type="button"
                      onClick={() => void copyToken()}
                      disabled={deleting}
                      aria-label="Copy auth token"
                      title="Copy auth token"
                    >
                      {copied ? <Check size={16} /> : <Copy size={16} />}
                    </button>
                    <button
                      className="profile-token-revoke"
                      type="button"
                      onClick={() => void deleteToken()}
                      disabled={deleting}
                      aria-label="Revoke auth token"
                    >
                      {deleting ? (
                        "Revoking…"
                      ) : (
                        <>
                          <Trash2 size={14} /> Revoke token
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  className="primary profile-create-token"
                  type="button"
                  onClick={() => void createToken()}
                  disabled={loading || creating}
                >
                  {creating ? "Creating auth token…" : loading ? "Loading…" : "Create auth token"}
                </button>
              )}
              {copied && (
                <span className="profile-copy-status" role="status">
                  Copied to clipboard
                </span>
              )}
              {error && (
                <p className="profile-token-error" role="alert">
                  {error}
                </p>
              )}
              <small>Keep this token private. It is unique to your account.</small>
            </section>
          )}
        </div>
        <section
          className="profile-settings-section"
          id="assistant-settings"
          aria-labelledby="profile-settings-heading"
        >
          <div className="profile-settings-intro">
            <div className="profile-settings-intro-heading">
              <span className="eyebrow">Settings</span>
              <h2 id="profile-settings-heading">Assistant</h2>
            </div>
            <div className="profile-settings-intro-copy">
              <p>Choose the provider and model your diagrams use, and connect a ChatGPT plan or an API key.</p>
              <small>Keys stay in this browser and go directly to the provider. Archboard never receives them.</small>
            </div>
          </div>
          <AssistantSettings
            className="profile-assistant-settings"
            onForget={forgetAssistantHistory}
            notice={assistantNotice}
          />
        </section>
      </section>
    </main>
  );
}
export function BrandMark({ onClick }: { onClick?: () => void }) {
  const content = <img src={logoSrc} alt="Archboard" className="brand-mark-img" />;
  return onClick ? (
    <button
      className="brand-mark brand-mark-button"
      type="button"
      onClick={onClick}
      title="Go to home"
      aria-label="Go to home"
    >
      {content}
    </button>
  ) : (
    <div className="brand-mark">{content}</div>
  );
}
export function HomeScreen({
  projects,
  refresh,
  userName = "Archboard user",
  userEmail = "",
  getAccessToken,
  isDev,
}: {
  projects: ProjectSummary[];
  refresh: () => void;
  userName?: string;
  userEmail?: string;
  remoteError?: string;
  getAccessToken: () => Promise<string | null>;
  isDev: boolean;
}) {
  const [dialog, setDialog] = useState<ProjectDialog | null>(null);
  const [draftName, setDraftName] = useState("");
  const [importNotice, setImportNotice] = useState("");
  const [importing, setImporting] = useState(false);
  const importingRef = useRef(false);
  const moveNewInputRef = useInitialFocus<HTMLInputElement>();
  const dialogInputRef = useInitialFocus<HTMLInputElement>();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [workspaceState, setWorkspaceState] = useState<WorkspaceState>(readWorkspaces);
  const [openWorkspaceId, setOpenWorkspaceId] = useState("");
  const [homeMenu, setHomeMenu] = useState<{ x: number; y: number; projectId?: string; workspaceId?: string } | null>(
    null,
  );
  const [moveDialog, setMoveDialog] = useState<{ projectIds: string[] } | null>(null);
  const [moveTarget, setMoveTarget] = useState("");
  const [moveNewName, setMoveNewName] = useState("");
  const [draggingIds, setDraggingIds] = useState<string[]>([]);
  const [dragOverWorkspace, setDragOverWorkspace] = useState("");
  const [dragOverRoot, setDragOverRoot] = useState(false);
  const [dragOverOut, setDragOverOut] = useState(false);
  const profileInitial = userName.trim().charAt(0).toUpperCase() || userEmail.trim().charAt(0).toUpperCase() || "U";
  const profileHash = md5(userEmail.trim().toLowerCase());
  const importInput = useRef<HTMLInputElement>(null);
  const sortedProjects = [...projects].sort(
    (a, b) => Math.max(b.updatedAt, b.createdAt) - Math.max(a.updatedAt, a.createdAt),
  );
  const projectsSize = useMemo(() => formatStorageSize(new Blob([JSON.stringify(projects)]).size), [projects]);
  const selectedProjects = useMemo(
    () => projects.filter((project) => selectedIds.has(project.id)),
    [projects, selectedIds],
  );
  const allSelected = projects.length > 0 && selectedProjects.length === projects.length;
  const folderById = useMemo(
    () => new Map(workspaceState.folders.map((folder) => [folder.id, folder])),
    [workspaceState],
  );
  const projectFolder = (id: string) => {
    const folderId = workspaceState.membership[id];
    return folderId === undefined ? undefined : folderById.get(folderId);
  };
  const rootProjects = sortedProjects.filter((project) => !projectFolder(project.id));
  const projectsInFolder = (folderId: string) =>
    sortedProjects.filter((project) => workspaceState.membership[project.id] === folderId);
  const menuProject = homeMenu?.projectId
    ? (projects.find((project) => project.id === homeMenu.projectId) ?? null)
    : null;
  const menuWorkspace = homeMenu?.workspaceId ? (folderById.get(homeMenu.workspaceId) ?? null) : null;
  const openWorkspace = openWorkspaceId ? (folderById.get(openWorkspaceId) ?? null) : null;
  const openWorkspaceProjects = openWorkspace ? projectsInFolder(openWorkspace.id) : [];
  const selectedInOpenWorkspace = openWorkspaceProjects.filter((project) => selectedIds.has(project.id));
  const syncWorkspaces = () => setWorkspaceState(readWorkspaces());
  const draggedProjectIds = (event: React.DragEvent) => {
    try {
      const parsed = JSON.parse(event.dataTransfer.getData("application/archboard-projects") || "null");
      if (Array.isArray(parsed)) return parsed.filter((id): id is string => typeof id === "string");
    } catch {
      /* Fall back to the in-memory drag state. */
    }
    return draggingIds;
  };
  const startProjectDrag = (event: React.DragEvent, project: ProjectSummary) => {
    const ids = selectedIds.has(project.id) ? [...selectedIds] : [project.id];
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/archboard-projects", JSON.stringify(ids));
    event.dataTransfer.setData("text/plain", ids.join(","));
    setDraggingIds(ids);
  };
  const finishProjectDrag = () => {
    setDraggingIds([]);
    setDragOverWorkspace("");
    setDragOverRoot(false);
    setDragOverOut(false);
  };
  const syncProjectsToRemote = (ids: string[], workspaceId: string | null) => {
    for (const id of ids) {
      const project = readProject(id);
      if (!project) continue;
      void saveRemoteProject(getAccessToken, {
        ...compressProject(project),
        workspaceId,
      }).catch((error) =>
        setImportNotice(error instanceof Error ? error.message : "Could not sync workspace membership."),
      );
    }
  };
  const dropProjects = (event: React.DragEvent, folderId: string | null) => {
    event.preventDefault();
    event.stopPropagation();
    const ids = draggedProjectIds(event);
    if (ids.length) {
      moveProjectsToWorkspace(ids, folderId);
      syncProjectsToRemote(ids, folderId);
      syncWorkspaces();
    }
    finishProjectDrag();
  };
  const moveDraggingProjectsToRoot = () => {
    if (!draggingIds.length) return;
    moveProjectsToWorkspace(draggingIds, null);
    syncProjectsToRemote(draggingIds, null);
    syncWorkspaces();
    finishProjectDrag();
  };
  const toggleProjectSelection = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);
  const selectAllProjects = () => setSelectedIds(new Set(projects.map((project) => project.id)));
  const deleteSelectedProjects = () => {
    if (selectedProjects.length) setDialog({ type: "delete", projects: selectedProjects });
  };
  const openMoveDialog = (projectIds: string[]) => {
    if (!projectIds.length) return;
    const current = projectIds.map((id) => workspaceState.membership[id]).filter((id): id is string => !!id);
    const shared = current.length === projectIds.length && new Set(current).size === 1 ? (current[0] ?? "") : "";
    setMoveTarget(shared);
    setMoveNewName("");
    setMoveDialog({ projectIds });
    setHomeMenu(null);
  };
  const submitMove = () => {
    if (!moveDialog) return;
    let folderId: string | null = moveTarget === "__new__" ? null : moveTarget || null;
    if (moveTarget === "__new__") {
      const name = moveNewName.trim();
      if (!name) return;
      folderId = createWorkspaceRecord(name);
    }
    moveProjectsToWorkspace(moveDialog.projectIds, folderId);
    syncProjectsToRemote(moveDialog.projectIds, folderId);
    syncWorkspaces();
    setMoveDialog(null);
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (dialog || moveDialog) return;
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      )
        return;
      if (event.key === "Escape") {
        if (openWorkspaceId) {
          setOpenWorkspaceId("");
          return;
        }
        setHomeMenu(null);
        clearSelection();
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && selectedProjects.length) {
        event.preventDefault();
        setDialog({ type: "delete", projects: selectedProjects });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dialog, moveDialog, openWorkspaceId, selectedProjects, clearSelection]);
  useEffect(() => {
    if (!homeMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest(".home-context-menu")) return;
      setHomeMenu(null);
    };
    const onScroll = () => setHomeMenu(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHomeMenu(null);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [homeMenu]);
  const createProject = () => {
    if (!isDev && projects.length >= 25) {
      setImportNotice("Free accounts are limited to 25 projects. Delete a project to create another.");
      return;
    }
    const id = createProjectRecord();
    const project = readProject(id);
    if (project)
      void saveRemoteProject(getAccessToken, {
        ...compressProject(project),
        workspaceId: null,
      }).catch((error) => setImportNotice(error instanceof Error ? error.message : "Could not save project."));
    refresh();
    navigate(profileHash ? `/${profileHash}/projects/${projectRouteHash(id)}` : `/project/${id}`);
  };
  const renameProject = (project: ProjectSummary) => {
    setDraftName(project.name);
    setDialog({ type: "rename", project });
  };
  const duplicateProject = (project: ProjectSummary) => {
    if (!isDev && projects.length >= 25) {
      setImportNotice("Free accounts are limited to 25 projects. Delete a project to duplicate another.");
      return;
    }
    const copyId = duplicateProjectRecord(project.id);
    if (copyId) {
      const copy = readProject(copyId);
      if (copy)
        void saveRemoteProject(getAccessToken, {
          ...compressProject(copy),
          workspaceId: readWorkspaces().membership[copy.id] ?? null,
        }).catch((error) => setImportNotice(error instanceof Error ? error.message : "Could not duplicate project."));
    }
    refresh();
    syncWorkspaces();
  };
  const deleteProject = (project: ProjectSummary) => setDialog({ type: "delete", projects: [project] });
  const importProjects = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (importingRef.current) return;
    const files = Array.from(event.target.files ?? []);
    if (!files.length) return;
    importingRef.current = true;
    setImporting(true);
    try {
      const imported: Project[] = [];
      const failures: string[] = [];
      const saved: Project[] = [];
      for (const [index, file] of files.entries()) {
        try {
          const parsed = JSON.parse(await file.text()) as { nodes?: unknown[]; edges?: unknown[] };
          if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges))
            throw new Error("missing nodes or edges arrays");
          const now = Date.now() + index;
          imported.push({
            id: `project-${now}`,
            name: file.name.replace(/\.json$/i, "") || "Untitled architecture",
            nodes: normalizeDiagramNodes(parsed.nodes),
            edges: normalizeDiagramEdges(parsed.edges),
            createdAt: now,
            updatedAt: now,
          });
        } catch (error) {
          failures.push(`${file.name}: ${error instanceof Error ? error.message : "invalid JSON"}`);
        }
      }
      if (imported.length) {
        for (const project of imported) {
          try {
            await saveRemoteProject(getAccessToken, {
              ...compressProject(project),
              workspaceId: null,
            });
            saved.push(project);
          } catch (error) {
            failures.push(`${project.name}: ${error instanceof Error ? error.message : "Could not save project"}`);
          }
        }
        if (saved.length) {
          storeProjectRecords(saved);
          refresh();
        }
      }
      setImportNotice(
        `${saved.length} project${saved.length === 1 ? "" : "s"} saved${failures.length ? `, ${failures.length} failed` : ""}${failures.length ? ` (${failures.join("; ")})` : "."}`,
      );
    } finally {
      importingRef.current = false;
      setImporting(false);
      event.target.value = "";
    }
  };
  const closeDialog = () => setDialog(null);
  const submitDialog = () => {
    if (!dialog) return;
    if (dialog.type === "rename") {
      const name = draftName.trim();
      if (!name) return;
      renameProjectRecord(dialog.project.id, name);
      const renamed = readProject(dialog.project.id);
      if (renamed)
        void saveRemoteProject(getAccessToken, {
          ...compressProject(renamed),
          name,
          workspaceId: readWorkspaces().membership[renamed.id] ?? null,
        }).catch((error) => setImportNotice(error instanceof Error ? error.message : "Could not rename project."));
    } else if (dialog.type === "delete") {
      const deletedIds = new Set(dialog.projects.map((project) => project.id));
      const ids = [...deletedIds];
      deleteProjectRecords(ids);
      void deleteRemoteProjects(getAccessToken, ids).catch((error) =>
        setImportNotice(error instanceof Error ? error.message : "Could not delete project from storage."),
      );
      setSelectedIds((current) => new Set([...current].filter((id) => !deletedIds.has(id))));
      syncWorkspaces();
    } else if (dialog.type === "workspace-create") {
      const name = draftName.trim();
      if (!name) return;
      createWorkspaceRecord(name);
      syncWorkspaces();
    } else if (dialog.type === "workspace-rename") {
      const name = draftName.trim();
      if (!name) return;
      renameWorkspaceRecord(dialog.folder.id, name);
      syncWorkspaces();
    } else {
      deleteWorkspaceRecord(dialog.folder.id);
      if (openWorkspaceId === dialog.folder.id) setOpenWorkspaceId("");
      syncWorkspaces();
    }
    refresh();
    closeDialog();
  };
  const dialogEyebrow =
    dialog?.type === "rename"
      ? "Project name"
      : dialog?.type === "delete"
        ? "Delete project"
        : dialog?.type === "workspace-create"
          ? "New workspace"
          : dialog?.type === "workspace-rename"
            ? "Workspace name"
            : dialog?.type === "workspace-delete"
              ? "Delete workspace"
              : "";
  const dialogHeading = !dialog
    ? ""
    : dialog.type === "rename"
      ? "Rename project"
      : dialog.type === "delete"
        ? dialog.projects.length === 1 && dialog.projects[0]
          ? `Delete “${dialog.projects[0].name}”?`
          : `Delete ${dialog.projects.length} projects?`
        : dialog.type === "workspace-create"
          ? "New workspace"
          : dialog.type === "workspace-rename"
            ? "Rename workspace"
            : `Delete “${dialog.folder.name}”?`;
  const dialogHasInput =
    dialog?.type === "rename" || dialog?.type === "workspace-create" || dialog?.type === "workspace-rename";
  const dialogConfirm = !dialog
    ? ""
    : dialog.type === "rename"
      ? "Save name"
      : dialog.type === "delete"
        ? dialog.projects.length === 1
          ? "Delete project"
          : `Delete ${dialog.projects.length} projects`
        : dialog.type === "workspace-create"
          ? "Create workspace"
          : dialog.type === "workspace-rename"
            ? "Save name"
            : "Delete workspace";
  const dialogDanger = dialog?.type === "delete" || dialog?.type === "workspace-delete";
  const dialogBody = !dialog
    ? ""
    : dialog.type === "delete"
      ? dialog.projects.length === 1
        ? "This project and its local diagram data will be removed."
        : `These ${dialog.projects.length} projects and their local diagram data will be removed.`
      : dialog.type === "workspace-delete"
        ? "Projects inside will move back to your home screen."
        : dialog.type === "workspace-create"
          ? "Group related projects into a simple folder. You can move projects in and out at any time."
          : "";
  const renderProjectCard = (project: ProjectSummary) => {
    const selected = selectedIds.has(project.id);
    return (
      <article
        className={`project-card ${selected ? "selected" : ""}`}
        key={project.id}
        draggable
        onDragStart={(event) => startProjectDrag(event, project)}
        onDragEnd={finishProjectDrag}
        onDoubleClick={() =>
          navigate(profileHash ? `/${profileHash}/projects/${projectRouteHash(project.id)}` : `/project/${project.id}`)
        }
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setHomeMenu({ x: event.clientX, y: event.clientY, projectId: project.id });
        }}
      >
        <button
          type="button"
          className={`project-select ${selected ? "selected" : ""}`}
          onClick={(event) => {
            event.stopPropagation();
            toggleProjectSelection(project.id);
          }}
          onDoubleClick={(event) => event.stopPropagation()}
          aria-pressed={selected}
          aria-label={selected ? "Deselect project" : "Select project"}
          title={selected ? "Deselect project" : "Select project"}
        >
          {selected && <Check size={13} />}
        </button>
        <button
          type="button"
          className="project-preview"
          aria-label={`Open ${project.name}`}
          onClick={() =>
            navigate(
              profileHash ? `/${profileHash}/projects/${projectRouteHash(project.id)}` : `/project/${project.id}`,
            )
          }
        >
          <span className="preview-frame">
            <span />
            <span />
            <span />
          </span>
        </button>
        <div className="project-card-body">
          <div>
            <h2>{project.name}</h2>
            <p>
              {project.nodeCount} elements · {relativeUpdatedLabel(project.updatedAt)}
            </p>
          </div>
          <div className="project-actions">
            <button
              type="button"
              title="Open project"
              aria-label={`Open ${project.name}`}
              onClick={() => navigate(`/project/${project.id}`)}
            >
              <FolderOpen size={14} />
            </button>
            <button
              type="button"
              title="Rename project"
              aria-label={`Rename ${project.name}`}
              onClick={() => renameProject(project)}
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              title="Duplicate project"
              aria-label={`Duplicate ${project.name}`}
              onClick={() => duplicateProject(project)}
            >
              <Copy size={14} />
            </button>
            <button
              type="button"
              title="Delete project"
              aria-label={`Delete ${project.name}`}
              onClick={() => deleteProject(project)}
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      </article>
    );
  };
  return (
    <main
      className="project-home"
      onContextMenu={(event) => {
        if (event.target instanceof Element && event.target.closest(".project-dialog-backdrop, .home-context-menu"))
          return;
        event.preventDefault();
        setHomeMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <header className="home-header">
        <BrandMark />
        <div className="home-actions">
          <button
            type="button"
            className="home-multi-import"
            disabled={importing}
            aria-busy={importing}
            onClick={() => importInput.current?.click()}
          >
            {importing ? <Loader2 className="import-spinner" size={16} /> : <Upload size={16} />}{" "}
            {importing ? "Importing…" : "Import"}
          </button>
          <button
            type="button"
            className="home-multi-import skill-button"
            onClick={() => void downloadSkillFile()}
            title="Download SKILL"
          >
            <FileJson size={16} /> Download SKILL
          </button>
          <button
            type="button"
            className="home-multi-import"
            onClick={() => {
              setDraftName("");
              setDialog({ type: "workspace-create" });
            }}
          >
            <FolderPlus size={16} /> New workspace
          </button>
          <button type="button" className="primary home-create" onClick={createProject}>
            <Plus size={16} /> New project
          </button>
          <div className="profile-menu-wrap">
            <button
              type="button"
              className="profile-circle"
              onClick={() => navigate("/profile")}
              title="Open profile"
              aria-label="Open profile"
            >
              {profileInitial}
            </button>
          </div>
          <input
            ref={importInput}
            hidden
            type="file"
            accept=".json,application/json"
            multiple
            onChange={(event) => void importProjects(event)}
          />
        </div>
      </header>
      <section className="home-content">
        <div className="home-intro">
          <div>
            <span className="eyebrow">Workspace</span>
            <h1>Your projects</h1>
            <p>Persistent architecture diagrams, synced to your workspace.</p>
            {importNotice && (
              <p className="import-notice" role="status" aria-live="polite">
                {importNotice}
              </p>
            )}
          </div>
          <span className="project-count">
            <strong>
              {projects.length}
              {isDev ? "" : "/25"}
            </strong>{" "}
            projects <span className="project-storage-size">({projectsSize})</span>
          </span>
        </div>
        {selectedProjects.length > 0 && (
          <div className="project-selection-bar" role="status">
            <strong>{selectedProjects.length} selected</strong>
            <button type="button" onClick={allSelected ? clearSelection : selectAllProjects}>
              {allSelected ? "Clear selection" : "Select all"}
            </button>
            <button type="button" onClick={() => openMoveDialog([...selectedIds])}>
              <FolderInput size={14} /> Move
            </button>
            <button type="button" className="danger" onClick={deleteSelectedProjects}>
              <Trash2 size={14} /> Delete
            </button>
            <button type="button" className="quiet" onClick={clearSelection}>
              Cancel
            </button>
          </div>
        )}
        {workspaceState.folders.length > 0 && (
          <>
            <div className="home-section-label">Workspaces</div>
            <div className="workspace-grid">
              {workspaceState.folders.map((folder) => {
                const count = projectsInFolder(folder.id).length;
                return (
                  <button
                    type="button"
                    className={`workspace-tile ${draggingIds.length ? "drop-ready" : ""} ${dragOverWorkspace === folder.id ? "drag-over" : ""}`}
                    key={folder.id}
                    onClick={() => setOpenWorkspaceId(folder.id)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setHomeMenu({ x: event.clientX, y: event.clientY, workspaceId: folder.id });
                    }}
                    onDragOver={(event) => {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      setDragOverWorkspace(folder.id);
                    }}
                    onDragLeave={() => setDragOverWorkspace((current) => (current === folder.id ? "" : current))}
                    onDrop={(event) => dropProjects(event, folder.id)}
                    title={`Open ${folder.name}`}
                  >
                    <span className="folder-glyph" aria-hidden="true" />
                    <span className="workspace-tile-text">
                      <strong>{folder.name}</strong>
                      <small>
                        {count} {count === 1 ? "project" : "projects"}
                      </small>
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        {draggingIds.length > 0 && draggingIds.some((id) => workspaceState.membership[id]) && (
          <button
            type="button"
            className={`workspace-drop-zone ${dragOverRoot ? "over" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              setDragOverRoot(true);
            }}
            onDragLeave={() => setDragOverRoot(false)}
            onDrop={(event) => dropProjects(event, null)}
            onClick={moveDraggingProjectsToRoot}
          >
            Drop here to move {draggingIds.length === 1 ? "this project" : `${draggingIds.length} projects`} out of the
            workspace
          </button>
        )}
        {projects.length === 0 && (
          <div className="project-empty">
            <strong>No projects yet</strong>
            <p>Create a new project or import a JSON diagram.</p>
          </div>
        )}
        {rootProjects.length > 0 && <div className="project-grid">{rootProjects.map(renderProjectCard)}</div>}
        {projects.length > 0 && rootProjects.length === 0 && workspaceState.folders.length > 0 && (
          <p className="workspace-note">No projects outside workspaces.</p>
        )}
      </section>
      {openWorkspace && (
        <div className="project-dialog-backdrop workspace-popup-backdrop">
          <div className="workspace-popup" role="dialog" aria-modal="true" aria-label={openWorkspace.name}>
            <header className="workspace-popup-header">
              <span className="folder-glyph folder-glyph-small" aria-hidden="true" />
              <div className="workspace-popup-title">
                <strong>{openWorkspace.name}</strong>
                <small>
                  {openWorkspaceProjects.length} {openWorkspaceProjects.length === 1 ? "project" : "projects"}
                </small>
              </div>
              <div className="workspace-popup-actions">
                <button
                  type="button"
                  title="Rename workspace"
                  aria-label={`Rename ${openWorkspace.name}`}
                  onClick={() => {
                    setDraftName(openWorkspace.name);
                    setDialog({ type: "workspace-rename", folder: openWorkspace });
                  }}
                >
                  <Pencil size={15} />
                </button>
                <button
                  type="button"
                  title="Delete workspace"
                  aria-label={`Delete ${openWorkspace.name}`}
                  onClick={() => setDialog({ type: "workspace-delete", folder: openWorkspace })}
                >
                  <Trash2 size={15} />
                </button>
                <button
                  type="button"
                  className="workspace-popup-close"
                  title="Close workspace"
                  aria-label="Close workspace"
                  onClick={() => setOpenWorkspaceId("")}
                >
                  <X size={16} />
                </button>
              </div>
            </header>
            {selectedInOpenWorkspace.length > 0 && (
              <div className="project-selection-bar" role="status">
                <strong>{selectedInOpenWorkspace.length} selected</strong>
                <button
                  type="button"
                  onClick={() => openMoveDialog(selectedInOpenWorkspace.map((project) => project.id))}
                >
                  <FolderInput size={14} /> Move
                </button>
                <button
                  type="button"
                  className="danger"
                  onClick={() => setDialog({ type: "delete", projects: selectedInOpenWorkspace })}
                >
                  <Trash2 size={14} /> Delete
                </button>
                <button type="button" className="quiet" onClick={clearSelection}>
                  Cancel
                </button>
              </div>
            )}
            <div className="workspace-popup-body">
              {draggingIds.length > 0 && (
                <button
                  type="button"
                  className={`workspace-drop-zone ${dragOverOut ? "over" : ""}`}
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setDragOverOut(true);
                  }}
                  onDragLeave={() => setDragOverOut(false)}
                  onDrop={(event) => dropProjects(event, null)}
                  onClick={moveDraggingProjectsToRoot}
                >
                  Drop here to move out of this workspace
                </button>
              )}
              {openWorkspaceProjects.length > 0 ? (
                <div className="project-grid">{openWorkspaceProjects.map(renderProjectCard)}</div>
              ) : (
                <div className="workspace-empty">
                  This workspace is empty. Select projects on the home screen and use Move to add them.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {homeMenu && (
        <div className="shape-context-menu home-context-menu" style={{ left: homeMenu.x, top: homeMenu.y }}>
          {homeMenu.projectId ? (
            menuProject &&
            (() => {
              const folder = projectFolder(menuProject.id);
              return (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      navigate(
                        profileHash
                          ? `/${profileHash}/projects/${projectRouteHash(menuProject.id)}`
                          : `/project/${menuProject.id}`,
                      );
                      setHomeMenu(null);
                    }}
                  >
                    <FolderOpen size={14} /> Open
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      renameProject(menuProject);
                      setHomeMenu(null);
                    }}
                  >
                    <Pencil size={14} /> Rename
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      duplicateProject(menuProject);
                      setHomeMenu(null);
                    }}
                  >
                    <Copy size={14} /> Duplicate
                  </button>
                  <button type="button" onClick={() => openMoveDialog([menuProject.id])}>
                    <FolderInput size={14} /> Move to workspace…
                  </button>
                  {folder && (
                    <button
                      type="button"
                      onClick={() => {
                        moveProjectsToWorkspace([menuProject.id], null);
                        syncProjectsToRemote([menuProject.id], null);
                        syncWorkspaces();
                        setHomeMenu(null);
                      }}
                    >
                      <FolderMinus size={14} /> Remove from “{folder.name}”
                    </button>
                  )}
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      deleteProject(menuProject);
                      setHomeMenu(null);
                    }}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                </>
              );
            })()
          ) : menuWorkspace ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setOpenWorkspaceId(menuWorkspace.id);
                  setHomeMenu(null);
                }}
              >
                <FolderOpen size={14} /> Open workspace
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftName(menuWorkspace.name);
                  setDialog({ type: "workspace-rename", folder: menuWorkspace });
                  setHomeMenu(null);
                }}
              >
                <Pencil size={14} /> Rename workspace
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  setDialog({ type: "workspace-delete", folder: menuWorkspace });
                  setHomeMenu(null);
                }}
              >
                <Trash2 size={14} /> Delete workspace
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  createProject();
                  setHomeMenu(null);
                }}
              >
                <Plus size={14} /> New project
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftName("");
                  setDialog({ type: "workspace-create" });
                  setHomeMenu(null);
                }}
              >
                <FolderPlus size={14} /> New workspace
              </button>
              <button
                type="button"
                onClick={() => {
                  importInput.current?.click();
                  setHomeMenu(null);
                }}
              >
                <Upload size={14} /> Import JSON
              </button>
            </>
          )}
        </div>
      )}
      {moveDialog && (
        <div className="project-dialog-backdrop">
          <div className="project-dialog" role="dialog" aria-modal="true">
            <span className="eyebrow">Workspace</span>
            <h2>
              {moveDialog.projectIds.length === 1
                ? `Move “${projects.find((project) => project.id === moveDialog.projectIds[0])?.name ?? "project"}”`
                : `Move ${moveDialog.projectIds.length} projects`}
            </h2>
            <div className="move-dialog-list">
              <label className={`move-option ${moveTarget === "" ? "selected" : ""}`}>
                <input type="radio" name="move-target" checked={moveTarget === ""} onChange={() => setMoveTarget("")} />
                <span>No workspace (root)</span>
              </label>
              {workspaceState.folders.map((folder) => (
                <label key={folder.id} className={`move-option ${moveTarget === folder.id ? "selected" : ""}`}>
                  <input
                    type="radio"
                    name="move-target"
                    checked={moveTarget === folder.id}
                    onChange={() => setMoveTarget(folder.id)}
                  />
                  <Folder size={14} />
                  <span>{folder.name}</span>
                </label>
              ))}
              <label className={`move-option ${moveTarget === "__new__" ? "selected" : ""}`}>
                <input
                  type="radio"
                  name="move-target"
                  checked={moveTarget === "__new__"}
                  onChange={() => setMoveTarget("__new__")}
                />
                <FolderPlus size={14} />
                <span>New workspace…</span>
              </label>
              {moveTarget === "__new__" && (
                <input
                  ref={moveNewInputRef}
                  className="move-new-input"
                  placeholder="Workspace name"
                  value={moveNewName}
                  onChange={(event) => setMoveNewName(event.target.value)}
                  onKeyDown={(event) => event.key === "Enter" && submitMove()}
                />
              )}
            </div>
            <div className="project-dialog-actions">
              <button type="button" onClick={() => setMoveDialog(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                disabled={moveTarget === "__new__" && !moveNewName.trim()}
                onClick={submitMove}
              >
                Move
              </button>
            </div>
          </div>
        </div>
      )}
      {dialog && (
        <div className="project-dialog-backdrop">
          <div className="project-dialog" role="dialog" aria-modal="true">
            <span className="eyebrow">{dialogEyebrow}</span>
            <h2>{dialogHeading}</h2>
            {dialogHasInput ? (
              <input
                ref={dialogInputRef}
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && submitDialog()}
              />
            ) : (
              <p>{dialogBody}</p>
            )}
            <div className="project-dialog-actions">
              <button type="button" onClick={closeDialog}>
                Cancel
              </button>
              <button type="button" className={dialogDanger ? "danger" : "primary"} onClick={submitDialog}>
                {dialogConfirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
