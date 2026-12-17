import {
  Check,
  Code2,
  ChevronRight,
  Copy,
  Bot,
  ArrowRight,
  FileJson,
  Folder,
  FolderInput,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  Loader2,
  LogOut,
  Menu,
  Pencil,
  Palette,
  Plus,
  Trash2,
  Upload,
  UserRound,
  Workflow,
  X,
} from "lucide-react";
import md5 from "md5";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";

import { Button } from "../../components/ui/Button";
import { Radio } from "../../components/ui/Radio";
import { Segmented } from "../../components/ui/Segmented";
import { Text } from "../../components/ui/Text";
import { isDomNode, isElement, isHtmlElement } from "../../lib/dom";
import { isError, metadataSchema } from "../../lib/validation";
import { ARCHBOARD_VERSION } from "../../version";
import { ASSISTANT_OPERATIONS_ENABLED } from "../assistant/assistant.constants";
import { BrandMark } from "./BrandMark";
const GradientWaves = lazy(() => import("../../components/react-bits/GradientWaves/GradientWaves"));
const TechText = lazy(() => import("../../components/react-bits/TechText/TechText"));
const AssistantSettings = lazy(() =>
  import("../assistant/AssistantSettings").then((module) => ({ default: module.AssistantSettings })),
);
import { normalizeDiagramEdges, normalizeDiagramNodes, useInitialFocus } from "../diagram/editorModel";
import type { Project } from "../diagram/types";
import type { ThemePreference } from "../themes/themePreference";
import { authenticatedProjectRequest, deleteRemoteProjects, saveRemoteProject } from "./project-api";
import {
  compressProject,
  createProjectRecord,
  createWorkspaceRecord,
  deleteProjectRecords,
  deleteWorkspaceRecord,
  duplicateProjectRecord,
  limitProjectName,
  MAX_PROJECT_NAME_LENGTH,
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

const PROJECT_LOADING_CARD_IDS = ["first", "second", "third"] as const;

function formatStorageSize(bytes: number) {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1).replace(/\.0$/, "")} ${units[unit]}`;
}
function relativeUpdatedLabel(timestamp: number) {
  const days = Math.floor(Math.max(0, Date.now() - timestamp) / 86_400_000);
  if (days === 0) {
    return "Updated recently";
  }
  if (days === 1) {
    return "1 day ago";
  }
  if (days < 7) {
    return `${days} days ago`;
  }
  const weeks = Math.floor(days / 7);
  if (weeks < 5) {
    return `${weeks} ${weeks === 1 ? "week" : "weeks"} ago`;
  }
  const months = Math.floor(days / 30);
  if (months < 12) {
    return `${months} ${months === 1 ? "month" : "months"} ago`;
  }
  const years = Math.floor(days / 365);
  return `${years} ${years === 1 ? "year" : "years"} ago`;
}
export function PremiumAuthScreen({ onStart }: { onStart: () => void }) {
  return (
    <main className="auth-shell grid [min-height:100vh] [width:100%] [grid-template-columns:minmax(0,_1.15fr)_minmax(430px,_0.85fr)] [background:#f8fbfa] max-[1050px]:[grid-template-columns:minmax(0,_1fr)_minmax(380px,_0.86fr)] max-[800px]:block">
      <section
        className="auth-showcase relative [isolation:isolate] [min-height:100vh] overflow-hidden [color:#e5f4f4] [background:#071b2d] max-[800px]:[min-height:54vh] max-[520px]:[min-height:49vh]"
        aria-labelledby="auth-showcase-title"
      >
        <Suspense fallback={null}>
          <GradientWaves
            className="auth-waves absolute [inset:0] [z-index:0]"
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
        </Suspense>
        <div className="auth-showcase-wash [pointer-events:none] absolute [inset:0] [z-index:1] [background:linear-gradient(115deg,_rgb(4_21_38_/_72%)_0%,_rgb(4_30_45_/_30%)_47%,_rgb(7_25_41_/_40%)_100%),_radial-gradient(circle_at_15%_20%,_rgb(131_221_222_/_11%),_transparent_30%)]" />
        <div className="auth-showcase-inner relative [z-index:2] flex [min-height:100vh] flex-col justify-between [padding:42px_clamp(34px,_5vw,_76px)_34px] max-[1050px]:[padding-inline:42px] max-[800px]:[min-height:54vh] max-[800px]:[padding:28px_26px_28px] max-[520px]:[min-height:49vh]">
          <BrandMark variant="white" />
          <div className="auth-showcase-copy relative [z-index:1] [margin:auto_0_11vh] [width:min(100%,_690px)] max-[800px]:[margin:auto_0_0]">
            <div className="tech-heading-wrap flex [height:clamp(230px,_25vw,_300px)] [width:100%] [max-width:820px] flex-col max-[800px]:[height:180px] max-[520px]:[height:164px]">
              <h1
                id="auth-showcase-title"
                className="sr-only absolute [margin:-1px] [height:1px] [width:1px] overflow-hidden [padding:0] whitespace-nowrap [border:0] [clip:rect(0,_0,_0,_0)]"
              >
                Shape Systems Clearly
              </h1>
              <Suspense fallback={null}>
                <TechText
                  text={"Shape\nSystems Clearly"}
                  fontFamily="Google Sans, sans-serif"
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
                  className="auth-tech-text [margin-left:-5%] [width:105%] [color:#f4ffff]"
                />
              </Suspense>
            </div>
            <p>Turn complex architecture into a shared visual language for the people building what comes next.</p>
          </div>
        </div>
      </section>
      <section
        className="auth-card flex [min-height:100vh] [width:100%] flex-col justify-center [padding:clamp(44px,_8vw,_116px)] [background:#fbfdfc] max-[1050px]:[padding-inline:56px] max-[800px]:[min-height:46vh] max-[800px]:[padding:50px_26px_58px] max-[520px]:[min-height:51vh] max-[520px]:pt-9.5"
        aria-labelledby="auth-title"
      >
        <div className="auth-mobile-brand hidden">
          <BrandMark variant="white" />
        </div>
        <div className="auth-card-content [width:min(100%,_455px)] max-[800px]:[margin:0_auto] max-[800px]:[width:min(100%,_480px)]">
          <div className="auth-accent mb-8.5 flex gap-1 max-[800px]:mb-6" aria-hidden="true">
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
          <div className="auth-actions mt-9 flex [max-width:520px] max-[520px]:[width:100%] max-[520px]:flex-wrap max-[520px]:gap-2">
            <Button variant="primary" className="auth-cta" onClick={onStart}>
              <span>Sign in to workspace</span>
              <ArrowRight size={18} aria-hidden="true" />
            </Button>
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
  themePreference,
  onThemeChange,
}: {
  userName: string;
  userEmail: string;
  profileHash: string;
  getAccessToken: () => Promise<string | null>;
  signOut: () => Promise<void> | void;
  isDev: boolean;
  themePreference: ThemePreference;
  onThemeChange: (preference: ThemePreference) => void;
}) {
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [authToken, setAuthToken] = useState("");
  const [loading, setLoading] = useState(!isDev);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [assistantNotice, setAssistantNotice] = useState("");
  const [profileRequest, setProfileRequest] = useState({ isDev, profileHash, getAccessToken });
  if (
    profileRequest.isDev !== isDev ||
    profileRequest.profileHash !== profileHash ||
    profileRequest.getAccessToken !== getAccessToken
  ) {
    setProfileRequest({ isDev, profileHash, getAccessToken });
    setError("");
    setLoading(!isDev);
    if (isDev) {
      setAuthToken("");
    }
  }
  useEffect(() => {
    if (isDev) {
      return;
    }
    let cancelled = false;
    void authenticatedProjectRequest(
      z.looseObject({ ok: z.literal(true), profile: z.looseObject({ authToken: z.union([z.string(), z.null()]) }) }),
      getAccessToken,
      `/${profileHash}/profile`,
      { headers: { "X-Archboard-Email": userEmail } },
    )
      .then((response) => {
        if (!cancelled) {
          setAuthToken(response.profile.authToken ?? "");
        }
      })
      .catch((error_: unknown) => {
        if (!cancelled) {
          setError(error_ instanceof Error ? error_.message : "Could not load your profile.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [getAccessToken, profileHash, userEmail, isDev]);
  const createToken = async () => {
    setCreating(true);
    setError("");
    try {
      const response = await authenticatedProjectRequest(
        z.looseObject({ ok: z.literal(true), authToken: z.string() }),
        getAccessToken,
        `/${profileHash}/profile`,
        { method: "POST", headers: { "X-Archboard-Email": userEmail } },
      );
      setAuthToken(response.authToken);
    } catch (error_: unknown) {
      setError(error_ instanceof Error ? error_.message : "Could not create your auth token.");
    } finally {
      setCreating(false);
    }
  };
  const copyToken = async () => {
    if (!authToken) {
      return;
    }
    try {
      await navigator.clipboard.writeText(authToken);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("Could not copy the auth token.");
    }
  };
  const deleteToken = async () => {
    if (!authToken || !window.confirm("Revoke your auth token? Integrations using it will stop working.")) {
      return;
    }
    setDeleting(true);
    setError("");
    try {
      await authenticatedProjectRequest(
        z.looseObject({ ok: z.literal(true), deleted: z.boolean() }),
        getAccessToken,
        `/${profileHash}/profile`,
        {
          method: "DELETE",
          headers: { "X-Archboard-Email": userEmail },
        },
      );
      setAuthToken("");
      setCopied(false);
    } catch (error_: unknown) {
      setError(error_ instanceof Error ? error_.message : "Could not revoke your auth token.");
    } finally {
      setDeleting(false);
    }
  };
  useEffect(() => {
    const scrollToAssistantSettings = () => {
      if (window.location.hash !== "#assistant-settings") {
        return;
      }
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
    if (!ASSISTANT_OPERATIONS_ENABLED) {
      return;
    }
    if (
      !window.confirm("Delete saved assistant conversations for every project? API keys and provider settings stay.")
    ) {
      return;
    }
    setAssistantNotice("");
    try {
      const module = await import("../assistant/assistantAgent");
      const removed = await module.forgetAllAssistantHistory();
      setAssistantNotice(
        removed
          ? `Cleared ${removed} saved conversation${removed === 1 ? "" : "s"}.`
          : "No saved assistant conversations were found.",
      );
    } catch (error_) {
      setAssistantNotice(error_ instanceof Error ? error_.message : "Assistant history could not be deleted.");
    }
  };
  const maskedToken = authToken ? `sk_${"*".repeat(32)}` : "";
  return (
    <main className="profile-page settings-page">
      <header className="profile-page-header settings-header">
        <BrandMark onClick={() => navigate(profileHash ? `/${profileHash}` : "/")} />
        <div className="profile-page-actions">
          <Button
            className="profile-back-button"
            aria-label="Back to workspace"
            onClick={() => navigate(profileHash ? `/${profileHash}` : "/")}
          >
            <ChevronRight size={15} style={{ transform: "rotate(180deg)" }} /> <span>Workspace</span>
          </Button>
          {!isDev && (
            <Button
              className="settings-signout-button"
              variant="destructive"
              aria-label="Sign out"
              onClick={() => void signOut()}
            >
              <LogOut size={14} /> <span>Sign out</span>
            </Button>
          )}
        </div>
      </header>
      <div className="settings-layout">
        <nav className={`settings-nav${settingsMenuOpen ? " is-open" : ""}`} aria-label="Profile settings">
          <Button
            className="settings-nav-trigger"
            type="button"
            aria-label={settingsMenuOpen ? "Close settings menu" : "Open settings menu"}
            aria-expanded={settingsMenuOpen}
            aria-controls="settings-nav-links"
            onClick={() => setSettingsMenuOpen((open) => !open)}
          >
            {settingsMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </Button>
          <span className="settings-nav-label">Settings</span>
          <div className="settings-nav-links" id="settings-nav-links">
            <a href="#account" onClick={() => setSettingsMenuOpen(false)}>
              <UserRound size={15} /> Account
            </a>
            <a href="#appearance" onClick={() => setSettingsMenuOpen(false)}>
              <Palette size={15} /> Appearance
            </a>
            <a href="#developer-access" onClick={() => setSettingsMenuOpen(false)}>
              <Code2 size={15} /> Developer Access
            </a>
            <a href="#assistant-settings" onClick={() => setSettingsMenuOpen(false)}>
              <Bot size={15} /> Assistant
            </a>
          </div>
        </nav>
        <section className="profile-page-content settings-content">
          <div className="profile-page-intro settings-intro">
            <h1>Settings</h1>
            <p>Manage your Archboard account, workspace appearance, and integrations.</p>
          </div>
          <section className="settings-group" id="account" aria-labelledby="settings-account-title">
            <header>
              <div>
                <h2 id="settings-account-title">Account</h2>
                <p>Your Archboard identity and sign-in details.</p>
              </div>
            </header>
            <div className="profile-identity-card settings-row">
              <span className="profile-page-avatar grid [height:48px] [width:48px] flex-none [place-items:center] [border-radius:50%] [font-size:18px] font-extrabold [color:#fff] [background:#176b7d]">
                {userName.trim().charAt(0).toUpperCase() || "U"}
              </span>
              <div className="settings-row-copy">
                <h2>{userName}</h2>
                <p>{userEmail}</p>
              </div>
            </div>
          </section>
          <section className="settings-group" id="appearance" aria-labelledby="settings-appearance-title">
            <header>
              <div>
                <h2 id="settings-appearance-title">Appearance</h2>
                <p>Choose how Archboard looks on this device.</p>
              </div>
            </header>
            <div className="settings-row">
              <div className="settings-row-copy">
                <strong>Theme</strong>
                <p>System follows your operating system and updates when it changes.</p>
              </div>
              <Segmented label="Theme" className="segmented settings-theme-control">
                {(["system", "light", "dark"] as const).map((preference) => (
                  <Button
                    variant="bare"
                    key={preference}
                    type="button"
                    className={`settings-theme-choice${themePreference === preference ? " active" : ""}`}
                    aria-pressed={themePreference === preference}
                    onClick={() => onThemeChange(preference)}
                  >
                    <span className="settings-theme-beta">{preference === "light" ? "Default" : "Beta"}</span>
                    <span>{preference.charAt(0).toUpperCase() + preference.slice(1)}</span>
                  </Button>
                ))}
              </Segmented>
            </div>
          </section>
          <section className="settings-group" id="developer-access" aria-labelledby="settings-developer-access-title">
            <header>
              <div>
                <h2 id="settings-developer-access-title">Developer Access</h2>
                <p>Credentials used by diagram integrations.</p>
              </div>
            </header>
            {isDev ? (
              <p className="settings-row-copy settings-dev-note">
                Use the Archboard Cloud version to access this feature.
              </p>
            ) : (
              <section className="profile-token-card settings-token-card" aria-labelledby="profile-token-heading">
                <div className="profile-token-heading flex [align-items:start] justify-between gap-4">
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
                  <div className="profile-token-value mt-4.5 flex items-center gap-3 [border-radius:var(--ui-radius)] [padding:13px_14px] [background:#f5f9f9] [border:1px_solid_#cbdfe1]">
                    <code>{maskedToken}</code>
                    <div className="profile-token-actions flex flex-none items-center [gap:7px]">
                      <Button
                        variant="bare"
                        type="button"
                        onClick={() => void copyToken()}
                        disabled={deleting}
                        aria-label="Copy auth token"
                        title="Copy auth token"
                      >
                        {copied ? <Check size={16} /> : <Copy size={16} />}
                      </Button>
                      <Button
                        variant="bare"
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
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    variant="bare"
                    className="primary profile-create-token mt-5.5 inline-flex [width:100%] items-center justify-center [border-radius:var(--ui-radius)] [padding:11px_16px] [font-size:12px] font-bold [color:#fff] [background:#176b7d] [border:1px_solid_#176b7d] [transition:background_0.15s_ease,_border-color_0.15s_ease,_opacity_0.15s_ease] disabled:cursor-not-allowed disabled:[opacity:0.55] max-[700px]:mt-5 max-[700px]:[padding-inline:12px]"
                    type="button"
                    onClick={() => void createToken()}
                    disabled={loading || creating}
                  >
                    {creating ? "Creating auth token…" : loading ? "Loading…" : "Create auth token"}
                  </Button>
                )}
                {copied && (
                  <span className="profile-copy-status" role="status">
                    Copied to clipboard
                  </span>
                )}
                {error && (
                  <p className="profile-token-error mt-2.5 [color:#a0444d]" role="alert">
                    {error}
                  </p>
                )}
                <small>Keep this token private. It is unique to your account.</small>
              </section>
            )}
          </section>
          <section
            className="profile-settings-section settings-group [scroll-margin-top:24px]"
            id="assistant-settings"
            aria-labelledby="profile-settings-heading"
          >
            <header>
              <div>
                <h2 id="profile-settings-heading">Assistant</h2>
                {ASSISTANT_OPERATIONS_ENABLED && (
                  <p>
                    Choose OpenAI or Claude, or add a custom API endpoint. Select one active assistant configuration.
                  </p>
                )}
              </div>
            </header>
            <Suspense fallback={null}>
              <AssistantSettings
                className="profile-assistant-settings [min-height:0] flex-none overflow-hidden [border-radius:var(--ui-radius)] [box-shadow:0_10px_28px_rgb(27_62_72_/_5%)] [background:#fff] [border:1px_solid_#dce5e7]"
                onForget={forgetAssistantHistory}
                notice={assistantNotice}
              />
            </Suspense>
          </section>
        </section>
      </div>
    </main>
  );
}
export { BrandMark };
export function HomeScreen({
  projects,
  projectListStatus,
  refresh,
  userName = "Archboard user",
  userEmail = "",
  getAccessToken,
  isDev,
}: {
  projects: Array<ProjectSummary>;
  projectListStatus: "loading" | "ready";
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
  const selectionPressTimer = useRef<number | null>(null);
  const selectionPressOrigin = useRef({ x: 0, y: 0 });
  const longPressProjectId = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (selectionPressTimer.current !== null) {
        window.clearTimeout(selectionPressTimer.current);
      }
    },
    [],
  );
  const [workspaceState, setWorkspaceState] = useState<WorkspaceState>(readWorkspaces);
  const [openWorkspaceId, setOpenWorkspaceId] = useState("");
  const [homeMenu, setHomeMenu] = useState<{ x: number; y: number; projectId?: string; workspaceId?: string } | null>(
    null,
  );
  const [homeActionsOpen, setHomeActionsOpen] = useState(false);
  const [moveDialog, setMoveDialog] = useState<{ projectIds: Array<string> } | null>(null);
  const [moveTarget, setMoveTarget] = useState("");
  const [moveNewName, setMoveNewName] = useState("");
  const [draggingIds, setDraggingIds] = useState<Array<string>>([]);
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
  const isProjectListLoading = projectListStatus === "loading" && projects.length === 0;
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
      const parsed: unknown = JSON.parse(event.dataTransfer.getData("application/archboard-projects") || "null");
      if (Array.isArray(parsed)) {
        return parsed.filter((id): id is string => typeof id === "string");
      }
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
  const syncProjectsToRemote = (ids: Array<string>, workspaceId: string | null) => {
    for (const id of ids) {
      const project = readProject(id);
      if (!project) {
        continue;
      }
      void saveRemoteProject(getAccessToken, {
        ...compressProject(project),
        workspaceId,
      }).catch((error: unknown) =>
        setImportNotice(isError(error) ? error.message : "Could not sync workspace membership."),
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
    if (!draggingIds.length) {
      return;
    }
    moveProjectsToWorkspace(draggingIds, null);
    syncProjectsToRemote(draggingIds, null);
    syncWorkspaces();
    finishProjectDrag();
  };
  const toggleProjectSelection = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };
  const cancelProjectSelectionPress = () => {
    if (selectionPressTimer.current !== null) {
      window.clearTimeout(selectionPressTimer.current);
      selectionPressTimer.current = null;
    }
  };
  const startProjectSelectionPress = (event: React.PointerEvent<HTMLElement>, projectId: string) => {
    longPressProjectId.current = null;
    if (
      event.pointerType !== "touch" ||
      !isDomNode(event.target) ||
      !isElement(event.target) ||
      event.target.closest("button")
    ) {
      return;
    }
    selectionPressOrigin.current = { x: event.clientX, y: event.clientY };
    selectionPressTimer.current = window.setTimeout(() => {
      toggleProjectSelection(projectId);
      longPressProjectId.current = projectId;
      selectionPressTimer.current = null;
    }, 450);
  };
  const moveProjectSelectionPress = (event: React.PointerEvent<HTMLElement>) => {
    const { x, y } = selectionPressOrigin.current;
    if (Math.abs(event.clientX - x) > 10 || Math.abs(event.clientY - y) > 10) {
      cancelProjectSelectionPress();
    }
  };
  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);
  const selectAllProjects = () => setSelectedIds(new Set(projects.map((project) => project.id)));
  const deleteSelectedProjects = () => {
    if (selectedProjects.length) {
      setDialog({ type: "delete", projects: selectedProjects });
    }
  };
  const openMoveDialog = (projectIds: Array<string>) => {
    if (!projectIds.length) {
      return;
    }
    const current = projectIds.flatMap((id) => {
      const folderId = workspaceState.membership[id];
      return folderId ? [folderId] : [];
    });
    const shared = current.length === projectIds.length && new Set(current).size === 1 ? (current[0] ?? "") : "";
    setMoveTarget(shared);
    setMoveNewName("");
    setMoveDialog({ projectIds });
    setHomeMenu(null);
  };
  const submitMove = () => {
    if (!moveDialog) {
      return;
    }
    let folderId: string | null = moveTarget === "__new__" ? null : moveTarget || null;
    if (moveTarget === "__new__") {
      const name = moveNewName.trim();
      if (!name) {
        return;
      }
      folderId = createWorkspaceRecord(name);
    }
    moveProjectsToWorkspace(moveDialog.projectIds, folderId);
    syncProjectsToRemote(moveDialog.projectIds, folderId);
    syncWorkspaces();
    setMoveDialog(null);
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (dialog || moveDialog) {
        return;
      }
      const target = event.target;
      if (
        (isHtmlElement(target) && target.tagName === "INPUT") ||
        (isHtmlElement(target) && target.tagName === "TEXTAREA") ||
        (isHtmlElement(target) && target.tagName === "SELECT") ||
        (isHtmlElement(target) && target.isContentEditable)
      ) {
        return;
      }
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
    if (!homeMenu) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      if (isDomNode(event.target) && isElement(event.target) && event.target.closest(".home-context-menu")) {
        return;
      }
      setHomeMenu(null);
    };
    const onScroll = () => setHomeMenu(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setHomeMenu(null);
      }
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
    if (project) {
      void saveRemoteProject(getAccessToken, {
        ...compressProject(project),
        workspaceId: null,
      }).catch((error: unknown) => setImportNotice(isError(error) ? error.message : "Could not save project."));
    }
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
      if (copy) {
        void saveRemoteProject(getAccessToken, {
          ...compressProject(copy),
          workspaceId: readWorkspaces().membership[copy.id] ?? null,
        }).catch((error: unknown) => setImportNotice(isError(error) ? error.message : "Could not duplicate project."));
      }
    }
    refresh();
    syncWorkspaces();
  };
  const deleteProject = (project: ProjectSummary) => setDialog({ type: "delete", projects: [project] });
  const importProjects = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (importingRef.current) {
      return;
    }
    const files = Array.from(event.target.files ?? []);
    if (!files.length) {
      return;
    }
    importingRef.current = true;
    setImporting(true);
    try {
      const imported: Array<Project> = [];
      const failures: Array<string> = [];
      const saved: Array<Project> = [];
      for (const [index, file] of files.entries()) {
        try {
          const parsed = metadataSchema.parse(JSON.parse(await file.text()));
          if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
            throw new Error("missing nodes or edges arrays");
          }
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
          failures.push(`${file.name}: ${isError(error) ? error.message : "invalid JSON"}`);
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
            failures.push(`${project.name}: ${isError(error) ? error.message : "Could not save project"}`);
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
    if (!dialog) {
      return;
    }
    if (dialog.type === "rename") {
      const name = limitProjectName(draftName.trim());
      if (!name) {
        return;
      }
      renameProjectRecord(dialog.project.id, name);
      const renamed = readProject(dialog.project.id);
      if (renamed) {
        void saveRemoteProject(getAccessToken, {
          ...compressProject(renamed),
          name,
          workspaceId: readWorkspaces().membership[renamed.id] ?? null,
        }).catch((error: unknown) => setImportNotice(isError(error) ? error.message : "Could not rename project."));
      }
    } else if (dialog.type === "delete") {
      const deletedIds = new Set(dialog.projects.map((project) => project.id));
      const ids = [...deletedIds];
      deleteProjectRecords(ids);
      void deleteRemoteProjects(getAccessToken, ids).catch((error: unknown) =>
        setImportNotice(isError(error) ? error.message : "Could not delete project from storage."),
      );
      setSelectedIds((current) => new Set([...current].filter((id) => !deletedIds.has(id))));
      syncWorkspaces();
    } else if (dialog.type === "workspace-create") {
      const name = draftName.trim();
      if (!name) {
        return;
      }
      createWorkspaceRecord(name);
      syncWorkspaces();
    } else if (dialog.type === "workspace-rename") {
      const name = draftName.trim();
      if (!name) {
        return;
      }
      renameWorkspaceRecord(dialog.folder.id, name);
      syncWorkspaces();
    } else {
      deleteWorkspaceRecord(dialog.folder.id);
      if (openWorkspaceId === dialog.folder.id) {
        setOpenWorkspaceId("");
      }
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
    const openProject = () =>
      navigate(profileHash ? `/${profileHash}/projects/${projectRouteHash(project.id)}` : `/project/${project.id}`);
    return (
      <article
        className={`project-card relative overflow-hidden [border-radius:var(--ui-radius)] [box-shadow:0_5px_18px_rgb(27_62_72_/_4%)] [background:#fff] [border:1px_solid_#dce5e7] [transition:transform_0.15s,_border-color_0.15s,_box-shadow_0.15s] hover:[transform:translateY(-2px)] hover:[border-color:#9ec8cf] hover:[box-shadow:0_10px_24px_rgb(27_62_72_/_10%)] ${selected ? "selected" : ""}`}
        key={project.id}
        draggable
        onPointerDown={(event) => startProjectSelectionPress(event, project.id)}
        onPointerMove={moveProjectSelectionPress}
        onPointerUp={cancelProjectSelectionPress}
        onPointerCancel={cancelProjectSelectionPress}
        onClick={(event) => {
          if (isDomNode(event.target) && isElement(event.target) && event.target.closest("button")) {
            return;
          }
          if (longPressProjectId.current === project.id) {
            longPressProjectId.current = null;
            return;
          }
          openProject();
        }}
        onDragStart={(event) => startProjectDrag(event, project)}
        onDragEnd={finishProjectDrag}
        onDoubleClick={openProject}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (longPressProjectId.current === project.id) {
            return;
          }
          setHomeMenu({ x: event.clientX, y: event.clientY, projectId: project.id });
        }}
      >
        <Button
          variant="bare"
          type="button"
          className={`project-select absolute [top:9px] [left:9px] [z-index:2] grid [height:24px] [width:24px] [place-items:center] [border-radius:var(--ui-radius)] [padding:0] [color:#176b7d] [opacity:0.8] [background:#fff] [border:1px_solid_#b9dce1] [transition:opacity_0.15s,_background_0.15s,_color_0.15s] hover:[opacity:1] hover:[background:#edf7f8] ${selected ? "selected" : ""}`}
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
        </Button>
        <Button
          variant="bare"
          type="button"
          className="project-preview block [height:162px] [width:100%] [background-color:#fbfdfd] [background-image:radial-gradient(#d6e6e8_0.8px,_transparent_0.8px)] [background-size:13px_13px] p-5 [border-bottom:1px_solid_#e2ebed]"
          aria-label={`Open ${project.name}`}
          onClick={() =>
            navigate(
              profileHash ? `/${profileHash}/projects/${projectRouteHash(project.id)}` : `/project/${project.id}`,
            )
          }
        >
          <span className="preview-frame relative block [height:100%] [width:100%] [border-radius:var(--ui-radius)] [padding:18px_14px] [background:rgb(232_247_248_/_70%)] [border:1px_solid_#8cbac1]">
            <span />
            <span />
            <span />
          </span>
        </Button>
        <div className="project-card-body flex items-center justify-between gap-2.5 [padding:15px_16px]">
          <div>
            <div className="project-card-title">
              <span className="project-name-icon" aria-hidden="true">
                <Workflow size={18} strokeWidth={1.8} />
              </span>
              <h2>{project.name}</h2>
            </div>
            <p>
              {project.nodeCount} elements · {relativeUpdatedLabel(project.updatedAt)}
            </p>
          </div>
          <div className="project-actions flex flex-none items-center gap-0.5">
            <Button
              variant="bare"
              type="button"
              title="Open project"
              aria-label={`Open ${project.name}`}
              onClick={() => navigate(`/project/${project.id}`)}
            >
              <FolderOpen size={14} />
            </Button>
            <Button
              variant="bare"
              type="button"
              title="Rename project"
              aria-label={`Rename ${project.name}`}
              onClick={() => renameProject(project)}
            >
              <Pencil size={14} />
            </Button>
            <Button
              variant="bare"
              type="button"
              title="Duplicate project"
              aria-label={`Duplicate ${project.name}`}
              onClick={() => duplicateProject(project)}
            >
              <Copy size={14} />
            </Button>
            <Button
              variant="bare"
              type="button"
              title="Delete project"
              aria-label={`Delete ${project.name}`}
              onClick={() => deleteProject(project)}
            >
              <Trash2 size={14} />
            </Button>
          </div>
        </div>
      </article>
    );
  };
  return (
    <main
      className="project-home [height:100vh] [min-height:0] [width:100%] [overflow-x:hidden] [overflow-y:auto] [background:#f5f7f7]"
      onContextMenu={(event) => {
        if (
          isDomNode(event.target) &&
          isElement(event.target) &&
          event.target.closest(".project-dialog-backdrop, .home-context-menu")
        ) {
          return;
        }
        event.preventDefault();
        setHomeMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <header className="home-header flex [height:72px] items-center justify-between [padding:0_42px] [background:#fff] [border-bottom:1px_solid_#dce5e7]">
        <BrandMark />
        <div className="home-actions flex items-center gap-2">
          <div className={`home-mobile-actions${homeActionsOpen ? " is-open" : ""}`}>
            <Button
              variant="bare"
              type="button"
              className="home-mobile-actions-trigger"
              aria-label={homeActionsOpen ? "Close home actions" : "Open home actions"}
              aria-expanded={homeActionsOpen}
              onClick={() => setHomeActionsOpen((open) => !open)}
            >
              {homeActionsOpen ? <X size={19} /> : <Menu size={19} />}
            </Button>
            <div className="home-mobile-actions-menu" aria-label="Home actions">
              <Button
                onClick={() => {
                  setHomeActionsOpen(false);
                  importInput.current?.click();
                }}
              >
                <Upload size={16} /> Import
              </Button>
              <Button
                onClick={() => {
                  setHomeActionsOpen(false);
                  navigate("/skill");
                }}
              >
                <FileJson size={16} /> Download SKILL
              </Button>
              <Button
                onClick={() => {
                  setHomeActionsOpen(false);
                  navigate("/profile");
                }}
              >
                <UserRound size={16} /> Profile
              </Button>
              <Button
                onClick={() => {
                  setHomeActionsOpen(false);
                  setDraftName("");
                  setDialog({ type: "workspace-create" });
                }}
              >
                <FolderPlus size={16} /> New workspace
              </Button>
            </div>
          </div>
          <Button
            className="home-multi-import inline-flex items-center gap-2 [border-radius:var(--ui-radius)] [padding:10px_14px] [font-size:12px] font-bold [color:#176b7d] [background:#edf7f8] [border:1px_solid_#b9dce1] hover:[background:#dff1f3] disabled:[cursor:wait] disabled:[opacity:0.7]"
            disabled={importing}
            aria-busy={importing}
            onClick={() => importInput.current?.click()}
          >
            {importing ? (
              <Loader2 className="import-spinner [animation:import-spin_0.8s_linear_infinite]" size={16} />
            ) : (
              <Upload size={16} />
            )}{" "}
            {importing ? "Importing…" : "Import"}
          </Button>
          <Button
            className="home-multi-import skill-button inline-flex items-center gap-2 [border-radius:var(--ui-radius)] [padding:10px_14px] [font-size:12px] font-bold whitespace-nowrap [color:#176b7d] [background:#edf7f8] [border:1px_solid_#b9dce1] hover:[background:#dff1f3] disabled:[cursor:wait] disabled:[opacity:0.7]"
            onClick={() => navigate("/skill")}
            title="Browse and download SKILL versions"
          >
            <FileJson size={16} /> Download SKILL
          </Button>
          <Button
            className="home-multi-import inline-flex items-center gap-2 [border-radius:var(--ui-radius)] [padding:10px_14px] [font-size:12px] font-bold [color:#176b7d] [background:#edf7f8] [border:1px_solid_#b9dce1] hover:[background:#dff1f3] disabled:[cursor:wait] disabled:[opacity:0.7]"
            onClick={() => {
              setDraftName("");
              setDialog({ type: "workspace-create" });
            }}
          >
            <FolderPlus size={16} /> New workspace
          </Button>
          <Button
            variant="primary"
            className="primary home-create inline-flex items-center gap-2 [border-radius:var(--ui-radius)] [padding:10px_14px] [font-size:12px] font-bold [color:#fff] [background:#176b7d] [border:1px_solid_#176b7d] hover:[background:#0f596a]"
            onClick={createProject}
          >
            <Plus size={16} /> New project
          </Button>
          <div className="profile-menu-wrap home-desktop-profile relative flex-none">
            <Button
              variant="bare"
              type="button"
              className="profile-circle grid [height:38px] [width:38px] [place-items:center] [border-radius:50%] [padding:0] [font-size:14px] font-extrabold [color:#fff] [box-shadow:0_0_0_1px_#b9dce1] [background:#176b7d] [border:2px_solid_#fff] hover:[background:#0f596a]"
              onClick={() => navigate("/profile")}
              title="Open profile"
              aria-label="Open profile"
            >
              {profileInitial}
            </Button>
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
      <section className="home-content [margin:0_auto] [max-width:1180px] [padding:54px_42px_70px]">
        <div className="home-intro mb-7 flex [align-items:end] justify-between">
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
            {isProjectListLoading ? (
              <span className="project-loading-count" aria-hidden="true">
                <Loader2 size={14} /> Loading projects…
              </span>
            ) : (
              <>
                <strong>
                  {projects.length}
                  {isDev ? "" : "/25"}
                </strong>{" "}
                projects <span className="project-storage-size [color:#5f737a]">({projectsSize})</span>
              </>
            )}
          </span>
        </div>
        {selectedProjects.length > 0 && (
          <div
            className="project-selection-bar [margin:0_0_20px] flex items-center gap-2 [border-radius:var(--ui-radius)] [padding:10px_12px] [background:#edf7f8] [border:1px_solid_#b9dce1]"
            role="status"
          >
            <strong>{selectedProjects.length} selected</strong>
            <Button variant="bare" type="button" onClick={allSelected ? clearSelection : selectAllProjects}>
              {allSelected ? "Clear selection" : "Select all"}
            </Button>
            <Button variant="bare" type="button" onClick={() => openMoveDialog([...selectedIds])}>
              <FolderInput size={14} /> Move
            </Button>
            <Button variant="bare" type="button" className="danger" onClick={deleteSelectedProjects}>
              <Trash2 size={14} /> Delete
            </Button>
            <Button variant="bare" type="button" className="quiet p-0.5 [color:#9aa8ac]" onClick={clearSelection}>
              Cancel
            </Button>
          </div>
        )}
        {workspaceState.folders.length > 0 && (
          <>
            <div className="home-section-label">Workspaces</div>
            <div className="workspace-grid mb-6.5 grid [grid-template-columns:repeat(auto-fill,_minmax(210px,_1fr))] gap-3.5">
              {workspaceState.folders.map((folder) => {
                const count = projectsInFolder(folder.id).length;
                return (
                  <Button
                    variant="bare"
                    type="button"
                    className={`workspace-tile flex items-center gap-3.5 [border-radius:var(--ui-radius)] [padding:16px_18px] text-left [box-shadow:0_5px_18px_rgb(27_62_72_/_4%)] [background:#fff] [border:1px_solid_#dce5e7] [transition:transform_0.15s,_border-color_0.15s,_box-shadow_0.15s] hover:[transform:translateY(-2px)] hover:[border-color:#9ec8cf] hover:[box-shadow:0_10px_24px_rgb(27_62_72_/_10%)] ${draggingIds.length ? "drop-ready" : ""} ${dragOverWorkspace === folder.id ? "drag-over" : ""}`}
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
                    <span
                      className="folder-glyph relative [margin-top:7px] block [height:42px] [width:58px] flex-none [border-radius:3px_7px_7px_7px] [background:linear-gradient(180deg,_#e2f4f6,_#b3dde3)] [border:1px_solid_#8cbac1]"
                      aria-hidden="true"
                    />
                    <span className="workspace-tile-text grid [min-width:0] gap-1">
                      <strong>{folder.name}</strong>
                      <small>
                        {count} {count === 1 ? "project" : "projects"}
                      </small>
                    </span>
                  </Button>
                );
              })}
            </div>
          </>
        )}
        {draggingIds.length > 0 && draggingIds.some((id) => workspaceState.membership[id]) && (
          <Button
            variant="bare"
            type="button"
            className={`workspace-drop-zone [margin:0_0_20px] grid [place-items:center] [border-radius:var(--ui-radius)] p-4 text-center [font-size:12px] font-bold [color:#176b7d] [background:#edf7f8] [border:1px_dashed_#9ec8cf] ${dragOverRoot ? "over" : ""}`}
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
          </Button>
        )}
        {isProjectListLoading ? (
          <div
            className="project-grid project-loading-grid grid [grid-template-columns:repeat(auto-fill,_minmax(270px,_1fr))] gap-4.5"
            role="status"
            aria-label="Loading projects"
            aria-busy="true"
          >
            {PROJECT_LOADING_CARD_IDS.map((cardId) => (
              <article
                className="project-card project-loading-card relative overflow-hidden [border-radius:var(--ui-radius)] [box-shadow:0_5px_18px_rgb(27_62_72_/_4%)] [background:#fff] [border:1px_solid_#dce5e7]"
                key={cardId}
                aria-hidden="true"
              >
                <div className="project-loading-preview">
                  <span className="project-loading-node project-loading-node-primary" />
                  <span className="project-loading-node project-loading-node-secondary" />
                  <span className="project-loading-node project-loading-node-tertiary" />
                </div>
                <div className="project-loading-details">
                  <span className="project-loading-bar project-loading-title" />
                  <span className="project-loading-bar project-loading-meta" />
                </div>
              </article>
            ))}
          </div>
        ) : projects.length === 0 ? (
          <div className="project-empty grid [min-height:220px] [place-items:center] [border-radius:var(--ui-radius)] p-8 text-center [color:#5f737a] [background:#fff] [border:1px_dashed_#c9d9dd]">
            <strong>No projects yet</strong>
            <p>Create a new project or import a JSON diagram.</p>
          </div>
        ) : null}
        {rootProjects.length > 0 && (
          <div
            className={`project-grid grid [grid-template-columns:repeat(auto-fill,_minmax(270px,_1fr))] gap-4.5 ${selectedIds.size > 0 ? "is-selecting" : ""}`}
          >
            {rootProjects.map(renderProjectCard)}
          </div>
        )}
        {projects.length > 0 && rootProjects.length === 0 && workspaceState.folders.length > 0 && (
          <p className="workspace-note">No projects outside workspaces.</p>
        )}
      </section>
      {openWorkspace && (
        <div className="project-dialog-backdrop workspace-popup-backdrop fixed [inset:0] [z-index:200] grid [place-items:center] [align-items:start] p-6 [padding-top:7vh] [background:rgb(18_39_46_/_36%)]">
          <div
            className="workspace-popup flex [max-height:82vh] [width:min(940px,_100%)] flex-col [border-radius:var(--ui-radius)] [padding:20px_22px_22px] [box-shadow:0_20px_60px_rgb(15_48_58_/_22%)] [background:#f7fafa] [border:1px_solid_#d7e3e5]"
            role="dialog"
            aria-modal="true"
            aria-label={openWorkspace.name}
          >
            <header className="workspace-popup-header flex items-center gap-3.5 pb-3.5 [border-bottom:1px_solid_#e2ebed]">
              <span
                className="folder-glyph folder-glyph-small relative [margin-top:5px] [margin-top:7px] block [height:30px] [height:42px] [width:40px] [width:58px] flex-none [border-radius:3px_7px_7px_7px] [background:linear-gradient(180deg,_#e2f4f6,_#b3dde3)] [border:1px_solid_#8cbac1]"
                aria-hidden="true"
              />
              <div className="workspace-popup-title grid [min-width:0] gap-1">
                <strong>{openWorkspace.name}</strong>
                <small>
                  {openWorkspaceProjects.length} {openWorkspaceProjects.length === 1 ? "project" : "projects"}
                </small>
              </div>
              <div className="workspace-popup-actions [margin-left:auto] flex items-center gap-0.5">
                <Button
                  variant="bare"
                  type="button"
                  title="Rename workspace"
                  aria-label={`Rename ${openWorkspace.name}`}
                  onClick={() => {
                    setDraftName(openWorkspace.name);
                    setDialog({ type: "workspace-rename", folder: openWorkspace });
                  }}
                >
                  <Pencil size={15} />
                </Button>
                <Button
                  variant="bare"
                  type="button"
                  title="Delete workspace"
                  aria-label={`Delete ${openWorkspace.name}`}
                  onClick={() => setDialog({ type: "workspace-delete", folder: openWorkspace })}
                >
                  <Trash2 size={15} />
                </Button>
                <Button
                  variant="bare"
                  type="button"
                  className="workspace-popup-close ml-1.5 [color:#4a646d]"
                  title="Close workspace"
                  aria-label="Close workspace"
                  onClick={() => setOpenWorkspaceId("")}
                >
                  <X size={16} />
                </Button>
              </div>
            </header>
            {selectedInOpenWorkspace.length > 0 && (
              <div
                className="project-selection-bar [margin:0_0_20px] flex items-center gap-2 [border-radius:var(--ui-radius)] [padding:10px_12px] [background:#edf7f8] [border:1px_solid_#b9dce1]"
                role="status"
              >
                <strong>{selectedInOpenWorkspace.length} selected</strong>
                <Button
                  variant="bare"
                  type="button"
                  onClick={() => openMoveDialog(selectedInOpenWorkspace.map((project) => project.id))}
                >
                  <FolderInput size={14} /> Move
                </Button>
                <Button
                  variant="bare"
                  type="button"
                  className="danger"
                  onClick={() => setDialog({ type: "delete", projects: selectedInOpenWorkspace })}
                >
                  <Trash2 size={14} /> Delete
                </Button>
                <Button variant="bare" type="button" className="quiet p-0.5 [color:#9aa8ac]" onClick={clearSelection}>
                  Cancel
                </Button>
              </div>
            )}
            <div className="workspace-popup-body mt-4.5 [min-height:0] [overflow-y:auto]">
              {draggingIds.length > 0 && (
                <Button
                  variant="bare"
                  type="button"
                  className={`workspace-drop-zone [margin:0_0_20px] grid [place-items:center] [border-radius:var(--ui-radius)] p-4 text-center [font-size:12px] font-bold [color:#176b7d] [background:#edf7f8] [border:1px_dashed_#9ec8cf] ${dragOverOut ? "over" : ""}`}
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
                </Button>
              )}
              {openWorkspaceProjects.length > 0 ? (
                <div
                  className={`project-grid grid [grid-template-columns:repeat(auto-fill,_minmax(270px,_1fr))] gap-4.5 ${selectedIds.size > 0 ? "is-selecting" : ""}`}
                >
                  {openWorkspaceProjects.map(renderProjectCard)}
                </div>
              ) : (
                <div className="workspace-empty grid [min-height:88px] [place-items:center] [border-radius:var(--ui-radius)] p-5.5 text-center [font-size:12px] [color:#5f737a] [background:#fbfdfd] [border:1px_dashed_#c9d9dd]">
                  This workspace is empty. Select projects on the home screen and use Move to add them.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {homeMenu && (
        <div
          className="shape-context-menu home-context-menu fixed [z-index:100] grid [min-width:190px] [border-radius:var(--ui-radius)] [padding:5px] [box-shadow:0_10px_28px_rgb(37_73_82_/_18%)] [background:#fff] [border:1px_solid_#d7e4e6]"
          style={{ left: homeMenu.x, top: homeMenu.y }}
        >
          {homeMenu.projectId ? (
            menuProject &&
            (() => {
              const folder = projectFolder(menuProject.id);
              return (
                <>
                  <Button
                    variant="bare"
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
                  </Button>
                  <Button
                    variant="bare"
                    type="button"
                    onClick={() => {
                      renameProject(menuProject);
                      setHomeMenu(null);
                    }}
                  >
                    <Pencil size={14} /> Rename
                  </Button>
                  <Button
                    variant="bare"
                    type="button"
                    onClick={() => {
                      duplicateProject(menuProject);
                      setHomeMenu(null);
                    }}
                  >
                    <Copy size={14} /> Duplicate
                  </Button>
                  <Button variant="bare" type="button" onClick={() => openMoveDialog([menuProject.id])}>
                    <FolderInput size={14} /> Move to workspace…
                  </Button>
                  {folder && (
                    <Button
                      variant="bare"
                      type="button"
                      onClick={() => {
                        moveProjectsToWorkspace([menuProject.id], null);
                        syncProjectsToRemote([menuProject.id], null);
                        syncWorkspaces();
                        setHomeMenu(null);
                      }}
                    >
                      <FolderMinus size={14} /> Remove from “{folder.name}”
                    </Button>
                  )}
                  <Button
                    variant="bare"
                    type="button"
                    className="danger"
                    onClick={() => {
                      deleteProject(menuProject);
                      setHomeMenu(null);
                    }}
                  >
                    <Trash2 size={14} /> Delete
                  </Button>
                </>
              );
            })()
          ) : menuWorkspace ? (
            <>
              <Button
                variant="bare"
                type="button"
                onClick={() => {
                  setOpenWorkspaceId(menuWorkspace.id);
                  setHomeMenu(null);
                }}
              >
                <FolderOpen size={14} /> Open workspace
              </Button>
              <Button
                variant="bare"
                type="button"
                onClick={() => {
                  setDraftName(menuWorkspace.name);
                  setDialog({ type: "workspace-rename", folder: menuWorkspace });
                  setHomeMenu(null);
                }}
              >
                <Pencil size={14} /> Rename workspace
              </Button>
              <Button
                variant="bare"
                type="button"
                className="danger"
                onClick={() => {
                  setDialog({ type: "workspace-delete", folder: menuWorkspace });
                  setHomeMenu(null);
                }}
              >
                <Trash2 size={14} /> Delete workspace
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="bare"
                type="button"
                onClick={() => {
                  createProject();
                  setHomeMenu(null);
                }}
              >
                <Plus size={14} /> New project
              </Button>
              <Button
                variant="bare"
                type="button"
                onClick={() => {
                  setDraftName("");
                  setDialog({ type: "workspace-create" });
                  setHomeMenu(null);
                }}
              >
                <FolderPlus size={14} /> New workspace
              </Button>
              <Button
                variant="bare"
                type="button"
                onClick={() => {
                  importInput.current?.click();
                  setHomeMenu(null);
                }}
              >
                <Upload size={14} /> Import JSON
              </Button>
            </>
          )}
        </div>
      )}
      {moveDialog && (
        <div className="project-dialog-backdrop fixed [inset:0] [z-index:200] grid [place-items:center] p-6 [background:rgb(18_39_46_/_36%)]">
          <div
            className="project-dialog [width:min(390px,_100%)] [border-radius:var(--ui-radius)] p-6 [box-shadow:0_20px_60px_rgb(15_48_58_/_22%)] [background:#fff] [border:1px_solid_#d7e3e5]"
            role="dialog"
            aria-modal="true"
          >
            <span className="eyebrow">Workspace</span>
            <h2>
              {moveDialog.projectIds.length === 1
                ? `Move “${projects.find((project) => project.id === moveDialog.projectIds[0])?.name ?? "project"}”`
                : `Move ${moveDialog.projectIds.length} projects`}
            </h2>
            <div className="move-dialog-list [margin:12px_0_18px] grid [max-height:260px] gap-1.5 [overflow-y:auto]">
              <label
                className={`move-option flex cursor-pointer items-center gap-2 [border-radius:var(--ui-radius)] [padding:9px_10px] [font-size:12px] [color:#314e58] [background:#fff] [border:1px_solid_#dce5e7] hover:[background:#f5f9f9] ${moveTarget === "" ? "selected" : ""}`}
              >
                <Radio name="move-target" checked={moveTarget === ""} onChange={() => setMoveTarget("")} />
                <span>No workspace (root)</span>
              </label>
              {workspaceState.folders.map((folder) => (
                <label
                  key={folder.id}
                  className={`move-option flex cursor-pointer items-center gap-2 [border-radius:var(--ui-radius)] [padding:9px_10px] [font-size:12px] [color:#314e58] [background:#fff] [border:1px_solid_#dce5e7] hover:[background:#f5f9f9] ${moveTarget === folder.id ? "selected" : ""}`}
                >
                  <Radio
                    name="move-target"
                    checked={moveTarget === folder.id}
                    onChange={() => setMoveTarget(folder.id)}
                  />
                  <Folder size={14} />
                  <span>{folder.name}</span>
                </label>
              ))}
              <label
                className={`move-option flex cursor-pointer items-center gap-2 [border-radius:var(--ui-radius)] [padding:9px_10px] [font-size:12px] [color:#314e58] [background:#fff] [border:1px_solid_#dce5e7] hover:[background:#f5f9f9] ${moveTarget === "__new__" ? "selected" : ""}`}
              >
                <Radio
                  name="move-target"
                  checked={moveTarget === "__new__"}
                  onChange={() => setMoveTarget("__new__")}
                />
                <FolderPlus size={14} />
                <span>New workspace…</span>
              </label>
              {moveTarget === "__new__" && (
                <Text
                  ref={moveNewInputRef}
                  className="move-new-input"
                  placeholder="Workspace name"
                  value={moveNewName}
                  onChange={(event) => setMoveNewName(event.target.value)}
                  onKeyDown={(event) => event.key === "Enter" && submitMove()}
                />
              )}
            </div>
            <div className="project-dialog-actions flex justify-end gap-2">
              <Button variant="bare" type="button" onClick={() => setMoveDialog(null)}>
                Cancel
              </Button>
              <Button
                variant="bare"
                type="button"
                className="primary"
                disabled={moveTarget === "__new__" && !moveNewName.trim()}
                onClick={submitMove}
              >
                Move
              </Button>
            </div>
          </div>
        </div>
      )}
      {dialog && (
        <div className="project-dialog-backdrop fixed [inset:0] [z-index:200] grid [place-items:center] p-6 [background:rgb(18_39_46_/_36%)]">
          <div
            className="project-dialog [width:min(390px,_100%)] [border-radius:var(--ui-radius)] p-6 [box-shadow:0_20px_60px_rgb(15_48_58_/_22%)] [background:#fff] [border:1px_solid_#d7e3e5]"
            role="dialog"
            aria-modal="true"
          >
            <span className="eyebrow">{dialogEyebrow}</span>
            <h2>{dialogHeading}</h2>
            {dialogHasInput ? (
              <Text
                ref={dialogInputRef}
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && submitDialog()}
                maxLength={dialog.type === "rename" ? MAX_PROJECT_NAME_LENGTH : undefined}
              />
            ) : (
              <p>{dialogBody}</p>
            )}
            <div className="project-dialog-actions flex justify-end gap-2">
              <Button variant="bare" type="button" onClick={closeDialog}>
                Cancel
              </Button>
              <Button
                variant="bare"
                type="button"
                className={dialogDanger ? "danger" : "primary"}
                onClick={submitDialog}
              >
                {dialogConfirm}
              </Button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
