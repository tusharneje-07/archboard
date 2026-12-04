const credentialKey = "archboard-chatgpt-plan-credential";
const registrationKey = "archboard-chatgpt-plan-registration";
const hostIdKey = "archboard-chatgpt-plan-host-id";
const authMethodKey = "archboard-openai-auth-method";
const authorizeEndpoint = "https://auth.openai.com/api/accounts/authorize";
const tokenEndpoint = "https://auth.openai.com/api/accounts/oauth/token";
const resource = "https://api.openai.com/v1";
const requiredScope = "chatgpt.tokens.use.direct";
const requestedScope = `openid profile email offline_access resource.invoke ${requiredScope}`;
// OpenAI pins the ChatGPT sign-in redirect to 127.0.0.1 with this path; only
// the port may vary between attempts.
export const defaultChatGPTSignInRedirect = "http://127.0.0.1:1456/auth/callback";

type Registration = { clientId: string; email?: string };
type Credential = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  clientId: string;
  scopes: string[];
  email?: string;
};
type PendingLogin = {
  clientId: string;
  redirectUri: string;
  state: string;
  verifier: string;
  nonce: string;
};

const encodeBase64Url = (value: Uint8Array) => {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

function randomValue(size = 32) {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(size)));
}

function readJson<T>(key: string): T | null {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
}

function readCredential() {
  return readJson<Credential>(credentialKey);
}

function readPending() {
  try {
    return JSON.parse(sessionStorage.getItem(`${credentialKey}-pending`) ?? "null") as PendingLogin | null;
  } catch {
    return null;
  }
}

function emailFromIdToken(idToken: string) {
  try {
    const payload = idToken.split(".")[1];
    if (!payload) return "";
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4))) as { email?: unknown };
    return typeof json.email === "string" ? json.email : "";
  } catch {
    return "";
  }
}

function readRegistration() {
  return readJson<Registration>(registrationKey);
}

function saveCredential(credential: Credential) {
  writeJson(credentialKey, credential);
  writeJson(registrationKey, {
    clientId: credential.clientId,
    ...(credential.email ? { email: credential.email } : {}),
  });
}

async function postToken(body: URLSearchParams) {
  const response = await fetch(tokenEndpoint, {
    method: "POST",
    credentials: "omit",
    headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`ChatGPT sign-in failed (${response.status}). ${detail.slice(0, 240)}`);
  }
  return (await response.json()) as Record<string, unknown>;
}

function stringField(value: unknown, name: string) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`OpenAI returned an invalid ${name}.`);
  return value;
}

function scopesFrom(value: unknown, fallback: string[] = []) {
  const scopes = typeof value === "string" ? value.trim().split(/\s+/).filter(Boolean) : fallback;
  if (!scopes.includes(requiredScope))
    throw new Error("ChatGPT plan access was not granted. Please approve the requested permission and try again.");
  return scopes;
}

function registrationHostId() {
  let id = "";
  try {
    id = localStorage.getItem(hostIdKey) ?? "";
  } catch {
    /* checked below */
  }
  if (id) return id.startsWith("urn:uuid:") ? id : `urn:uuid:${id}`;
  const uuid = crypto.randomUUID?.();
  if (!uuid)
    throw new Error("This browser can't create a secure ChatGPT sign-in. Use a secure connection and try again.");
  const hostId = `urn:uuid:${uuid}`;
  try {
    localStorage.setItem(hostIdKey, hostId);
  } catch {
    throw new Error("This browser can't save the ChatGPT sign-in identity. Check browser storage settings.");
  }
  return hostId;
}

export async function beginChatGPTSignIn(redirectUri = defaultChatGPTSignInRedirect) {
  if (!crypto.subtle || !globalThis.isSecureContext) {
    throw new Error("Sign in with ChatGPT requires HTTPS or localhost.");
  }
  if (!/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/.test(redirectUri)) {
    throw new Error(`ChatGPT sign-in needs a 127.0.0.1 callback, received ${redirectUri}.`);
  }
  const clientId = "dynamic_agent_client";
  const verifier = randomValue(64);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = encodeBase64Url(new Uint8Array(digest));
  const state = randomValue();
  const nonce = randomValue();
  const pending: PendingLogin = { clientId, redirectUri, state, verifier, nonce };
  try {
    sessionStorage.setItem(`${credentialKey}-pending`, JSON.stringify(pending));
  } catch {
    throw new Error("This browser can't save the temporary sign-in state. Check browser storage settings.");
  }

  const params = new URLSearchParams({
    client_id: clientId,
    ext_agent_host_id: registrationHostId(),
    response_type: "code",
    redirect_uri: redirectUri,
    resource,
    scope: requestedScope,
    state,
    nonce,
    code_challenge_method: "S256",
    code_challenge: challenge,
  });
  params.set("agent_name_hint", "Archboard");
  return { authorizationUrl: `${authorizeEndpoint}?${params}`, redirectUri };
}

