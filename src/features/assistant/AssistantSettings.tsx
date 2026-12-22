import { Data, Effect, Fiber, Schedule, Schema } from "effect";
import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "../../components/ui/Button";
import { Checkbox } from "../../components/ui/Checkbox";
import { Eyebrow } from "../../components/ui/Eyebrow";
import { Select } from "../../components/ui/Select";
import { Text } from "../../components/ui/Text";
import { useLatestValue } from "../../components/useLatestValue";
import { isRecord } from "../../lib/validation";
import type { AssistantProvider } from "../projects/projectStorage";
import { ASSISTANT_OPERATIONS_ENABLED } from "./assistant.constants";
import type { AssistantApiConfigurationSummary, AssistantApiFormat } from "./assistantAgent";
import { ProviderField } from "./AssistantFields";
import { loadAssistantModule } from "./assistantLoader";
import { AssistantUnavailableNotice } from "./AssistantUnavailableNotice";

type AssistantModule = Awaited<ReturnType<typeof loadAssistantModule>>;
type SelectableProvider = "openai" | `custom-${string}`;
type Selection = { provider: SelectableProvider; model: string };
type AssistantSettingsProps = {
  activeProvider?: AssistantProvider;
  activeModel?: string;
  onChange?: (selection: Selection) => void;
  onDone?: () => void;
  onForget?: () => Effect.Effect<void>;
  notice?: string;
  spend?: () => Promise<number | null>;
  error?: string;
  className?: string;
};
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

class SettingsError extends Data.TaggedError("SettingsError")<{ message: string; cause: unknown }> {}
function settingsFailure(cause: unknown) {
  return new SettingsError({
    message: cause instanceof Error ? cause.message : "Assistant settings could not be loaded.",
    cause,
  });
}
const loadModule = Effect.tryPromise({ try: loadAssistantModule, catch: settingsFailure }).pipe(
  Effect.withSpan("assistant.loadModule"),
);

function callbackData<T>(url: string, schema: Schema.Decoder<T>) {
  return Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      try: (signal) => fetch(url, { headers: { accept: "application/json" }, cache: "no-store", signal }),
      catch: settingsFailure,
    }).pipe(Effect.withSpan("assistant.fetchCallback"));
    if (!response.ok) {
      return null;
    }
    const data: unknown = yield* Effect.tryPromise({ try: () => response.json(), catch: settingsFailure }).pipe(
      Effect.withSpan("assistant.readCallback"),
    );
    return yield* Schema.decodeUnknownEffect(schema)(data);
  })
    .pipe(Effect.withSpan("assistant.callback"))
    .pipe(Effect.timeout(900))
    .pipe(Effect.catch(() => Effect.succeed(null)));
}
const helperSchema = Schema.Struct({ available: Schema.Literal(true), redirectUri: Schema.String });
function callbackHelperAt(url: string) {
  return Effect.gen(function* () {
    const data = yield* callbackData(url, helperSchema);
    const redirect = data && URL.parse(data.redirectUri);
    return redirect?.hostname === "127.0.0.1" && redirect.pathname === "/auth/callback"
      ? (data?.redirectUri ?? "")
      : "";
  }).pipe(Effect.withSpan("assistant.checkHelper"));
}
const discoverCallback = Effect.gen(function* () {
  const sameOrigin = yield* callbackHelperAt(chatGPTCallbackStatusPath);
  if (sameOrigin || !isLocalHost(window.location.hostname)) {
    return sameOrigin;
  }
  const candidates = yield* Effect.forEach(
    chatGPTCallbackPorts,
    (port) => callbackHelperAt(`http://127.0.0.1:${port}${chatGPTCallbackStatusPath}`),
    { concurrency: "unbounded" },
  );
  return candidates.find(Boolean) ?? "";
}).pipe(Effect.withSpan("assistant.discoverCallback"));

