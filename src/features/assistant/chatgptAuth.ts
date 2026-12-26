import { Data, Effect, Schema } from "effect";

import { CHATGPT_PLAN_DISABLED_MESSAGE, CHATGPT_PLAN_USAGE_ENABLED } from "./assistant.constants";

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

const registrationSchema = Schema.Struct({ clientId: Schema.String, email: Schema.optional(Schema.String) });
const credentialSchema = Schema.Struct({
  ...registrationSchema.fields,
  accessToken: Schema.String,
  refreshToken: Schema.String,
  expiresAt: Schema.Finite,
  scopes: Schema.mutable(Schema.Array(Schema.String)),
});
const pendingLoginSchema = Schema.Struct({
  clientId: Schema.String,
  redirectUri: Schema.String,
  state: Schema.String,
  verifier: Schema.String,
  nonce: Schema.String,
});
type Credential = typeof credentialSchema.Type;
type PendingLogin = typeof pendingLoginSchema.Type;
const tokenSchema = Schema.Struct({
  scope: Schema.optional(Schema.String),
  id_token: Schema.optional(Schema.String),
  access_token: Schema.String,
  refresh_token: Schema.optional(Schema.String),
  expires_in: Schema.Union([Schema.String, Schema.Finite]),
});
class ChatGPTError extends Data.TaggedError("ChatGPTError")<{ message: string; cause?: unknown }> {}
function authFailure(cause: unknown) {
  return cause instanceof ChatGPTError
    ? cause
    : new ChatGPTError({ message: cause instanceof Error ? cause.message : "ChatGPT sign-in failed.", cause });
}
function responseData<T>(response: Response, schema: Schema.Decoder<T>) {
  return Effect.gen(function* () {
    const data: unknown = yield* Effect.tryPromise({ try: () => response.json(), catch: authFailure });
    return yield* Schema.decodeUnknownEffect(schema)(data).pipe(Effect.mapError(authFailure));
  }).pipe(Effect.withSpan("chatgpt.readResponse"));
}

function assertChatGPTPlanUsageAvailable() {
  if (!CHATGPT_PLAN_USAGE_ENABLED) {
    throw new ChatGPTError({ message: CHATGPT_PLAN_DISABLED_MESSAGE });
  }
}

const encodeBase64Url = (value: Uint8Array) => {
  let binary = "";
  for (const byte of value) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

function randomValue(size = 32) {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(size)));
}

function readJson<T>(key: string, schema: Schema.Decoder<T>): T | null {
  try {
    const value = localStorage.getItem(key);
    return value ? Schema.decodeUnknownSync(schema)(JSON.parse(value)) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
}

function readCredential() {
  return readJson(credentialKey, credentialSchema);
}

function readPending() {
  try {
    return Schema.decodeUnknownSync(Schema.NullOr(pendingLoginSchema))(
      JSON.parse(sessionStorage.getItem(`${credentialKey}-pending`) ?? "null"),
    );
  } catch {
    return null;
  }
}

function emailFromIdToken(idToken: string) {
  try {
    const payload = idToken.split(".")[1];
    if (!payload) {
      return "";
    }
    const normalized = payload.replaceAll("-", "+").replaceAll("_", "/");
    const json = Schema.decodeUnknownSync(Schema.Struct({ email: Schema.Unknown }))(
      JSON.parse(atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4))),
    );
    return typeof json.email === "string" ? json.email : "";
  } catch {
    return "";
  }
}

function readRegistration() {
  return readJson(registrationKey, registrationSchema);
}

function saveCredential(credential: Credential) {
  writeJson(credentialKey, credential);
  const registration = { clientId: credential.clientId, email: credential.email };
  writeJson(registrationKey, registration);
}

function postToken(body: URLSearchParams) {
  return Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      try: (signal) =>
        fetch(tokenEndpoint, {
          signal,
          method: "POST",
          credentials: "omit",
          headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
          body,
        }),
      catch: authFailure,
    }).pipe(Effect.withSpan("chatgpt.exchangeToken"));
    if (!response.ok) {
      const detail = yield* Effect.tryPromise({ try: () => response.text(), catch: authFailure })
        .pipe(Effect.withSpan("chatgpt.readError"))
        .pipe(Effect.catch(() => Effect.succeed("")));
      return yield* new ChatGPTError({
        message: `ChatGPT sign-in failed (${response.status}). ${detail.slice(0, 240)}`,
      });
    }
    return yield* responseData(response, tokenSchema);
  })
    .pipe(Effect.catchDefect((cause) => Effect.fail(authFailure(cause))))
    .pipe(Effect.withSpan("chatgpt.postToken"));
}

