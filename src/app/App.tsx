import { ReactFlowProvider } from "@xyflow/react";
import md5 from "md5";
import { useCallback, useEffect, useState } from "react";
import { useAppAuth } from "../features/auth/useAppAuth";
import { edgeTypes, nodeTypes } from "../features/diagram/diagramNodes";
import { connectionPointsFor, useCanvasWheelNavigation } from "../features/diagram/editorModel";
import type { Project } from "../features/diagram/types";
import { Editor } from "../features/editor/Editor";
import { LivePresentationView, PresentationView } from "../features/presentation/PresentationView";
import { BrandMark, HomeScreen, PremiumAuthScreen, ProfileScreen } from "../features/projects/ProjectScreens";
import { listRemoteProjects, saveRemoteProject } from "../features/projects/project-api";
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

const presentationDependencies = {
  nodeTypes,
  edgeTypes,
  useCanvasWheelNavigation,
  connectionPointsFor,
};
function App() {
  const { isLoading, isDev, user, signIn, signOut, getAccessToken } = useAppAuth();
  if (isDev) setProjectStorageScope("dev-user");
  const startAuth = () => {
    // Start with a clean PKCE callback state. Keep only Archboard's own return-state keys.
    sessionStorage.removeItem("workos:code-verifier");
    sessionStorage.removeItem("workos_organization_id");
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith("workos-org-id:")) sessionStorage.removeItem(key);
    }
    const currentPath = window.location.pathname;
    const returnTo =
      currentPath === "/callback" || currentPath === "/login"
        ? "/"
        : `${currentPath}${window.location.search}${window.location.hash}`;
    sessionStorage.setItem("archboard-post-auth-return", returnTo);
    if (profileHash) sessionStorage.setItem("archboard-profile-hash", profileHash);
    void signIn({ state: { returnTo } });
  };
  const [path, setPath] = useState(window.location.pathname);
  const [hash, setHash] = useState(window.location.hash);
  const [projects, setProjects] = useState<ProjectSummary[]>(() => {
    if (isDev) return readProjectSummaries(false);
    clearLegacySharedProjectStorage();
    return [];
  });
  const [loadedProject, setLoadedProject] = useState<Project | null>(null);
  const normalizedEmail = typeof user?.email === "string" ? user.email.trim().toLowerCase() : "";
  const profileHash = isDev ? md5("dev@localhost") : normalizedEmail ? md5(normalizedEmail) : "";
  const redirectProfileId = path.match(/^\/([a-f0-9]{32})\/?$/)?.[1];
  const isAuthRoute = path === "/auth";
  const isRootRoute = path === "/";
  const [remoteError, setRemoteError] = useState("");
  const [authTimedOut, setAuthTimedOut] = useState(false);
  const [remotePresentation, setRemotePresentation] = useState<{
    id: string;
    project: Project | null;
    loading: boolean;
  }>({ id: "", project: null, loading: false });
  const handleSignOut = useCallback(async () => {
    clearProjectStorage(user?.id ?? null);
    setProjectStorageScope(null);
    setProjects([]);
    setLoadedProject(null);
    await signOut();
  }, [signOut, user?.id]);
  const syncProjectToRemote = useCallback(
    async (project: Project) => {
      if (!user && !isDev) return;
      await saveRemoteProject(getAccessToken, {
        ...compressProject(project),
        workspaceId: readWorkspaces().membership[project.id] ?? null,
      });
    },
    [getAccessToken, user, isDev],
  );

  useEffect(() => {
    if (isDev) return;
    if (window.location.pathname === "/callback") return;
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
  useEffect(() => {
    if (!isLoading) {
      setAuthTimedOut(false);
      return;
    }
    const timeout = window.setTimeout(() => setAuthTimedOut(true), 12_000);
    return () => window.clearTimeout(timeout);
  }, [isLoading]);

  useEffect(() => {
    setProjectStorageScope(isDev ? "dev-user" : (user?.id ?? null));
    if (isDev) {
      setProjects(readProjectSummaries(false));
      return;
    }
    if (!user) {
      setProjects([]);
      setLoadedProject(null);
    } else {
      setProjects([]);
      setLoadedProject(null);
    }
  }, [isDev, user?.id, user]);
  useEffect(() => {
    if (isLoading) return;
    if (!user && !isDev) {
      return;
    }
    let cancelled = false;
    const deadline = <T,>(promise: Promise<T>, timeoutMs = 12_000) =>
      Promise.race([
        promise,
        new Promise<T>((_, reject) => window.setTimeout(() => reject(new Error("Project sync timed out.")), timeoutMs)),
      ]);
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token) throw new Error("Authentication required: no WorkOS access token.");
        const remote = await deadline(listRemoteProjects(getAccessToken));
        if (cancelled) return;
        const summaries = remote.projects.map(remoteProjectSummary);
        writeProjectSummaries(summaries);
        setProjects(summaries);
        setRemoteError("");
      } catch {
        if (cancelled) return;
        setRemoteError("");
        setProjects(readProjectSummaries(false));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoading, user, isDev, getAccessToken]);
  useEffect(() => {
    const routePresentationId = path.match(/^\/present\/([^/]+)\/?$/)?.[1] ?? null;
    if (!routePresentationId || isLoading || (!user && !isDev)) {
      setRemotePresentation({ id: "", project: null, loading: false });
      return;
    }
    if (readProject(routePresentationId)) {
      setRemotePresentation({ id: routePresentationId, project: null, loading: false });
      return;
    }

    let cancelled = false;
    setRemotePresentation({ id: routePresentationId, project: null, loading: true });
    void listRemoteProjects(getAccessToken)
      .then((remote) => {
        if (cancelled) return;
        const summary = remote.projects.find((project) => project.id === routePresentationId);
        setRemotePresentation({
          id: routePresentationId,
          project: summary ? decompressProject(remoteProjectSummary(summary)) : null,
          loading: false,
        });
      })
      .catch(() => {
        if (!cancelled) setRemotePresentation({ id: routePresentationId, project: null, loading: false });
      });
    return () => {
      cancelled = true;
    };
  }, [path, isLoading, user, isDev, getAccessToken]);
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
    profileId != null ||
    (!projectId &&
      !presentationId &&
      !livePresentationId &&
      !hashedProjectRoute &&
      !isAuth &&
      !isRoot &&
      !isProfilePage &&
      !/^\/view-archboard-dig\/?$/.test(path));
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
      if (!isDev) navigate(profileHash ? `/${profileHash}` : "/");
      if (isDev) {
        void listRemoteProjects(getAccessToken)
          .then((remote) => {
            const summary = remote.projects.find((item) => item.id === projectId);
            if (!summary) return;
            const summaries = remote.projects.map(remoteProjectSummary);
            writeProjectSummaries(summaries);
            setProjects(summaries);
            const loaded = openProject(projectId);
            if (loaded) setLoadedProject(loaded);
          })
          .catch(() => {});
      }
      return;
    }
    setLoadedProject(project);
  }, [isHome, projectId, profileHash, isDev, getAccessToken]);
  if (livePresentationId)
    return (
      <LivePresentationView
        shareId={livePresentationId}
        projectFromViewPayload={projectFromViewPayload}
        {...presentationDependencies}
      />
    );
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
    if (
      isLoading ||
      (user && !localProject && (remotePresentation.id !== presentationId || remotePresentation.loading))
    ) {
      return (
        <div className="auth-loading">
          <span>Loading presentation…</span>
        </div>
      );
    }
    if (!user && !isDev) {
      return (
        <main className="auth-shell">
          <section className="auth-card">
            <BrandMark />
            <h1>Authentication required</h1>
            <p>Sign in to open this project.</p>
            <div className="auth-actions">
              <button className="primary" type="button" onClick={() => startAuth()}>
                Sign in
              </button>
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
    if (authTimedOut)
      return (
        <main className="auth-shell">
          <section className="auth-card">
            <BrandMark />
            <h1>Login is taking too long</h1>
            <p>The callback may not have completed. Retry sign-in or clear this browser session and try again.</p>
            <div className="auth-actions">
              <button type="button" className="primary" onClick={() => startAuth()}>
                Retry sign-in
              </button>
              <button
                type="button"
                onClick={() => {
                  for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
                    const key = sessionStorage.key(index);
                    if (key?.startsWith("workos") || key?.includes("authkit") || key === "archboard-post-auth-return")
                      sessionStorage.removeItem(key);
                  }
                  window.location.replace("/auth");
                }}
              >
                Reset login state
              </button>
            </div>
          </section>
        </main>
      );
    return (
      <div className="auth-loading">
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
      <main className="auth-shell">
        <section className="auth-card">
          <BrandMark />
          <h1>Authentication required</h1>
          <p>Sign in to open this project.</p>
          <div className="auth-actions">
            <button type="button" className="primary" onClick={() => startAuth()}>
              Sign in
            </button>
          </div>
        </section>
      </main>
    );
  }
  if (isDev && isRoot) {
    return (
      <HomeScreen
        projects={projects}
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
        <div className="auth-loading">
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
