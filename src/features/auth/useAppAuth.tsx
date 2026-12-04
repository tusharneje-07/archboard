import { useAuth as useWorkOSAuth } from "@workos-inc/authkit-react";
import { createContext, useContext } from "react";

type AppAuth = {
  isLoading: boolean;
  isDev: boolean;
  user: null | { id: string; email: string; firstName?: string | null; lastName?: string | null };
  signIn: (options?: { state?: unknown }) => void;
  signOut: () => void;
  getAccessToken: () => Promise<string | null>;
};

const anonymousAuth: AppAuth = {
  isLoading: false,
  isDev: true,
  user: null,
  signIn: () => {},
  signOut: () => {},
  getAccessToken: async () => "dev-token",
};

const AppAuthContext = createContext<AppAuth>(anonymousAuth);

export function useAppAuth() {
  return useContext(AppAuthContext);
}

export function DevAuthProvider({ children }: { children: React.ReactNode }) {
  return <AppAuthContext.Provider value={anonymousAuth}>{children}</AppAuthContext.Provider>;
}

export function ProdAuthBridge({ children }: { children: React.ReactNode }) {
  const workOSAuth = useWorkOSAuth();
  const value: AppAuth = { ...workOSAuth, isDev: false };
  return <AppAuthContext.Provider value={value}>{children}</AppAuthContext.Provider>;
}
