import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AssistantProvider } from "./assistantAgent";

type AssistantModule = typeof import("./assistantAgent");
type Selection = { provider: AssistantProvider; model: string };

const providers: AssistantProvider[] = ["openai"];
const emptyModels = (): Record<AssistantProvider, string[]> => ({ openai: [] });
const emptyKeys = (): Record<AssistantProvider, boolean> => ({ openai: false });
const emptyDrafts = (): Record<AssistantProvider, string> => ({ openai: "" });
const chatGPTCallbackPorts = [1456, 1457, 1458, 1459, 1460];
const chatGPTCallbackStatusPath = "/__archboard/chatgpt-callback";

function isLocalHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

async function callbackHelperAt(url: string) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 900);
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok || !(response.headers.get("content-type") ?? "").includes("application/json")) return "";
    const data = (await response.json()) as { available?: unknown; redirectUri?: unknown };
    if (data.available !== true || typeof data.redirectUri !== "string") return "";
    const redirect = new URL(data.redirectUri);
    if (redirect.hostname !== "127.0.0.1" || redirect.pathname !== "/auth/callback") return "";
    return data.redirectUri;
  } catch {
    return "";
  } finally {
    window.clearTimeout(timeout);
  }
}

async function discoverChatGPTCallbackHelper() {
  const sameOrigin = await callbackHelperAt(chatGPTCallbackStatusPath);
  if (sameOrigin) return sameOrigin;
  if (!isLocalHost(window.location.hostname)) return "";
  const candidates = await Promise.all(
    chatGPTCallbackPorts.map((port) => callbackHelperAt(`http://127.0.0.1:${port}${chatGPTCallbackStatusPath}`)),
  );
  return candidates.find(Boolean) ?? "";
}

