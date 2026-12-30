import { Effect, Fiber } from "effect";
import md5 from "md5";
import type { ReactNode } from "react";
import type { ComponentProps } from "react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";

import { ScreenMessage, ScreenStatus } from "../components/ScreenState";
import { Button } from "../components/ui/Button";
import { useAppAuth } from "../features/auth/useAppAuth";
import type { Project } from "../features/diagram/types";
import { BrandMark } from "../features/projects/BrandMark";
import type { ProjectSave } from "../features/projects/latestProjectSave";
import {
  getRemoteProject,
  getSharedProjectByLink,
  listRemoteProjects,
  saveRemoteProject,
  saveSharedProjectByLink,
} from "../features/projects/project-api";
import { accessToken } from "../features/projects/projectRequest";
import {
  clearLegacySharedProjectStorage,
  clearProjectStorage,
  closeActiveProject,
  compressProject,
  copyTrialProjectToUser,
  decompressProject,
  ensureTrialProject,
  findProjectIdByRouteHash,
  openProject,
  openSharedProject,
  projectFromViewPayload,
  readProject,
  readProjectSummaries,
  readViewProject,
  readWorkspaces,
  remoteProjectSummary,
  setProjectStorageScope,
  TRIAL_PROJECT_ID,
  writeProjectSummaries,
} from "../features/projects/projectStorage";
import type { ProjectSummary } from "../features/projects/types";
import { readThemePreference, saveThemePreference } from "../features/themes/themePreference";
import type { ThemePreference } from "../features/themes/themePreference";

const EditorRoute = lazy(async () => {
  const [{ ReactFlowProvider }, { Editor }] = await Promise.all([
    import("@xyflow/react"),
    import("../features/editor/Editor"),
  ]);
  return {
    default: function EditorRoute(props: ComponentProps<typeof Editor>) {
      return (
        <ReactFlowProvider>
          <Editor {...props} />
        </ReactFlowProvider>
      );
    },
  };
});
const PresentationRoute = lazy(() =>
  import("../features/presentation/PresentationView").then((module) => ({ default: module.PresentationRoute })),
);
const LivePresentationView = lazy(() =>
  import("../features/presentation/PresentationView").then((module) => ({ default: module.LivePresentationView })),
);
const HomeScreen = lazy(() =>
  import("../features/projects/ProjectScreens").then((module) => ({ default: module.HomeScreen })),
);
const ProfileScreen = lazy(() =>
  import("../features/projects/ProjectScreens").then((module) => ({ default: module.ProfileScreen })),
);
const PremiumAuthScreen = lazy(() =>
  import("../features/projects/ProjectScreens").then((module) => ({ default: module.PremiumAuthScreen })),
);
const SkillLibraryPage = lazy(() =>
  import("../features/skills/SkillLibraryPage").then((module) => ({ default: module.SkillLibraryPage })),
);