export function AssistantSettings(props: AssistantSettingsProps) {
  const { className = "" } = props;
  if (ASSISTANT_OPERATIONS_ENABLED) {
    return <AssistantSettingsContent {...props} />;
  }

  return (
    <section
      className={`assistant-settings flex [min-height:0] flex-1 flex-col dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&_.assistant-chatgpt-connect]:border-ui-teal-840 [&_.assistant-chatgpt-connect]:bg-ui-teal-840 [&_.assistant-chatgpt-connect]:text-white [&_input]:min-h-10 [&_input]:w-full [&_input]:rounded-(--ui-radius) [&_input]:bg-(--surface-control) [&_input]:p-[7px_9px] [&_input]:[font-family:inherit] [&_input]:text-ui-12 [&_input]:text-(--control-text) [&_input]:[border:1px_solid_var(--control-border)] [&_input:focus]:border-ui-teal-840 [&_input:focus]:[outline:2px_solid_var(--color-ui-teal-560)] [&_input:focus]:[outline-offset:1px] [&_label]:grid [&_label]:gap-1.5 [&_label]:text-ui-11 [&_label]:font-bold [&_label]:text-ui-slate-260 [&_p]:m-0 [&_p]:text-ui-10 [&_p]:leading-[1.5] [&_p]:text-ui-slate-200 [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-(--ui-radius) [&_select]:bg-(--surface-control) [&_select]:p-[7px_9px] [&_select]:[font-family:inherit] [&_select]:text-ui-12 [&_select]:text-(--control-text) [&_select]:[border:1px_solid_var(--control-border)] [&_select:focus]:border-ui-teal-840 [&_select:focus]:[outline:2px_solid_var(--color-ui-teal-560)] [&_select:focus]:[outline-offset:1px] [background:var(--color-ui-blue-20)]${className ? ` ${className}` : ""}`}
      aria-label="Assistant settings"
    >
      <div className="flex-1 [overflow-y:auto] [padding:14px_14px_18px] max-[700px]:[padding:12px_10px_18px] [.profile-assistant-settings_&]:grid [.profile-assistant-settings_&]:flex-none [.profile-assistant-settings_&]:gap-4 [.profile-assistant-settings_&]:overflow-visible [.profile-assistant-settings_&]:p-[clamp(20px,_3vw,_30px)] [.settings-page_.profile-assistant-settings_&]:p-0">
        <AssistantUnavailableNotice />
      </div>
    </section>
  );
}

