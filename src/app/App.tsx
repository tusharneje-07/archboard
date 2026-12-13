import { ReactFlowProvider } from "@xyflow/react";
import md5 from "md5";
import { useCallback, useEffect, useState } from "react";

import { Button } from "../components/ui/Button";
import { useAppAuth } from "../features/auth/useAppAuth";
import { edgeTypes, nodeTypes } from "../features/diagram/diagramNodeTypes";
import { connectionPointsFor, useCanvasWheelNavigation } from "../features/diagram/editorModel";
import type { Project } from "../features/diagram/types";
import { Editor } from "../features/editor/Editor";
import { LivePresentationView, PresentationView } from "../features/presentation/PresentationView";
import { listRemoteProjects, saveRemoteProject } from "../features/projects/project-api";
import { BrandMark, HomeScreen, PremiumAuthScreen, ProfileScreen } from "../features/projects/ProjectScreens";
import {
  clearLegacySharedProjectStorage,
  clearProjectStorage,
  closeActiveProject,
  compressProject,
  decompressProject,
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
  writeProjectSummaries,
} from "../features/projects/projectStorage";
import type { ProjectSummary } from "../features/projects/types";
import { readThemePreference, saveThemePreference } from "../features/themes/themePreference";
import type { ThemePreference } from "../features/themes/themePreference";

