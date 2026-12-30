import { Effect, Schema } from "effect";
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
import type { ReactNode } from "react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "../../components/ui/Button";
import { Eyebrow } from "../../components/ui/Eyebrow";
import { Heading } from "../../components/ui/Heading";
import { Radio } from "../../components/ui/Radio";
import { Segmented } from "../../components/ui/Segmented";
import { Text } from "../../components/ui/Text";
import { isDomNode, isElement, isHtmlElement } from "../../lib/dom";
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
import {
  deleteRemoteProjects,
  getRemoteWorkspaceState,
  saveRemoteProject,
  saveRemoteWorkspaceState,
} from "./project-api";
import { projectRequest, ProjectRequestError } from "./projectRequest";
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
  readProject,
  readWorkspaces,
  renameProjectRecord,
  renameWorkspaceRecord,
  storeProjectRecords,
  writeWorkspaces,
} from "./projectStorage";
import type { ProjectDialog, ProjectSummary, WorkspaceState } from "./types";

const PROJECT_LOADING_CARD_IDS = ["first", "second", "third"] as const;

const importedDiagram = Schema.Struct({
  nodes: Schema.mutable(Schema.Array(Schema.Unknown)),
  edges: Schema.mutable(Schema.Array(Schema.Unknown)),
});
function invalidImport(cause: unknown) {
  return new ProjectRequestError({ message: cause instanceof Error ? cause.message : "invalid JSON", cause });
}
function readProjectImport(file: File, index: number) {
  return Effect.gen(function* () {
    const text = yield* Effect.tryPromise({ try: () => file.text(), catch: invalidImport }).pipe(
      Effect.withSpan("project.readImport"),
    );
    return yield* Effect.try({
      try: () => {
        const parsed = Schema.decodeUnknownSync(importedDiagram)(JSON.parse(text));
        const now = Date.now() + index;
        return {
          id: `project-${now}`,
          name: file.name.replace(/\.json$/i, "") || "Untitled architecture",
          nodes: normalizeDiagramNodes(parsed.nodes),
          edges: normalizeDiagramEdges(parsed.edges),
          createdAt: now,
          updatedAt: now,
        };
      },
      catch: invalidImport,
    });
  }).pipe(Effect.withSpan("project.decodeImport"));
}
function historyFailure(cause: unknown) {
  return new ProjectRequestError({
    message: cause instanceof Error ? cause.message : "Assistant history could not be deleted.",
    cause,
  });
}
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
    <main className="auth-shell grid [min-height:100vh] [width:100%] [grid-template-columns:minmax(0,_1.15fr)_minmax(430px,_0.85fr)] [background:var(--color-ui-green-20)] max-[1050px]:[grid-template-columns:minmax(0,_1fr)_minmax(380px,_0.86fr)] max-[800px]:block dark:bg-(--surface-page) dark:text-(--text-primary)">
      <section
        className="auth-showcase relative [isolation:isolate] [min-height:100vh] overflow-hidden [color:#e5f4f4] [background:#071b2d] max-[800px]:[min-height:54vh] max-[520px]:[min-height:49vh]"
        aria-labelledby="auth-showcase-title"
      >
        <Suspense fallback={null}>
          <GradientWaves
            className="absolute [inset:0] [z-index:0]"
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
        <div className="[pointer-events:none] absolute [inset:0] [z-index:1] [background:linear-gradient(115deg,_rgb(4_21_38_/_72%)_0%,_rgb(4_30_45_/_30%)_47%,_rgb(7_25_41_/_40%)_100%),_radial-gradient(circle_at_15%_20%,_rgb(131_221_222_/_11%),_transparent_30%)]" />
        <div className="relative [z-index:2] flex [min-height:100vh] flex-col justify-between [padding:42px_clamp(34px,_5vw,_76px)_34px] max-[1050px]:[padding-inline:42px] max-[800px]:[min-height:54vh] max-[800px]:[padding:28px_26px_28px] max-[520px]:[min-height:49vh]">
          <BrandMark variant="white" />
          <div className="relative [z-index:1] [margin:auto_0_11vh] [width:min(100%,_690px)] max-[800px]:[margin:auto_0_0] [&>p]:m-[24px_0_0] [&>p]:max-w-[465px] [&>p]:[font-size:clamp(14px,_1.25vw,_17px)] [&>p]:leading-[1.7] [&>p]:text-[#b5d1d2] max-[800px]:[&>p]:mt-2.5 max-[800px]:[&>p]:text-ui-13 max-[520px]:[&>p]:max-w-85 max-[520px]:[&>p]:leading-[1.55]">
            <div className="flex [height:clamp(230px,_25vw,_300px)] [width:100%] [max-width:820px] flex-col max-[800px]:[height:180px] max-[520px]:[height:164px]">
              <h1 id="auth-showcase-title" className="sr-only">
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
                  className="[margin-left:-5%] [width:105%] [color:#f4ffff]"
                />
              </Suspense>
            </div>
            <p>Turn complex architecture into a shared visual language for the people building what comes next.</p>
          </div>
        </div>
      </section>
      <section
        className="flex [min-height:100vh] [width:100%] flex-col justify-center [padding:clamp(44px,_8vw,_116px)] [background:var(--color-ui-green-10)] max-[1050px]:[padding-inline:56px] max-[800px]:[min-height:46vh] max-[800px]:[padding:50px_26px_58px] max-[520px]:[min-height:51vh] max-[520px]:pt-9.5 dark:bg-(--surface-panel) dark:text-(--text-primary) [&_h2]:m-[0_0_22px] [&_h2]:tracking-[-3.8px] [&_h2]:text-ui-teal-970 [&_h2]:[font:700_clamp(42px,_4.3vw,_65px)_/_0.99_'Google_Sans',_sans-serif] max-[800px]:[&_h2]:[font-size:clamp(40px,_10vw,_56px)] max-[520px]:[&_h2]:tracking-[-2.6px] dark:[&_h2]:text-(--text-primary) [&_h2_em]:text-ui-teal-860 [&_h2_em]:[font-style:normal] [&_p]:m-0 [&_p]:max-w-100 [&_p]:text-ui-15 [&_p]:leading-[1.8] [&_p]:text-ui-slate-210 dark:[&_p]:text-(--text-secondary)"
        aria-labelledby="auth-title"
      >
        <div className="hidden">
          <BrandMark variant="white" />
        </div>
        <div className="[width:min(100%,_455px)] max-[800px]:[margin:0_auto] max-[800px]:[width:min(100%,_480px)]">
          <div
            className="mb-8.5 flex gap-1 max-[800px]:mb-6 [&_span]:block [&_span]:h-[5px] [&_span]:w-[5px] [&_span]:rounded-full [&_span]:bg-[#168093] [&_span:nth-child(2)]:w-[23px] [&_span:nth-child(2)]:rounded-[99px] [&_span:nth-child(2)]:[opacity:0.55] [&_span:nth-child(3)]:[opacity:0.24]"
            aria-hidden="true"
          >
            <span />
            <span />
            <span />
          </div>
          <span className="mb-4.5 block tracking-[1.5px] text-[#66838a] uppercase [font:var(--text-ui-10)_'Google_Sans',_monospace] dark:text-[#9ab4bb]">
            Your architecture workspace
          </span>
          <Heading id="auth-title">
            Welcome to
            <br />
            <em>Archboard.</em>
          </Heading>
          <p>Sign in to keep your diagrams close, your thinking clear, and every project backed up.</p>
          <div className="mt-9 flex max-w-[520px] flex-wrap gap-2">
            <Button variant="primary" size="large" onClick={onStart}>
              <span>Sign in to workspace</span>
              <ArrowRight size={18} aria-hidden="true" />
            </Button>
          </div>
          <span className="fixed right-[clamp(1rem,_3vw,_2rem)] bottom-[clamp(1rem,_3vw,_2rem)] z-[4] tracking-[0.04em] [color:rgb(244_255_255_/_62%)] [font:0.7rem_'Google_Sans',_monospace]">
            Version {ARCHBOARD_VERSION}
          </span>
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
  const [pendingTheme, setPendingTheme] = useState<ThemePreference | null>(null);
  const [authToken, setAuthToken] = useState("");
  const [loading, setLoading] = useState(!isDev);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [assistantNotice, setAssistantNotice] = useState("");
  const [profileRequest, setProfileRequest] = useState({ isDev, profileHash, getAccessToken });
  const chooseTheme = (preference: ThemePreference) => {
    if (preference === "light" || preference === themePreference) {
      onThemeChange(preference);
      return;
    }
    setPendingTheme(preference);
  };
  const confirmThemeChange = () => {
    if (pendingTheme) {
      onThemeChange(pendingTheme);
    }
    setPendingTheme(null);
  };
  useEffect(() => {
    if (!pendingTheme) {
      return;
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPendingTheme(null);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [pendingTheme]);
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
    const load = Effect.gen(function* () {
      const response = yield* projectRequest(
        Schema.Struct({
          ok: Schema.Literal(true),
          profile: Schema.Struct({ authToken: Schema.NullOr(Schema.String) }),
        }),
        getAccessToken,
        `/${profileHash}/profile`,
        { headers: { "X-Archboard-Email": userEmail } },
      );
      if (!cancelled) {
        setAuthToken(response.profile.authToken ?? "");
      }
    }).pipe(
      Effect.catch((error) =>
        Effect.sync(() => {
          if (!cancelled) {
            setError(error.message);
          }
        }),
      ),
    );
    Effect.runFork(
      load.pipe(
        Effect.ensuring(
          Effect.sync(() => {
            if (!cancelled) {
              setLoading(false);
            }
          }),
        ),
      ),
    );
    return () => {
      cancelled = true;
    };
  }, [getAccessToken, profileHash, userEmail, isDev]);

  const createToken = () => {
    setCreating(true);
    setError("");
    const create = Effect.gen(function* () {
      const response = yield* projectRequest(
        Schema.Struct({ ok: Schema.Literal(true), authToken: Schema.String }),
        getAccessToken,
        `/${profileHash}/profile`,
        { method: "POST", headers: { "X-Archboard-Email": userEmail } },
      );
      setAuthToken(response.authToken);
    }).pipe(Effect.catch((error) => Effect.sync(() => setError(error.message))));
    Effect.runFork(create.pipe(Effect.ensuring(Effect.sync(() => setCreating(false)))));
  };
  const copyToken = () => {
    if (!authToken) {
      return;
    }
    const copy = Effect.gen(function* () {
      yield* Effect.tryPromise({
        try: () => navigator.clipboard.writeText(authToken),
        catch: (cause) => new ProjectRequestError({ message: "Could not copy the auth token.", cause }),
      }).pipe(Effect.withSpan("profile.copyToken"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
    Effect.runFork(copy.pipe(Effect.catch((error) => Effect.sync(() => setError(error.message)))));
  };
  const deleteToken = () => {
    if (!authToken || !window.confirm("Revoke your auth token? Integrations using it will stop working.")) {
      return;
    }
    setDeleting(true);
    setError("");
    const revoke = Effect.gen(function* () {
      yield* projectRequest(
        Schema.Struct({ ok: Schema.Literal(true), deleted: Schema.Boolean }),
        getAccessToken,
        `/${profileHash}/profile`,
        { method: "DELETE", headers: { "X-Archboard-Email": userEmail } },
      );
      setAuthToken("");
      setCopied(false);
    }).pipe(Effect.catch((error) => Effect.sync(() => setError(error.message))));
    Effect.runFork(revoke.pipe(Effect.ensuring(Effect.sync(() => setDeleting(false)))));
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
  const forgetAssistantHistory = () => {
    if (!ASSISTANT_OPERATIONS_ENABLED) {
      return Effect.void;
    }
    if (
      !window.confirm("Delete saved assistant conversations for every project? API keys and provider settings stay.")
    ) {
      return Effect.void;
    }
    setAssistantNotice("");
    const clear = Effect.gen(function* () {
      const module = yield* Effect.tryPromise({
        try: () => import("../assistant/assistantAgent"),
        catch: historyFailure,
      }).pipe(Effect.withSpan("assistant.loadModule"));
      const removed = yield* Effect.tryPromise({
        try: () => module.forgetAllAssistantHistory(),
        catch: historyFailure,
      }).pipe(Effect.withSpan("assistant.forgetHistory"));
      setAssistantNotice(
        removed
          ? `Cleared ${removed} saved conversation${removed === 1 ? "" : "s"}.`
          : "No saved assistant conversations were found.",
      );
    });
    return clear.pipe(Effect.catch((error) => Effect.sync(() => setAssistantNotice(error.message))));
  };
  const maskedToken = authToken ? `sk_${"*".repeat(32)}` : "";
  return (
    <main className="profile-page settings-page min-h-[100vh] overflow-auto bg-(--surface-page) text-(--text-primary) dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) dark:[&_p]:text-(--text-secondary) dark:[&_small]:text-(--text-secondary)">
      <header className="settings-header flex min-h-14.5 items-center justify-between gap-4 [border-bottom-color:var(--border-subtle)] bg-(--surface-panel) p-[0_clamp(18px,_4vw,_52px)] max-[760px]:min-h-14.5 max-[760px]:[flex-wrap:nowrap] max-[760px]:p-[8px_14px] max-[380px]:gap-2 max-[380px]:[padding-inline:10px]">
        <BrandMark onClick={() => navigate(profileHash ? `/${profileHash}` : "/")} />
        <div className="[.settings-page_&]:flex [.settings-page_&]:flex-none [.settings-page_&]:items-center [.settings-page_&]:gap-2 max-[380px]:[.settings-page_&]:gap-ui-5 max-[380px]:[.settings-page_&_.settings-signout-button_span]:hidden max-[380px]:[.settings-page_&_button]:min-h-10 max-[380px]:[.settings-page_&_button]:min-w-10 max-[380px]:[.settings-page_&_button]:[padding-inline:9px] max-[380px]:[.settings-page_&_button[aria-label='Back_to_workspace']_span]:hidden">
          <Button
            variant="secondary"
            aria-label="Back to workspace"
            onClick={() => navigate(profileHash ? `/${profileHash}` : "/")}
          >
            <ChevronRight size={15} className="rotate-180" /> <span>Workspace</span>
          </Button>
          {!isDev && (
            <Button variant="destructive" aria-label="Sign out" onClick={() => void signOut()}>
              <LogOut size={14} /> <span>Sign out</span>
            </Button>
          )}
        </div>
      </header>
      <div className="m-[0_auto] grid max-w-290 grid-cols-[210px_minmax(0,_820px)] gap-[clamp(26px,_5vw,_64px)] p-[32px_28px_64px] max-[760px]:min-w-0 max-[760px]:grid-cols-[1fr] max-[760px]:gap-3 max-[760px]:p-[20px_14px_max(44px,_env(safe-area-inset-bottom))]">
        <nav
          className={`sticky top-6 grid gap-1 [align-self:start] max-[760px]:fixed max-[760px]:top-[calc(58px_+_12px)] max-[760px]:right-3.5 max-[760px]:z-[120] max-[760px]:block [&_a]:flex [&_a]:min-h-9 [&_a]:items-center [&_a]:gap-ui-9 [&_a]:rounded-(--ui-radius) [&_a]:p-[0_10px] [&_a]:text-ui-12 [&_a]:font-semibold [&_a]:text-(--text-secondary) [&_a]:[text-decoration:none] max-[760px]:[&_a]:min-h-11 max-[760px]:[&_a]:[padding-inline:11px] max-[760px]:[&_a]:text-ui-13 [&_a:focus-visible]:bg-(--surface-hover) [&_a:focus-visible]:text-(--text-primary) [&_a:focus-visible]:outline-none [&_a:hover]:bg-(--surface-hover) [&_a:hover]:text-(--text-primary) [&_a:hover]:outline-none settings-nav${settingsMenuOpen ? " is-open" : ""}`}
          aria-label="Profile settings"
        >
          <div className="hidden max-[760px]:grid max-[760px]:place-items-center">
            <Button
              variant="secondary"
              iconOnly
              size="spacious"
              type="button"
              aria-label={settingsMenuOpen ? "Close settings menu" : "Open settings menu"}
              aria-expanded={settingsMenuOpen}
              aria-controls="settings-nav-links"
              onClick={() => setSettingsMenuOpen((open) => !open)}
            >
              {settingsMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </Button>
          </div>
          <span className="p-[0_10px_9px] text-ui-10 font-bold tracking-[0.08em] text-(--text-secondary) uppercase max-[760px]:hidden">
            Settings
          </span>
          <div
            className="grid gap-1 max-[760px]:absolute max-[760px]:top-[calc(100%_+_8px)] max-[760px]:right-0 max-[760px]:hidden max-[760px]:w-[min(250px,_calc(100vw_-_28px))] max-[760px]:gap-ui-3 max-[760px]:rounded-[12px] max-[760px]:bg-(--surface-panel) max-[760px]:p-ui-7 max-[760px]:shadow-[0_12px_32px_rgb(24_47_54_/_18%)] max-[760px]:[border:1px_solid_var(--border-subtle)] max-[760px]:[.settings-nav.is-open_&]:grid"
            id="settings-nav-links"
          >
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
        <section className="w-full max-w-[none] p-0 max-[760px]:max-w-full max-[760px]:min-w-0">
          <div className="m-[0_0_22px] max-[760px]:pr-13 [&_h1]:m-[0_0_5px] [&_h1]:text-ui-24 [&_h1]:tracking-[-0.5px] [&_h1]:text-(--text-primary) max-[760px]:[&_h1]:[font-size:clamp(30px,_8vw,_38px)] max-[760px]:[&_h1]:tracking-[-1.2px] [&_p]:m-0 [&_p]:text-ui-12 [&_p]:leading-[1.5] [&_p]:text-(--text-secondary) max-[760px]:[&_p]:[overflow-wrap:anywhere]">
            <h1>Settings</h1>
            <p>Manage your Archboard account, workspace appearance, and integrations.</p>
          </div>
          <SettingsSection id="account" labelledBy="settings-account-title">
            <header>
              <div>
                <Heading id="settings-account-title">Account</Heading>
                <p>Your Archboard identity and sign-in details.</p>
              </div>
            </header>
            <div className="profile-identity-card flex items-center justify-between gap-5 p-[14px_0_0] max-[760px]:max-w-full max-[760px]:min-w-0 max-[760px]:flex-col max-[760px]:items-start max-[760px]:gap-2.5 [&_p]:m-[5px_0_0] [&_p]:max-w-47.5 [&_p]:overflow-hidden [&_p]:text-ui-12 [&_p]:text-ellipsis [&_p]:whitespace-nowrap [&_p]:text-[#71858b] [.profile-identity-card&]:rounded-[0] [.profile-identity-card&]:p-[14px_0_0] [.profile-identity-card&]:[box-shadow:none] [.profile-identity-card&]:[background:none] [.profile-identity-card&]:[border:0]">
              <span className="grid [height:48px] [width:48px] flex-none [place-items:center] [border-radius:50%] text-ui-18 font-extrabold [color:#fff] [background:var(--color-ui-teal-840)]">
                {userName.trim().charAt(0).toUpperCase() || "U"}
              </span>
              <div className="min-w-0 max-[760px]:max-w-full max-[760px]:min-w-0 [&_p]:m-[4px_0_0] [&_p]:text-ui-11 [&_p]:leading-[1.45] [&_p]:text-(--text-secondary) [&_strong]:m-0 [&_strong]:block [&_strong]:text-ui-12 [&_strong]:[font-weight:650] [&_strong]:text-(--text-primary) [.profile-identity-card_&_p]:mt-1 [.profile-identity-card_&_p]:text-ui-11 [.profile-identity-card_&_p]:text-(--text-secondary)">
                <Heading size="compact">{userName}</Heading>
                <p>{userEmail}</p>
              </div>
            </div>
          </SettingsSection>
          <SettingsSection id="appearance" labelledBy="settings-appearance-title">
            <header>
              <div>
                <Heading id="settings-appearance-title">Appearance</Heading>
                <p>Choose how Archboard looks on this device.</p>
              </div>
            </header>
            <div className="flex items-center justify-between gap-5 p-[14px_0_0] max-[760px]:max-w-full max-[760px]:min-w-0 max-[760px]:flex-col max-[760px]:items-start max-[760px]:gap-2.5 [.profile-identity-card&]:rounded-[0] [.profile-identity-card&]:p-[14px_0_0] [.profile-identity-card&]:[box-shadow:none] [.profile-identity-card&]:[background:none] [.profile-identity-card&]:[border:0]">
              <div className="min-w-0 max-[760px]:max-w-full max-[760px]:min-w-0 [&_p]:m-[4px_0_0] [&_p]:text-ui-11 [&_p]:leading-[1.45] [&_p]:text-(--text-secondary) [&_strong]:m-0 [&_strong]:block [&_strong]:text-ui-12 [&_strong]:[font-weight:650] [&_strong]:text-(--text-primary) [.profile-identity-card_&_p]:mt-1 [.profile-identity-card_&_p]:text-ui-11 [.profile-identity-card_&_p]:text-(--text-secondary)">
                <strong>Theme</strong>
                <p>System follows your operating system and updates when it changes.</p>
              </div>
              <div className="settings-theme-control inline-flex min-w-52.5 flex-none gap-2 max-[760px]:w-full max-[760px]:min-w-0 max-[760px]:gap-1.5 [&_button]:border-(--border-subtle) [&_button]:text-(--text-secondary) [&_button.active]:bg-(--surface-hover) [&_button.active]:font-bold [&_button.active]:text-(--text-primary) [&>.segmented]:w-full">
                <Segmented label="Theme">
                  {(["system", "light", "dark"] as const).map((preference) => (
                    <button
                      key={preference}
                      type="button"
                      className={`[.settings-theme-control_&]:relative [.settings-theme-control_&]:flex [.settings-theme-control_&]:min-h-12 [.settings-theme-control_&]:flex-col [.settings-theme-control_&]:items-center [.settings-theme-control_&]:justify-center [.settings-theme-control_&]:p-[8px_8px_5px] max-[760px]:[.settings-theme-control_&]:min-h-13 max-[760px]:[.settings-theme-control_&]:[padding-inline:5px] settings-theme-choice${themePreference === preference ? " active" : ""}`}
                      aria-pressed={themePreference === preference}
                      onClick={() => chooseTheme(preference)}
                    >
                      <span className="absolute top-[-7px] right-[5px] z-[1] inline-flex min-h-4 items-center rounded-full bg-(--surface-control) p-[1px_6px_2px] text-[8px] leading-[1] font-bold tracking-[0.02em] text-(--text-secondary) [text-transform:none] shadow-[0_1px_3px_rgb(24_47_54_/_10%)] [border:1px_solid_var(--border-subtle)]">
                        {preference === "light" ? "Default" : "Beta"}
                      </span>
                      <span>{preference.charAt(0).toUpperCase() + preference.slice(1)}</span>
                    </button>
                  ))}
                </Segmented>
              </div>
            </div>
          </SettingsSection>
          <SettingsSection id="developer-access" labelledBy="settings-developer-access-title">
            <header>
              <div>
                <Heading id="settings-developer-access-title">Developer Access</Heading>
                <p>Credentials used by diagram integrations.</p>
              </div>
            </header>
            {isDev ? (
              <p className="m-[12px_0_0] min-w-0 text-ui-12 leading-[1.5] text-(--text-secondary) max-[760px]:max-w-full max-[760px]:min-w-0 [&_p]:m-[4px_0_0] [&_p]:text-ui-11 [&_p]:leading-[1.45] [&_p]:text-(--text-secondary) [&_strong]:m-0 [&_strong]:block [&_strong]:text-ui-12 [&_strong]:[font-weight:650] [&_strong]:text-(--text-primary) [.profile-identity-card_&_p]:mt-1 [.profile-identity-card_&_p]:text-ui-11 [.profile-identity-card_&_p]:text-(--text-secondary)">
                Use the Archboard Cloud version to access this feature.
              </p>
            ) : (
              <section
                className="settings-token-card mt-3.5 rounded-[0] p-[14px_0_0] [box-shadow:none] [background:none] [border:0] max-[760px]:max-w-full max-[760px]:min-w-0 [&_small]:mt-3.5 [&_small]:block [&_small]:text-ui-11 [&_small]:text-[#8a9a9e] [&>p]:m-[20px_0_0] [&>p]:mt-2.5 [&>p]:text-ui-13 [&>p]:leading-[1.65] [&>p]:text-ui-slate-220 [&>p_code]:rounded-(--ui-radius) [&>p_code]:bg-ui-teal-120 [&>p_code]:p-[2px_5px] [&>p_code]:text-ui-teal-840 [&>p_code]:[font:var(--text-ui-11)_'Google_Sans',_monospace]"
                aria-labelledby="profile-token-heading"
              >
                <div className="profile-token-heading flex [align-items:start] justify-between gap-4 [&_h2]:m-[7px_0_0] [&_h2]:text-ui-24 [&_h2]:tracking-[-0.7px] [&_h2]:text-(--text-primary) max-[760px]:[.settings-token-card_&]:flex-wrap max-[760px]:[.settings-token-card_&]:gap-2 [.settings-token-card_&_h2]:text-ui-13 [.settings-token-card_&_h2]:tracking-[0]">
                  <div>
                    <Eyebrow>Developer access</Eyebrow>
                    <Heading id="profile-token-heading">Auth token</Heading>
                  </div>
                  <span className="rounded-full bg-ui-teal-120 p-[5px_8px] tracking-[0.5px] text-[#1d7180] uppercase [border:1px_solid_var(--color-ui-teal-520)] [font:var(--text-ui-10)_'Google_Sans',_monospace]">
                    {authToken ? "Active" : "Not created"}
                  </span>
                </div>
                <p>
                  Use this token with <code>/view-archboard-dig</code> to upload diagrams into presentation mode.
                </p>
                {authToken ? (
                  <div className="profile-token-value mt-4.5 flex items-center gap-3 [border-radius:var(--ui-radius)] [padding:13px_14px] [background:var(--color-ui-teal-40)] [border:1px_solid_#cbdfe1] dark:border-(--border-subtle) [&_code]:min-w-0 [&_code]:overflow-auto [&_code]:whitespace-nowrap [&_code]:text-ui-blue-170 [&_code]:[font:var(--text-ui-13)_'Google_Sans',_monospace] max-[760px]:[.settings-token-card_&]:min-w-0 max-[760px]:[.settings-token-card_&]:flex-wrap max-[760px]:[.settings-token-card_&]:[overflow-wrap:anywhere] max-[760px]:[.settings-token-card_&_code]:max-w-full max-[760px]:[.settings-token-card_&_code]:min-w-0 max-[760px]:[.settings-token-card_&_code]:[overflow-wrap:anywhere]">
                    <code>{maskedToken}</code>
                    <div className="flex flex-none items-center gap-ui-7 [.profile-token-value_&>button:first-child]:w-8 [.profile-token-value_&>button:first-child]:p-0 max-[760px]:[.settings-token-card_&]:max-w-full">
                      <Button
                        variant="secondary"
                        type="button"
                        onClick={() => void copyToken()}
                        disabled={deleting}
                        aria-label="Copy auth token"
                        title="Copy auth token"
                      >
                        {copied ? <Check size={16} /> : <Copy size={16} />}
                      </Button>
                      <Button
                        variant="destructive"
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
                  <div className="mt-5.5 grid max-[700px]:mt-5">
                    <Button
                      variant="primary"
                      size="large"
                      type="button"
                      onClick={() => void createToken()}
                      disabled={loading || creating}
                    >
                      {creating ? "Creating auth token…" : loading ? "Loading…" : "Create auth token"}
                    </Button>
                  </div>
                )}
                {copied && (
                  <span
                    className="mt-2 block text-ui-green-100 [font:var(--text-ui-10)_'Google_Sans',_monospace]"
                    role="status"
                  >
                    Copied to clipboard
                  </span>
                )}
                {error && (
                  <p className="mt-2.5 [color:#a0444d]" role="alert">
                    {error}
                  </p>
                )}
                <small>Keep this token private. It is unique to your account.</small>
              </section>
            )}
          </SettingsSection>
          <section
            className="profile-settings-section m-[0_0_14px] [scroll-margin-top:24px] rounded-(--ui-radius) bg-(--surface-panel) p-[18px_20px] [border:1px_solid_var(--border-subtle)] max-[760px]:max-w-full max-[760px]:min-w-0 max-[760px]:[scroll-margin-top:18px] max-[760px]:overflow-hidden max-[760px]:p-[16px_14px] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&:has(.profile-assistant-settings)]:grid-cols-[minmax(0,_1fr)] [&:has(.profile-assistant-settings)]:gap-3.5 [&:has(.profile-assistant-settings)_.profile-settings-intro]:mb-0 [&:has(.profile-assistant-settings)_.profile-settings-intro]:grid [&:has(.profile-assistant-settings)_.profile-settings-intro]:w-full [&:has(.profile-assistant-settings)_.profile-settings-intro]:max-w-[none] [&:has(.profile-assistant-settings)_.profile-settings-intro]:grid-cols-[minmax(180px,_0.42fr)_minmax(0,_1fr)] [&:has(.profile-assistant-settings)_.profile-settings-intro]:items-start [&:has(.profile-assistant-settings)_.profile-settings-intro]:gap-6 max-[700px]:[&:has(.profile-assistant-settings)_.profile-settings-intro]:grid-cols-[1fr] max-[700px]:[&:has(.profile-assistant-settings)_.profile-settings-intro]:gap-2 [&:target_.profile-assistant-settings]:border-ui-teal-580 [&:target_.profile-assistant-settings]:shadow-[0_0_0_3px_rgb(29_134_155_/_12%),_0_10px_28px_rgb(27_62_72_/_5%)] [&>header]:flex [&>header]:items-start [&>header]:justify-between [&>header]:gap-4 [&>header]:pb-[13px] [&>header]:[border-bottom:1px_solid_var(--border-subtle)] max-[760px]:[&>header]:gap-2.5 dark:[&>header]:border-(--border-subtle) [&>header_h2]:m-[0_0_4px] [&>header_h2]:text-ui-14 [&>header_h2]:tracking-[0] [&>header_h2]:text-(--text-primary) [&>header_p]:m-0 [&>header_p]:text-ui-12 [&>header_p]:leading-[1.5] [&>header_p]:text-(--text-secondary) max-[760px]:[&>header_p]:[overflow-wrap:anywhere] [.settings-page_&]:block [.settings-page_&>header]:m-[-18px_-20px_14px] [.settings-page_&>header]:p-[18px_20px_13px]"
            id="assistant-settings"
            aria-labelledby="profile-settings-heading"
          >
            <header>
              <div>
                <Heading id="profile-settings-heading">Assistant</Heading>
                {ASSISTANT_OPERATIONS_ENABLED && (
                  <p>
                    Choose OpenAI or Claude, or add a custom API endpoint. Select one active assistant configuration.
                  </p>
                )}
              </div>
            </header>
            <Suspense fallback={null}>
              <AssistantSettings
                className="profile-assistant-settings [min-height:0] flex-none overflow-hidden [border-radius:var(--ui-radius)] [box-shadow:0_10px_28px_rgb(27_62_72_/_5%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-330)] max-[760px]:max-w-full max-[760px]:min-w-0 dark:[&_:is(p,_small,_.assistant-provider-role,_.assistant-settings-note)]:text-(--text-secondary) [.profile-settings-section:has(.profile-assistant-settings)_&]:w-full [.settings-page_&]:w-full [.settings-page_&]:bg-transparent [.settings-page_&]:[box-shadow:none] [.settings-page_&]:[border:0] [.settings-page_&_.assistant-chatgpt-connect]:min-h-10 [.settings-page_&_.assistant-chatgpt-connect]:text-ui-12 [.settings-page_&_.assistant-chatgpt-connect]:[font-weight:650] dark:[.settings-page_&_.assistant-chatgpt-connect]:border-(--button-primary-background) dark:[.settings-page_&_.assistant-chatgpt-connect]:bg-(--button-primary-background) dark:[.settings-page_&_.assistant-chatgpt-connect]:text-white dark:[.settings-page_&_.assistant-chatgpt-connect:disabled]:border-(--border-subtle) dark:[.settings-page_&_.assistant-chatgpt-connect:disabled]:bg-(--surface-hover) dark:[.settings-page_&_.assistant-chatgpt-connect:disabled]:text-(--text-secondary) dark:[.settings-page_&_.assistant-chatgpt-connect:disabled]:[opacity:1]"
                onForget={forgetAssistantHistory}
                notice={assistantNotice}
              />
            </Suspense>
          </section>
        </section>
      </div>
      {pendingTheme && (
        <ProjectDialog labelledBy="theme-development-title" describedBy="theme-development-description">
          <Eyebrow>Appearance</Eyebrow>
          <Heading id="theme-development-title">Theme in development</Heading>
          <p id="theme-development-description">
            The {pendingTheme === "system" ? "System" : "Dark"} theme may not work as intended while it is in
            development. Do you want to switch anyway?
          </p>
          <div className="flex justify-end gap-2">
            <Button size="medium" variant="secondary" type="button" autoFocus onClick={() => setPendingTheme(null)}>
              Keep current theme
            </Button>
            <Button size="medium" type="button" variant="primary" onClick={confirmThemeChange}>
              Switch to {pendingTheme === "system" ? "System" : "Dark"}
            </Button>
          </div>
        </ProjectDialog>
      )}
    </main>
  );
}
export { BrandMark };
export function HomeScreen({
  projects,
  sharedProjects = [],
  projectListStatus,
  refresh,
  userName = "Archboard user",
  userEmail = "",
  getAccessToken,
  isDev,
}: {
  projects: Array<ProjectSummary>;
  sharedProjects?: Array<ProjectSummary>;
  projectListStatus: "loading" | "ready";
  refresh: () => void;
  userName?: string;
  userEmail?: string;
  remoteError?: string;
  getAccessToken: () => Promise<string | null>;
  isDev: boolean;
}) {
  const [homeTab, setHomeTab] = useState<"projects" | "shared">("projects");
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
  const [workspaceStateLoaded, setWorkspaceStateLoaded] = useState(false);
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
  const workspaceById = useMemo(
    () => new Map(workspaceState.workspaces.map((workspace) => [workspace.id, workspace])),
    [workspaceState],
  );
  const projectWorkspace = (id: string) => {
    const workspaceId = workspaceState.membership[id];
    return workspaceId === undefined ? undefined : workspaceById.get(workspaceId);
  };
  const rootProjects = sortedProjects.filter((project) => !projectWorkspace(project.id));
  const projectsInWorkspace = (workspaceId: string) =>
    sortedProjects.filter((project) => workspaceState.membership[project.id] === workspaceId);
  const menuProject = homeMenu?.projectId
    ? (projects.find((project) => project.id === homeMenu.projectId) ?? null)
    : null;
  const menuWorkspace = homeMenu?.workspaceId ? (workspaceById.get(homeMenu.workspaceId) ?? null) : null;
  const openWorkspace = openWorkspaceId ? (workspaceById.get(openWorkspaceId) ?? null) : null;
  const openWorkspaceProjects = openWorkspace ? projectsInWorkspace(openWorkspace.id) : [];
  const selectedInOpenWorkspace = openWorkspaceProjects.filter((project) => selectedIds.has(project.id));
  const syncWorkspaces = () => {
    const state = readWorkspaces();
    setWorkspaceState(state);
    if (workspaceStateLoaded) {
      Effect.runFork(saveRemoteWorkspaceState(getAccessToken, state));
    }
  };
  useEffect(() => {
    let active = true;
    Effect.runPromise(getRemoteWorkspaceState(getAccessToken))
      .then((result) => {
        if (!active) {
          return;
        }
        const state = Schema.decodeUnknownSync(
          Schema.Struct({
            workspaces: Schema.mutable(
              Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, createdAt: Schema.Finite })),
            ),
            membership: Schema.Record(Schema.String, Schema.String),
          }),
        )(result.state);
        if (state.workspaces.length || Object.keys(state.membership).length) {
          // Merge server memberships with current project rows, retaining only known workspace IDs.
          const ids = new Set(state.workspaces.map((workspace) => workspace.id));
          const membership = Object.fromEntries(Object.entries(state.membership).filter(([, id]) => ids.has(id)));
          const restored = { ...state, membership };
          writeWorkspaces(restored);
          setWorkspaceState(restored);
        } else {
          Effect.runFork(saveRemoteWorkspaceState(getAccessToken, readWorkspaces()));
        }
        setWorkspaceStateLoaded(true);
      })
      .catch(() => {
        if (active) {
          setWorkspaceStateLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [getAccessToken]);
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
  const syncChange = (change: Effect.Effect<unknown, Error>) => {
    Effect.runFork(change.pipe(Effect.catch((error) => Effect.sync(() => setImportNotice(error.message)))));
  };
  const syncProjectsToRemote = (ids: Array<string>, workspaceId: string | null) => {
    for (const id of ids) {
      const project = readProject(id);
      if (!project) {
        continue;
      }
      syncChange(
        saveRemoteProject(
          getAccessToken,
          {
            ...compressProject(project),
            workspaceId,
          },
          {
            aclVersion: projects.find((summary) => summary.id === id)?.aclVersion ?? 0,
          },
        ),
      );
    }
  };
  const dropProjects = (event: React.DragEvent, workspaceId: string | null) => {
    event.preventDefault();
    event.stopPropagation();
    const ids = draggedProjectIds(event);
    if (ids.length) {
      moveProjectsToWorkspace(ids, workspaceId);
      syncProjectsToRemote(ids, workspaceId);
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
      const workspaceId = workspaceState.membership[id];
      return workspaceId ? [workspaceId] : [];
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
    let workspaceId: string | null = moveTarget === "__new__" ? null : moveTarget || null;
    if (moveTarget === "__new__") {
      const name = moveNewName.trim();
      if (!name) {
        return;
      }
      workspaceId = createWorkspaceRecord(name);
    }
    moveProjectsToWorkspace(moveDialog.projectIds, workspaceId);
    syncProjectsToRemote(moveDialog.projectIds, workspaceId);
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
      syncChange(
        saveRemoteProject(getAccessToken, {
          ...compressProject(project),
          workspaceId: null,
        }),
      );
    }
    refresh();
    navigate(`/project/${encodeURIComponent(id)}`);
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
        syncChange(
          saveRemoteProject(getAccessToken, {
            ...compressProject(copy),
            workspaceId: readWorkspaces().membership[copy.id] ?? null,
          }),
        );
      }
    }
    refresh();
    syncWorkspaces();
  };
  const deleteProject = (project: ProjectSummary) => setDialog({ type: "delete", projects: [project] });
  const importProjects = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (importingRef.current) {
      return;
    }
    const files = Array.from(event.target.files ?? []);
    if (!files.length) {
      return;
    }
    importingRef.current = true;
    setImporting(true);
    const load = Effect.gen(function* () {
      const failures: Array<string> = [];
      const saved: Array<Project> = [];
      for (const [index, file] of files.entries()) {
        const result = yield* Effect.result(readProjectImport(file, index));
        if (result._tag === "Failure") {
          failures.push(`${file.name}: ${result.failure.message}`);
          continue;
        }
        const project = result.success;
        const stored = yield* Effect.result(
          saveRemoteProject(getAccessToken, { ...compressProject(project), workspaceId: null }),
        );
        if (stored._tag === "Failure") {
          failures.push(`${project.name}: ${stored.failure.message}`);
        } else {
          saved.push(project);
        }
      }
      if (saved.length) {
        storeProjectRecords(saved);
        refresh();
      }
      setImportNotice(
        `${saved.length} project${saved.length === 1 ? "" : "s"} saved${failures.length ? `, ${failures.length} failed` : ""}${failures.length ? ` (${failures.join("; ")})` : "."}`,
      );
    }).pipe(Effect.withSpan("project.import"));
    Effect.runFork(
      load.pipe(
        Effect.ensuring(
          Effect.sync(() => {
            importingRef.current = false;
            setImporting(false);
            event.target.value = "";
          }),
        ),
      ),
    );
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
        syncChange(
          saveRemoteProject(
            getAccessToken,
            {
              ...compressProject(renamed),
              name,
              workspaceId: readWorkspaces().membership[renamed.id] ?? null,
            },
            {
              aclVersion: dialog.project.aclVersion ?? 0,
            },
          ),
        );
      }
    } else if (dialog.type === "delete") {
      const deletedIds = new Set(dialog.projects.map((project) => project.id));
      const ids = [...deletedIds];
      deleteProjectRecords(ids);
      syncChange(deleteRemoteProjects(getAccessToken, ids));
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
      renameWorkspaceRecord(dialog.workspace.id, name);
      syncWorkspaces();
    } else {
      deleteWorkspaceRecord(dialog.workspace.id);
      if (openWorkspaceId === dialog.workspace.id) {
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
            : `Delete “${dialog.workspace.name}”?`;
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
          ? "Organize related projects in a workspace. You can move projects in and out at any time."
          : "";
  const renderProjectCard = (project: ProjectSummary) => {
    const selected = selectedIds.has(project.id);
    const openProject = () => navigate(`/project/${encodeURIComponent(project.id)}`);
    return (
      <article
        className={`project-card relative overflow-hidden [border-radius:var(--ui-radius)] [box-shadow:0_5px_18px_rgb(27_62_72_/_4%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-330)] [transition:transform_0.15s,_border-color_0.15s,_box-shadow_0.15s] hover:[transform:translateY(-2px)] hover:border-ui-teal-570 hover:[box-shadow:0_10px_24px_rgb(27_62_72_/_10%)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&_h2]:m-[0_0_5px] [&_h2]:max-w-full [&_h2]:overflow-hidden [&_h2]:text-ui-13 [&_h2]:text-ellipsis [&_h2]:whitespace-nowrap [&_h2]:text-ui-blue-170 dark:[&_h2]:text-(--text-primary) [&_p]:m-0 [&_p]:text-ui-slate-250 [&_p]:[font:var(--text-ui-10)_'Google_Sans',_monospace] dark:[&_p]:text-(--text-secondary) [&.selected]:border-ui-teal-840 [&.selected]:shadow-[0_0_0_2px_#b9dce1,_0_10px_24px_rgb(27_62_72_/_10%)] [&.selected:hover]:border-ui-teal-840 max-[900px]:[.project-card:not(.project-loading-card)_&_h2]:m-0 max-[900px]:[.project-card:not(.project-loading-card)_&_h2]:text-ui-16 max-[700px]:[.project-card:not(.project-loading-card)_&_h2]:m-0 max-[700px]:[.project-card:not(.project-loading-card)_&_h2]:text-ui-16 ${selected ? "selected" : ""}`}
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
        <button
          type="button"
          className="absolute top-[9px] left-[9px] z-2 grid size-6 place-items-center rounded-full border border-transparent bg-transparent p-0 text-(--text-primary) transition-colors hover:border-(--control-border-hover) hover:bg-(--surface-hover) focus-visible:border-(--control-border-hover) aria-pressed:border-ui-teal-840 aria-pressed:bg-ui-teal-840 aria-pressed:text-white [.project-grid.is-selecting_&]:border-(--control-border) max-[900px]:[.project-grid:not(.is-selecting)_&]:hidden"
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
          className="block [height:162px] [width:100%] bg-ui-teal-10 [background-image:radial-gradient(#d6e6e8_0.8px,_transparent_0.8px)] [background-size:13px_13px] p-5 [border-bottom:1px_solid_var(--color-ui-teal-250)] dark:border-(--border-subtle) dark:bg-ui-blue-230 dark:[background-image:radial-gradient(#3d535a_0.8px,_transparent_0.8px)] max-[900px]:[.project-card:not(.project-loading-card)_&]:hidden! max-[700px]:[.project-card:not(.project-loading-card)_&]:hidden!"
          aria-label={`Open ${project.name}`}
          onClick={() => navigate(`/project/${encodeURIComponent(project.id)}`)}
        >
          <span className="relative block [height:100%] [width:100%] [border-radius:var(--ui-radius)] [padding:18px_14px] [background:rgb(232_247_248_/_70%)] [border:1px_solid_var(--color-ui-teal-590)] [&_span]:mb-2.5 [&_span]:block [&_span]:h-4 [&_span]:w-[62%] [&_span]:rounded-[2px] [&_span]:bg-white [&_span]:[border:1px_solid_#b6d9dc] [&_span:nth-child(2)]:w-[78%] [&_span:nth-child(3)]:w-[42%]">
            <span />
            <span />
            <span />
          </span>
        </button>
        <div className="flex items-center justify-between gap-2.5 [padding:15px_16px] [&>div:first-child]:min-w-0 [&>div:first-child]:[flex:1_1_auto] max-[900px]:[.project-card:not(.project-loading-card)_&]:min-h-18 max-[900px]:[.project-card:not(.project-loading-card)_&]:p-[12px_14px] max-[700px]:[.project-card:not(.project-loading-card)_&]:min-h-17 max-[700px]:[.project-card:not(.project-loading-card)_&]:p-[10px_12px] max-[900px]:[.project-card:not(.project-loading-card)_&_p]:hidden max-[700px]:[.project-card:not(.project-loading-card)_&_p]:hidden max-[900px]:[.project-grid.is-selecting_&]:pl-12 max-[700px]:[.project-grid.is-selecting_&]:pl-11">
          <div>
            <div className="flex min-w-0 items-center gap-ui-9 [&_h2]:m-0 [&_h2]:min-w-0 [&_h2]:[flex:1_1_auto]">
              <span
                className="hidden h-8.5 w-8.5 min-w-8.5 place-items-center rounded-[8px] bg-ui-teal-120 text-ui-teal-840 [border:1px_solid_#d5e9eb] max-[700px]:grid"
                aria-hidden="true"
              >
                <Workflow size={18} strokeWidth={1.8} />
              </span>
              <Heading>{project.name}</Heading>
            </div>
            <p>
              {project.nodeCount} elements · {relativeUpdatedLabel(project.updatedAt)}
            </p>
          </div>
          <div className="flex flex-none items-center gap-0.5 max-[900px]:[.project-card:not(.project-loading-card)_&]:gap-ui-5 max-[700px]:[.project-card:not(.project-loading-card)_&]:gap-ui-3 max-[900px]:[.project-card:not(.project-loading-card)_&_button]:h-10.5 max-[900px]:[.project-card:not(.project-loading-card)_&_button]:min-h-10.5 max-[900px]:[.project-card:not(.project-loading-card)_&_button]:w-10 max-[900px]:[.project-card:not(.project-loading-card)_&_button]:min-w-10 max-[900px]:[.project-card:not(.project-loading-card)_&_button]:p-0 max-[700px]:[.project-card:not(.project-loading-card)_&_button]:h-10.5 max-[700px]:[.project-card:not(.project-loading-card)_&_button]:min-h-10.5 max-[700px]:[.project-card:not(.project-loading-card)_&_button]:w-10 max-[700px]:[.project-card:not(.project-loading-card)_&_button]:min-w-10 max-[700px]:[.project-card:not(.project-loading-card)_&_button]:p-0">
            <Button
              variant="quiet"
              iconOnly
              size="compact"
              type="button"
              title="Open project"
              aria-label={`Open ${project.name}`}
              onClick={() => navigate(`/project/${project.id}`)}
            >
              <FolderOpen size={14} />
            </Button>
            <Button
              variant="quiet"
              iconOnly
              size="compact"
              type="button"
              title="Rename project"
              aria-label={`Rename ${project.name}`}
              onClick={() => renameProject(project)}
            >
              <Pencil size={14} />
            </Button>
            <Button
              variant="quiet"
              iconOnly
              size="compact"
              type="button"
              title="Duplicate project"
              aria-label={`Duplicate ${project.name}`}
              onClick={() => duplicateProject(project)}
            >
              <Copy size={14} />
            </Button>
            <Button
              variant="quiet"
              iconOnly
              size="compact"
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
      className="project-home [height:100vh] [min-height:0] [width:100%] [overflow-x:hidden] [overflow-y:auto] [background:var(--color-ui-slate-10)] max-[900px]:h-[100dvh]! max-[900px]:min-h-[100dvh]! dark:bg-(--surface-page) dark:text-(--text-primary)"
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
      <header className="home-header flex [height:72px] items-center justify-between [padding:0_42px] [background:#fff] [border-bottom:1px_solid_var(--color-ui-teal-330)] max-[700px]:h-15! max-[700px]:gap-2 max-[700px]:[padding-inline:12px]! dark:border-(--border-subtle) dark:bg-(--surface-panel)">
        <BrandMark />
        <div className="flex items-center gap-2 max-[700px]:min-w-0 max-[700px]:[flex:0_0_auto] max-[700px]:gap-ui-7!">
          <div
            className={`hidden max-[700px]:relative max-[700px]:[order:2] max-[700px]:block home-mobile-actions${homeActionsOpen ? " is-open" : ""}`}
          >
            <button
              type="button"
              className="max-[700px]:grid max-[700px]:h-10 max-[700px]:w-10 max-[700px]:place-items-center max-[700px]:bg-ui-teal-120 max-[700px]:text-ui-teal-840 max-[700px]:[border:1px_solid_var(--color-ui-teal-520)]"
              aria-label={homeActionsOpen ? "Close home actions" : "Open home actions"}
              aria-expanded={homeActionsOpen}
              onClick={() => setHomeActionsOpen((open) => !open)}
            >
              {homeActionsOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
            <div
              className="hidden max-[700px]:absolute max-[700px]:top-[calc(100%_+_8px)] max-[700px]:right-0 max-[700px]:z-[70] max-[700px]:w-[min(230px,_calc(100vw_-_24px))] max-[700px]:rounded-(--ui-radius) max-[700px]:bg-white max-[700px]:p-1.5 max-[700px]:shadow-[0_12px_32px_rgb(24_47_54_/_18%)] max-[700px]:[border:1px_solid_var(--color-ui-teal-330)] max-[700px]:[&_button]:w-full max-[700px]:[.home-mobile-actions.is-open_&]:grid max-[700px]:[.home-mobile-actions.is-open_&]:gap-1"
              aria-label="Home actions"
            >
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
          <div className="contents max-[700px]:hidden">
            {" "}
            <Button
              variant="accent"
              disabled={importing}
              aria-busy={importing}
              onClick={() => importInput.current?.click()}
            >
              {importing ? (
                <Loader2 className="[animation:import-spin_0.8s_linear_infinite]" size={16} />
              ) : (
                <Upload size={16} />
              )}{" "}
              {importing ? "Importing…" : "Import"}
            </Button>
            <Button variant="accent" onClick={() => navigate("/skill")} title="Browse and download SKILL versions">
              <FileJson size={16} /> Download SKILL
            </Button>
            <Button
              variant="accent"
              onClick={() => {
                setDraftName("");
                setDialog({ type: "workspace-create" });
              }}
            >
              <FolderPlus size={16} /> New workspace
            </Button>
          </div>{" "}
          <Button variant="primary" onClick={createProject}>
            <Plus size={16} /> New project
          </Button>
          <div className="profile-menu-wrap relative flex-none max-[700px]:hidden!">
            <button
              type="button"
              className="grid size-[38px] place-items-center rounded-full border-2 border-(--surface-panel) bg-transparent p-0 text-base font-normal text-(--text-primary) shadow-[0_0_0_1px_var(--color-ui-teal-520)] hover:bg-(--surface-hover)"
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
      <section className="[margin:0_auto] [max-width:1180px] [padding:54px_42px_70px] max-[900px]:p-[32px_20px_max(36px,_env(safe-area-inset-bottom))]! max-[700px]:p-[26px_14px_max(32px,_env(safe-area-inset-bottom))]!">
        <div className="home-intro mb-7 flex [align-items:end] justify-between max-[700px]:items-start! max-[700px]:gap-2 [&_h1]:m-[7px_0_8px] [&_h1]:text-[32px] [&_h1]:tracking-[-1.3px] [&_h1]:text-ui-blue-220 max-[900px]:[&_h1]:[font-size:clamp(28px,_5vw,_34px)] max-[900px]:[&_h1]:leading-[1.15] dark:[&_h1]:text-(--text-primary) [&_p]:m-0 [&_p]:text-ui-13 [&_p]:text-ui-slate-250 max-[900px]:[&_p]:text-ui-14 max-[900px]:[&_p]:leading-[1.5] dark:[&_p]:text-(--text-secondary)">
          <div>
            <Eyebrow>Workspace</Eyebrow>
            <h1>Your projects</h1>
            <p>Persistent architecture diagrams, synced to your workspace.</p>
            {importNotice && (
              <p
                className="[.home-intro_&]:mt-2.5 [.home-intro_&]:max-w-180 [.home-intro_&]:text-ui-teal-840 [.home-intro_&]:[font:var(--text-ui-10)_/_1.5_'Google_Sans',_monospace]"
                role="status"
                aria-live="polite"
              >
                {importNotice}
              </p>
            )}
          </div>
          <span className="tracking-[0.5px] whitespace-nowrap text-ui-slate-250 uppercase [font:var(--text-ui-11)_'Google_Sans',_monospace] dark:text-(--text-secondary)">
            {isProjectListLoading ? (
              <span
                className="inline-flex items-center gap-ui-7 tracking-[0] text-ui-slate-250 [text-transform:none] [&_svg]:[animation:project-loading-spin_900ms_linear_infinite] motion-reduce:[&_svg]:[animation:none]"
                aria-hidden="true"
              >
                <Loader2 size={14} /> Loading projects…
              </span>
            ) : (
              <>
                <strong>
                  {homeTab === "shared" ? sharedProjects.length : projects.length}
                  {homeTab === "shared" || isDev ? "" : "/25"}
                </strong>{" "}
                {homeTab === "shared" ? "shared" : "projects"}{" "}
                {homeTab === "projects" && <span className="text-ui-slate-250">({projectsSize})</span>}
              </>
            )}
          </span>
        </div>
        <div className="mb-5 max-w-[280px]">
          <Segmented label="Project scope" size="compact">
            <button
              type="button"
              className={homeTab === "projects" ? "active" : ""}
              aria-pressed={homeTab === "projects"}
              onClick={() => setHomeTab("projects")}
            >
              My projects ({projects.length})
            </button>
            <button
              type="button"
              className={homeTab === "shared" ? "active" : ""}
              aria-pressed={homeTab === "shared"}
              onClick={() => setHomeTab("shared")}
            >
              Shared ({sharedProjects.length})
            </button>
          </Segmented>
        </div>
        {homeTab === "shared" ? (
          isProjectListLoading ? (
            <div
              className="project-grid grid [grid-template-columns:repeat(auto-fill,_minmax(270px,_1fr))] gap-4.5 max-[900px]:grid-cols-[minmax(0,_1fr)]! max-[900px]:gap-3! max-[700px]:grid-cols-[minmax(0,_1fr)]! max-[700px]:gap-2!"
              role="status"
              aria-label="Loading shared projects"
              aria-busy="true"
            >
              {PROJECT_LOADING_CARD_IDS.map((cardId) => (
                <article
                  className="project-card project-loading-card relative min-w-0 overflow-hidden [border-radius:var(--ui-radius)] [box-shadow:0_5px_18px_rgb(27_62_72_/_4%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-330)] dark:border-(--border-subtle) dark:bg-(--surface-panel)"
                  key={cardId}
                  aria-hidden="true"
                >
                  <div className="relative grid h-40.5 place-items-center overflow-hidden bg-ui-teal-10 p-5 [border-bottom:1px_solid_var(--color-ui-teal-250)] dark:border-(--border-subtle) dark:bg-ui-blue-230" />
                  <div className="grid gap-ui-9 p-[17px_16px]">
                    <span className="block h-[11px] w-[48%] rounded-[99px] bg-(--surface-hover)" />
                    <span className="block h-[7px] w-[31%] rounded-[99px] bg-(--surface-hover)" />
                  </div>
                </article>
              ))}
            </div>
          ) : sharedProjects.length === 0 ? (
            <div className="grid [min-height:220px] [place-items:center] [border-radius:var(--ui-radius)] p-8 text-center text-ui-slate-250 [background:#fff] [border:1px_dashed_var(--color-ui-teal-490)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&_p]:m-[7px_0_0] [&_p]:text-ui-12 [&_strong]:text-ui-15 [&_strong]:text-ui-blue-170 dark:[&_strong]:text-(--text-primary)">
              <strong>No shared projects yet</strong>
              <p>Projects other users share with your email for editing will appear here.</p>
            </div>
          ) : (
            <div className="project-grid grid [grid-template-columns:repeat(auto-fill,_minmax(270px,_1fr))] gap-4.5 max-[900px]:grid-cols-[minmax(0,_1fr)]! max-[900px]:gap-3! max-[700px]:grid-cols-[minmax(0,_1fr)]! max-[700px]:gap-2!">
              {sharedProjects.map((project) => {
                const openShared = () => navigate(`/project/${encodeURIComponent(project.id)}`);
                return (
                  <article
                    className="project-card relative overflow-hidden [border-radius:var(--ui-radius)] [box-shadow:0_5px_18px_rgb(27_62_72_/_4%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-330)] [transition:transform_0.15s,_border-color_0.15s,_box-shadow_0.15s] hover:[transform:translateY(-2px)] hover:border-ui-teal-570 hover:[box-shadow:0_10px_24px_rgb(27_62_72_/_10%)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary)"
                    key={project.id}
                    onClick={openShared}
                  >
                    <button
                      type="button"
                      className="block [height:162px] [width:100%] bg-ui-teal-10 [background-image:radial-gradient(#d6e6e8_0.8px,_transparent_0.8px)] [background-size:13px_13px] p-5 [border-bottom:1px_solid_var(--color-ui-teal-250)] dark:border-(--border-subtle) dark:bg-ui-blue-230 dark:[background-image:radial-gradient(#3d535a_0.8px,_transparent_0.8px)]"
                      aria-label={`Open shared project ${project.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        openShared();
                      }}
                    >
                      <span className="relative block [height:100%] [width:100%] [border-radius:var(--ui-radius)] [padding:18px_14px] [background:rgb(232_247_248_/_70%)] [border:1px_solid_var(--color-ui-teal-590)] [&_span]:mb-2.5 [&_span]:block [&_span]:h-4 [&_span]:w-[62%] [&_span]:rounded-[2px] [&_span]:bg-white [&_span]:[border:1px_solid_#b6d9dc] [&_span:nth-child(2)]:w-[78%] [&_span:nth-child(3)]:w-[42%]">
                        <span />
                        <span />
                        <span />
                      </span>
                    </button>
                    <div className="flex items-start justify-between gap-2.5 [padding:15px_16px]">
                      <div className="min-w-0 flex-1">
                        <h2 className="m-[0_0_5px] max-w-full overflow-hidden text-ui-13 text-ellipsis whitespace-nowrap text-ui-blue-170 dark:text-(--text-primary)">
                          {project.name}
                        </h2>
                        <p className="m-0 truncate text-ui-slate-250 [font:var(--text-ui-10)_'Google_Sans',_monospace] dark:text-(--text-secondary)">
                          {project.ownerEmail ? `Shared by ${project.ownerEmail}` : "Shared with you"}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-(--ui-radius) bg-(--color-ui-teal-100) px-1.5 py-0.5 text-ui-9 font-bold tracking-[0.04em] text-(--color-ui-teal-880) uppercase dark:bg-(--surface-hover) dark:text-(--text-secondary)">
                        Editor
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        ) : (
          <>
            {selectedProjects.length > 0 && (
              <div
                className="[margin:0_0_20px] flex items-center gap-2 [border-radius:var(--ui-radius)] [padding:10px_12px] [background:var(--color-ui-teal-120)] [border:1px_solid_var(--color-ui-teal-520)] [&_strong]:mr-1 [&_strong]:tracking-[0.4px] [&_strong]:text-ui-teal-840 [&_strong]:uppercase [&_strong]:[font:var(--text-ui-11)_'Google_Sans',_monospace] [.workspace-popup_&]:mt-3.5 [.workspace-popup_&]:mb-0"
                role="status"
              >
                <strong>{selectedProjects.length} selected</strong>
                <Button variant="secondary" type="button" onClick={allSelected ? clearSelection : selectAllProjects}>
                  {allSelected ? "Clear selection" : "Select all"}
                </Button>
                <Button variant="secondary" type="button" onClick={() => openMoveDialog([...selectedIds])}>
                  <FolderInput size={14} /> Move
                </Button>
                <Button type="button" variant="destructive" onClick={deleteSelectedProjects}>
                  <Trash2 size={14} /> Delete
                </Button>
                <Button type="button" variant="quiet" onClick={clearSelection}>
                  Cancel
                </Button>
              </div>
            )}
            {workspaceState.workspaces.length > 0 && (
              <>
                <div className="m-[0_0_10px] tracking-[0.6px] text-ui-slate-250 uppercase [font:var(--text-ui-10)_'Google_Sans',_monospace] dark:text-(--text-secondary)">
                  Workspaces
                </div>
                <div className="mb-6.5 grid [grid-template-columns:repeat(auto-fill,_minmax(210px,_1fr))] gap-3.5">
                  {workspaceState.workspaces.map((workspace) => {
                    const count = projectsInWorkspace(workspace.id).length;
                    return (
                      <button
                        type="button"
                        className={`flex items-center gap-3.5 [border-radius:var(--ui-radius)] [padding:16px_18px] text-left [box-shadow:0_5px_18px_rgb(27_62_72_/_4%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-330)] [transition:transform_0.15s,_border-color_0.15s,_box-shadow_0.15s] hover:[transform:translateY(-2px)] hover:border-ui-teal-570 hover:[box-shadow:0_10px_24px_rgb(27_62_72_/_10%)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&.drag-over]:[transform:translateY(-2px)] [&.drag-over]:border-ui-teal-840 [&.drag-over]:bg-ui-teal-120 [&.drag-over]:shadow-[0_0_0_2px_#b9dce1,_0_10px_24px_rgb(27_62_72_/_10%)] [&.drop-ready]:[border-style:dashed] [&.drop-ready]:border-ui-teal-570 ${draggingIds.length ? "drop-ready" : ""} ${dragOverWorkspace === workspace.id ? "drag-over" : ""}`}
                        key={workspace.id}
                        onClick={() => setOpenWorkspaceId(workspace.id)}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setHomeMenu({ x: event.clientX, y: event.clientY, workspaceId: workspace.id });
                        }}
                        onDragOver={(event) => {
                          event.preventDefault();
                          event.dataTransfer.dropEffect = "move";
                          setDragOverWorkspace(workspace.id);
                        }}
                        onDragLeave={() => setDragOverWorkspace((current) => (current === workspace.id ? "" : current))}
                        onDrop={(event) => dropProjects(event, workspace.id)}
                        title={`Open ${workspace.name}`}
                      >
                        <span
                          className="relative [margin-top:7px] block [height:42px] [width:58px] flex-none [border-radius:3px_7px_7px_7px] [background:linear-gradient(180deg,_#e2f4f6,_#b3dde3)] [border:1px_solid_var(--color-ui-teal-590)] [&::after]:absolute [&::after]:inset-[6px_6px_auto] [&::after]:h-[3px] [&::after]:rounded-[2px] [&::after]:[content:''] [&::after]:[background:rgb(255_255_255_/_70%)] [&::before]:absolute [&::before]:top-[-8px] [&::before]:left-[5px] [&::before]:h-2.5 [&::before]:w-6 [&::before]:rounded-[4px_4px_0_0] [&::before]:bg-ui-teal-430 [&::before]:[content:''] [&::before]:[border-bottom:0] [&::before]:[border:1px_solid_var(--color-ui-teal-590)]"
                          aria-hidden="true"
                        />
                        <span className="grid [min-width:0] gap-1 [&_small]:text-ui-slate-250 [&_small]:[font:var(--text-ui-10)_'Google_Sans',_monospace] dark:[&_small]:text-(--text-secondary) [&_strong]:overflow-hidden [&_strong]:text-ui-13 [&_strong]:text-ellipsis [&_strong]:whitespace-nowrap [&_strong]:text-ui-blue-170 dark:[&_strong]:text-(--text-primary)">
                          <strong>{workspace.name}</strong>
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
                className={`[margin:0_0_20px] grid [place-items:center] [border-radius:var(--ui-radius)] p-4 text-center text-ui-12 font-bold text-ui-teal-840 [background:var(--color-ui-teal-120)] [border:1px_dashed_var(--color-ui-teal-570)] [&.over]:border-ui-teal-840 [&.over]:bg-ui-teal-220 [.workspace-popup-body_&]:mb-3.5 ${dragOverRoot ? "over" : ""}`}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setDragOverRoot(true);
                }}
                onDragLeave={() => setDragOverRoot(false)}
                onDrop={(event) => dropProjects(event, null)}
                onClick={moveDraggingProjectsToRoot}
              >
                Drop here to move {draggingIds.length === 1 ? "this project" : `${draggingIds.length} projects`} out of
                the workspace
              </button>
            )}
            {isProjectListLoading ? (
              <div
                className="project-grid grid [grid-template-columns:repeat(auto-fill,_minmax(270px,_1fr))] gap-4.5 max-[900px]:grid-cols-[minmax(0,_1fr)]! max-[900px]:gap-3! max-[700px]:grid-cols-[minmax(0,_1fr)]! max-[700px]:gap-2!"
                role="status"
                aria-label="Loading projects"
                aria-busy="true"
              >
                {PROJECT_LOADING_CARD_IDS.map((cardId) => (
                  <article
                    className="project-card project-loading-card relative min-w-0 overflow-hidden [border-radius:var(--ui-radius)] [box-shadow:0_5px_18px_rgb(27_62_72_/_4%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-330)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&_h2]:m-[0_0_5px] [&_h2]:max-w-full [&_h2]:overflow-hidden [&_h2]:text-ui-13 [&_h2]:text-ellipsis [&_h2]:whitespace-nowrap [&_h2]:text-ui-blue-170 dark:[&_h2]:text-(--text-primary) [&_p]:m-0 [&_p]:text-ui-slate-250 [&_p]:[font:var(--text-ui-10)_'Google_Sans',_monospace] dark:[&_p]:text-(--text-secondary) [&.selected]:border-ui-teal-840 [&.selected]:shadow-[0_0_0_2px_#b9dce1,_0_10px_24px_rgb(27_62_72_/_10%)] [&.selected:hover]:border-ui-teal-840 max-[900px]:[.project-card:not(.project-loading-card)_&_h2]:m-0 max-[900px]:[.project-card:not(.project-loading-card)_&_h2]:text-ui-16 max-[700px]:[.project-card:not(.project-loading-card)_&_h2]:m-0 max-[700px]:[.project-card:not(.project-loading-card)_&_h2]:text-ui-16"
                    key={cardId}
                    aria-hidden="true"
                  >
                    <div className="relative grid h-40.5 place-items-center overflow-hidden bg-ui-teal-10 [background-image:radial-gradient(#d6e6e8_0.8px,_transparent_0.8px)] [background-size:13px_13px] p-5 [border-bottom:1px_solid_var(--color-ui-teal-250)] dark:border-(--border-subtle) dark:bg-ui-blue-230 dark:[background-image:radial-gradient(#3d535a_0.8px,_transparent_0.8px)]">
                      <span className="absolute top-7 left-[17%] h-7.5 w-15.5 [animation:project-loading-shimmer_1.4s_ease-in-out_infinite] rounded-[5px] [background-image:linear-gradient(105deg,_#e4edef_20%,_#f6f9f9_45%,_#e4edef_70%)] [background-size:220%_100%] [border:1px_solid_var(--color-ui-teal-500)] motion-reduce:[animation:none] dark:border-ui-teal-720 dark:[background-image:linear-gradient(105deg,_#29383d_20%,_#40565d_45%,_#29383d_70%)]" />
                      <span className="absolute top-19 left-[46%] h-7.5 w-18 [animation:project-loading-shimmer_1.4s_ease-in-out_infinite] rounded-[5px] [background-image:linear-gradient(105deg,_#e4edef_20%,_#f6f9f9_45%,_#e4edef_70%)] [background-size:220%_100%] [border:1px_solid_var(--color-ui-teal-500)] motion-reduce:[animation:none] dark:border-ui-teal-720 dark:[background-image:linear-gradient(105deg,_#29383d_20%,_#40565d_45%,_#29383d_70%)]" />
                      <span className="absolute top-7 right-[15%] h-7.5 w-13.5 [animation:project-loading-shimmer_1.4s_ease-in-out_infinite] rounded-[5px] [background-image:linear-gradient(105deg,_#e4edef_20%,_#f6f9f9_45%,_#e4edef_70%)] [background-size:220%_100%] [border:1px_solid_var(--color-ui-teal-500)] motion-reduce:[animation:none] dark:border-ui-teal-720 dark:[background-image:linear-gradient(105deg,_#29383d_20%,_#40565d_45%,_#29383d_70%)]" />
                    </div>
                    <div className="grid gap-ui-9 p-[17px_16px]">
                      <span className="block h-[11px] w-[48%] [animation:project-loading-shimmer_1.4s_ease-in-out_infinite] rounded-[99px] [background-image:linear-gradient(105deg,_#e4edef_20%,_#f6f9f9_45%,_#e4edef_70%)] [background-size:220%_100%] motion-reduce:[animation:none] dark:border-ui-teal-720 dark:[background-image:linear-gradient(105deg,_#29383d_20%,_#40565d_45%,_#29383d_70%)]" />
                      <span className="block h-[7px] w-[31%] [animation:project-loading-shimmer_1.4s_ease-in-out_infinite] rounded-[99px] [background-image:linear-gradient(105deg,_#e4edef_20%,_#f6f9f9_45%,_#e4edef_70%)] [background-size:220%_100%] motion-reduce:[animation:none] dark:border-ui-teal-720 dark:[background-image:linear-gradient(105deg,_#29383d_20%,_#40565d_45%,_#29383d_70%)]" />
                    </div>
                  </article>
                ))}
              </div>
            ) : projects.length === 0 ? (
              <div className="grid [min-height:220px] [place-items:center] [border-radius:var(--ui-radius)] p-8 text-center text-ui-slate-250 [background:#fff] [border:1px_dashed_var(--color-ui-teal-490)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&_p]:m-[7px_0_0] [&_p]:text-ui-12 [&_strong]:text-ui-15 [&_strong]:text-ui-blue-170 dark:[&_strong]:text-(--text-primary)">
                <strong>No projects yet</strong>
                <p>Create a new project or import a JSON diagram.</p>
              </div>
            ) : null}
            {rootProjects.length > 0 && (
              <div
                className={`project-grid grid [grid-template-columns:repeat(auto-fill,_minmax(270px,_1fr))] gap-4.5 max-[900px]:grid-cols-[minmax(0,_1fr)]! max-[900px]:gap-3! max-[700px]:grid-cols-[minmax(0,_1fr)]! max-[700px]:gap-2! ${selectedIds.size > 0 ? "is-selecting" : ""}`}
              >
                {rootProjects.map(renderProjectCard)}
              </div>
            )}
            {projects.length > 0 && rootProjects.length === 0 && workspaceState.workspaces.length > 0 && (
              <p className="m-[0_0_4px] text-ui-slate-250 [font:var(--text-ui-11)_'Google_Sans',_monospace] dark:text-(--text-secondary)">
                No projects outside workspaces.
              </p>
            )}
          </>
        )}
      </section>
      {openWorkspace && (
        <div className="project-dialog-backdrop fixed [inset:0] [z-index:200] grid [place-items:center] [align-items:start] p-6 [padding-top:7vh] [background:rgb(18_39_46_/_36%)]">
          <div
            className="workspace-popup flex [max-height:82vh] [width:min(940px,_100%)] flex-col [border-radius:var(--ui-radius)] [padding:20px_22px_22px] [box-shadow:0_20px_60px_rgb(15_48_58_/_22%)] [background:#f7fafa] [border:1px_solid_var(--color-ui-teal-360)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary)"
            role="dialog"
            aria-modal="true"
            aria-label={openWorkspace.name}
          >
            <header className="flex items-center gap-3.5 pb-3.5 [border-bottom:1px_solid_var(--color-ui-teal-250)]">
              <span
                className="relative [margin-top:5px] block [height:30px] [width:40px] flex-none [border-radius:3px_7px_7px_7px] [background:linear-gradient(180deg,_#e2f4f6,_#b3dde3)] [border:1px_solid_var(--color-ui-teal-590)] [&::after]:absolute [&::after]:inset-[4px_4px_auto] [&::after]:h-0.5 [&::after]:rounded-[2px] [&::after]:[content:''] [&::after]:[background:rgb(255_255_255_/_70%)] [&::before]:absolute [&::before]:top-[-6px] [&::before]:left-1 [&::before]:h-[7px] [&::before]:w-[17px] [&::before]:rounded-[4px_4px_0_0] [&::before]:bg-ui-teal-430 [&::before]:[content:''] [&::before]:[border-bottom:0] [&::before]:[border:1px_solid_var(--color-ui-teal-590)]"
                aria-hidden="true"
              />
              <div className="grid [min-width:0] gap-1 [&_small]:text-ui-slate-250 [&_small]:[font:var(--text-ui-10)_'Google_Sans',_monospace] dark:[&_small]:text-(--text-secondary) [&_strong]:overflow-hidden [&_strong]:text-ui-18 [&_strong]:tracking-[-0.4px] [&_strong]:text-ellipsis [&_strong]:whitespace-nowrap [&_strong]:text-ui-blue-190 dark:[&_strong]:text-(--text-primary)">
                <strong>{openWorkspace.name}</strong>
                <small>
                  {openWorkspaceProjects.length} {openWorkspaceProjects.length === 1 ? "project" : "projects"}
                </small>
              </div>
              <div className="[margin-left:auto] flex items-center gap-0.5">
                <Button
                  variant="quiet"
                  iconOnly
                  size="compact"
                  type="button"
                  title="Rename workspace"
                  aria-label={`Rename ${openWorkspace.name}`}
                  onClick={() => {
                    setDraftName(openWorkspace.name);
                    setDialog({ type: "workspace-rename", workspace: openWorkspace });
                  }}
                >
                  <Pencil size={15} />
                </Button>
                <Button
                  variant="quiet"
                  iconOnly
                  size="compact"
                  type="button"
                  title="Delete workspace"
                  aria-label={`Delete ${openWorkspace.name}`}
                  onClick={() => setDialog({ type: "workspace-delete", workspace: openWorkspace })}
                >
                  <Trash2 size={15} />
                </Button>
                <Button
                  type="button"
                  variant="quiet"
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
                className="[margin:0_0_20px] flex items-center gap-2 [border-radius:var(--ui-radius)] [padding:10px_12px] [background:var(--color-ui-teal-120)] [border:1px_solid_var(--color-ui-teal-520)] [&_strong]:mr-1 [&_strong]:tracking-[0.4px] [&_strong]:text-ui-teal-840 [&_strong]:uppercase [&_strong]:[font:var(--text-ui-11)_'Google_Sans',_monospace] [.workspace-popup_&]:mt-3.5 [.workspace-popup_&]:mb-0"
                role="status"
              >
                <strong>{selectedInOpenWorkspace.length} selected</strong>
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => openMoveDialog(selectedInOpenWorkspace.map((project) => project.id))}
                >
                  <FolderInput size={14} /> Move
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => setDialog({ type: "delete", projects: selectedInOpenWorkspace })}
                >
                  <Trash2 size={14} /> Delete
                </Button>
                <Button type="button" variant="quiet" onClick={clearSelection}>
                  Cancel
                </Button>
              </div>
            )}
            <div className="workspace-popup-body mt-4.5 [min-height:0] [overflow-y:auto] pt-2.5">
              {draggingIds.length > 0 && (
                <button
                  type="button"
                  className={`[margin:0_0_20px] grid [place-items:center] [border-radius:var(--ui-radius)] p-4 text-center text-ui-12 font-bold text-ui-teal-840 [background:var(--color-ui-teal-120)] [border:1px_dashed_var(--color-ui-teal-570)] [&.over]:border-ui-teal-840 [&.over]:bg-ui-teal-220 [.workspace-popup-body_&]:mb-3.5 ${dragOverOut ? "over" : ""}`}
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
                <div
                  className={`project-grid grid [grid-template-columns:repeat(auto-fill,_minmax(270px,_1fr))] gap-4.5 max-[900px]:grid-cols-[minmax(0,_1fr)]! max-[900px]:gap-3! max-[700px]:grid-cols-[minmax(0,_1fr)]! max-[700px]:gap-2! ${selectedIds.size > 0 ? "is-selecting" : ""}`}
                >
                  {openWorkspaceProjects.map(renderProjectCard)}
                </div>
              ) : (
                <div className="grid [min-height:88px] [place-items:center] [border-radius:var(--ui-radius)] p-5.5 text-center text-ui-12 text-ui-slate-250 [background:var(--color-ui-teal-10)] [border:1px_dashed_var(--color-ui-teal-490)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary)">
                  This workspace is empty. Select projects on the home screen and use Move to add them.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {homeMenu && (
        <div
          className="shape-context-menu home-context-menu fixed [z-index:100] grid [min-width:190px] [border-radius:var(--ui-radius)] [padding:5px] [box-shadow:0_10px_28px_rgb(37_73_82_/_18%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-350)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&_button]:w-full [.canvas-stage.exporting_&]:hidden [.shape-context-menu&]:fixed [.shape-context-menu&]:z-[300] [.shape-context-menu&]:min-w-52.5"
          style={{ left: homeMenu.x, top: homeMenu.y }}
        >
          {homeMenu.projectId ? (
            menuProject &&
            (() => {
              const workspace = projectWorkspace(menuProject.id);
              return (
                <>
                  <Button
                    variant="menu"
                    size="compact"
                    type="button"
                    onClick={() => {
                      navigate(`/project/${encodeURIComponent(menuProject.id)}`);
                      setHomeMenu(null);
                    }}
                  >
                    <FolderOpen size={14} /> Open
                  </Button>
                  <Button
                    variant="menu"
                    size="compact"
                    type="button"
                    onClick={() => {
                      renameProject(menuProject);
                      setHomeMenu(null);
                    }}
                  >
                    <Pencil size={14} /> Rename
                  </Button>
                  <Button
                    variant="menu"
                    size="compact"
                    type="button"
                    onClick={() => {
                      duplicateProject(menuProject);
                      setHomeMenu(null);
                    }}
                  >
                    <Copy size={14} /> Duplicate
                  </Button>
                  <Button variant="menu" size="compact" type="button" onClick={() => openMoveDialog([menuProject.id])}>
                    <FolderInput size={14} /> Move to workspace…
                  </Button>
                  {workspace && (
                    <Button
                      variant="menu"
                      size="compact"
                      type="button"
                      onClick={() => {
                        moveProjectsToWorkspace([menuProject.id], null);
                        syncProjectsToRemote([menuProject.id], null);
                        syncWorkspaces();
                        setHomeMenu(null);
                      }}
                    >
                      <FolderMinus size={14} /> Remove from “{workspace.name}”
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="destructive"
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
                variant="menu"
                size="compact"
                type="button"
                onClick={() => {
                  setOpenWorkspaceId(menuWorkspace.id);
                  setHomeMenu(null);
                }}
              >
                <FolderOpen size={14} /> Open workspace
              </Button>
              <Button
                variant="menu"
                size="compact"
                type="button"
                onClick={() => {
                  setDraftName(menuWorkspace.name);
                  setDialog({ type: "workspace-rename", workspace: menuWorkspace });
                  setHomeMenu(null);
                }}
              >
                <Pencil size={14} /> Rename workspace
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  setDialog({ type: "workspace-delete", workspace: menuWorkspace });
                  setHomeMenu(null);
                }}
              >
                <Trash2 size={14} /> Delete workspace
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="menu"
                size="compact"
                type="button"
                onClick={() => {
                  createProject();
                  setHomeMenu(null);
                }}
              >
                <Plus size={14} /> New project
              </Button>
              <Button
                variant="menu"
                size="compact"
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
                variant="menu"
                size="compact"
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
        <ProjectDialog>
          <Eyebrow>Workspace</Eyebrow>
          <Heading>
            {moveDialog.projectIds.length === 1
              ? `Move “${projects.find((project) => project.id === moveDialog.projectIds[0])?.name ?? "project"}”`
              : `Move ${moveDialog.projectIds.length} projects`}
          </Heading>
          <div className="[margin:12px_0_18px] grid [max-height:260px] gap-1.5 [overflow-y:auto]">
            <label
              className={`flex cursor-pointer items-center gap-2 [border-radius:var(--ui-radius)] [padding:9px_10px] text-ui-12 text-ui-blue-140 [background:#fff] [border:1px_solid_var(--color-ui-teal-330)] hover:[background:var(--color-ui-teal-40)] [&_svg]:flex-none [&_svg]:text-ui-teal-840 [&.selected]:border-ui-teal-520 [&.selected]:bg-ui-teal-120 [.project-dialog_&_input]:m-0 [.project-dialog_&_input]:w-auto [.project-dialog_&_input]:p-0 [.project-dialog_&_input]:[accent-color:var(--color-ui-teal-840)] ${moveTarget === "" ? "selected" : ""}`}
            >
              <Radio name="move-target" checked={moveTarget === ""} onChange={() => setMoveTarget("")} />
              <span>No workspace (root)</span>
            </label>
            {workspaceState.workspaces.map((workspace) => (
              <label
                key={workspace.id}
                className={`flex cursor-pointer items-center gap-2 [border-radius:var(--ui-radius)] [padding:9px_10px] text-ui-12 text-ui-blue-140 [background:#fff] [border:1px_solid_var(--color-ui-teal-330)] hover:[background:var(--color-ui-teal-40)] [&_svg]:flex-none [&_svg]:text-ui-teal-840 [&.selected]:border-ui-teal-520 [&.selected]:bg-ui-teal-120 [.project-dialog_&_input]:m-0 [.project-dialog_&_input]:w-auto [.project-dialog_&_input]:p-0 [.project-dialog_&_input]:[accent-color:var(--color-ui-teal-840)] ${moveTarget === workspace.id ? "selected" : ""}`}
              >
                <Radio
                  name="move-target"
                  checked={moveTarget === workspace.id}
                  onChange={() => setMoveTarget(workspace.id)}
                />
                <Folder size={14} />
                <span>{workspace.name}</span>
              </label>
            ))}
            <label
              className={`flex cursor-pointer items-center gap-2 [border-radius:var(--ui-radius)] [padding:9px_10px] text-ui-12 text-ui-blue-140 [background:#fff] [border:1px_solid_var(--color-ui-teal-330)] hover:[background:var(--color-ui-teal-40)] [&_svg]:flex-none [&_svg]:text-ui-teal-840 [&.selected]:border-ui-teal-520 [&.selected]:bg-ui-teal-120 [.project-dialog_&_input]:m-0 [.project-dialog_&_input]:w-auto [.project-dialog_&_input]:p-0 [.project-dialog_&_input]:[accent-color:var(--color-ui-teal-840)] ${moveTarget === "__new__" ? "selected" : ""}`}
            >
              <Radio name="move-target" checked={moveTarget === "__new__"} onChange={() => setMoveTarget("__new__")} />
              <FolderPlus size={14} />
              <span>New workspace…</span>
            </label>
            {moveTarget === "__new__" && (
              <div className="mt-0.5 grid">
                <Text
                  ref={moveNewInputRef}
                  variant="outlined"
                  placeholder="Workspace name"
                  value={moveNewName}
                  onChange={(event) => setMoveNewName(event.target.value)}
                  onKeyDown={(event) => event.key === "Enter" && submitMove()}
                />
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button size="medium" variant="secondary" type="button" onClick={() => setMoveDialog(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="medium"
              disabled={moveTarget === "__new__" && !moveNewName.trim()}
              onClick={submitMove}
            >
              Move
            </Button>
          </div>
        </ProjectDialog>
      )}
      {dialog && (
        <ProjectDialog>
          <Eyebrow>{dialogEyebrow}</Eyebrow>
          <Heading>{dialogHeading}</Heading>
          {dialogHasInput ? (
            <div className="pt-1.5 pb-5">
              <Text
                variant="spacious"
                ref={dialogInputRef}
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && submitDialog()}
                maxLength={dialog.type === "rename" ? MAX_PROJECT_NAME_LENGTH : undefined}
              />
            </div>
          ) : (
            <p>{dialogBody}</p>
          )}
          <div className="flex justify-end gap-2">
            <Button size="medium" variant="secondary" type="button" onClick={closeDialog}>
              Cancel
            </Button>
            <Button
              size="medium"
              type="button"
              variant={dialogDanger ? "destructive" : "primary"}
              onClick={submitDialog}
            >
              {dialogConfirm}
            </Button>
          </div>
        </ProjectDialog>
      )}
    </main>
  );
}

function ProjectDialog({
  children,
  labelledBy,
  describedBy,
}: {
  children: ReactNode;
  labelledBy?: string;
  describedBy?: string;
}) {
  return (
    <div className="project-dialog-backdrop fixed [inset:0] [z-index:200] grid [place-items:center] p-6 [background:rgb(18_39_46_/_36%)]">
      <div
        className="project-dialog [width:min(390px,_100%)] [border-radius:var(--ui-radius)] p-6 [box-shadow:0_20px_60px_rgb(15_48_58_/_22%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-360)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&_h2]:m-[7px_0_8px] [&_h2]:text-ui-20 [&_h2]:tracking-[-0.5px] [&_h2]:[overflow-wrap:anywhere] [&_h2]:text-(--text-primary) [&_p]:m-[0_0_18px] [&_p]:text-ui-12 [&_p]:leading-[1.5] [&_p]:text-ui-slate-250"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
      >
        {children}
      </div>
    </div>
  );
}

function SettingsSection({ id, labelledBy, children }: { id: string; labelledBy: string; children: ReactNode }) {
  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      className="m-[0_0_14px] [scroll-margin-top:20px] rounded-(--ui-radius) bg-(--surface-panel) p-[18px_20px] [border:1px_solid_var(--border-subtle)] max-[760px]:max-w-full max-[760px]:min-w-0 max-[760px]:[scroll-margin-top:18px] max-[760px]:overflow-hidden max-[760px]:p-[16px_14px] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&>header]:flex [&>header]:items-start [&>header]:justify-between [&>header]:gap-4 [&>header]:pb-[13px] [&>header]:[border-bottom:1px_solid_var(--border-subtle)] max-[760px]:[&>header]:gap-2.5 dark:[&>header]:border-(--border-subtle) [&>header_h2]:m-[0_0_4px] [&>header_h2]:text-ui-14 [&>header_h2]:tracking-[0] [&>header_h2]:text-(--text-primary) [&>header_p]:m-0 [&>header_p]:text-ui-12 [&>header_p]:leading-[1.5] [&>header_p]:text-(--text-secondary) max-[760px]:[&>header_p]:[overflow-wrap:anywhere]"
    >
      {children}
    </section>
  );
}
