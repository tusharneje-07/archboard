import { AuthKitProvider } from "@workos-inc/authkit-react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "../styles/styles.css";
import { ErrorBoundary } from "../components/AppErrorBoundary";
import { DevAuthProvider, ProdAuthBridge } from "../features/auth/useAppAuth";

const environment =
  (import.meta.env.ENVIRONMENT as string | undefined)?.trim().toLowerCase() === "dev" ? "dev" : "prod";
const clientId = (import.meta.env.ARCHBOARD_WORKOS_CLIENT_ID as string | undefined) || "";
const isLocal = ["localhost", "127.0.0.1"].includes(window.location.hostname);
const redirectUri = isLocal ? "http://localhost:5173/callback" : "https://archboard-iota.vercel.app/callback";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Root element not found.");

const root = createRoot(rootElement, {
  onCaughtError() {
    // Don't log exception messages or stacks: they can contain application data.
    console.error("[Archboard] A React error boundary caught an error.");
  },
});

root.render(
  <ErrorBoundary>
    {environment === "dev" ? (
      <DevAuthProvider>
        <App />
      </DevAuthProvider>
    ) : (
      <AuthKitProvider
        clientId={clientId}
        redirectUri={redirectUri}
        onRedirectCallback={({ state }) => {
          console.info("[Archboard auth] callback completed");
          const callbackState = state as { returnTo?: string } | undefined;
          const returnTo = callbackState?.returnTo || sessionStorage.getItem("archboard-post-auth-return") || "/";
          sessionStorage.removeItem("archboard-post-auth-return");
          const safeReturn =
            returnTo.startsWith("/") && !returnTo.startsWith("//") && returnTo !== "/callback" && returnTo !== "/login"
              ? returnTo
              : "/";
          const callbackHash = sessionStorage.getItem("archboard-profile-hash");
          const postAuthPath = callbackHash ? `/${callbackHash}` : safeReturn;
          sessionStorage.removeItem("archboard-profile-hash");
          window.history.replaceState({}, "", postAuthPath);
          window.dispatchEvent(new PopStateEvent("popstate"));
        }}
        refreshBufferInterval={0}
        onRefreshFailure={() => {
          // Keep the current route stable. The app's auth screen can offer sign-in
          // without creating a redirect loop when a refresh session is invalid.
        }}
      >
        <ProdAuthBridge>
          <App />
        </ProdAuthBridge>
      </AuthKitProvider>
    )}
  </ErrorBoundary>,
);