const routeLoadingFallback = (
  <ScreenMessage>
    <span>Loading…</span>
  </ScreenMessage>
);
function App() {
  const { isLoading, isDev, user, signIn, signOut, getAccessToken } = useAppAuth();
  const [themePreference, setThemePreference] = useState(readThemePreference);
  useEffect(() => {
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const theme = themePreference === "system" ? (systemTheme.matches ? "dark" : "light") : themePreference;
      document.documentElement.dataset.theme = theme;
    };
    applyTheme();
    systemTheme.addEventListener("change", applyTheme);
    return () => systemTheme.removeEventListener("change", applyTheme);
  }, [themePreference]);
  const changeTheme = (preference: ThemePreference) => {
    setThemePreference(preference);
    saveThemePreference(preference);
  };
  const [path, setPath] = useState(window.location.pathname);
  const [search, setSearch] = useState(window.location.search);
  const [hash, setHash] = useState(window.location.hash);
  const shareToken = useMemo(() => new URLSearchParams(search).get("share")?.trim() ?? "", [search]);
  const isShareGuest = Boolean(shareToken) && (isDev || !user);
  const [projects, setProjects] = useState<Array<ProjectSummary>>(() => {
    if (isDev && !shareToken) {
      setProjectStorageScope("dev-user");
      return readProjectSummaries(false);
    }
    clearLegacySharedProjectStorage();
    return [];
  });
  const [sharedProjects, setSharedProjects] = useState<Array<ProjectSummary>>([]);
  const [aclVersions, setAclVersions] = useState<Record<string, number>>({});
  const [projectListStatus, setProjectListStatus] = useState<"loading" | "ready">("loading");
  const [loadedProject, setLoadedProject] = useState<Project | null>(null);
  const [failedProjectId, setFailedProjectId] = useState<string | null>(null);
  const [remoteProjectLoadingId, setRemoteProjectLoadingId] = useState<string | null>(null);
  const normalizedEmail = typeof user?.email === "string" ? user.email.trim().toLowerCase() : "";
  const profileHash = isDev ? md5("dev@localhost") : normalizedEmail ? md5(normalizedEmail) : "";
  const startAuth = useCallback(() => {
    // Start with a clean PKCE callback state. Keep only Archboard's own return-state keys.
    sessionStorage.removeItem("workos:code-verifier");
    sessionStorage.removeItem("workos_organization_id");
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith("workos-org-id:")) {
        sessionStorage.removeItem(key);
      }
    }
    const currentPath = window.location.pathname;
    const returnTo =
      currentPath === "/callback" || currentPath === "/login" || currentPath === "/auth" || currentPath === "/"
        ? "/"
        : `${currentPath}${window.location.search}${window.location.hash}`;
    sessionStorage.setItem("archboard-post-auth-return", returnTo);
    if (profileHash) {
      sessionStorage.setItem("archboard-profile-hash", profileHash);
    } else {
      sessionStorage.removeItem("archboard-profile-hash");
    }
    void signIn({ state: { returnTo } });
  }, [profileHash, signIn]);
  const redirectProfileId = path.match(/^\/([a-f0-9]{32})\/?$/)?.[1];
  const isAuthRoute = path === "/auth";
  const isRootRoute = path === "/";
  const isSkillPage = path === "/skill" || path === "/skill/";
  const [remoteError, setRemoteError] = useState("");
  const [authTimedOut, setAuthTimedOut] = useState(false);
  const showAuthTimeout = isLoading && authTimedOut;

  const presentationId = path.match(/^\/present\/([^/]+)\/?$/)?.[1];
  const [localPresentationProject, setLocalPresentationProject] = useState<Project | null>(() =>
    presentationId ? readProject(presentationId) : null,
  );
  const isLocalTrialPresentation =
    presentationId === TRIAL_PROJECT_ID && localPresentationProject?.id === TRIAL_PROJECT_ID;
  const [remotePresentation, setRemotePresentation] = useState<{
    id: string;
    project: Project | null;
  } | null>(null);
  const [presentationAuthResult, setPresentationAuthResult] = useState<{
    key: string;
    status: "authenticated" | "unauthenticated";
  } | null>(null);
  const [remotePresentationError, setRemotePresentationError] = useState<{ id: string; message: string } | null>(null);
  const presentationAuthStatus: "authenticated" | "checking" | "idle" | "unauthenticated" =
    !presentationId || isDev || isLocalTrialPresentation
      ? "idle"
      : isLoading
        ? "checking"
        : user
          ? "authenticated"
          : presentationAuthResult?.key === presentationId
            ? presentationAuthResult.status
            : "checking";

  const handleSignOut = useCallback(() => {
    clearProjectStorage(user?.id ?? null);
    setProjectStorageScope(null);
    setProjects([]);
    setLoadedProject(null);
    void signOut();
  }, [signOut, user?.id]);
  const syncProjectToRemote = useCallback<ProjectSave<Project>>(
    (project, options) => {
      const saveOptions = { ...options, aclVersion: options.aclVersion ?? aclVersions[project.id] ?? 0 };
      if (isShareGuest) {
        return saveSharedProjectByLink(
          { ...compressProject(project), workspaceId: null },
          shareToken,
          saveOptions,
        ).pipe(Effect.asVoid);
      }
      if (!user && !isDev) {
        return Effect.void;
      }
      return saveRemoteProject(
        getAccessToken,
        { ...compressProject(project), workspaceId: readWorkspaces().membership[project.id] ?? null },
        saveOptions,
      ).pipe(Effect.asVoid);
    },
    [getAccessToken, user, isDev, isShareGuest, shareToken, aclVersions],
  );
  const updateProjectAclVersion = useCallback((projectId: string, aclVersion: number) => {
    setAclVersions((current) => ({ ...current, [projectId]: aclVersion }));
    setProjects((current) =>
      current.map((project) => (project.id === projectId ? { ...project, aclVersion } : project)),
    );
    setSharedProjects((current) =>
      current.map((project) => (project.id === projectId ? { ...project, aclVersion } : project)),
    );
  }, []);

  /* oxlint-disable react/set-state-in-effect -- Auth redirects synchronize the browser history entry and its React route snapshot. */
  useEffect(() => {
    if (isDev) {
      return;
    }
    if (window.location.pathname === "/callback") {
      return;
    }
    if (!isLoading && user && isAuthRoute) {
      window.history.replaceState({}, "", "/");
      setPath("/");
      return;
    }
    if (
      !isLoading &&
      user &&
      profileHash &&
      (isRootRoute || isAuthRoute || (redirectProfileId && redirectProfileId !== profileHash))
    ) {
      window.history.replaceState({}, "", `/${profileHash}`);
      setPath(`/${profileHash}`);
    }
  }, [isLoading, isDev, user, profileHash, isRootRoute, isAuthRoute, redirectProfileId]);
  /* oxlint-enable react/set-state-in-effect */
  useEffect(() => {
    if (!isLoading) {
      return;
    }
    const timeout = window.setTimeout(() => setAuthTimedOut(true), 12_000);
    return () => {
      window.clearTimeout(timeout);
      setAuthTimedOut(false);
    };
  }, [isLoading]);

  /* oxlint-disable react/set-state-in-effect -- Account changes synchronize scoped localStorage with the displayed project snapshots. */
  useEffect(() => {
    setProjectStorageScope(isShareGuest ? null : isDev ? "dev-user" : (user?.id ?? null));
    if (isShareGuest) {
      setProjects([]);
      setSharedProjects([]);
      setAclVersions({});
      setProjectListStatus("ready");
      setLoadedProject(null);
      return;
    }
    if (isDev) {
      setProjects(readProjectSummaries(false));
      setAclVersions({});
      setProjectListStatus("loading");
      return;
    }
    if (!user) {
      setProjects([]);
      setSharedProjects([]);
      setAclVersions({});
      setProjectListStatus("ready");
      setLoadedProject(null);
    } else {
      setProjects(readProjectSummaries(false));
      setSharedProjects([]);
      setAclVersions({});
      setProjectListStatus("loading");
      setLoadedProject(null);
    }
  }, [isDev, isShareGuest, user?.id, user]);
  /* oxlint-enable react/set-state-in-effect */
  /* oxlint-disable react/set-state-in-effect -- Resolve a deep-linked project after the auth effect selects its storage scope. */
  useEffect(() => {
    setLocalPresentationProject(presentationId ? readProject(presentationId) : null);
  }, [presentationId, isDev, user?.id]);
  /* oxlint-enable react/set-state-in-effect */
  useEffect(() => {
    if (isLoading) {
      return;
    }
    if (isShareGuest || (!user && !isDev)) {
      return;
    }
    const load = Effect.gen(function* () {
      const remote = yield* listRemoteProjects(getAccessToken);
      const summaries = remote.projects.map(remoteProjectSummary);
      const shared = (remote.sharedProjects ?? []).map(remoteProjectSummary);
      writeProjectSummaries(summaries);
      const versions = [...remote.projects, ...(remote.sharedProjects ?? [])].flatMap((project) =>
        project.aclVersion === undefined ? [] : [[project.id, project.aclVersion] as const],
      );
      return { summaries, shared, aclVersions: Object.fromEntries(versions) };
    }).pipe(
      Effect.catch(() => Effect.sync(() => ({ summaries: readProjectSummaries(false), shared: [], aclVersions: {} }))),
    );
    const loading = Effect.runFork(
      Effect.gen(function* () {
        const { summaries, shared, aclVersions } = yield* load;
        setProjects(summaries);
        setSharedProjects(shared);
        setAclVersions(aclVersions);
        setRemoteError("");
        setProjectListStatus("ready");
      }),
    );
    return () => {
      Effect.runFork(Fiber.interrupt(loading));
    };
  }, [isLoading, user, isDev, isShareGuest, getAccessToken]);
  useEffect(() => {
    if (!presentationId || isDev || isLoading || user || isLocalTrialPresentation) {
      return;
    }
    const checking = Effect.runFork(
      Effect.gen(function* () {
        const token = yield* accessToken(getAccessToken, true).pipe(Effect.catch(() => Effect.succeed(null)));
        setPresentationAuthResult({ key: presentationId, status: token ? "authenticated" : "unauthenticated" });
      }),
    );
    return () => {
      Effect.runFork(Fiber.interrupt(checking));
    };
  }, [presentationId, isLoading, isDev, user, isLocalTrialPresentation, getAccessToken]);
  useEffect(() => {
    const hasPresentationAuth =
      isDev || Boolean(user) || isLocalTrialPresentation || presentationAuthStatus === "authenticated";
    if (!presentationId || isLoading || !hasPresentationAuth) {
      return;
    }
    if (readProject(presentationId)) {
      return;
    }

    const load = Effect.gen(function* () {
      const remote = yield* listRemoteProjects(getAccessToken);
      const summary = remote.projects.find((project) => project.id === presentationId);
      setRemotePresentationError(null);
      setRemotePresentation({
        id: presentationId,
        project: summary ? decompressProject(remoteProjectSummary(summary)) : null,
      });
    });
    const loading = Effect.runFork(
      load.pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            setRemotePresentation({ id: presentationId, project: null });
            setRemotePresentationError({ id: presentationId, message: error.message });
          }),
        ),
      ),
    );
    return () => {
      Effect.runFork(Fiber.interrupt(loading));
    };
  }, [
    presentationId,
    isLoading,
    isDev,
    user,
    isLocalTrialPresentation,
    localPresentationProject,
    presentationAuthStatus,
    getAccessToken,
  ]);
  useEffect(() => {
    const onPopState = () => {
      setPath(window.location.pathname);
      setSearch(window.location.search);
      setHash(window.location.hash);
      setProjects(readProjectSummaries(false));
    };
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener("popstate", onPopState);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, []);
  const legacyProjectId = path.match(/^\/project\/([^/]+)\/?$/)?.[1] ?? null;
  const hashedProjectRoute = path.match(/^\/([a-f0-9]{32})\/projects\/([^/]+)\/?$/);
  const routeProjectHash = hashedProjectRoute?.[2];
  const resolvedRouteProjectId = useMemo(
    () => (routeProjectHash ? findProjectIdByRouteHash(routeProjectHash, projects, loadedProject?.id) : null),
    [routeProjectHash, projects, loadedProject?.id],
  );
  const projectId = hashedProjectRoute
    ? profileHash && hashedProjectRoute[1] === profileHash && routeProjectHash
      ? resolvedRouteProjectId
      : null
    : (legacyProjectId ?? (!isLoading && !isDev && !user && isRootRoute ? TRIAL_PROJECT_ID : null));
  const isTrialImportRoute =
    path === `/project/${TRIAL_PROJECT_ID}` && new URLSearchParams(window.location.search).get("trial") === "1";
  const isViewRoute = /^\/view-archboard-dig\/?$/.test(path);
  const viewProject = useMemo(() => (isViewRoute ? readViewProject(hash) : null), [isViewRoute, hash]);
  const refreshProjects = useCallback(() => setProjects(readProjectSummaries(false)), []);
  const livePresentationId = path.match(/^\/live\/presentation\/([^/]+)\/?$/)?.[1] ?? null;
  const profileId = !hashedProjectRoute ? path.match(/^\/([a-f0-9]{32})\/?$/)?.[1] : undefined;
  const isAuth = path === "/auth" || path === "/login";
  const isRoot = path === "/";
  const isProfilePage = path === "/profile";
  useEffect(() => {
    const userId = user?.id;
    if (isLoading || isDev || !userId || !isTrialImportRoute) {
      return;
    }
    if (copyTrialProjectToUser(userId)) {
      window.history.replaceState({}, "", path);
    }
  }, [isDev, isLoading, isTrialImportRoute, path, user?.id]);
  useEffect(() => {
    if (isLoading || isDev || user || !isRoot) {
      return;
    }
    ensureTrialProject();
  }, [isDev, isLoading, isRoot, user]);
  const isHome =
    (profileId !== null && profileId !== undefined) ||
    (!projectId &&
      !presentationId &&
      !isSkillPage &&
      !livePresentationId &&
      !hashedProjectRoute &&
      !isAuth &&
      !isRoot &&
      !isProfilePage &&
      !/^\/view-archboard-dig\/?$/.test(path));
  useEffect(() => {
    if (isRoot || isAuth) {
      document.title = "Archboard";
      return;
    }
    if (path === "/projects" || isHome || profileId) {
      document.title = "Archboard | Projects";
      return;
    }
    if (isProfilePage) {
      document.title = "Archboard | Profile";
      return;
    }
    if (isSkillPage) {
      document.title = "Archboard | Skills";
      return;
    }
    if (projectId) {
      const projectName =
        loadedProject?.name.trim() || projects.find((project) => project.id === projectId)?.name.trim() || "Project";
      document.title = `Archboard | ${projectName}`;
    }
  }, [isAuth, isHome, isProfilePage, isRoot, isSkillPage, loadedProject?.name, path, profileId, projectId, projects]);
  /* oxlint-disable react/set-state-in-effect -- Opening and closing a project writes active-project storage and then displays that stored snapshot. */
  useEffect(() => {
    if (isHome) {
      setFailedProjectId(null);
      setRemoteProjectLoadingId(null);
      closeActiveProject();
      setLoadedProject(null);
      setProjects(readProjectSummaries(false));
      return;
    }
    if (!projectId) {
      setLoadedProject(null);
      setRemoteProjectLoadingId(null);
      return;
    }
    if (loadedProject?.id === projectId) {
      return;
    }
    if (!isDev && !isShareGuest) {
      const localProject = openProject(projectId);
      if (localProject) {
        setFailedProjectId(null);
        setRemoteProjectLoadingId(null);
        setLoadedProject(localProject);
        return;
      }
      const sharedSummary = sharedProjects.find((item) => item.id === projectId);
      if (sharedSummary) {
        const decompressed = decompressProject(sharedSummary);
        if (decompressed) {
          setFailedProjectId(null);
          setRemoteProjectLoadingId(null);
          setLoadedProject(openSharedProject(decompressed) ?? decompressed);
          return;
        }
      }
    }
    if (!isDev && !user && !shareToken) {
      setFailedProjectId(projectId);
      setLoadedProject(null);
      return;
    }
    if (isLoading) {
      return;
    }
    setFailedProjectId(null);
    setRemoteProjectLoadingId(projectId);
    const request = isShareGuest
      ? getSharedProjectByLink(projectId, shareToken)
      : getRemoteProject(getAccessToken, projectId);
    const fetching = Effect.runFork(
      request.pipe(
        Effect.match({
          onSuccess: (result) => {
            setRemoteProjectLoadingId(null);
            const decompressed = decompressProject(remoteProjectSummary(result.project));
            if (!decompressed) {
              setFailedProjectId(projectId);
              setLoadedProject(null);
              return;
            }
            const summary = remoteProjectSummary(result.project);
            setSharedProjects((current) => [...current.filter((item) => item.id !== result.project.id), summary]);
            const projectAclVersion = result.project.aclVersion;
            if (typeof projectAclVersion === "number") {
              setAclVersions((current) => ({ ...current, [result.project.id]: projectAclVersion }));
            }
            const opened = openSharedProject(decompressed) ?? decompressed;
            setLoadedProject(opened);
          },
          onFailure: () => {
            setRemoteProjectLoadingId(null);
            setFailedProjectId(projectId);
            setLoadedProject(null);
          },
        }),
      ),
    );
    return () => {
      Effect.runFork(Fiber.interrupt(fetching));
    };
  }, [
    isHome,
    projectId,
    isDev,
    isShareGuest,
    loadedProject?.id,
    isLoading,
    user,
    shareToken,
    sharedProjects,
    getAccessToken,
  ]);
  /* oxlint-enable react/set-state-in-effect */
  if (livePresentationId) {
    return (
      <Suspense fallback={routeLoadingFallback}>
        <LivePresentationView shareId={livePresentationId} projectFromViewPayload={projectFromViewPayload} />
      </Suspense>
    );
  }
  if (isViewRoute) {
    return viewProject ? (
      <Suspense fallback={routeLoadingFallback}>
        <PresentationRoute project={viewProject} showExit={false} showToolbar={viewProject.presentation === true} />
      </Suspense>
    ) : (
      <ScreenStatus>
        No uploaded diagram found. Send a PUT request to <code>/view-archboard-dig</code> with a JSON file and
        auth_token.
      </ScreenStatus>
    );
  }
  if (presentationId) {
    const scopedLocalPresentation = localPresentationProject?.id === presentationId ? localPresentationProject : null;
    const project =
      scopedLocalPresentation ?? (remotePresentation?.id === presentationId ? remotePresentation.project : null);
    const hasPresentationAuth =
      isDev || Boolean(user) || isLocalTrialPresentation || presentationAuthStatus === "authenticated";
    const presentationAuthChecking =
      !isLocalTrialPresentation && (isLoading || (!isDev && !user && presentationAuthStatus !== "unauthenticated"));
    const remotePresentationLoading =
      hasPresentationAuth && !scopedLocalPresentation && remotePresentation?.id !== presentationId;
    if (presentationAuthChecking || remotePresentationLoading) {
      return (
        <ScreenMessage>
          <span>Loading presentation…</span>
        </ScreenMessage>
      );
    }
    if (!hasPresentationAuth) {
      return (
        <AuthNotice title="Authentication required" message="Sign in to open this project.">
          <Button variant="primary" type="button" onClick={startAuth}>
            Sign in
          </Button>
        </AuthNotice>
      );
    }
    return project ? (
      <Suspense fallback={routeLoadingFallback}>
        <PresentationRoute project={project} />
      </Suspense>
    ) : remotePresentationError?.id === presentationId ? (
      <ScreenStatus>{remotePresentationError.message}</ScreenStatus>
    ) : (
      <ScreenStatus>Project not found.</ScreenStatus>
    );
  }
  if (isSkillPage) {
    return (
      <Suspense fallback={routeLoadingFallback}>
        <SkillLibraryPage isDev={isDev} user={user} getAccessToken={getAccessToken} onSignIn={startAuth} />
      </Suspense>
    );
  }
  if (isLoading) {
    if (showAuthTimeout) {
      return (
        <AuthNotice
          title="Login is taking too long"
          message="The callback may not have completed. Retry sign-in or clear this browser session and try again."
        >
          <Button type="button" variant="primary" onClick={startAuth}>
            Retry sign-in
          </Button>
          <Button
            variant="secondary"
            type="button"
            onClick={() => {
              for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
                const key = sessionStorage.key(index);
                if (key?.startsWith("workos") || key?.includes("authkit") || key === "archboard-post-auth-return") {
                  sessionStorage.removeItem(key);
                }
              }
              window.location.replace("/auth");
            }}
          >
            Reset login state
          </Button>
        </AuthNotice>
      );
    }
    return (
      <ScreenMessage>
        <span>Checking Your Workspace...</span>
      </ScreenMessage>
    );
  }
  if (!user && !isDev && !isRoot && !(projectId && shareToken)) {
    if (isAuth || isHome || isProfilePage) {
      return (
        <Suspense fallback={routeLoadingFallback}>
          <PremiumAuthScreen onStart={startAuth} />
        </Suspense>
      );
    }
    return (
      <AuthNotice title="Authentication required" message="Sign in to open this project.">
        <Button type="button" variant="primary" onClick={startAuth}>
          Sign in
        </Button>
      </AuthNotice>
    );
  }
  if (isDev && (isRoot || isAuth)) {
    return (
      <Suspense fallback={routeLoadingFallback}>
        <HomeScreen
          projects={projects}
          sharedProjects={sharedProjects}
          projectListStatus={projectListStatus}
          refresh={refreshProjects}
          userName="Local workspace"
          userEmail="dev@localhost"
          remoteError={remoteError}
          getAccessToken={getAccessToken}
          isDev
        />
      </Suspense>
    );
  }
  if (isProfilePage) {
    const displayName = isDev
      ? "Local workspace"
      : [user?.firstName, user?.lastName]
          .filter((value): value is string => Boolean(value))
          .join(" ")
          .trim() ||
        (typeof user?.email === "string" ? (user.email.split("@")[0] ?? "Archboard user") : "Archboard user");
    return (
      <Suspense fallback={routeLoadingFallback}>
        <ProfileScreen
          userName={displayName}
          userEmail={isDev ? "dev@localhost" : (user?.email ?? "")}
          profileHash={profileHash}
          getAccessToken={getAccessToken}
          signOut={handleSignOut}
          isDev={isDev}
          themePreference={themePreference}
          onThemeChange={changeTheme}
        />
      </Suspense>
    );
  }
  if (isHome) {
    const displayName = isDev
      ? "Local workspace"
      : [user?.firstName, user?.lastName]
          .filter((value): value is string => Boolean(value))
          .join(" ")
          .trim() ||
        (typeof user?.email === "string" ? (user.email.split("@")[0] ?? "Archboard user") : "Archboard user");
    return (
      <Suspense fallback={routeLoadingFallback}>
        <HomeScreen
          projects={projects}
          sharedProjects={sharedProjects}
          projectListStatus={projectListStatus}
          refresh={refreshProjects}
          userName={displayName}
          userEmail={isDev ? "dev@localhost" : (user?.email ?? "")}
          remoteError={remoteError}
          getAccessToken={getAccessToken}
          isDev={isDev}
        />
      </Suspense>
    );
  }
  // Remote sync runs in the background. Cached projects render immediately,
  // so a slow or unavailable SQLite API cannot block an authenticated user.
  if (!loadedProject || loadedProject.id !== projectId) {
    if (hashedProjectRoute || (projectId && (isDev || user || shareToken))) {
      if (
        remoteProjectLoadingId !== projectId &&
        projectListStatus === "ready" &&
        (!projectId || failedProjectId === projectId)
      ) {
        return <ScreenStatus>Project not found.</ScreenStatus>;
      }
      return (
        <ScreenMessage>
          <span>Loading project…</span>
        </ScreenMessage>
      );
    }
    if (!isDev && !user && isRoot) {
      return (
        <ScreenMessage>
          <span>Preparing your trial workspace…</span>
        </ScreenMessage>
      );
    }
    return null;
  }
  if (sharedProjects.find((item) => item.id === loadedProject.id)?.sharedRole === "viewer") {
    return (
      <Suspense fallback={routeLoadingFallback}>
        <PresentationRoute project={loadedProject} showToolbar={false} />
      </Suspense>
    );
  }
  return (
    <Suspense fallback={routeLoadingFallback}>
      <EditorRoute
        key={loadedProject.id}
        project={loadedProject}
        getAccessToken={getAccessToken}
        syncProjectToRemote={syncProjectToRemote}
        onAclVersionChange={updateProjectAclVersion}
        isDev={isDev}
        isTrial={!user && !isDev}
        onSignIn={startAuth}
        userId={isShareGuest ? "" : isDev ? "dev-user" : (user?.id ?? "")}
        userName={
          isShareGuest
            ? ""
            : isDev
              ? "Local workspace"
              : [user?.firstName, user?.lastName]
                  .filter((value): value is string => Boolean(value))
                  .join(" ")
                  .trim() || (typeof user?.email === "string" ? (user.email.split("@")[0] ?? "Archboard user") : "")
        }
        userEmail={isShareGuest ? "" : isDev ? "dev@localhost" : (user?.email ?? "")}
        shareToken={shareToken}
        isShareGuest={isShareGuest}
      />
    </Suspense>
  );
}
export default App;

