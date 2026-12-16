import md5 from "md5";
import type { ComponentProps } from "react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "../components/ui/Button";
import { useAppAuth } from "../features/auth/useAppAuth";
import type { Project } from "../features/diagram/types";
import { BrandMark } from "../features/projects/BrandMark";
import { listRemoteProjects, saveRemoteProject } from "../features/projects/project-api";
import {
  clearLegacySharedProjectStorage,
  clearProjectStorage,
  closeActiveProject,
  compressProject,
  copyTrialProjectToUser,
  decompressProject,
  ensureTrialProject,
  findProjectIdByRouteHash,
  navigate,
  openProject,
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
  <div className="auth-loading grid [height:100vh] [width:100%] [place-items:center] text-center [font-size:16px] [color:#55727a] [background:#f5f7f7]">
    <span>Loading…</span>
  </div>
);
const PRESENTATION_PROJECT_LOAD_TIMEOUT_MS = 12_000;
const trialProjectReturnTo = `/project/${TRIAL_PROJECT_ID}?trial=1`;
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
  const [hash, setHash] = useState(window.location.hash);
  const [projects, setProjects] = useState<Array<ProjectSummary>>(() => {
    if (isDev) {
      setProjectStorageScope("dev-user");
      return readProjectSummaries(false);
    }
    clearLegacySharedProjectStorage();
    return [];
  });
  const [projectListStatus, setProjectListStatus] = useState<"loading" | "ready">("loading");
  const [loadedProject, setLoadedProject] = useState<Project | null>(null);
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
    const isTrialWorkspace = currentPath === "/" && !isDev && !user?.id;
    const returnTo =
      currentPath === "/callback" || currentPath === "/login"
        ? "/"
        : isTrialWorkspace
          ? trialProjectReturnTo
          : `${currentPath}${window.location.search}${window.location.hash}`;
    sessionStorage.setItem("archboard-post-auth-return", returnTo);
    if (profileHash) {
      sessionStorage.setItem("archboard-profile-hash", profileHash);
    } else {
      sessionStorage.removeItem("archboard-profile-hash");
    }
    void signIn({ state: { returnTo } });
  }, [isDev, profileHash, signIn, user?.id]);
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

  const handleSignOut = useCallback(async () => {
    clearProjectStorage(user?.id ?? null);
    setProjectStorageScope(null);
    setProjects([]);
    setLoadedProject(null);
    void signOut();
  }, [signOut, user?.id]);
  const syncProjectToRemote = useCallback(
    async (project: Project) => {
      if (!user && !isDev) {
        return;
      }
      await saveRemoteProject(getAccessToken, {
        ...compressProject(project),
        workspaceId: readWorkspaces().membership[project.id] ?? null,
      });
    },
    [getAccessToken, user, isDev],
  );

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
    setProjectStorageScope(isDev ? "dev-user" : (user?.id ?? null));
    if (isDev) {
      setProjects(readProjectSummaries(false));
      setProjectListStatus("loading");
      return;
    }
    if (!user) {
      setProjects([]);
      setProjectListStatus("ready");
      setLoadedProject(null);
    } else {
      setProjects(readProjectSummaries(false));
      setProjectListStatus("loading");
      setLoadedProject(null);
    }
  }, [isDev, user?.id, user]);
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
    if (!user && !isDev) {
      return;
    }
    let cancelled = false;
    const deadline = <T,>(promise: Promise<T>, timeoutMs = 12_000) =>
      Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          window.setTimeout(() => reject(new Error("Project sync timed out.")), timeoutMs);
        }),
      ]);
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token) {
          throw new Error("Authentication required: no WorkOS access token.");
        }
        const remote = await deadline(listRemoteProjects(getAccessToken));
        if (cancelled) {
          return;
        }
        const summaries = remote.projects.map(remoteProjectSummary);
        writeProjectSummaries(summaries);
        setProjects(summaries);
        setRemoteError("");
      } catch {
        if (cancelled) {
          return;
        }
        setRemoteError("");
        setProjects(readProjectSummaries(false));
      } finally {
        if (!cancelled) {
          setProjectListStatus("ready");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoading, user, isDev, getAccessToken]);
  useEffect(() => {
    if (!presentationId || isDev || isLoading || user || isLocalTrialPresentation) {
      return;
    }
    let cancelled = false;
    void getAccessToken({ forceRefresh: true })
      .then((token) => {
        if (!cancelled) {
          setPresentationAuthResult({
            key: presentationId,
            status: token ? "authenticated" : "unauthenticated",
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPresentationAuthResult({ key: presentationId, status: "unauthenticated" });
        }
      });
    return () => {
      cancelled = true;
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

    let cancelled = false;
    let timeout: number | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeout = window.setTimeout(
        () => reject(new Error("Loading this project took too long. Check your connection and try again.")),
        PRESENTATION_PROJECT_LOAD_TIMEOUT_MS,
      );
    });
    void Promise.race([listRemoteProjects(getAccessToken), timeoutPromise])
      .then((remote) => {
        if (cancelled) {
          return;
        }
        const summary = remote.projects.find((project) => project.id === presentationId);
        setRemotePresentationError(null);
        setRemotePresentation({
          id: presentationId,
          project: summary ? decompressProject(remoteProjectSummary(summary)) : null,
        });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setRemotePresentation({ id: presentationId, project: null });
          setRemotePresentationError({
            id: presentationId,
            message: error instanceof Error ? error.message : "Could not load this project.",
          });
        }
      })
      .finally(() => {
        if (timeout !== undefined) {
          window.clearTimeout(timeout);
        }
      });
    return () => {
      cancelled = true;
      if (timeout !== undefined) {
        window.clearTimeout(timeout);
      }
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
    () => (routeProjectHash ? findProjectIdByRouteHash(routeProjectHash) : null),
    [routeProjectHash],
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
      closeActiveProject();
      setLoadedProject(null);
      setProjects(readProjectSummaries(false));
      return;
    }
    if (!projectId) {
      setLoadedProject(null);
      return;
    }
    const project = openProject(projectId);
    if (!project) {
      if (!isDev) {
        navigate(profileHash ? `/${profileHash}` : "/");
      }
      if (isDev) {
        void listRemoteProjects(getAccessToken)
          .then((remote) => {
            const summary = remote.projects.find((item) => item.id === projectId);
            if (!summary) {
              return;
            }
            const summaries = remote.projects.map(remoteProjectSummary);
            writeProjectSummaries(summaries);
            setProjects(summaries);
            const loaded = openProject(projectId);
            if (loaded) {
              setLoadedProject(loaded);
            }
          })
          .catch(() => {});
      }
      return;
    }
    setLoadedProject(project);
  }, [isHome, projectId, profileHash, isDev, getAccessToken]);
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
      <div className="presentation-missing">
        No uploaded diagram found. Send a PUT request to <code>/view-archboard-dig</code> with a JSON file and
        auth_token.
      </div>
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
        <div className="auth-loading grid [height:100vh] [width:100%] [place-items:center] text-center [font-size:16px] [color:#55727a] [background:#f5f7f7]">
          <span>Loading presentation…</span>
        </div>
      );
    }
    if (!hasPresentationAuth) {
      return (
        <main className="auth-shell grid [min-height:100vh] [width:100%] [grid-template-columns:minmax(0,_1.15fr)_minmax(430px,_0.85fr)] [background:#f8fbfa] max-[1050px]:[grid-template-columns:minmax(0,_1fr)_minmax(380px,_0.86fr)] max-[800px]:block">
          <section className="auth-card flex [min-height:100vh] [width:100%] flex-col justify-center [padding:clamp(44px,_8vw,_116px)] [background:#fbfdfc] max-[1050px]:[padding-inline:56px] max-[800px]:[min-height:46vh] max-[800px]:[padding:50px_26px_58px] max-[520px]:[min-height:51vh] max-[520px]:pt-9.5">
            <BrandMark />
            <h1>Authentication required</h1>
            <p>Sign in to open this project.</p>
            <div className="auth-actions mt-9 flex [max-width:520px] max-[520px]:[width:100%] max-[520px]:flex-wrap max-[520px]:gap-2">
              <Button variant="bare" className="primary" type="button" onClick={startAuth}>
                Sign in
              </Button>
            </div>
          </section>
        </main>
      );
    }
    return project ? (
      <Suspense fallback={routeLoadingFallback}>
        <PresentationRoute project={project} />
      </Suspense>
    ) : remotePresentationError?.id === presentationId ? (
      <div className="presentation-missing">{remotePresentationError.message}</div>
    ) : (
      <div className="presentation-missing">Project not found.</div>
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
        <main className="auth-shell grid [min-height:100vh] [width:100%] [grid-template-columns:minmax(0,_1.15fr)_minmax(430px,_0.85fr)] [background:#f8fbfa] max-[1050px]:[grid-template-columns:minmax(0,_1fr)_minmax(380px,_0.86fr)] max-[800px]:block">
          <section className="auth-card flex [min-height:100vh] [width:100%] flex-col justify-center [padding:clamp(44px,_8vw,_116px)] [background:#fbfdfc] max-[1050px]:[padding-inline:56px] max-[800px]:[min-height:46vh] max-[800px]:[padding:50px_26px_58px] max-[520px]:[min-height:51vh] max-[520px]:pt-9.5">
            <BrandMark />
            <h1>Login is taking too long</h1>
            <p>The callback may not have completed. Retry sign-in or clear this browser session and try again.</p>
            <div className="auth-actions mt-9 flex [max-width:520px] max-[520px]:[width:100%] max-[520px]:flex-wrap max-[520px]:gap-2">
              <Button variant="bare" type="button" className="primary" onClick={startAuth}>
                Retry sign-in
              </Button>
              <Button
                variant="bare"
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
            </div>
          </section>
        </main>
      );
    }
    return (
      <div className="auth-loading grid [height:100vh] [width:100%] [place-items:center] text-center [font-size:16px] [color:#55727a] [background:#f5f7f7]">
        <span>Checking Your Workspace...</span>
      </div>
    );
  }
  if (!user && !isDev && !isRoot) {
    if (isAuth || isHome || isProfilePage) {
      return (
        <Suspense fallback={routeLoadingFallback}>
          <PremiumAuthScreen onStart={startAuth} />
        </Suspense>
      );
    }
    return (
      <main className="auth-shell grid [min-height:100vh] [width:100%] [grid-template-columns:minmax(0,_1.15fr)_minmax(430px,_0.85fr)] [background:#f8fbfa] max-[1050px]:[grid-template-columns:minmax(0,_1fr)_minmax(380px,_0.86fr)] max-[800px]:block">
        <section className="auth-card flex [min-height:100vh] [width:100%] flex-col justify-center [padding:clamp(44px,_8vw,_116px)] [background:#fbfdfc] max-[1050px]:[padding-inline:56px] max-[800px]:[min-height:46vh] max-[800px]:[padding:50px_26px_58px] max-[520px]:[min-height:51vh] max-[520px]:pt-9.5">
          <BrandMark />
          <h1>Authentication required</h1>
          <p>Sign in to open this project.</p>
          <div className="auth-actions mt-9 flex [max-width:520px] max-[520px]:[width:100%] max-[520px]:flex-wrap max-[520px]:gap-2">
            <Button variant="bare" type="button" className="primary" onClick={startAuth}>
              Sign in
            </Button>
          </div>
        </section>
      </main>
    );
  }
  if (isDev && (isRoot || isAuth)) {
    return (
      <Suspense fallback={routeLoadingFallback}>
        <HomeScreen
          projects={projects}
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
    if (isDev && projectId) {
      return (
        <div className="auth-loading grid [height:100vh] [width:100%] [place-items:center] text-center [font-size:16px] [color:#55727a] [background:#f5f7f7]">
          <span>Loading local project…</span>
        </div>
      );
    }
    if (!isDev && !user && isRoot) {
      return (
        <div className="auth-loading grid [height:100vh] [width:100%] [place-items:center] text-center [font-size:16px] [color:#55727a] [background:#f5f7f7]">
          <span>Preparing your trial workspace…</span>
        </div>
      );
    }
    return null;
  }
  return (
    <Suspense fallback={routeLoadingFallback}>
      <EditorRoute
        key={loadedProject.id}
        project={loadedProject}
        getAccessToken={getAccessToken}
        syncProjectToRemote={syncProjectToRemote}
        isTrial={!user && !isDev}
        onSignIn={startAuth}
      />
    </Suspense>
  );
}
export default App;
