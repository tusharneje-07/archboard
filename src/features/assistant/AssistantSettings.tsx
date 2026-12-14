import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";

import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import { Text } from "../../components/ui/Text";
import { useLatestValue } from "../../components/useLatestValue";
import { isError, isRecord } from "../../lib/validation";
import type { AssistantProvider } from "../projects/projectStorage";
import { ARCHBOARD_GITHUB_URL, CHATGPT_PLAN_DISABLED_MESSAGE, CHATGPT_PLAN_USAGE_ENABLED } from "./assistant.constants";
import type { AssistantApiConfigurationSummary, AssistantApiFormat } from "./assistantAgent";
import { loadAssistantModule } from "./assistantLoader";

type AssistantModule = Awaited<ReturnType<typeof loadAssistantModule>>;
type SelectableProvider = "openai" | `custom-${string}`;
type Selection = { provider: SelectableProvider; model: string };
type ModelsByProvider = { openai: Array<string> } & Partial<Record<`custom-${string}`, Array<string>>>;
type BuiltinProvider = "openai";
type ApiConfigurationDraft = {
  name: string;
  apiKey: string;
  baseUrl: string;
  apiFormat: AssistantApiFormat;
  modelId: string;
  contextWindow: string;
  maxTokens: string;
  supportsImages: boolean;
};

const providers: Array<BuiltinProvider> = ["openai"];
const emptyModels = (): ModelsByProvider => ({ openai: [] });
const emptyApiConfigurationDraft = (): ApiConfigurationDraft => ({
  name: "",
  apiKey: "",
  baseUrl: "",
  apiFormat: "openai-completions",
  modelId: "",
  contextWindow: "128000",
  maxTokens: "8192",
  supportsImages: false,
});
const chatGPTCallbackPorts = [1456, 1457, 1458, 1459, 1460];
const chatGPTCallbackStatusPath = "/__archboard/chatgpt-callback";

function isSelectableProvider(provider: AssistantProvider): provider is SelectableProvider {
  return provider === "openai" || provider.startsWith("custom-");
}

function getSelectableProvider(provider: AssistantProvider | undefined): SelectableProvider {
  return provider && isSelectableProvider(provider) ? provider : "openai";
}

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
    if (!response.ok || !(response.headers.get("content-type") ?? "").includes("application/json")) {
      return "";
    }
    const data = z.object({ available: z.unknown(), redirectUri: z.unknown() }).parse(await response.json());
    if (data.available !== true || typeof data.redirectUri !== "string") {
      return "";
    }
    const redirect = new URL(data.redirectUri);
    if (redirect.hostname !== "127.0.0.1" || redirect.pathname !== "/auth/callback") {
      return "";
    }
    return data.redirectUri;
  } catch {
    return "";
  } finally {
    window.clearTimeout(timeout);
  }
}