function AuthNotice({ title, message, children }: { title: string; message: string; children: ReactNode }) {
  return (
    <main className="auth-shell grid [min-height:100vh] [width:100%] [grid-template-columns:minmax(0,_1.15fr)_minmax(430px,_0.85fr)] [background:var(--color-ui-green-20)] max-[1050px]:[grid-template-columns:minmax(0,_1fr)_minmax(380px,_0.86fr)] max-[800px]:block dark:bg-(--surface-page) dark:text-(--text-primary)">
      <section className="flex [min-height:100vh] [width:100%] flex-col justify-center [padding:clamp(44px,_8vw,_116px)] [background:var(--color-ui-green-10)] max-[1050px]:[padding-inline:56px] max-[800px]:[min-height:46vh] max-[800px]:[padding:50px_26px_58px] max-[520px]:[min-height:51vh] max-[520px]:pt-9.5 dark:bg-(--surface-panel) dark:text-(--text-primary) [&_h2]:m-[0_0_22px] [&_h2]:tracking-[-3.8px] [&_h2]:text-ui-teal-970 [&_h2]:[font:700_clamp(42px,_4.3vw,_65px)_/_0.99_'Google_Sans',_sans-serif] max-[800px]:[&_h2]:[font-size:clamp(40px,_10vw,_56px)] max-[520px]:[&_h2]:tracking-[-2.6px] dark:[&_h2]:text-(--text-primary) [&_h2_em]:text-ui-teal-860 [&_h2_em]:[font-style:normal] [&_p]:m-0 [&_p]:max-w-100 [&_p]:text-ui-15 [&_p]:leading-[1.8] [&_p]:text-ui-slate-210 dark:[&_p]:text-(--text-secondary)">
        <BrandMark />
        <h1>{title}</h1>
        <p>{message}</p>
        <div className="mt-9 flex max-w-[520px] flex-wrap gap-2">{children}</div>
      </section>
    </main>
  );
}