function stringField(value: unknown, name: string) {
  if (typeof value !== "string" || !value.trim()) {
    throw new ChatGPTError({ message: `OpenAI returned an invalid ${name}.` });
  }
  return value;
}

function scopesFrom(value: unknown, fallback: Array<string> = []) {
  const scopes = typeof value === "string" ? value.trim().split(/\s+/).filter(Boolean) : fallback;
  if (!scopes.includes(requiredScope)) {
    throw new ChatGPTError({
      message: "ChatGPT plan access was not granted. Please approve the requested permission and try again.",
    });
  }
  return scopes;
}

function registrationHostId() {
  let id = "";
  try {
    id = localStorage.getItem(hostIdKey) ?? "";
  } catch {
    /* checked below */
  }
  if (id) {
    return id.startsWith("urn:uuid:") ? id : `urn:uuid:${id}`;
  }
  const uuid = crypto.randomUUID?.();
  if (!uuid) {
    throw new ChatGPTError({
      message: "This browser can't create a secure ChatGPT sign-in. Use a secure connection and try again.",
    });
  }
  const hostId = `urn:uuid:${uuid}`;
  try {
    localStorage.setItem(hostIdKey, hostId);
  } catch {
    throw new ChatGPTError({
      message: "This browser can't save the ChatGPT sign-in identity. Check browser storage settings.",
    });
  }
  return hostId;
}