const presentationDependencies = {
  nodeTypes,
  edgeTypes,
  useCanvasWheelNavigation,
  connectionPointsFor,
};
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
  if (isDev) {
    setProjectStorageScope("dev-user");
  }
  const startAuth = () => {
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
      currentPath === "/callback" || currentPath === "/login"
        ? "/"
        : `${currentPath}${window.location.search}${window.location.hash}`;
    sessionStorage.setItem("archboard-post-auth-return", returnTo);
    if (profileHash) {
      sessionStorage.setItem("archboard-profile-hash", profileHash);
    }
    void signIn({ state: { returnTo } });
  };
  const [path, setPath] = useState(window.location.pathname);
  const [hash, setHash] = useState(window.location.hash);
  const [projects, setProjects] = useState<Array<ProjectSummary>>(() => {
    if (isDev) {
      return readProjectSummaries(false);
    }
    clearLegacySharedProjectStorage();
    return [];
  });
  const [projectListStatus, setProjectListStatus] = useState<"loading" | "ready">("loading");
  const [loadedProject, setLoadedProject] = useState<Project | null>(null);
  const normalizedEmail = typeof user?.email === "string" ? user.email.trim().toLowerCase() : "";
  const profileHash = isDev ? md5("dev@localhost") : normalizedEmail ? md5(normalizedEmail) : "";
  const redirectProfileId = path.match(/^\/([a-f0-9]{32})\/?$/)?.[1];
  const isAuthRoute = path === "/auth";
  const isRootRoute = path === "/";
  const [remoteError, setRemoteError] = useState("");
  const [authTimedOut, setAuthTimedOut] = useState(false);
  const [previousLoading, setPreviousLoading] = useState(isLoading);
  if (previousLoading !== isLoading) {
    setPreviousLoading(isLoading);
    if (!isLoading) {
      setAuthTimedOut(false);
    }
  }

  const [remotePresentation, setRemotePresentation] = useState<{
    id: string;
    project: Project | null;
    loading: boolean;
  }>({ id: "", project: null, loading: false });
  const [presentationAuthStatus, setPresentationAuthStatus] = useState<
    "authenticated" | "checking" | "idle" | "unauthenticated"
  >(
    !path.match(/^\/present\/([^/]+)\/?$/) || isDev
      ? "idle"
      : isLoading
        ? "checking"
        : user
          ? "authenticated"
          : "checking",
  );
  const [authInputs, setAuthInputs] = useState({ path, isLoading, isDev, user });
  if (
    authInputs.path !== path ||
    authInputs.isLoading !== isLoading ||
    authInputs.isDev !== isDev ||
    authInputs.user !== user
  ) {
    setAuthInputs({ path, isLoading, isDev, user });
    setPresentationAuthStatus(
      !path.match(/^\/present\/([^/]+)\/?$/) || isDev
        ? "idle"
        : isLoading
          ? "checking"
          : user
            ? "authenticated"
            : "checking",
    );
  }
  const [presentationInputs, setPresentationInputs] = useState({
    path,
    isLoading,
    isDev,
    user,
    presentationAuthStatus,
    getAccessToken,
  });
  if (
    presentationInputs.path !== path ||
    presentationInputs.isLoading !== isLoading ||
    presentationInputs.isDev !== isDev ||
    presentationInputs.user !== user ||
    presentationInputs.presentationAuthStatus !== presentationAuthStatus ||
    presentationInputs.getAccessToken !== getAccessToken
  ) {
    setPresentationInputs({ path, isLoading, isDev, user, presentationAuthStatus, getAccessToken });
    const id = path.match(/^\/present\/([^/]+)\/?$/)?.[1] ?? "";
    const loading = Boolean(id) && !isLoading && (isDev || Boolean(user) || presentationAuthStatus === "authenticated");
    setRemotePresentation({ id, project: null, loading });
  }

  const handleSignOut = useCallback(async () => {
    clearProjectStorage(user?.id ?? null);
    setProjectStorageScope(null);
    setProjects([]);
    setLoadedProject(null);
    signOut();
  }, [signOut, user?.id, setProjects, setLoadedProject]);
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
      return;
    }
    if (!isLoading && user && profileHash && redirectProfileId && redirectProfileId !== profileHash) {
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
    return () => window.clearTimeout(timeout);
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
    const routePresentationId = path.match(/^\/present\/([^/]+)\/?$/)?.[1] ?? null;
    if (!routePresentationId || isDev || isLoading || user) {
      return;
    }
    let cancelled = false;
    void getAccessToken({ forceRefresh: true })
      .then((token) => {
        if (!cancelled) {
          setPresentationAuthStatus(token ? "authenticated" : "unauthenticated");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPresentationAuthStatus("unauthenticated");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [path, isLoading, isDev, user, getAccessToken]);
  useEffect(() => {
    const routePresentationId = path.match(/^\/present\/([^/]+)\/?$/)?.[1] ?? null;
    const hasPresentationAuth = isDev || Boolean(user) || presentationAuthStatus === "authenticated";
    if (!routePresentationId || isLoading || !hasPresentationAuth) {
      return;
    }
    if (readProject(routePresentationId)) {
      return;
    }

    let cancelled = false;
    void listRemoteProjects(getAccessToken)
      .then((remote) => {
        if (cancelled) {
          return;
        }
        const summary = remote.projects.find((project) => project.id === routePresentationId);
        setRemotePresentation({
          id: routePresentationId,
          project: summary ? decompressProject(remoteProjectSummary(summary)) : null,
          loading: false,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setRemotePresentation({ id: routePresentationId, project: null, loading: false });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [path, isLoading, isDev, user, presentationAuthStatus, getAccessToken]);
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
  const projectId = hashedProjectRoute
    ? profileHash && hashedProjectRoute[1] === profileHash && routeProjectHash
      ? findProjectIdByRouteHash(routeProjectHash)
      : null
    : legacyProjectId;
  const presentationId = path.match(/^\/present\/([^/]+)\/?$/)?.[1];
  const livePresentationId = path.match(/^\/live\/presentation\/([^/]+)\/?$/)?.[1] ?? null;
  const profileId = !hashedProjectRoute ? path.match(/^\/([a-f0-9]{32})\/?$/)?.[1] : undefined;
  const isAuth = path === "/auth" || path === "/login";
  const isRoot = path === "/";
  const isProfilePage = path === "/profile";
  const isHome =
    (profileId !== null && profileId !== undefined) ||
    (!projectId &&
      !presentationId &&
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
    if (projectId) {
      const projectName =
        loadedProject?.name.trim() || projects.find((project) => project.id === projectId)?.name.trim() || "Project";
      document.title = `Archboard | ${projectName}`;
    }
  }, [isAuth, isHome, isProfilePage, isRoot, loadedProject?.name, path, profileId, projectId, projects]);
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
      <LivePresentationView
        shareId={livePresentationId}
        projectFromViewPayload={projectFromViewPayload}
        {...presentationDependencies}
      />
    );
  }
  if (/^\/view-archboard-dig\/?$/.test(path)) {
    const project = readViewProject(hash);
    return project ? (
      <ReactFlowProvider>
        <PresentationView
          project={project}
          showExit={false}
          showToolbar={project.presentation === true}
          {...presentationDependencies}
        />
      </ReactFlowProvider>
    ) : (
      <div className="presentation-missing">
        No uploaded diagram found. Send a PUT request to <code>/view-archboard-dig</code> with a JSON file and
        auth_token.
      </div>
    );
  }
  if (presentationId) {
    const localProject = readProject(presentationId);
    const project = localProject ?? (remotePresentation.id === presentationId ? remotePresentation.project : null);
    const hasPresentationAuth = isDev || Boolean(user) || presentationAuthStatus === "authenticated";
    const presentationAuthChecking = isLoading || (!isDev && !user && presentationAuthStatus !== "unauthenticated");
    if (
      presentationAuthChecking ||
      (hasPresentationAuth && !localProject && (remotePresentation.id !== presentationId || remotePresentation.loading))
    ) {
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
              <Button variant="bare" className="primary" type="button" onClick={() => startAuth()}>
                Sign in
              </Button>
            </div>
          </section>
        </main>
      );
    }
    return project ? (
      <ReactFlowProvider>
        <PresentationView project={project} {...presentationDependencies} />
      </ReactFlowProvider>
    ) : (
      <div className="presentation-missing">Project not found.</div>
    );
  }
  if (isLoading) {
    if (authTimedOut) {
      return (
        <main className="auth-shell grid [min-height:100vh] [width:100%] [grid-template-columns:minmax(0,_1.15fr)_minmax(430px,_0.85fr)] [background:#f8fbfa] max-[1050px]:[grid-template-columns:minmax(0,_1fr)_minmax(380px,_0.86fr)] max-[800px]:block">
          <section className="auth-card flex [min-height:100vh] [width:100%] flex-col justify-center [padding:clamp(44px,_8vw,_116px)] [background:#fbfdfc] max-[1050px]:[padding-inline:56px] max-[800px]:[min-height:46vh] max-[800px]:[padding:50px_26px_58px] max-[520px]:[min-height:51vh] max-[520px]:pt-9.5">
            <BrandMark />
            <h1>Login is taking too long</h1>
            <p>The callback may not have completed. Retry sign-in or clear this browser session and try again.</p>
            <div className="auth-actions mt-9 flex [max-width:520px] max-[520px]:[width:100%] max-[520px]:flex-wrap max-[520px]:gap-2">
              <Button variant="bare" type="button" className="primary" onClick={() => startAuth()}>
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
  if (!user && !isDev) {
    if (isRoot) {
      return <PremiumAuthScreen onStart={() => startAuth()} />;
    }
    if (isAuth || isHome || isProfilePage) {
      return <PremiumAuthScreen onStart={() => startAuth()} />;
    }
    return (
      <main className="auth-shell grid [min-height:100vh] [width:100%] [grid-template-columns:minmax(0,_1.15fr)_minmax(430px,_0.85fr)] [background:#f8fbfa] max-[1050px]:[grid-template-columns:minmax(0,_1fr)_minmax(380px,_0.86fr)] max-[800px]:block">
        <section className="auth-card flex [min-height:100vh] [width:100%] flex-col justify-center [padding:clamp(44px,_8vw,_116px)] [background:#fbfdfc] max-[1050px]:[padding-inline:56px] max-[800px]:[min-height:46vh] max-[800px]:[padding:50px_26px_58px] max-[520px]:[min-height:51vh] max-[520px]:pt-9.5">
          <BrandMark />
          <h1>Authentication required</h1>
          <p>Sign in to open this project.</p>
          <div className="auth-actions mt-9 flex [max-width:520px] max-[520px]:[width:100%] max-[520px]:flex-wrap max-[520px]:gap-2">
            <Button variant="bare" type="button" className="primary" onClick={() => startAuth()}>
              Sign in
            </Button>
          </div>
        </section>
      </main>
    );
  }
  if (isDev && (isRoot || isAuth)) {
    return (
      <HomeScreen
        projects={projects}
        projectListStatus={projectListStatus}
        refresh={() => setProjects(readProjectSummaries(false))}
        userName="Local workspace"
        userEmail="dev@localhost"
        remoteError={remoteError}
        getAccessToken={getAccessToken}
        isDev
      />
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
      <HomeScreen
        projects={projects}
        projectListStatus={projectListStatus}
        refresh={() => setProjects(readProjectSummaries(false))}
        userName={displayName}
        userEmail={isDev ? "dev@localhost" : (user?.email ?? "")}
        remoteError={remoteError}
        getAccessToken={getAccessToken}
        isDev={isDev}
      />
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
    return null;
  }
  return (
    <ReactFlowProvider>
      <Editor
        key={loadedProject.id}
        project={loadedProject}
        profileHash={profileHash}
        getAccessToken={getAccessToken}
        syncProjectToRemote={syncProjectToRemote}
      />
    </ReactFlowProvider>
  );
}
export default App;