export async function completeChatGPTSignIn(callbackUrl: string) {
  const pending = readPending();
  if (!pending) throw new Error("This sign-in attempt expired. Start again from Settings → Assistant.");

  let callback: URL;
  try {
    callback = new URL(callbackUrl.trim());
  } catch {
    throw new Error("Paste the full redirect URL from the sign-in tab.");
  }
  const expected = new URL(pending.redirectUri);
  if (callback.origin !== expected.origin || callback.pathname !== expected.pathname) {
    throw new Error(`The sign-in redirect URL must begin with ${pending.redirectUri}`);
  }
  if (callback.searchParams.get("state") !== pending.state)
    throw new Error("The sign-in response didn't match this attempt. Start again.");
  const oauthError = callback.searchParams.get("error");
  if (oauthError) {
    const description = callback.searchParams.get("error_description");
    throw new Error(`ChatGPT sign-in was not completed: ${oauthError}${description ? ` — ${description}` : ""}`);
  }
  const code = callback.searchParams.get("code");
  if (!code) throw new Error("The redirect URL is missing its authorization code.");
  const returnedClientId = callback.searchParams.get("client_id");
  const clientId = returnedClientId || pending.clientId;
  if (pending.clientId === "dynamic_agent_client" && !returnedClientId) {
    throw new Error("OpenAI didn't return the new app registration. Start sign-in again.");
  }

  try {
    const token = await postToken(
      new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        code,
        code_verifier: pending.verifier,
        redirect_uri: pending.redirectUri,
        resource,
      }),
    );
    const scopes = scopesFrom(token.scope);
    const idToken = stringField(token.id_token, "ID token");
    const accessToken = stringField(token.access_token, "access token");
    const refreshToken = stringField(token.refresh_token, "refresh token");
    const expiresIn = Number(token.expires_in);
    if (!Number.isFinite(expiresIn) || expiresIn <= 0) throw new Error("OpenAI returned an invalid token expiration.");
    const previous = readRegistration();
    const email = emailFromIdToken(idToken) || previous?.email;
    saveCredential({
      accessToken,
      refreshToken,
      expiresAt: Date.now() + expiresIn * 1000 - 180_000,
      clientId,
      scopes,
      ...(email === undefined ? {} : { email }),
    });
    localStorage.setItem(authMethodKey, "chatgpt");
    return { connected: true, email: email ?? "" };
  } finally {
    sessionStorage.removeItem(`${credentialKey}-pending`);
  }
}

export async function chatGPTAccessToken() {
  const credential = readCredential();
  if (!credential) return "";
  if (credential.expiresAt > Date.now()) return credential.accessToken;

  const token = await postToken(
    new URLSearchParams({
      grant_type: "refresh_token",
      client_id: credential.clientId,
      refresh_token: credential.refreshToken,
      resource,
    }),
  );
  const scopes = scopesFrom(token.scope, credential.scopes);
  const accessToken = stringField(token.access_token, "access token");
  const refreshToken = typeof token.refresh_token === "string" ? token.refresh_token : credential.refreshToken;
  const expiresIn = Number(token.expires_in);
  if (!Number.isFinite(expiresIn) || expiresIn <= 0) throw new Error("OpenAI returned an invalid token expiration.");
  const refreshed = {
    ...credential,
    accessToken,
    refreshToken,
    scopes,
    expiresAt: Date.now() + expiresIn * 1000 - 180_000,
  };
  saveCredential(refreshed);
  return accessToken;
}

export function chatGPTConnection() {
  const credential = readCredential();
  return { connected: Boolean(credential), email: credential?.email ?? "" };
}

export function openAIAuthMethod(): "api_key" | "chatgpt" {
  try {
    return localStorage.getItem(authMethodKey) === "chatgpt" ? "chatgpt" : "api_key";
  } catch {
    return "api_key";
  }
}

export function chooseOpenAIAuthMethod(method: "api_key" | "chatgpt") {
  try {
    localStorage.setItem(authMethodKey, method);
    return true;
  } catch {
    return false;
  }
}

export function disconnectChatGPT() {
  try {
    localStorage.removeItem(credentialKey);
    sessionStorage.removeItem(`${credentialKey}-pending`);
    localStorage.setItem(authMethodKey, "api_key");
    return true;
  } catch {
    return false;
  }
}

export async function chatGPTModelIds() {
  const token = await chatGPTAccessToken();
  if (!token) throw new Error("Sign in with ChatGPT to see the models available to your account.");
  const response = await fetch(`${resource}/models`, {
    headers: { authorization: `Bearer ${token}` },
    credentials: "omit",
  });
  if (!response.ok) throw new Error(`Couldn't load ChatGPT models (${response.status}).`);
  const data = (await response.json()) as { models?: Array<{ slug?: unknown; visibility?: unknown }> };
  const accountModels = new Set(
    (data.models ?? [])
      .filter((model) => model.visibility === "list" && typeof model.slug === "string")
      .map((model) => model.slug as string),
  );
  return accountModels;
}