export function beginChatGPTSignIn(redirectUri = defaultChatGPTSignInRedirect) {
  return Effect.gen(function* () {
    assertChatGPTPlanUsageAvailable();
    if (!crypto.subtle || !globalThis.isSecureContext) {
      return yield* new ChatGPTError({ message: "Sign in with ChatGPT requires HTTPS or localhost." });
    }
    if (!/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/.test(redirectUri)) {
      return yield* new ChatGPTError({
        message: `ChatGPT sign-in needs a 127.0.0.1 callback, received ${redirectUri}.`,
      });
    }
    const clientId = "dynamic_agent_client";
    const verifier = randomValue(64);
    const digest = yield* Effect.tryPromise({
      try: () => crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
      catch: authFailure,
    }).pipe(Effect.withSpan("chatgpt.challenge"));
    const challenge = encodeBase64Url(new Uint8Array(digest));
    const state = randomValue();
    const nonce = randomValue();
    const pending: PendingLogin = { clientId, redirectUri, state, verifier, nonce };
    try {
      sessionStorage.setItem(`${credentialKey}-pending`, JSON.stringify(pending));
    } catch {
      return yield* new ChatGPTError({
        message: "This browser can't save the temporary sign-in state. Check browser storage settings.",
      });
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
  })
    .pipe(Effect.catchDefect((cause) => Effect.fail(authFailure(cause))))
    .pipe(Effect.withSpan("chatgpt.beginChatGPTSignIn"));
}

export function completeChatGPTSignIn(callbackUrl: string) {
  return Effect.gen(function* () {
    assertChatGPTPlanUsageAvailable();
    const pending = readPending();
    if (!pending) {
      return yield* new ChatGPTError({
        message: "This sign-in attempt expired. Start again from Settings → Assistant.",
      });
    }

    let callback: URL;
    try {
      callback = new URL(callbackUrl.trim());
    } catch {
      return yield* new ChatGPTError({ message: "Paste the full redirect URL from the sign-in tab." });
    }
    const expected = new URL(pending.redirectUri);
    if (callback.origin !== expected.origin || callback.pathname !== expected.pathname) {
      return yield* new ChatGPTError({ message: `The sign-in redirect URL must begin with ${pending.redirectUri}` });
    }
    if (callback.searchParams.get("state") !== pending.state) {
      return yield* new ChatGPTError({ message: "The sign-in response didn't match this attempt. Start again." });
    }
    const oauthError = callback.searchParams.get("error");
    if (oauthError) {
      const description = callback.searchParams.get("error_description");
      return yield* new ChatGPTError({
        message: `ChatGPT sign-in was not completed: ${oauthError}${description ? ` — ${description}` : ""}`,
      });
    }
    const code = callback.searchParams.get("code");
    if (!code) {
      return yield* new ChatGPTError({ message: "The redirect URL is missing its authorization code." });
    }
    const returnedClientId = callback.searchParams.get("client_id");
    const clientId = returnedClientId || pending.clientId;
    if (pending.clientId === "dynamic_agent_client" && !returnedClientId) {
      return yield* new ChatGPTError({
        message: "OpenAI didn't return the new app registration. Start sign-in again.",
      });
    }

    return yield* Effect.gen(function* () {
      const token = yield* postToken(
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
      if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
        return yield* new ChatGPTError({ message: "OpenAI returned an invalid token expiration." });
      }
      const previous = readRegistration();
      const email = emailFromIdToken(idToken) || previous?.email;
      const credential: Credential = {
        accessToken,
        refreshToken,
        expiresAt: Date.now() + expiresIn * 1000 - 180_000,
        clientId,
        scopes,
        email,
      };
      saveCredential(credential);
      localStorage.setItem(authMethodKey, "chatgpt");
      return { connected: true, email: email ?? "" };
    }).pipe(Effect.ensuring(Effect.sync(() => sessionStorage.removeItem(`${credentialKey}-pending`))));
  })
    .pipe(Effect.catchDefect((cause) => Effect.fail(authFailure(cause))))
    .pipe(Effect.withSpan("chatgpt.completeChatGPTSignIn"));
}

export function chatGPTAccessToken() {
  return Effect.gen(function* () {
    assertChatGPTPlanUsageAvailable();
    const credential = readCredential();
    if (!credential) {
      return "";
    }
    if (credential.expiresAt > Date.now()) {
      return credential.accessToken;
    }

    const token = yield* postToken(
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
    if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
      return yield* new ChatGPTError({ message: "OpenAI returned an invalid token expiration." });
    }
    const refreshed = {
      ...credential,
      accessToken,
      refreshToken,
      scopes,
      expiresAt: Date.now() + expiresIn * 1000 - 180_000,
    };
    saveCredential(refreshed);
    return accessToken;
  })
    .pipe(Effect.catchDefect((cause) => Effect.fail(authFailure(cause))))
    .pipe(Effect.withSpan("chatgpt.chatGPTAccessToken"));
}

export function chatGPTConnection() {
  if (!CHATGPT_PLAN_USAGE_ENABLED) {
    return { connected: false, email: "" };
  }
  const credential = readCredential();
  return { connected: Boolean(credential), email: credential?.email ?? "" };
}

export function openAIAuthMethod(): "api_key" | "chatgpt" {
  if (!CHATGPT_PLAN_USAGE_ENABLED) {
    return "api_key";
  }
  try {
    return localStorage.getItem(authMethodKey) === "chatgpt" ? "chatgpt" : "api_key";
  } catch {
    return "api_key";
  }
}

export function chooseOpenAIAuthMethod(method: "api_key" | "chatgpt") {
  if (method === "chatgpt" && !CHATGPT_PLAN_USAGE_ENABLED) {
    return false;
  }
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

export function chatGPTModelIds() {
  return Effect.gen(function* () {
    const token = yield* chatGPTAccessToken();
    if (!token) {
      return yield* new ChatGPTError({ message: "Sign in with ChatGPT to see the models available to your account." });
    }
    const response = yield* Effect.tryPromise({
      try: (signal) =>
        fetch(`${resource}/models`, { signal, headers: { authorization: `Bearer ${token}` }, credentials: "omit" }),
      catch: authFailure,
    }).pipe(Effect.withSpan("chatgpt.fetchModels"));
    if (!response.ok) {
      return yield* new ChatGPTError({ message: `Couldn't load ChatGPT models (${response.status}).` });
    }
    const data = yield* responseData(
      response,
      Schema.Struct({
        models: Schema.optional(
          Schema.Array(
            Schema.Struct({ slug: Schema.optional(Schema.String), visibility: Schema.optional(Schema.String) }),
          ),
        ),
        data: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.optional(Schema.String) }))),
      }),
    );
    const listedModels = (data.models ?? []).flatMap((model) =>
      model.visibility === "list" && typeof model.slug === "string" ? [model.slug] : [],
    );
    if (listedModels.length > 0) {
      return new Set(listedModels);
    }
    return new Set((data.data ?? []).flatMap((model) => (typeof model.id === "string" ? [model.id] : [])));
  })
    .pipe(Effect.catchDefect((cause) => Effect.fail(authFailure(cause))))
    .pipe(Effect.withSpan("chatgpt.chatGPTModelIds"));
}