export function AssistantSettings({
  activeProvider,
  activeModel,
  onChange,
  onDone,
  onForget,
  notice,
  spend,
  error: externalError,
  className = "",
}: {
  activeProvider?: AssistantProvider;
  activeModel?: string;
  onChange?: (selection: Selection) => void;
  onDone?: () => void;
  onForget?: () => void | Promise<void>;
  notice?: string;
  spend?: () => Promise<number | null>;
  error?: string;
  className?: string;
}) {
  const moduleRef = useRef<AssistantModule | null>(null);
  const [models, setModels] = useState<Record<AssistantProvider, string[]>>(emptyModels);
  const [modelByProvider, setModelByProvider] = useState<Record<AssistantProvider, string>>({ openai: "" });
  const [savedKeys, setSavedKeys] = useState<Record<AssistantProvider, boolean>>(emptyKeys);
  const [keyDrafts, setKeyDrafts] = useState<Record<AssistantProvider, string>>(emptyDrafts);
  const [selectedProvider, setSelectedProvider] = useState<AssistantProvider>(activeProvider ?? "openai");
  const [selectedModel, setSelectedModel] = useState(activeModel ?? "");
  const [chatGPTConnected, setChatGPTConnected] = useState(false);
  const [chatGPTEmail, setChatGPTEmail] = useState("");
  const [authMethod, setAuthMethod] = useState<"api_key" | "chatgpt">("api_key");
  const [authUrl, setAuthUrl] = useState("");
  const [redirectUri, setRedirectUri] = useState("");
  const [callbackUrl, setCallbackUrl] = useState("");
  const [flowNotice, setFlowNotice] = useState("");
  const [flowBusy, setFlowBusy] = useState(false);
  const [waitingForBrowser, setWaitingForBrowser] = useState(false);
  const [helperRedirect, setHelperRedirect] = useState("");
  const [callbackServerChecked, setCallbackServerChecked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [spendValue, setSpendValue] = useState<number | null>(null);
  const [forgetBusy, setForgetBusy] = useState(false);
  const [error, setError] = useState("");
  const selectionRef = useRef({ provider: activeProvider ?? "openai", model: activeModel ?? "" });
  selectionRef.current = { provider: selectedProvider, model: selectedModel };
  const activeProviderRef = useRef(activeProvider);
  activeProviderRef.current = activeProvider;
  const spendRef = useRef(spend);
  spendRef.current = spend;
  const popupRef = useRef<Window | null>(null);
  const modelByProviderRef = useRef(modelByProvider);
  modelByProviderRef.current = modelByProvider;
  const helperRedirectRef = useRef("");
  helperRedirectRef.current = helperRedirect;
  const applySignInRef = useRef<(url: string) => void>(() => {});
  const applyCallbackRef = useRef<(url: string) => void>(() => {});
  const pendingStateRef = useRef("");
  const handledCallbackRef = useRef("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const module = await import("./assistantAgent");
        if (cancelled) return;
        moduleRef.current = module;
        const lists = emptyModels();
        for (const provider of providers) lists[provider] = module.availableAssistantModels(provider);
        const defaults = Object.fromEntries(
          providers.map((provider) => {
            const stored = module.savedAssistantModel(provider);
            return [provider, lists[provider].includes(stored) ? stored : module.assistantDefaultModel(provider)];
          }),
        ) as Record<AssistantProvider, string>;
        const connection = module.chatGPTConnection();
        const method = module.openAIAuthMethod();
        let openAIModels = lists.openai;
        let accountError = "";
        if (connection.connected && method === "chatgpt") {
          try {
            const accountModels = await module.availableChatGPTAssistantModels();
            const [firstModel] = accountModels;
            if (firstModel !== undefined) {
              openAIModels = accountModels;
              if (!accountModels.includes(defaults.openai)) defaults.openai = firstModel;
            } else {
              accountError =
                "You're signed in, but none of the models available to this account are in Archboard's tool-capable model list.";
            }
          } catch (reason) {
            accountError =
              reason instanceof Error ? reason.message : "Couldn't load the models for this ChatGPT account.";
          }
        }
        if (cancelled) return;
        const nextModels = { ...lists, openai: openAIModels };
        setModels(nextModels);
        setModelByProvider(defaults);
        setSavedKeys(
          Object.fromEntries(
            providers.map((provider) => [provider, Boolean(module.savedAssistantKey(provider))]),
          ) as Record<AssistantProvider, boolean>,
        );
        setChatGPTConnected(connection.connected);
        setChatGPTEmail(connection.email);
        setAuthMethod(method);
        if (accountError) setError(accountError);
        const current = selectionRef.current;
        const preferredProvider = activeProviderRef.current ?? module.savedAssistantProvider();
        const preferredModel = current.provider === preferredProvider ? current.model : "";
        const valid = nextModels[preferredProvider];
        setSelectedProvider(preferredProvider);
        setSelectedModel(valid.includes(preferredModel) ? preferredModel : defaults[preferredProvider]);
        if (spendRef.current) {
          const total = await spendRef.current();
          if (!cancelled) setSpendValue(total);
        }
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Assistant settings could not be loaded.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (activeProvider) setSelectedProvider(activeProvider);
  }, [activeProvider]);
  useEffect(() => {
    if (activeModel) setSelectedModel(activeModel);
  }, [activeModel]);

  const notify = (selection: Selection) => {
    moduleRef.current?.saveAssistantProvider(selection.provider);
    setSelectedProvider(selection.provider);
    setSelectedModel(selection.model);
    onChange?.(selection);
  };

  const chooseModel = (provider: AssistantProvider, modelId: string) => {
    if (moduleRef.current && !moduleRef.current.saveAssistantModel(provider, modelId)) {
      setError("The model preference could not be saved in this browser.");
      return;
    }
    setModelByProvider((current) => ({ ...current, [provider]: modelId }));
    setError("");
    notify({ provider, model: modelId });
  };

  const saveProviderKey = (provider: AssistantProvider) => {
    const module = moduleRef.current;
    const saved = module?.saveAssistantKey(provider, keyDrafts[provider]) ?? false;
    if (!saved) {
      setError("The key could not be saved in this browser. Check your browser storage settings.");
      return;
    }
    setSavedKeys((current) => ({ ...current, [provider]: Boolean(keyDrafts[provider].trim()) }));
    setKeyDrafts((current) => ({ ...current, [provider]: "" }));
    setError("");
    if (provider === selectionRef.current.provider) notify({ provider, model: modelByProvider[provider] });
  };

  const removeProviderKey = (provider: AssistantProvider) => {
    if (!moduleRef.current?.saveAssistantKey(provider, "")) {
      setError("The key could not be removed from this browser.");
      return;
    }
    setSavedKeys((current) => ({ ...current, [provider]: false }));
    setKeyDrafts((current) => ({ ...current, [provider]: "" }));
    setError("");
    if (provider === selectionRef.current.provider) notify({ provider, model: modelByProvider[provider] });
  };

  const chooseAuthMethod = (method: "api_key" | "chatgpt") => {
    if (!moduleRef.current?.chooseOpenAIAuthMethod(method)) {
      setError("The OpenAI sign-in preference couldn't be saved in this browser.");
      return;
    }
    setAuthMethod(method);
    setSelectedProvider("openai");
    setError("");
    notify({ provider: "openai", model: modelByProvider.openai });
  };

  useEffect(() => {
    let cancelled = false;
    const discover = async () => {
      const redirect = await discoverChatGPTCallbackHelper();
      if (cancelled) return;
      setCallbackServerChecked(true);
      if (redirect) setHelperRedirect(redirect);
    };
    void discover();
    const timer = window.setInterval(() => {
      if (!helperRedirectRef.current) void discover();
    }, 1_200);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // The identity provider may sever window.opener, so the same tab that the
  // sign-in window posts to is also polled through the local listener.
  useEffect(() => {
    if (!helperRedirect) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const response = await fetch("/__archboard/chatgpt-callback", {
          headers: { accept: "application/json" },
          cache: "no-store",
        });
        if (!response.ok) return;
        const data = (await response.json()) as { callback?: unknown };
        const callback = data.callback as { url?: unknown } | null;
        if (cancelled || !callback || typeof callback.url !== "string") return;
        applyCallbackRef.current(callback.url);
      } catch {
        /* transient polling failures are retried on the next tick */
      }
    };
    const timer = window.setInterval(() => {
      void tick();
    }, 900);
    void tick();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [helperRedirect]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const target = helperRedirectRef.current;
      if (!target) return;
      let origin = "";
      try {
        origin = new URL(target).origin;
      } catch {
        return;
      }
      if (event.origin !== origin) return;
      const data = event.data as { type?: unknown; url?: unknown } | null;
      if (data?.type !== "archboard-chatgpt-callback" || typeof data.url !== "string") return;
      applyCallbackRef.current(data.url);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (!waitingForBrowser) return;
    const timer = window.setTimeout(() => {
      setWaitingForBrowser(false);
      setFlowNotice("Still waiting — if the ChatGPT window closed, use the link below.");
    }, 180_000);
    return () => window.clearTimeout(timer);
  }, [waitingForBrowser]);

  const applySignIn = async (redirectUrl: string) => {
    if (!pendingStateRef.current) return;
    let state = "";
    try {
      state = new URL(redirectUrl).searchParams.get("state") ?? "";
    } catch {
      return;
    }
    if (state !== pendingStateRef.current || redirectUrl === handledCallbackRef.current) return;
    handledCallbackRef.current = redirectUrl;
    setFlowBusy(true);
    setError("");
    setFlowNotice("Finishing sign-in…");
    setWaitingForBrowser(false);
    try {
      const module = moduleRef.current ?? (await import("./assistantAgent"));
      moduleRef.current = module;
      const result = await module.completeChatGPTSignIn(redirectUrl);
      popupRef.current?.close();
      popupRef.current = null;
      setChatGPTConnected(true);
      setChatGPTEmail(result.email);
      setAuthMethod("chatgpt");
      setFlowNotice(result.email ? `ChatGPT connected as ${result.email}.` : "ChatGPT connected.");
      pendingStateRef.current = "";
      setAuthUrl("");
      setRedirectUri("");
      setCallbackUrl("");
      const accountModels = await module.availableChatGPTAssistantModels();
      const [firstModel] = accountModels;
      if (firstModel === undefined) {
        setModels((current) => ({ ...current, openai: [] }));
        setError(
          "You're signed in, but none of the models available to this account are in Archboard's tool-capable model list.",
        );
        return;
      }
      const currentModel = modelByProviderRef.current.openai;
      const selected = accountModels.includes(currentModel) ? currentModel : firstModel;
      setModels((current) => ({ ...current, openai: accountModels }));
      setModelByProvider((current) => ({ ...current, openai: selected }));
      notify({ provider: "openai", model: selected });
    } catch (reason) {
      setFlowNotice("");
      setError(reason instanceof Error ? reason.message : "ChatGPT sign-in couldn't be completed.");
    } finally {
      setFlowBusy(false);
    }
  };
  applySignInRef.current = (url) => {
    void applySignIn(url);
  };
  applyCallbackRef.current = (url) => {
    void applySignIn(url);
  };

  const prepareChatGPTSignIn = async () => {
    setFlowBusy(true);
    setError("");
    setFlowNotice("");
    try {
      const module = moduleRef.current ?? (await import("./assistantAgent"));
      moduleRef.current = module;
      const discoveredRedirect = helperRedirectRef.current || (await discoverChatGPTCallbackHelper());
      if (discoveredRedirect && !helperRedirectRef.current) setHelperRedirect(discoveredRedirect);
      const redirect = discoveredRedirect || module.defaultChatGPTSignInRedirect;
      const { authorizationUrl, redirectUri: nextRedirectUri } = await module.beginChatGPTSignIn(redirect);
      pendingStateRef.current = new URL(authorizationUrl).searchParams.get("state") ?? "";
      handledCallbackRef.current = "";
      setAuthUrl(authorizationUrl);
      setRedirectUri(nextRedirectUri);
      setCallbackUrl("");
      if (helperRedirectRef.current) {
        const popup = window.open(authorizationUrl, "archboard-chatgpt-signin", "popup=yes,width=520,height=760");
        if (popup) {
          popupRef.current = popup;
          setWaitingForBrowser(true);
          setFlowNotice("Waiting for ChatGPT…");
        } else {
          setFlowNotice("Your browser blocked the sign-in window. Use the link below.");
        }
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "ChatGPT sign-in couldn't start.");
    } finally {
      setFlowBusy(false);
    }
  };

  const pasteCallbackUrl = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setError("The clipboard is empty. Copy the full redirect URL from the sign-in tab first.");
        return;
      }
      setCallbackUrl(text.trim());
      setError("");
    } catch {
      setError("This browser blocked clipboard access. Paste the URL into the field with Ctrl+V (⌘V on Mac).");
    }
  };

  const finishChatGPTSignIn = () => {
    void applySignIn(callbackUrl);
  };

  const disconnectChatGPT = () => {
    if (!moduleRef.current?.disconnectChatGPT()) {
      setError("ChatGPT couldn't be disconnected in this browser.");
      return;
    }
    const fallback = moduleRef.current?.availableAssistantModels("openai")[0] ?? "";
    setChatGPTConnected(false);
    setChatGPTEmail("");
    setAuthMethod("api_key");
    setFlowNotice("");
    setModels((current) => ({
      ...current,
      openai: moduleRef.current?.availableAssistantModels("openai") ?? current.openai,
    }));
    setModelByProvider((current) => ({ ...current, openai: fallback }));
    setAuthUrl("");
    setRedirectUri("");
    setCallbackUrl("");
    setError("");
    if (selectionRef.current.provider === "openai") notify({ provider: "openai", model: fallback });
  };

  const forgetHistory = async () => {
    if (!onForget || forgetBusy) return;
    setForgetBusy(true);
    setError("");
    try {
      await onForget();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Assistant history could not be deleted.");
    } finally {
      setForgetBusy(false);
    }
  };

  const message = error || externalError || "";
  const usingChatGPT = selectedProvider === "openai" && authMethod === "chatgpt";
  return (
    <section className={`assistant-settings${className ? ` ${className}` : ""}`} aria-label="Assistant settings">
      {onDone && (
        <div className="assistant-settings-heading">
          <div>
            <span className="eyebrow">Preferences</span>
            <strong>Assistant settings</strong>
          </div>
          <button type="button" className="assistant-settings-done" onClick={onDone}>
            Done
          </button>
        </div>
      )}
      <div className="assistant-settings-scroll">
        <section className="assistant-settings-section assistant-provider-section">
          <div className="assistant-settings-title">
            <div>
              <strong>Provider and model</strong>
              <span>{loading ? "Loading…" : "Choose which model to use"}</span>
            </div>
            <span className="assistant-settings-count">{providers.length} providers</span>
          </div>
          {providers.map((provider) => {
            const name = "OpenAI";
            const active = selectedProvider === provider;
            return (
              <div className={`assistant-provider-card ${active ? "active" : ""}`} key={provider}>
                <div className="assistant-provider-heading">
                  <div>
                    <strong>{name}</strong>
                    <span className="assistant-provider-role">{active ? "Active provider" : "Available provider"}</span>
                  </div>
                  <span className={`assistant-key-status ${savedKeys[provider] ? "saved" : ""}`}>
                    <i />
                    {savedKeys[provider] ? "Key saved" : "No key"}
                  </span>
                </div>
                <div className="assistant-model-row">
                  <label className="assistant-field-label">
                    Model
                    <select
                      aria-label={`${name} model`}
                      value={modelByProvider[provider]}
                      disabled={loading || !models[provider].length}
                      onChange={(event) => chooseModel(provider, event.target.value)}
                    >
                      {models[provider].map((model) => (
                        <option key={model} value={model}>
                          {model}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!active && (
                    <button
                      type="button"
                      className="assistant-provider-use"
                      onClick={() => chooseModel(provider, modelByProvider[provider])}
                    >
                      Use {name}
                    </button>
                  )}
                </div>
                {provider === "openai" && (
                  <div className="assistant-chatgpt-card">
                    <div className="assistant-chatgpt-heading">
                      <div>
                        <strong>ChatGPT account</strong>
                        <span>
                          {chatGPTConnected
                            ? `Connected${chatGPTEmail ? ` as ${chatGPTEmail}` : ""}`
                            : "Use your ChatGPT plan without an API key"}
                        </span>
                      </div>
                      <span className={`assistant-key-status ${chatGPTConnected ? "saved" : ""}`}>
                        <i />
                        {chatGPTConnected ? "Connected" : "Not connected"}
                      </span>
                    </div>
                    {chatGPTConnected ? (
                      <div className="assistant-chatgpt-actions">
                        <button
                          type="button"
                          className={authMethod === "chatgpt" ? "assistant-chatgpt-selected" : "assistant-provider-use"}
                          onClick={() => chooseAuthMethod("chatgpt")}
                        >
                          {authMethod === "chatgpt" ? "Using ChatGPT plan" : "Use ChatGPT plan"}
                        </button>
                        {authMethod === "chatgpt" && <span className="assistant-active-model">In use</span>}
                        <button type="button" className="assistant-key-remove" onClick={disconnectChatGPT}>
                          Disconnect
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="assistant-chatgpt-connect"
                        disabled={flowBusy}
                        onClick={() => void prepareChatGPTSignIn()}
                      >
                        {flowBusy ? "Opening ChatGPT…" : "Sign in with ChatGPT"}
                      </button>
                    )}
                    {flowNotice && (
                      <p className="assistant-chatgpt-success" role="status">
                        {flowNotice}
                      </p>
                    )}
                    {waitingForBrowser && (
                      <div className="assistant-chatgpt-waiting" role="status">
                        <span className="assistant-chatgpt-spinner" aria-hidden="true" />
                        <span>Approve access in the ChatGPT window.</span>
                        <button
                          type="button"
                          onClick={() => {
                            popupRef.current?.close();
                            popupRef.current = null;
                            setWaitingForBrowser(false);
                            setFlowNotice("");
                          }}
                        >
                          Use the redirect URL instead
                        </button>
                      </div>
                    )}
                    {!chatGPTConnected &&
                      !authUrl &&
                      callbackServerChecked &&
                      (helperRedirect ? (
                        <p className="assistant-chatgpt-plan-note">
                          ChatGPT opens in a small window and connects automatically. No copy and paste.
                        </p>
                      ) : (
                        <p className="assistant-chatgpt-plan-note">
                          OpenAI only returns the sign-in to <code>127.0.0.1</code>. Start Archboard with{" "}
                          <code>npm run dev</code> for automatic sign-in, or open the link below and paste the redirect
                          URL.
                        </p>
                      ))}
                    {authUrl && !waitingForBrowser && (
                      <div className="assistant-chatgpt-flow">
                        <a className="assistant-chatgpt-link" href={authUrl} target="_blank" rel="noopener noreferrer">
                          Continue with ChatGPT ↗
                        </a>
                        <p>
                          {helperRedirect ? (
                            "If the sign-in window was blocked, approve access and use the redirect URL below as a fallback."
                          ) : (
                            <>
                              After approving access the sign-in tab lands on a <code>127.0.0.1</code> page that can't
                              load. That's expected — copy the full URL from its address bar, then paste it below.
                            </>
                          )}
                        </p>
                        <label className="assistant-field-label">
                          Redirect URL
                          <input
                            type="url"
                            autoComplete="off"
                            value={callbackUrl}
                            onChange={(event) => setCallbackUrl(event.target.value)}
                            placeholder={`${redirectUri}?code=…&state=…`}
                          />
                        </label>
                        <div className="assistant-chatgpt-paste">
                          <button type="button" className="assistant-key-save" onClick={() => void pasteCallbackUrl()}>
                            Paste from clipboard
                          </button>
                          <button
                            type="button"
                            className="assistant-key-save"
                            disabled={flowBusy || !callbackUrl.trim()}
                            onClick={() => void finishChatGPTSignIn()}
                          >
                            {flowBusy ? "Checking sign-in…" : "Finish sign-in"}
                          </button>
                        </div>
                      </div>
                    )}
                    {chatGPTConnected && authMethod !== "api_key" && (
                      <p className="assistant-chatgpt-plan-note">
                        OpenAI plan usage is included with your ChatGPT account.{" "}
                        <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">
                          View usage
                        </a>
                      </p>
                    )}
                  </div>
                )}
                <div className="assistant-api-key">
                  <label className="assistant-field-label">
                    API key
                    <input
                      aria-label={`${name} API key`}
                      type="password"
                      autoComplete="new-password"
                      value={keyDrafts[provider]}
                      onChange={(event) => setKeyDrafts((drafts) => ({ ...drafts, [provider]: event.target.value }))}
                      placeholder={savedKeys[provider] ? "Enter a new key to replace" : "Paste API key"}
                    />
                  </label>
                  <div className="assistant-provider-actions">
                    <button
                      type="button"
                      className="assistant-key-save"
                      disabled={!keyDrafts[provider].trim()}
                      onClick={() => saveProviderKey(provider)}
                    >
                      {savedKeys[provider] ? "Replace key" : "Save key"}
                    </button>
                    {savedKeys[provider] && (
                      <button
                        type="button"
                        className="assistant-key-remove"
                        onClick={() => removeProviderKey(provider)}
                      >
                        Remove key
                      </button>
                    )}
                    {provider === "openai" && authMethod === "chatgpt" && savedKeys.openai && (
                      <button
                        type="button"
                        className="assistant-provider-use"
                        onClick={() => chooseAuthMethod("api_key")}
                      >
                        Use API key
                      </button>
                    )}
                    {active && <span className="assistant-active-model">In use</span>}
                  </div>
                </div>
              </div>
            );
          })}
          <p className="assistant-settings-note">
            API keys and ChatGPT sign-in credentials stay in this browser and go directly to the provider. Archboard
            does not receive them.
          </p>
        </section>
        {spend && (
          <section className="assistant-settings-section assistant-spend">
            <div>
              <strong>{usingChatGPT ? "ChatGPT plan" : "Spend to date"}</strong>
              <span>{usingChatGPT ? "Usage is covered by your plan" : "Tracked assistant usage"}</span>
            </div>
            <strong className="assistant-spend-value">
              {usingChatGPT ? "Included" : loading || spendValue === null ? "—" : `$${spendValue.toFixed(2)}`}
            </strong>
            <small>
              {usingChatGPT ? (
                <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">
                  View plan usage in ChatGPT ↗
                </a>
              ) : (
                "Estimated from model pricing data. Actual provider charges may differ."
              )}
            </small>
          </section>
        )}
        {onForget ? (
          <section className="assistant-settings-section assistant-conversation-settings">
            <div className="assistant-settings-title">
              <strong>Conversation</strong>
              <span>Manage saved assistant data</span>
            </div>
            <button type="button" className="danger" disabled={forgetBusy} onClick={() => void forgetHistory()}>
              <Trash2 size={14} /> {forgetBusy ? "Deleting conversations…" : "Forget assistant history"}
              <span>Delete saved conversations for every project, but keep API keys and provider settings</span>
            </button>
            {notice && (
              <p className="assistant-settings-notice" role="status">
                {notice}
              </p>
            )}
          </section>
        ) : null}
      </div>
      {message && (
        <p className="assistant-error assistant-settings-error" role="alert">
          {message}
        </p>
      )}
    </section>
  );
}