function AssistantSettingsContent({
  activeProvider,
  activeModel,
  onChange,
  onDone,
  onForget,
  notice,
  spend,
  error: externalError,
  className = "",
}: AssistantSettingsProps) {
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

  const applyCallbackRef = useRef<(url: string) => void>(() => {});
  const pendingStateRef = useRef("");
  const handledCallbackRef = useRef("");

  useEffect(() => {
    const load = Effect.gen(function* () {
      const module = yield* loadModule;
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
        const result = yield* Effect.result(module.availableChatGPTAssistantModels());
        if (result._tag === "Success") {
          const accountModels = result.success;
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
        } else {
          accountError = result.failure.message;
        }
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
      const spend = spendRef.current;
      if (spend) {
        const total = yield* Effect.tryPromise({ try: spend, catch: settingsFailure }).pipe(
          Effect.withSpan("assistant.spend"),
        );
        setSpendValue(total);
      }
    }).pipe(Effect.withSpan("assistant.settings"));
    const loading = Effect.runFork(
      load.pipe(
        Effect.match({
          onFailure: (failure) => {
            setError(failure.message);
            setLoading(false);
          },
          onSuccess: () => setLoading(false),
        }),
      ),
    );
    return () => {
      Effect.runFork(Fiber.interrupt(loading));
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
    window.dispatchEvent(new Event("archboard-assistant-settings-changed"));
    onChange?.(selection);
  };

  const chooseModel = (provider: SelectableProvider, modelId: string) => {
    if (moduleRef.current && !moduleRef.current.saveAssistantModel(provider, modelId)) {
      setError("The model preference could not be saved in this browser.");
      return;
    }
    setModelByProvider((current) => ({ ...current, [provider]: modelId }));
    setError("");
    window.dispatchEvent(new Event("archboard-assistant-settings-changed"));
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
    const discovery = Effect.gen(function* () {
      const redirect = yield* discoverCallback;
      setCallbackServerChecked(true);
      if (redirect) {
        setHelperRedirect(redirect);
      }
      return redirect;
    });
    const checking = Effect.runFork(
      discovery.pipe(Effect.repeat({ schedule: Schedule.spaced(1200), while: (redirect) => !redirect })),
    );
    return () => {
      Effect.runFork(Fiber.interrupt(checking));
    };
  }, []);

  // The identity provider can sever window.opener, so also check the local listener.
  useEffect(() => {
    if (!helperRedirect) {
      return;
    }
    const callbackSchema = Schema.Struct({ callback: Schema.Struct({ url: Schema.String }) });
    const tick = Effect.gen(function* () {
      const data = yield* callbackData("/__archboard/chatgpt-callback", callbackSchema);
      if (data) {
        applyCallbackRef.current(data.callback.url);
      }
    });
    const polling = Effect.runFork(tick.pipe(Effect.repeat(Schedule.spaced(900))));
    return () => {
      Effect.runFork(Fiber.interrupt(polling));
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

  const applySignIn = (redirectUrl: string) => {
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
    const flow = Effect.gen(function* () {
      const module = moduleRef.current ?? (yield* loadModule);
      moduleRef.current = module;
      const result = yield* module.completeChatGPTSignIn(redirectUrl);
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
      const accountModels = yield* module.availableChatGPTAssistantModels();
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
    });
    runSignIn(flow);
  };
  function runSignIn<E extends Error>(flow: Effect.Effect<void, E>) {
    const handled = flow.pipe(
      Effect.catch((error_) =>
        Effect.sync(() => {
          setFlowNotice("");
          setError(error_.message);
        }),
      ),
    );
    Effect.runFork(handled.pipe(Effect.ensuring(Effect.sync(() => setFlowBusy(false)))));
  }
  useLatestValue(applyCallbackRef, (url) => {
    void applySignIn(url);
  });

  const prepareChatGPTSignIn = () => {
    setFlowBusy(true);
    setError("");
    setFlowNotice("");
    const flow = Effect.gen(function* () {
      const module = moduleRef.current ?? (yield* loadModule);
      moduleRef.current = module;
      const discoveredRedirect = helperRedirectRef.current || (yield* discoverCallback);
      if (discoveredRedirect && !helperRedirectRef.current) {
        setHelperRedirect(discoveredRedirect);
      }
      const redirect = discoveredRedirect || module.defaultChatGPTSignInRedirect;
      const { authorizationUrl, redirectUri: nextRedirectUri } = yield* module.beginChatGPTSignIn(redirect);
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
    });
    runSignIn(flow);
  };

  const pasteCallbackUrl = () => {
    const paste = Effect.gen(function* () {
      const text = yield* Effect.tryPromise({ try: () => navigator.clipboard.readText(), catch: settingsFailure }).pipe(
        Effect.withSpan("assistant.pasteCallback"),
      );
      if (!text.trim()) {
        setError("The clipboard is empty. Copy the full redirect URL from the sign-in tab first.");
        return;
      }
      setCallbackUrl(text.trim());
      setError("");
    });
    Effect.runFork(
      paste.pipe(
        Effect.catch(() =>
          Effect.sync(() =>
            setError("This browser blocked clipboard access. Paste the URL into the field with Ctrl+V (⌘V on Mac)."),
          ),
        ),
      ),
    );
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

  const forgetHistory = () => {
    if (!onForget || forgetBusy) {
      return;
    }
    setForgetBusy(true);
    setError("");
    Effect.runFork(onForget().pipe(Effect.ensuring(Effect.sync(() => setForgetBusy(false)))));
  };

  const message = error || externalError || "";
  const usingChatGPT = selectedProvider === "openai" && authMethod === "chatgpt";
  return (
    <section
      className={`assistant-settings flex [min-height:0] flex-1 flex-col dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&_.assistant-chatgpt-connect]:border-ui-teal-840 [&_.assistant-chatgpt-connect]:bg-ui-teal-840 [&_.assistant-chatgpt-connect]:text-white [&_input]:min-h-10 [&_input]:w-full [&_input]:rounded-(--ui-radius) [&_input]:bg-(--surface-control) [&_input]:p-[7px_9px] [&_input]:[font-family:inherit] [&_input]:text-ui-12 [&_input]:text-(--control-text) [&_input]:[border:1px_solid_var(--control-border)] [&_input:focus]:border-ui-teal-840 [&_input:focus]:[outline:2px_solid_var(--color-ui-teal-560)] [&_input:focus]:[outline-offset:1px] [&_label]:grid [&_label]:gap-1.5 [&_label]:text-ui-11 [&_label]:font-bold [&_label]:text-ui-slate-260 [&_p]:m-0 [&_p]:text-ui-10 [&_p]:leading-[1.5] [&_p]:text-ui-slate-200 [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-(--ui-radius) [&_select]:bg-(--surface-control) [&_select]:p-[7px_9px] [&_select]:[font-family:inherit] [&_select]:text-ui-12 [&_select]:text-(--control-text) [&_select]:[border:1px_solid_var(--control-border)] [&_select:focus]:border-ui-teal-840 [&_select:focus]:[outline:2px_solid_var(--color-ui-teal-560)] [&_select:focus]:[outline-offset:1px] [background:var(--color-ui-blue-20)]${className ? ` ${className}` : ""}`}
      aria-label="Assistant settings"
    >
      {onDone && (
        <div className="assistant-settings-heading flex [min-height:58px] items-center justify-between [padding:10px_16px] [border-bottom:1px_solid_var(--color-ui-teal-200)] [&_strong]:text-ui-14 [&_strong]:text-ui-blue-160 [&>div]:grid [&>div]:gap-ui-3">
          <div>
            <Eyebrow>Preferences</Eyebrow>
            <strong>Assistant settings</strong>
          </div>
          <Button type="button" variant="primary" onClick={onDone}>
            Done
          </Button>
        </div>
      )}
      <div className="flex-1 [overflow-y:auto] [padding:14px_14px_18px] max-[700px]:[padding:12px_10px_18px] [.profile-assistant-settings_&]:grid [.profile-assistant-settings_&]:flex-none [.profile-assistant-settings_&]:gap-4 [.profile-assistant-settings_&]:overflow-visible [.profile-assistant-settings_&]:p-[clamp(20px,_3vw,_30px)] [.settings-page_.profile-assistant-settings_&]:p-0">
        <section className="assistant-provider-section mb-4 grid gap-2.5 dark:border-(--border-subtle) [.profile-assistant-settings_&]:mb-0 [.profile-assistant-settings_&]:grid-cols-[minmax(0,_1fr)] [.profile-assistant-settings_&]:gap-3.5 max-[900px]:[.profile-assistant-settings_&]:grid-cols-[1fr]">
          <div className="mb-0.5 flex items-center justify-between text-ui-12 text-ui-blue-160 max-[700px]:items-start max-[700px]:gap-2 [&_span]:text-ui-10 [&_span]:font-medium [&_span]:text-ui-slate-170 [&>div]:grid [&>div]:gap-ui-3 max-[700px]:[&>span]:text-right [.assistant-settings_&>span]:text-ui-slate-270 dark:[.profile-assistant-settings_&]:text-(--text-primary) dark:[.profile-assistant-settings_&_strong]:text-(--text-primary) [.profile-assistant-settings_&>div>span]:text-ui-slate-270 [.profile-assistant-settings_.assistant-provider-section>&]:[grid-column:1_/_-1] max-[900px]:[.profile-assistant-settings_.assistant-provider-section>&]:[grid-column:auto]">
            <div>
              <strong>Provider configurations</strong>
              <span>{loading ? "Loading…" : "Choose a built-in provider and model"}</span>
            </div>
            <div className="grid [justify-items:end] gap-1.5 max-[700px]:[justify-items:start]">
              <span className="inline-flex min-h-6.5 items-center rounded-full bg-(--surface-control) p-[4px_9px] tracking-[0] text-(--text-secondary) [text-transform:none] [border:1px_solid_var(--border-subtle)] [font:var(--text-ui-10)_'Google_Sans',_monospace]">
                {providers.length + apiConfigurations.length} configurations
              </span>
              <span className="text-ui-10 [font-weight:650] text-(--text-secondary)">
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
                className={`grid gap-3 [border-radius:var(--ui-radius)] p-3.5 [box-shadow:0_2px_8px_rgb(27_62_72_/_3%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-260)] max-[700px]:p-3 dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&.active]:border-ui-teal-580 [&.active]:shadow-[0_0_0_1px_rgb(23_107_125_/_8%)] [&.active]:[background:linear-gradient(180deg,_#fff,_#fbfefe)] [.profile-assistant-settings_&]:[grid-column:1_/_-1] [.profile-assistant-settings_&]:min-w-0 [.profile-assistant-settings_&]:grid-cols-[minmax(0,_1fr)] [.profile-assistant-settings_&]:gap-3.5 [.profile-assistant-settings_&]:p-3.5 max-[700px]:[.profile-assistant-settings_&]:grid-cols-[minmax(0,_1fr)] dark:[.profile-assistant-settings_&_strong]:text-(--text-primary) dark:[.settings-page_.profile-assistant-settings_&]:border-(--border-subtle) dark:[.settings-page_.profile-assistant-settings_&]:bg-(--surface-control) dark:[.settings-page_.profile-assistant-settings_&]:text-(--text-primary) dark:[.settings-page_.profile-assistant-settings_&]:[box-shadow:none] dark:[.settings-page_.profile-assistant-settings_&_:is(label,_strong,_.assistant-chatgpt-heading>div)]:text-(--text-primary) dark:[.settings-page_.profile-assistant-settings_&.active]:border-(--control-border-hover) dark:[.settings-page_.profile-assistant-settings_&.active]:[background:linear-gradient(180deg,_var(--surface-control),_var(--surface-panel))] ${active ? "active" : ""}`}
                key={provider}
              >
                <div className="flex items-center justify-between text-ui-12 text-ui-blue-160 [&>div]:grid [&>div]:min-w-0 [&>div]:gap-ui-3 [.profile-assistant-settings_&]:[grid-column:1_/_-1] max-[700px]:[.profile-assistant-settings_&]:[grid-column:auto]">
                  <div>
                    <strong>{name}</strong>
                    <span className="assistant-provider-role text-ui-10 font-medium text-ui-slate-270 dark:text-(--text-secondary)">
                      {active ? "Active provider" : "Available provider"}
                    </span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-ui-5 text-ui-10 font-semibold text-ui-amber-90 [&_i]:h-[7px] [&_i]:w-[7px] [&_i]:rounded-full [&_i]:bg-ui-amber-50 [&.saved]:text-ui-green-90 [&.saved_i]:bg-ui-green-70 ${hasChatGPT ? "saved text-ui-11 text-ui-slate-70" : ""}`}
                  >
                    <i />
                    {hasChatGPT ? "ChatGPT connected" : "Not connected"}
                  </span>
                </div>
                <div className="grid [grid-template-columns:minmax(0,_1fr)_auto] [align-items:end] gap-2 max-[420px]:[grid-template-columns:1fr] [&>.assistant-provider-use]:min-h-9 max-[420px]:[&>.assistant-provider-use]:w-full [.profile-assistant-settings_&]:[grid-column:1_/_-1] max-[700px]:[.profile-assistant-settings_&]:[grid-column:auto]">
                  <label className="grid gap-ui-5 text-ui-10 font-bold text-ui-slate-260 [.assistant-custom-api-fields_&]:grid [.assistant-custom-api-fields_&]:min-w-0 [.assistant-custom-api-fields_&]:gap-1.5 [.assistant-custom-api-fields_&]:text-ui-10 [.assistant-custom-api-fields_&]:[font-weight:650] [.assistant-custom-api-fields_&]:text-(--text-secondary)">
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
                      type="button"
                      variant="secondary"
                      size="compact"
                      disabled={loading || !modelByProvider[provider]}
                      onClick={() => chooseModel(provider, modelByProvider[provider] ?? "")}
                    >
                      Use {name}
                    </Button>
                  )}
                </div>
                {provider === "openai" && (
                  <div className="grid gap-ui-11 [border-radius:var(--ui-radius)] border-ui-teal-400 p-3 [background:#f5fafb] [border:1px_solid_var(--color-ui-teal-260)] [.profile-assistant-settings_&]:min-w-0 [.profile-assistant-settings_&]:[align-content:start] dark:[.settings-page_.profile-assistant-settings_&]:border-(--border-subtle) dark:[.settings-page_.profile-assistant-settings_&]:bg-(--surface-hover) dark:[.settings-page_.profile-assistant-settings_&]:text-(--text-primary)">
                    <div className="assistant-chatgpt-heading flex items-start justify-between gap-2 [&>div]:grid [&>div]:min-w-0 [&>div]:gap-ui-3 [&>div]:text-ui-11 [&>div]:text-ui-blue-160 [&>div_span]:text-ui-10 [&>div_span]:font-normal [&>div_span]:[overflow-wrap:anywhere] [&>div_span]:text-ui-slate-170 [&>div_strong]:text-ui-12 [.assistant-settings_&>div_span]:text-ui-slate-270 dark:[.settings-page_.profile-assistant-settings_&_:is(strong,_span)]:text-(--text-primary)">
                      <div>
                        <strong>ChatGPT account</strong>
                        <span>
                          {chatGPTConnected
                            ? `Connected${chatGPTEmail ? ` as ${chatGPTEmail}` : ""}`
                            : "Use your ChatGPT plan without an API key"}
                        </span>
                      </div>
                      <span
                        className={`inline-flex items-center gap-ui-5 text-ui-10 font-semibold text-ui-amber-90 [&_i]:h-[7px] [&_i]:w-[7px] [&_i]:rounded-full [&_i]:bg-ui-amber-50 [&.saved]:text-ui-green-90 [&.saved_i]:bg-ui-green-70 ${chatGPTConnected ? "saved text-ui-11 text-ui-slate-70" : ""}`}
                      >
                        <i />
                        {chatGPTConnected ? "Connected" : "Not connected"}
                      </span>
                    </div>
                    {chatGPTConnected ? (
                      <div className="flex flex-wrap items-center gap-ui-7">
                        <button
                          type="button"
                          className={
                            authMethod === "chatgpt"
                              ? "[min-height:36px] [border-radius:var(--ui-radius)] [padding:6px_9px] [font-family:inherit] text-ui-12 font-bold text-ui-teal-840 [background:var(--color-ui-teal-170)] [border:1px_solid_#b9d9dd]"
                              : "assistant-provider-use [min-height:30px] cursor-pointer [border-radius:var(--ui-radius)] [padding:6px_9px] [font-family:inherit] text-ui-12 font-bold text-ui-blue-120 [background:#fff] [border:1px_solid_var(--color-ui-teal-390)] hover:[background:#f1f6f7]"
                          }
                          onClick={() => chooseAuthMethod("chatgpt")}
                        >
                          {authMethod === "chatgpt" ? "Using ChatGPT plan" : "Use ChatGPT plan"}
                        </button>
                        {authMethod === "chatgpt" && (
                          <span className="[margin-left:auto] min-w-0 overflow-hidden text-ui-10 leading-[1.4] font-bold text-ellipsis whitespace-nowrap text-ui-slate-160 max-[420px]:[margin-left:0] max-[420px]:[width:100%] [.profile-assistant-settings_&]:rounded-full [.profile-assistant-settings_&]:bg-(--surface-hover) [.profile-assistant-settings_&]:p-[5px_9px] [.profile-assistant-settings_&]:text-(--button-primary-background) [.profile-assistant-settings_&]:[border:1px_solid_var(--border-subtle)]">
                            In use
                          </span>
                        )}
                        <Button type="button" variant="destructive" size="compact" onClick={disconnectChatGPT}>
                          Disconnect
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="primary"
                        disabled={flowBusy}
                        onClick={() => void prepareChatGPTSignIn()}
                      >
                        {flowBusy ? "Opening ChatGPT…" : "Sign in with ChatGPT"}
                      </Button>
                    )}
                    {flowNotice && (
                      <p className="[margin:0] text-ui-10 font-semibold text-ui-green-100" role="status">
                        {flowNotice}
                      </p>
                    )}
                    {waitingForBrowser && (
                      <div className="flex items-center gap-2" role="status">
                        <span
                          className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
                          aria-hidden="true"
                        />
                        <span>Approve access in the ChatGPT window.</span>
                        <Button
                          variant="secondary"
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
                      <p className="[margin:0] text-ui-10 [line-height:1.5] text-ui-slate-200 [&_a]:font-bold [&_a]:text-ui-teal-840 [&_a]:[text-underline-offset:2px] [&_a]:[text-decoration:underline] [&_code]:rounded-(--ui-radius) [&_code]:bg-ui-teal-190 [&_code]:p-[1px_4px] [&_code]:text-ui-9 [&_code]:text-ui-blue-220 [.assistant-settings_&]:text-ui-slate-270 [.profile-assistant-settings_&]:text-ui-slate-270 dark:[.settings-page_.profile-assistant-settings_&_code]:bg-(--surface-hover) dark:[.settings-page_.profile-assistant-settings_&_code]:text-(--text-primary)">
                        OpenAI only returns the sign-in to <code>127.0.0.1</code>. Start Archboard with{" "}
                        <code>npm run dev</code> for automatic sign-in, or open the link below and paste the redirect
                        URL.
                      </p>
                    )}
                    {authUrl && !waitingForBrowser && (
                      <div className="grid gap-2 pt-2 [border-top:1px_solid_var(--color-ui-teal-260)] [&_input]:text-ui-10 [&_p]:m-0 [&_p]:text-ui-10 [&_p]:leading-[1.5] [&_p]:text-ui-slate-200 [.assistant-settings_&_p]:text-ui-slate-270 dark:[.settings-page_.profile-assistant-settings_&]:border-(--border-subtle)">
                        <a
                          className="inline-flex [min-height:32px] items-center [justify-self:start] [border-radius:var(--ui-radius)] [padding:7px_10px] text-ui-10 font-bold [color:#fff] [background:var(--color-ui-blue-220)] [text-decoration:none] hover:[background:var(--color-ui-blue-160)]"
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
                        <label className="grid gap-ui-5 text-ui-10 font-bold text-ui-slate-260 [.assistant-custom-api-fields_&]:grid [.assistant-custom-api-fields_&]:min-w-0 [.assistant-custom-api-fields_&]:gap-1.5 [.assistant-custom-api-fields_&]:text-ui-10 [.assistant-custom-api-fields_&]:[font-weight:650] [.assistant-custom-api-fields_&]:text-(--text-secondary)">
                          Redirect URL
                          <Text
                            type="url"
                            autoComplete="off"
                            value={callbackUrl}
                            onChange={(event) => setCallbackUrl(event.target.value)}
                            placeholder={`${redirectUri}?code=…&state=…`}
                          />
                        </label>
                        <div className="flex flex-wrap gap-ui-7 max-[420px]:grid max-[420px]:[grid-template-columns:1fr]">
                          <Button
                            type="button"
                            variant="primary"
                            size="compact"
                            onClick={() => void pasteCallbackUrl()}
                          >
                            Paste from clipboard
                          </Button>
                          <Button
                            type="button"
                            variant="primary"
                            size="compact"
                            disabled={flowBusy || !callbackUrl.trim()}
                            onClick={() => void finishChatGPTSignIn()}
                          >
                            {flowBusy ? "Checking sign-in…" : "Finish sign-in"}
                          </Button>
                        </div>
                      </div>
                    )}
                    {chatGPTConnected && authMethod !== "api_key" && (
                      <p className="[margin:0] text-ui-10 [line-height:1.5] text-ui-slate-200 [&_a]:font-bold [&_a]:text-ui-teal-840 [&_a]:[text-underline-offset:2px] [&_a]:[text-decoration:underline] [&_code]:rounded-(--ui-radius) [&_code]:bg-ui-teal-190 [&_code]:p-[1px_4px] [&_code]:text-ui-9 [&_code]:text-ui-blue-220 [.assistant-settings_&]:text-ui-slate-270 [.profile-assistant-settings_&]:text-ui-slate-270 dark:[.settings-page_.profile-assistant-settings_&_code]:bg-(--surface-hover) dark:[.settings-page_.profile-assistant-settings_&_code]:text-(--text-primary)">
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
        <section className="mb-4 grid gap-3 dark:border-(--border-subtle) [.profile-assistant-settings_&]:mb-0">
          <div className="grid min-w-0 gap-3.5 rounded-(--ui-radius) bg-(--surface-control) p-3.5 text-(--text-primary) [border:1px_solid_var(--border-subtle)]">
            <div className="flex min-w-0 items-start justify-between gap-3 max-[700px]:flex-col [&_code]:max-w-[58%] [&_code]:text-right [&_code]:text-ui-9 [&_code]:[overflow-wrap:anywhere] [&_code]:text-(--text-secondary) max-[700px]:[&_code]:max-w-full max-[700px]:[&_code]:text-left [&_span]:text-ui-10 [&_span]:leading-[1.45] [&_span]:text-(--text-secondary) [&_strong]:text-ui-12 [&_strong]:text-(--text-primary) [&>div]:grid [&>div]:min-w-0 [&>div]:gap-1">
              <div>
                <strong>{editingApiConfiguration ? "Edit custom API" : "Add a custom API"}</strong>
                <span>Configure Claude or another OpenAI-compatible or Anthropic Messages API</span>
              </div>
            </div>
            <div className="assistant-custom-api-fields grid grid-cols-[repeat(2,_minmax(0,_1fr))] items-start gap-3 max-[700px]:grid-cols-[minmax(0,_1fr)]">
              <ProviderField>
                Provider name *
                <Text
                  required
                  value={apiConfigurationDraft.name}
                  onChange={(event) => setApiConfigurationDraft((draft) => ({ ...draft, name: event.target.value }))}
                  placeholder="e.g. My company gateway"
                  autoComplete="off"
                />
              </ProviderField>
              <ProviderField>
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
              </ProviderField>
              <label className="[grid-column:1_/_-1] max-[700px]:[grid-column:auto] [.assistant-custom-api-fields_&]:grid [.assistant-custom-api-fields_&]:min-w-0 [.assistant-custom-api-fields_&]:gap-1.5 [.assistant-custom-api-fields_&]:text-ui-10 [.assistant-custom-api-fields_&]:[font-weight:650] [.assistant-custom-api-fields_&]:text-(--text-secondary)">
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
              <ProviderField>
                Provider API key {editingApiConfiguration ? "(optional to replace)" : "*"}
                <Text
                  required={!editingApiConfiguration}
                  type="password"
                  autoComplete="new-password"
                  value={apiConfigurationDraft.apiKey}
                  onChange={(event) => setApiConfigurationDraft((draft) => ({ ...draft, apiKey: event.target.value }))}
                  placeholder={editingApiConfiguration ? "Leave blank to keep the saved key" : "Paste API key"}
                />
              </ProviderField>
              <ProviderField>
                Model ID *
                <Text
                  required
                  value={apiConfigurationDraft.modelId}
                  onChange={(event) => setApiConfigurationDraft((draft) => ({ ...draft, modelId: event.target.value }))}
                  placeholder="e.g. gpt-4o-mini"
                  autoComplete="off"
                />
              </ProviderField>
              <ProviderField>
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
              </ProviderField>
              <ProviderField>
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
              </ProviderField>
              <label className="[.assistant-settings_&]:flex [.assistant-settings_&]:min-h-9.5 [.assistant-settings_&]:items-center [.assistant-settings_&]:gap-2 [.assistant-settings_&]:text-ui-10 [.assistant-settings_&]:text-(--text-secondary)">
                <Checkbox
                  checked={apiConfigurationDraft.supportsImages}
                  onChange={(supportsImages) => setApiConfigurationDraft((draft) => ({ ...draft, supportsImages }))}
                />
                This model accepts image attachments
              </label>
              <p className="[grid-column:1_/_-1] m-0 text-ui-10 leading-[1.45] text-(--text-secondary) max-[700px]:[grid-column:auto]">
                Use the provider’s API base URL. The API format determines which request protocol Archboard sends.
                Custom endpoints must allow browser requests from this site.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="primary" size="compact" disabled={loading} onClick={saveApiConfiguration}>
                {editingApiConfiguration ? "Save configuration" : "Add and use configuration"}
              </Button>
              {editingApiConfiguration && (
                <Button
                  type="button"
                  variant="secondary"
                  size="compact"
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
            <div className="grid gap-2.5">
              {apiConfigurations.map((configuration) => {
                const active = selectedProvider === configuration.id;
                return (
                  <article
                    className={`grid min-w-0 grid-cols-[minmax(0,_1fr)_auto_auto] items-center gap-3 rounded-(--ui-radius) bg-(--surface-control) p-3.5 text-(--text-primary) [border:1px_solid_var(--border-subtle)] max-[700px]:grid-cols-[minmax(0,_1fr)] max-[700px]:[align-items:stretch] [&.active]:border-(--control-border-hover) [&.active]:shadow-[inset_3px_0_var(--control-border-hover)] assistant-custom-api-item${active ? " active" : ""}`}
                    key={configuration.id}
                  >
                    <div className="grid min-w-0 gap-1 [&_code]:max-w-full [&_code]:text-left [&_code]:text-ui-9 [&_code]:[overflow-wrap:anywhere] [&_code]:text-(--text-secondary) [&_span]:text-ui-10 [&_span]:text-(--text-secondary) [&_strong]:text-ui-12 [&_strong]:text-(--text-primary)">
                      <strong>{configuration.name}</strong>
                      <span>{configuration.modelId}</span>
                      <code>{configuration.baseUrl}</code>
                    </div>
                    <div className="grid [justify-items:end] gap-1 whitespace-nowrap max-[700px]:[justify-items:start] [&_span]:text-ui-10 [&_span]:text-(--text-secondary)">
                      <span>
                        {configuration.apiFormat === "anthropic-messages" ? "Anthropic Messages" : "OpenAI-compatible"}
                      </span>
                      <span>{configuration.hasApiKey ? "Key saved" : "No key"}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 max-[700px]:[&>button]:[flex:1_1_auto]">
                      <Button
                        type="button"
                        variant="primary"
                        size="compact"
                        disabled={active}
                        onClick={() => chooseModel(configuration.id, configuration.modelId)}
                      >
                        {active ? "Active" : "Use configuration"}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="compact"
                        onClick={() => editApiConfiguration(configuration)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="compact"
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
          <p className="assistant-settings-note [.assistant-settings_&]:text-ui-slate-270 [.profile-assistant-settings_&]:[grid-column:1_/_-1] [.profile-assistant-settings_&]:text-ui-11 [.profile-assistant-settings_&]:text-ui-slate-270 max-[900px]:[.profile-assistant-settings_&]:[grid-column:auto]">
            API keys and ChatGPT sign-in credentials stay in this browser and go directly to the provider. Archboard
            does not receive them.
          </p>
        </section>
        {spend && (
          <section className="mb-4 grid [grid-template-columns:1fr_auto] items-center gap-2.5 [border-radius:var(--ui-radius)] p-3 [background:#fff] [border:1px_solid_var(--color-ui-teal-260)] dark:border-(--border-subtle) [&_a]:font-bold [&_a]:text-ui-teal-840 [&_a]:[text-underline-offset:2px] [&_a]:[text-decoration:underline] [&_small]:[grid-column:1_/_-1] [&_small]:text-ui-10 [&_small]:text-ui-slate-170 [&>div]:grid [&>div]:gap-ui-3 [&>div]:text-ui-12 [&>div]:text-ui-blue-160 [&>div_span]:text-ui-10 [&>div_span]:text-ui-slate-170 [.assistant-settings_&_small]:text-ui-slate-270 [.assistant-settings_&>div_span]:text-ui-slate-270 [.profile-assistant-settings_&]:[grid-column:1_/_-1] [.profile-assistant-settings_&]:mb-0 [.profile-assistant-settings_&_small]:text-ui-slate-270 [.profile-assistant-settings_&>div_span]:text-ui-slate-270">
            <div>
              <strong>{usingChatGPT ? "ChatGPT plan" : "Spend to date"}</strong>
              <span>{usingChatGPT ? "Usage is covered by your plan" : "Tracked assistant usage"}</span>
            </div>
            <strong className="text-ui-20 [letter-spacing:-0.03em] text-ui-teal-840">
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
          <section className="mb-4 grid gap-2.5 dark:border-(--border-subtle) [.profile-assistant-settings_&]:[grid-column:1_/_-1] [.profile-assistant-settings_&]:mb-0">
            <div className="mb-0.5 flex items-center justify-between text-ui-12 text-ui-blue-160 max-[700px]:items-start max-[700px]:gap-2 [&_span]:text-ui-10 [&_span]:font-medium [&_span]:text-ui-slate-170 [&>div]:grid [&>div]:gap-ui-3 max-[700px]:[&>span]:text-right [.assistant-settings_&>span]:text-ui-slate-270 dark:[.profile-assistant-settings_&]:text-(--text-primary) dark:[.profile-assistant-settings_&_strong]:text-(--text-primary) [.profile-assistant-settings_&>div>span]:text-ui-slate-270 [.profile-assistant-settings_.assistant-provider-section>&]:[grid-column:1_/_-1] max-[900px]:[.profile-assistant-settings_.assistant-provider-section>&]:[grid-column:auto]">
              <strong>Conversation</strong>
              <span>Manage saved assistant data</span>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-(--ui-radius) bg-(--surface-control) p-[14px_16px] [border:1px_solid_var(--border-subtle)] max-[700px]:flex-col max-[700px]:[align-items:stretch] dark:[.settings-page_.profile-assistant-settings_&]:border-(--border-subtle) dark:[.settings-page_.profile-assistant-settings_&]:bg-(--surface-control)">
              <div className="grid min-w-0 gap-1 [&_span]:text-ui-10 [&_span]:leading-[1.45] [&_span]:text-(--text-secondary) [&_strong]:text-ui-12 [&_strong]:text-(--text-primary) dark:[.settings-page_.profile-assistant-settings_&_span]:text-(--text-secondary) dark:[.settings-page_.profile-assistant-settings_&_strong]:text-(--text-primary)">
                <strong>Forget assistant history</strong>
                <span>Delete saved conversations for every project. API keys and provider settings stay.</span>
              </div>
              <Button type="button" variant="destructive" disabled={forgetBusy} onClick={() => void forgetHistory()}>
                <Trash2 size={14} /> {forgetBusy ? "Deleting conversations…" : "Forget history"}
              </Button>
            </div>
            {notice && (
              <p className="[margin:0] text-ui-10 text-ui-green-100" role="status">
                {notice}
              </p>
            )}
          </section>
        ) : null}
      </div>
      {message && (
        <p
          className="[margin:0] flex-none [padding:8px_16px] text-ui-12 text-ui-rose-120 [background:var(--color-ui-rose-20)] [border-top:1px_solid_#f0d9d5] [.profile-assistant-settings_&]:rounded-[0_0_var(--ui-radius)_var(--ui-radius)]"
          role="alert"
        >
          {message}
        </p>
      )}
    </section>
  );
}