async function discoverChatGPTCallbackHelper() {
  const sameOrigin = await callbackHelperAt(chatGPTCallbackStatusPath);
  if (sameOrigin) {
    return sameOrigin;
  }
  if (!isLocalHost(window.location.hostname)) {
    return "";
  }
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
  const [models, setModels] = useState<ModelsByProvider>(emptyModels);
  const [modelByProvider, setModelByProvider] = useState<Record<string, string>>({});
  const [apiConfigurations, setApiConfigurations] = useState<Array<AssistantApiConfigurationSummary>>([]);
  const [apiConfigurationDraft, setApiConfigurationDraft] = useState<ApiConfigurationDraft>(emptyApiConfigurationDraft);
  const [editingApiConfiguration, setEditingApiConfiguration] = useState<`custom-${string}` | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<SelectableProvider>(getSelectableProvider(activeProvider));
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
  const selectionRef = useRef({ provider: getSelectableProvider(activeProvider), model: activeModel ?? "" });
  useLatestValue(selectionRef, { provider: selectedProvider, model: selectedModel });
  const activeProviderRef = useRef(activeProvider);
  useLatestValue(activeProviderRef, activeProvider);
  const spendRef = useRef(spend);
  useLatestValue(spendRef, spend);
  const popupRef = useRef<Window | null>(null);
  const modelByProviderRef = useRef(modelByProvider);
  useLatestValue(modelByProviderRef, modelByProvider);
  const helperRedirectRef = useRef("");
  useLatestValue(helperRedirectRef, helperRedirect);
  const applySignInRef = useRef<(url: string) => void>(() => {});
  const applyCallbackRef = useRef<(url: string) => void>(() => {});
  const pendingStateRef = useRef("");
  const handledCallbackRef = useRef("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const module = await loadAssistantModule();
        if (cancelled) {
          return;
        }
        moduleRef.current = module;
        const lists = emptyModels();
        const defaults: Record<string, string> = {};
        for (const provider of providers) {
          lists[provider] = module.availableAssistantModels(provider);
          const stored = module.savedAssistantModel(provider);
          defaults[provider] = lists[provider]?.includes(stored) ? stored : module.assistantDefaultModel(provider);
        }
        const savedApiConfigurations = module.savedAssistantApiConfigurations();
        for (const configuration of savedApiConfigurations) {
          lists[configuration.id] = module.availableAssistantModels(configuration.id);
          defaults[configuration.id] = configuration.modelId;
        }
        const connection = module.chatGPTConnection();
        const method = module.openAIAuthMethod();
        let openAIModels = lists.openai ?? [];
        let accountError = "";
        if (connection.connected && method === "chatgpt") {
          try {
            const accountModels = await module.availableChatGPTAssistantModels();
            const [firstModel] = accountModels;
            if (firstModel !== undefined) {
              openAIModels = accountModels;
              if (!accountModels.includes(defaults.openai ?? "")) {
                defaults.openai = firstModel;
              }
            } else {
              accountError =
                "You're signed in, but none of the models available to this account are in Archboard's tool-capable model list.";
            }
          } catch (error_) {
            accountError = isError(error_) ? error_.message : "Couldn't load the models for this ChatGPT account.";
          }
        }
        if (cancelled) {
          return;
        }
        const nextModels: ModelsByProvider = { ...lists, openai: openAIModels };
        setModels(nextModels);
        setModelByProvider(defaults);
        setApiConfigurations(savedApiConfigurations);
        setChatGPTConnected(connection.connected);
        setChatGPTEmail(connection.email);
        setAuthMethod(method);
        if (accountError) {
          setError(accountError);
        }
        const current = selectionRef.current;
        const preferredCandidate = activeProviderRef.current ?? module.savedAssistantProvider();
        const preferredProvider =
          isSelectableProvider(preferredCandidate) && Object.hasOwn(nextModels, preferredCandidate)
            ? preferredCandidate
            : "openai";
        const preferredModel =
          current.provider === preferredProvider && current.model
            ? current.model
            : module.savedAssistantModel(preferredProvider);
        const valid = nextModels[preferredProvider] ?? [];
        setSelectedProvider(preferredProvider);
        setSelectedModel(
          valid.includes(preferredModel)
            ? preferredModel
            : (defaults[preferredProvider] ?? module.assistantDefaultModel(preferredProvider)),
        );
        if (spendRef.current) {
          const total = await spendRef.current();
          if (!cancelled) {
            setSpendValue(total);
          }
        }
      } catch (error_) {
        if (!cancelled) {
          setError(isError(error_) ? error_.message : "Assistant settings could not be loaded.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const [previousSelection, setPreviousSelection] = useState({ activeProvider, activeModel });
  if (previousSelection.activeProvider !== activeProvider || previousSelection.activeModel !== activeModel) {
    setPreviousSelection({ activeProvider, activeModel });
    if (previousSelection.activeProvider !== activeProvider && activeProvider) {
      setSelectedProvider(getSelectableProvider(activeProvider));
    }
    if (previousSelection.activeModel !== activeModel && activeModel) {
      setSelectedModel(activeModel);
    }
  }

  const notify = (selection: Selection) => {
    moduleRef.current?.saveAssistantProvider(selection.provider);
    setSelectedProvider(selection.provider);
    setSelectedModel(selection.model);
    onChange?.(selection);
  };

  const chooseModel = (provider: SelectableProvider, modelId: string) => {
    if (moduleRef.current && !moduleRef.current.saveAssistantModel(provider, modelId)) {
      setError("The model preference could not be saved in this browser.");
      return;
    }
    setModelByProvider((current) => ({ ...current, [provider]: modelId }));
    setError("");
    notify({ provider, model: modelId });
  };

  const saveApiConfiguration = () => {
    const module = moduleRef.current;
    const contextWindow = Number(apiConfigurationDraft.contextWindow);
    const maxTokens = Number(apiConfigurationDraft.maxTokens);
    if (!module || !apiConfigurationDraft.name.trim() || !apiConfigurationDraft.modelId.trim()) {
      setError("Enter a provider name and model ID.");
      return;
    }
    if (
      !Number.isInteger(contextWindow) ||
      contextWindow < 1024 ||
      contextWindow > 10_000_000 ||
      !Number.isInteger(maxTokens) ||
      maxTokens < 1 ||
      maxTokens > 1_000_000
    ) {
      setError("Enter a valid context window and maximum output token count.");
      return;
    }
    const id = editingApiConfiguration ?? `custom-${crypto.randomUUID()}`;
    const saved = module.saveAssistantApiConfiguration({
      id,
      name: apiConfigurationDraft.name,
      apiKey: apiConfigurationDraft.apiKey,
      baseUrl: apiConfigurationDraft.baseUrl,
      apiFormat: apiConfigurationDraft.apiFormat,
      modelId: apiConfigurationDraft.modelId,
      contextWindow,
      maxTokens,
      supportsImages: apiConfigurationDraft.supportsImages,
    });
    if (!saved) {
      setError("Check the API key, endpoint, model details, and browser storage before saving.");
      return;
    }
    const configuration = module.savedAssistantApiConfigurations().find((item) => item.id === id);
    if (!configuration) {
      setError("The API configuration could not be loaded after saving.");
      return;
    }
    setApiConfigurations(module.savedAssistantApiConfigurations());
    setModels((current) => ({ ...current, [id]: module.availableAssistantModels(id) }));
    setModelByProvider((current) => ({ ...current, [id]: configuration.modelId }));
    setApiConfigurationDraft(emptyApiConfigurationDraft());
    setEditingApiConfiguration(null);
    setError("");
    chooseModel(id, configuration.modelId);
  };

  const editApiConfiguration = (configuration: AssistantApiConfigurationSummary) => {
    setEditingApiConfiguration(configuration.id);
    setApiConfigurationDraft({
      name: configuration.name,
      apiKey: "",
      baseUrl: configuration.baseUrl,
      apiFormat: configuration.apiFormat,
      modelId: configuration.modelId,
      contextWindow: String(configuration.contextWindow),
      maxTokens: String(configuration.maxTokens),
      supportsImages: configuration.supportsImages,
    });
    setError("");
  };

  const deleteApiConfiguration = (configuration: AssistantApiConfigurationSummary) => {
    const module = moduleRef.current;
    if (!module?.removeAssistantApiConfiguration(configuration.id)) {
      setError("The API configuration could not be removed from this browser.");
      return;
    }
    setApiConfigurations((current) => current.filter((item) => item.id !== configuration.id));
    setModels((current) => {
      const next = { ...current };
      delete next[configuration.id];
      return next;
    });
    if (editingApiConfiguration === configuration.id) {
      setEditingApiConfiguration(null);
      setApiConfigurationDraft(emptyApiConfigurationDraft());
    }
    setError("");
    if (selectionRef.current.provider === configuration.id) {
      chooseModel("openai", modelByProvider.openai ?? module.assistantDefaultModel("openai"));
    }
  };

  const chooseAuthMethod = (method: "api_key" | "chatgpt") => {
    if (!moduleRef.current?.chooseOpenAIAuthMethod(method)) {
      setError("The OpenAI sign-in preference couldn't be saved in this browser.");
      return;
    }
    setAuthMethod(method);
    setSelectedProvider("openai");
    setError("");
    notify({
      provider: "openai",
      model: modelByProvider.openai ?? moduleRef.current.assistantDefaultModel("openai"),
    });
  };

  useEffect(() => {
    let cancelled = false;
    const discover = async () => {
      const redirect = await discoverChatGPTCallbackHelper();
      if (cancelled) {
        return;
      }
      setCallbackServerChecked(true);
      if (redirect) {
        setHelperRedirect(redirect);
      }
    };
    void discover();
    const timer = window.setInterval(() => {
      if (!helperRedirectRef.current) {
        void discover();
      }
    }, 1200);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // The identity provider may sever window.opener, so the same tab that the
  // sign-in window posts to is also polled through the local listener.
  useEffect(() => {
    if (!helperRedirect) {
      return;
    }
    let cancelled = false;
    const tick = async () => {
      try {
        const response = await fetch("/__archboard/chatgpt-callback", {
          headers: { accept: "application/json" },
          cache: "no-store",
        });
        if (!response.ok) {
          return;
        }
        const data = z.object({ callback: z.unknown() }).parse(await response.json());
        const callback = isRecord(data.callback) ? data.callback : null;
        if (cancelled || !callback || typeof callback.url !== "string") {
          return;
        }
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
      if (!target) {
        return;
      }
      let origin: string;
      try {
        origin = new URL(target).origin;
      } catch {
        return;
      }
      if (event.origin !== origin) {
        return;
      }
      const data: unknown = event.data;
      if (!isRecord(data) || data.type !== "archboard-chatgpt-callback" || typeof data.url !== "string") {
        return;
      }
      applyCallbackRef.current(data.url);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (!waitingForBrowser) {
      return;
    }
    const timer = window.setTimeout(() => {
      setWaitingForBrowser(false);
      setFlowNotice("Still waiting — if the ChatGPT window closed, use the link below.");
    }, 180_000);
    return () => window.clearTimeout(timer);
  }, [waitingForBrowser]);

  const applySignIn = async (redirectUrl: string) => {
    if (!pendingStateRef.current) {
      return;
    }
    let state: string;
    try {
      state = new URL(redirectUrl).searchParams.get("state") ?? "";
    } catch {
      return;
    }
    if (state !== pendingStateRef.current || redirectUrl === handledCallbackRef.current) {
      return;
    }
    handledCallbackRef.current = redirectUrl;
    setFlowBusy(true);
    setError("");
    setFlowNotice("Finishing sign-in…");
    setWaitingForBrowser(false);
    try {
      const module = moduleRef.current ?? (await loadAssistantModule());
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
      const currentModel = modelByProviderRef.current.openai ?? "";
      const selected = accountModels.includes(currentModel) ? currentModel : firstModel;
      setModels((current) => ({ ...current, openai: accountModels }));
      setModelByProvider((current) => ({ ...current, openai: selected }));
      notify({ provider: "openai", model: selected });
    } catch (error_) {
      setFlowNotice("");
      setError(isError(error_) ? error_.message : "ChatGPT sign-in couldn't be completed.");
    } finally {
      setFlowBusy(false);
    }
  };
  useLatestValue(applySignInRef, (url) => {
    void applySignIn(url);
  });
  useLatestValue(applyCallbackRef, (url) => {
    void applySignIn(url);
  });

  const prepareChatGPTSignIn = async () => {
    setFlowBusy(true);
    setError("");
    setFlowNotice("");
    try {
      const module = moduleRef.current ?? (await loadAssistantModule());
      moduleRef.current = module;
      const discoveredRedirect = helperRedirectRef.current || (await discoverChatGPTCallbackHelper());
      if (discoveredRedirect && !helperRedirectRef.current) {
        setHelperRedirect(discoveredRedirect);
      }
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
    } catch (error_) {
      setError(isError(error_) ? error_.message : "ChatGPT sign-in couldn't start.");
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
    if (selectionRef.current.provider === "openai") {
      notify({ provider: "openai", model: fallback });
    }
  };

  const forgetHistory = async () => {
    if (!onForget || forgetBusy) {
      return;
    }
    setForgetBusy(true);
    setError("");
    try {
      await onForget();
    } catch (error_) {
      setError(isError(error_) ? error_.message : "Assistant history could not be deleted.");
    } finally {
      setForgetBusy(false);
    }
  };

  const message = error || externalError || "";
  const usingChatGPT = selectedProvider === "openai" && authMethod === "chatgpt";
  return (
    <section
      className={`assistant-settings flex [min-height:0] flex-1 flex-col [background:#f7fafb]${className ? ` ${className}` : ""}`}
      aria-label="Assistant settings"
    >
      {onDone && (
        <div className="assistant-settings-heading flex [min-height:58px] items-center justify-between [padding:10px_16px] [border-bottom:1px_solid_#e6edef]">
          <div>
            <span className="eyebrow">Preferences</span>
            <strong>Assistant settings</strong>
          </div>
          <Button
            variant="bare"
            type="button"
            className="assistant-settings-done [justify-self:end] [border-radius:var(--ui-radius)] [padding:7px_12px] [font-size:11px] font-bold [color:#fff] [background:#176b7d] hover:[background:#125766]"
            onClick={onDone}
          >
            Done
          </Button>
        </div>
      )}
      <div className="assistant-settings-scroll flex-1 [overflow-y:auto] [padding:14px_14px_18px] max-[700px]:[padding:12px_10px_18px]">
        <section className="assistant-settings-section assistant-provider-section mb-4 grid gap-2.5">
          <div className="assistant-settings-title mb-0.5 flex items-center justify-between [font-size:12px] [color:#294650] max-[700px]:items-start max-[700px]:gap-2">
            <div>
              <strong>Provider configurations</strong>
              <span>{loading ? "Loading…" : "Choose a built-in provider and model"}</span>
            </div>
            <div className="assistant-provider-heading-meta">
              <span className="assistant-settings-count">
                {providers.length + apiConfigurations.length} configurations
              </span>
              <span className="assistant-active-configuration">
                Active:{" "}
                {apiConfigurations.find((item) => item.id === selectedProvider)?.name ??
                  (selectedProvider === "openai" ? "OpenAI" : "Custom API")}
              </span>
            </div>
          </div>
          {providers.map((provider) => {
            const name = "OpenAI";
            const active = selectedProvider === provider;
            const hasChatGPT = chatGPTConnected;
            return (
              <div
                className={`assistant-provider-card grid gap-3 [border-radius:var(--ui-radius)] p-3.5 [box-shadow:0_2px_8px_rgb(27_62_72_/_3%)] [background:#fff] [border:1px_solid_#e1e9eb] max-[700px]:p-3 ${active ? "active" : ""}`}
                key={provider}
              >
                <div className="assistant-provider-heading flex items-center justify-between [font-size:12px] [color:#294650]">
                  <div>
                    <strong>{name}</strong>
                    <span className="assistant-provider-role [font-size:10px] font-medium [color:#8a9ca1]">
                      {active ? "Active provider" : "Available provider"}
                    </span>
                  </div>
                  <span
                    className={`assistant-key-status inline-flex items-center [gap:5px] [font-size:10px] font-semibold [color:#8a6a39] ${hasChatGPT ? "saved [font-size:11px] [color:#9aa8ac]" : ""}`}
                  >
                    <i />
                    {hasChatGPT ? "ChatGPT connected" : "Not connected"}
                  </span>
                </div>
                <div className="assistant-model-row grid [grid-template-columns:minmax(0,_1fr)_auto] [align-items:end] gap-2 max-[420px]:[grid-template-columns:1fr]">
                  <label className="assistant-field-label grid [gap:5px] [font-size:10px] font-bold [color:#536a73]">
                    Model
                    <Select
                      aria-label={`${name} model`}
                      value={modelByProvider[provider] ?? ""}
                      disabled={loading || !models[provider]?.length}
                      onChange={(event) => chooseModel(provider, event.target.value)}
                    >
                      {(models[provider] ?? []).map((model) => (
                        <option key={model} value={model}>
                          {model}
                        </option>
                      ))}
                    </Select>
                  </label>
                  {!active && (
                    <Button
                      variant="bare"
                      type="button"
                      className="assistant-provider-use [min-height:30px] cursor-pointer [border-radius:var(--ui-radius)] [padding:6px_9px] [font-size:10px] font-bold [color:#42606a] [background:#fff] [border:1px_solid_#d4e0e3] [font:inherit] hover:[background:#f1f6f7]"
                      disabled={loading || !modelByProvider[provider]}
                      onClick={() => chooseModel(provider, modelByProvider[provider] ?? "")}
                    >
                      Use {name}
                    </Button>
                  )}
                </div>
                {provider === "openai" && (
                  <div className="assistant-chatgpt-card grid [gap:11px] [border-radius:var(--ui-radius)] [border-color:#cfe2e5] p-3 [background:#f5fafb] [border:1px_solid_#e1e9eb]">
                    <div className="assistant-chatgpt-heading flex items-start justify-between gap-2">
                      <div>
                        <strong>ChatGPT account</strong>
                        <span>
                          {!CHATGPT_PLAN_USAGE_ENABLED
                            ? "Available when running Archboard locally"
                            : chatGPTConnected
                              ? `Connected${chatGPTEmail ? ` as ${chatGPTEmail}` : ""}`
                              : "Use your ChatGPT plan without an API key"}
                        </span>
                      </div>
                      <span
                        className={`assistant-key-status inline-flex items-center [gap:5px] [font-size:10px] font-semibold [color:#8a6a39] ${chatGPTConnected ? "saved [font-size:11px] [color:#9aa8ac]" : ""}`}
                      >
                        <i />
                        {!CHATGPT_PLAN_USAGE_ENABLED ? "Local only" : chatGPTConnected ? "Connected" : "Not connected"}
                      </span>
                    </div>
                    {!CHATGPT_PLAN_USAGE_ENABLED ? (
                      <div className="grid [gap:8px] [font-size:10px] [line-height:1.5] [color:var(--text-secondary)]">
                        <p className="[margin:0]">{CHATGPT_PLAN_DISABLED_MESSAGE}</p>
                        <a
                          className="font-bold [color:var(--button-hover-color)] [text-underline-offset:2px] [text-decoration:underline]"
                          href={ARCHBOARD_GITHUB_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Open GitHub to run Archboard locally ↗
                        </a>
                      </div>
                    ) : chatGPTConnected ? (
                      <div className="assistant-chatgpt-actions flex flex-wrap items-center [gap:7px]">
                        <Button
                          variant="bare"
                          type="button"
                          className={
                            authMethod === "chatgpt"
                              ? "assistant-chatgpt-selected [min-height:36px] [border-radius:var(--ui-radius)] [padding:6px_9px] [font-size:10px] font-bold [color:#176b7d] [background:#eaf5f6] [border:1px_solid_#b9d9dd] [font:inherit]"
                              : "assistant-provider-use [min-height:30px] cursor-pointer [border-radius:var(--ui-radius)] [padding:6px_9px] [font-size:10px] font-bold [color:#42606a] [background:#fff] [border:1px_solid_#d4e0e3] [font:inherit] hover:[background:#f1f6f7]"
                          }
                          onClick={() => chooseAuthMethod("chatgpt")}
                        >
                          {authMethod === "chatgpt" ? "Using ChatGPT plan" : "Use ChatGPT plan"}
                        </Button>
                        {authMethod === "chatgpt" && (
                          <span className="assistant-active-model [margin-left:auto] [font-size:10px] font-bold [color:#176b7d] max-[420px]:[margin-left:0] max-[420px]:[width:100%]">
                            In use
                          </span>
                        )}
                        <Button
                          variant="bare"
                          type="button"
                          className="assistant-key-remove [min-height:30px] cursor-pointer [border-radius:var(--ui-radius)] [border-color:#efdada] [padding:6px_9px] [font-size:10px] font-bold [color:#a33a3a] [background:#fff] [border:1px_solid_#d4e0e3] [font:inherit] hover:[background:#fff5f4]"
                          onClick={disconnectChatGPT}
                        >
                          Disconnect
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="bare"
                        type="button"
                        className="assistant-chatgpt-connect [min-height:36px] [width:100%] cursor-pointer [justify-self:start] [border-radius:var(--ui-radius)] [padding:7px_10px] [font-size:10px] font-bold [color:#fff] [background:#176b7d] [border:1px_solid_#176b7d] [font:inherit] disabled:[cursor:wait] disabled:[opacity:0.65]"
                        disabled={flowBusy}
                        onClick={() => void prepareChatGPTSignIn()}
                      >
                        {flowBusy ? "Opening ChatGPT…" : "Sign in with ChatGPT"}
                      </Button>
                    )}
                    {flowNotice && (
                      <p
                        className="assistant-chatgpt-success [margin:0] [font-size:10px] font-semibold [color:#287a65]"
                        role="status"
                      >
                        {flowNotice}
                      </p>
                    )}
                    {waitingForBrowser && (
                      <div className="assistant-chatgpt-waiting" role="status">
                        <span className="assistant-chatgpt-spinner" aria-hidden="true" />
                        <span>Approve access in the ChatGPT window.</span>
                        <Button
                          variant="bare"
                          type="button"
                          onClick={() => {
                            popupRef.current?.close();
                            popupRef.current = null;
                            setWaitingForBrowser(false);
                            setFlowNotice("");
                          }}
                        >
                          Use the redirect URL instead
                        </Button>
                      </div>
                    )}
                    {!chatGPTConnected && !authUrl && callbackServerChecked && !helperRedirect && (
                      <p className="assistant-chatgpt-plan-note [margin:0] [font-size:10px] [line-height:1.5] [color:#687d85]">
                        OpenAI only returns the sign-in to <code>127.0.0.1</code>. Start Archboard with{" "}
                        <code>npm run dev</code> for automatic sign-in, or open the link below and paste the redirect
                        URL.
                      </p>
                    )}
                    {authUrl && !waitingForBrowser && (
                      <div className="assistant-chatgpt-flow grid gap-2 pt-2 [border-top:1px_solid_#e1e9eb]">
                        <a
                          className="assistant-chatgpt-link inline-flex [min-height:32px] items-center [justify-self:start] [border-radius:var(--ui-radius)] [padding:7px_10px] [font-size:10px] font-bold [color:#fff] [background:#17313d] [text-decoration:none] hover:[background:#294650]"
                          href={authUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Continue with ChatGPT ↗
                        </a>
                        <p>
                          {helperRedirect ? (
                            "If the sign-in window was blocked, approve access and use the redirect URL below as a fallback."
                          ) : (
                            <>
                              After approving access the sign-in tab lands on a <code>127.0.0.1</code> page that
                              can&apos;t load. That&apos;s expected — copy the full URL from its address bar, then paste
                              it below.
                            </>
                          )}
                        </p>
                        <label className="assistant-field-label grid [gap:5px] [font-size:10px] font-bold [color:#536a73]">
                          Redirect URL
                          <Text
                            type="url"
                            autoComplete="off"
                            value={callbackUrl}
                            onChange={(event) => setCallbackUrl(event.target.value)}
                            placeholder={`${redirectUri}?code=…&state=…`}
                          />
                        </label>
                        <div className="assistant-chatgpt-paste flex flex-wrap [gap:7px] max-[420px]:grid max-[420px]:[grid-template-columns:1fr]">
                          <Button
                            variant="bare"
                            type="button"
                            className="assistant-key-save [min-height:30px] cursor-pointer [border-radius:var(--ui-radius)] [border-color:#176b7d] [padding:6px_9px] [font-size:10px] font-bold [color:#42606a] [background:#fff] [border:1px_solid_#d4e0e3] [font:inherit] disabled:cursor-not-allowed disabled:[border-color:#9aafb4] disabled:[color:#f1f5f6] disabled:[background:#9aafb4]"
                            onClick={() => void pasteCallbackUrl()}
                          >
                            Paste from clipboard
                          </Button>
                          <Button
                            variant="bare"
                            type="button"
                            className="assistant-key-save [min-height:30px] cursor-pointer [border-radius:var(--ui-radius)] [border-color:#176b7d] [padding:6px_9px] [font-size:10px] font-bold [color:#42606a] [background:#fff] [border:1px_solid_#d4e0e3] [font:inherit] disabled:cursor-not-allowed disabled:[border-color:#9aafb4] disabled:[color:#f1f5f6] disabled:[background:#9aafb4]"
                            disabled={flowBusy || !callbackUrl.trim()}
                            onClick={() => void finishChatGPTSignIn()}
                          >
                            {flowBusy ? "Checking sign-in…" : "Finish sign-in"}
                          </Button>
                        </div>
                      </div>
                    )}
                    {chatGPTConnected && authMethod !== "api_key" && (
                      <p className="assistant-chatgpt-plan-note [margin:0] [font-size:10px] [line-height:1.5] [color:#687d85]">
                        OpenAI plan usage is included with your ChatGPT account.{" "}
                        <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">
                          View usage
                        </a>
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>
        <section className="assistant-settings-section assistant-api-configurations mb-4 grid gap-3">
          <div className="assistant-custom-api-section">
            <div className="assistant-api-card-heading">
              <div>
                <strong>{editingApiConfiguration ? "Edit custom API" : "Add a custom API"}</strong>
                <span>Configure Claude or another OpenAI-compatible or Anthropic Messages API</span>
              </div>
            </div>
            <div className="assistant-custom-api-fields">
              <label className="assistant-field-label">
                Provider name *
                <Text
                  required
                  value={apiConfigurationDraft.name}
                  onChange={(event) => setApiConfigurationDraft((draft) => ({ ...draft, name: event.target.value }))}
                  placeholder="e.g. My company gateway"
                  autoComplete="off"
                />
              </label>
              <label className="assistant-field-label">
                API format
                <Select
                  value={apiConfigurationDraft.apiFormat}
                  onChange={(event) =>
                    setApiConfigurationDraft((draft) => {
                      const apiFormat: AssistantApiFormat =
                        event.target.value === "anthropic-messages" ? "anthropic-messages" : "openai-completions";
                      const previousDefault =
                        draft.apiFormat === "anthropic-messages"
                          ? "https://api.anthropic.com"
                          : "https://api.openai.com/v1";
                      const nextDefault =
                        apiFormat === "anthropic-messages" ? "https://api.anthropic.com" : "https://api.openai.com/v1";
                      return {
                        ...draft,
                        apiFormat,
                        baseUrl: !draft.baseUrl || draft.baseUrl === previousDefault ? nextDefault : draft.baseUrl,
                      };
                    })
                  }
                >
                  <option value="openai-completions">OpenAI-compatible Chat Completions</option>
                  <option value="anthropic-messages">Anthropic Messages</option>
                </Select>
              </label>
              <label className="assistant-field-label assistant-custom-api-wide">
                API endpoint / base URL *
                <Text
                  required
                  type="url"
                  value={apiConfigurationDraft.baseUrl}
                  onChange={(event) => setApiConfigurationDraft((draft) => ({ ...draft, baseUrl: event.target.value }))}
                  placeholder="https://api.example.com/v1"
                  autoComplete="url"
                />
              </label>
              <label className="assistant-field-label">
                Provider API key {editingApiConfiguration ? "(optional to replace)" : "*"}
                <Text
                  required={!editingApiConfiguration}
                  type="password"
                  autoComplete="new-password"
                  value={apiConfigurationDraft.apiKey}
                  onChange={(event) => setApiConfigurationDraft((draft) => ({ ...draft, apiKey: event.target.value }))}
                  placeholder={editingApiConfiguration ? "Leave blank to keep the saved key" : "Paste API key"}
                />
              </label>
              <label className="assistant-field-label">
                Model ID *
                <Text
                  required
                  value={apiConfigurationDraft.modelId}
                  onChange={(event) => setApiConfigurationDraft((draft) => ({ ...draft, modelId: event.target.value }))}
                  placeholder="e.g. gpt-4o-mini"
                  autoComplete="off"
                />
              </label>
              <label className="assistant-field-label">
                Context window (tokens) *
                <Text
                  type="number"
                  required
                  min={1024}
                  max={10_000_000}
                  value={apiConfigurationDraft.contextWindow}
                  onChange={(event) =>
                    setApiConfigurationDraft((draft) => ({ ...draft, contextWindow: event.target.value }))
                  }
                />
              </label>
              <label className="assistant-field-label">
                Max output tokens *
                <Text
                  type="number"
                  required
                  min={1}
                  max={1_000_000}
                  value={apiConfigurationDraft.maxTokens}
                  onChange={(event) =>
                    setApiConfigurationDraft((draft) => ({ ...draft, maxTokens: event.target.value }))
                  }
                />
              </label>
              <label className="assistant-custom-api-images">
                <input
                  type="checkbox"
                  checked={apiConfigurationDraft.supportsImages}
                  onChange={(event) =>
                    setApiConfigurationDraft((draft) => ({ ...draft, supportsImages: event.target.checked }))
                  }
                />
                This model accepts image attachments
              </label>
              <p className="assistant-custom-api-help assistant-custom-api-wide">
                Use the provider’s API base URL. The API format determines which request protocol Archboard sends.
                Custom endpoints must allow browser requests from this site.
              </p>
            </div>
            <div className="assistant-custom-api-actions">
              <Button
                variant="bare"
                type="button"
                className="assistant-api-primary-action"
                disabled={loading}
                onClick={saveApiConfiguration}
              >
                {editingApiConfiguration ? "Save configuration" : "Add and use configuration"}
              </Button>
              {editingApiConfiguration && (
                <Button
                  variant="bare"
                  type="button"
                  className="assistant-api-secondary-action"
                  onClick={() => {
                    setEditingApiConfiguration(null);
                    setApiConfigurationDraft(emptyApiConfigurationDraft());
                    setError("");
                  }}
                >
                  Cancel
                </Button>
              )}
            </div>
          </div>

          {apiConfigurations.length > 0 && (
            <div className="assistant-custom-api-list">
              {apiConfigurations.map((configuration) => {
                const active = selectedProvider === configuration.id;
                return (
                  <article className={`assistant-custom-api-item${active ? " active" : ""}`} key={configuration.id}>
                    <div className="assistant-custom-api-item-copy">
                      <strong>{configuration.name}</strong>
                      <span>{configuration.modelId}</span>
                      <code>{configuration.baseUrl}</code>
                    </div>
                    <div className="assistant-custom-api-item-meta">
                      <span>
                        {configuration.apiFormat === "anthropic-messages" ? "Anthropic Messages" : "OpenAI-compatible"}
                      </span>
                      <span>{configuration.hasApiKey ? "Key saved" : "No key"}</span>
                    </div>
                    <div className="assistant-custom-api-item-actions">
                      <Button
                        variant="bare"
                        type="button"
                        className="assistant-api-primary-action"
                        disabled={active}
                        onClick={() => chooseModel(configuration.id, configuration.modelId)}
                      >
                        {active ? "Active" : "Use configuration"}
                      </Button>
                      <Button
                        variant="bare"
                        type="button"
                        className="assistant-api-secondary-action"
                        onClick={() => editApiConfiguration(configuration)}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="bare"
                        type="button"
                        className="assistant-key-remove"
                        onClick={() => deleteApiConfiguration(configuration)}
                      >
                        Remove
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          <p className="assistant-settings-note">
            API keys and ChatGPT sign-in credentials stay in this browser and go directly to the provider. Archboard
            does not receive them.
          </p>
        </section>
        {spend && (
          <section className="assistant-settings-section assistant-spend mb-4 grid [grid-template-columns:1fr_auto] items-center gap-2.5 [border-radius:var(--ui-radius)] p-3 [background:#fff] [border:1px_solid_#e1e9eb]">
            <div>
              <strong>{usingChatGPT ? "ChatGPT plan" : "Spend to date"}</strong>
              <span>{usingChatGPT ? "Usage is covered by your plan" : "Tracked assistant usage"}</span>
            </div>
            <strong className="assistant-spend-value [font-size:20px] [letter-spacing:-0.03em] [color:#176b7d]">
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
          <section className="assistant-settings-section assistant-conversation-settings mb-4 grid gap-2.5">
            <div className="assistant-settings-title mb-0.5 flex items-center justify-between [font-size:12px] [color:#294650] max-[700px]:items-start max-[700px]:gap-2">
              <strong>Conversation</strong>
              <span>Manage saved assistant data</span>
            </div>
            <div className="assistant-forget-card">
              <div className="assistant-forget-copy">
                <strong>Forget assistant history</strong>
                <span>Delete saved conversations for every project. API keys and provider settings stay.</span>
              </div>
              <Button
                variant="bare"
                type="button"
                className="assistant-forget-button"
                disabled={forgetBusy}
                onClick={() => void forgetHistory()}
              >
                <Trash2 size={14} /> {forgetBusy ? "Deleting conversations…" : "Forget history"}
              </Button>
            </div>
            {notice && (
              <p className="assistant-settings-notice [margin:0] [font-size:10px] [color:#287a65]" role="status">
                {notice}
              </p>
            )}
          </section>
        ) : null}
      </div>
      {message && (
        <p
          className="assistant-error assistant-settings-error [margin:0] flex-none [padding:8px_16px] [font-size:12px] [color:#a32828] [background:#fff3f1] [border-top:1px_solid_#f0d9d5]"
          role="alert"
        >
          {message}
        </p>
      )}
    </section>
  );
}
