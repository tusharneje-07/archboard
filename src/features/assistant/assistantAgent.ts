import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createProvider, Type } from "@earendil-works/pi-ai";
import type { Model } from "@earendil-works/pi-ai";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { createModels } from "@earendil-works/pi-ai/models";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { createRegistry, defineExtension, defineTool, Harness, section } from "@earendil-works/pi-durable";
import { JsonlStorage } from "@earendil-works/pi-durable/storage/jsonl";
import { z } from "zod";

import { logger } from "../../../scripts/logger.mjs";
import { loadDiagramContract } from "../../lib/diagramContract";
import type { Metadata } from "../../lib/validation";
import { isRecord, metadataSchema } from "../../lib/validation";
import type { AssistantProvider } from "../projects/projectStorage";
import { idbVolume, openFiles } from "./assistantFiles";
import { customSkillContext, systemAssistantSkill } from "./assistantSkills";
import type { ActiveAssistantSkill } from "./assistantSkills";
import {
  beginChatGPTSignIn,
  chatGPTAccessToken,
  chatGPTConnection,
  chatGPTModelIds,
  chooseOpenAIAuthMethod,
  completeChatGPTSignIn,
  defaultChatGPTSignInRedirect,
  disconnectChatGPT,
  openAIAuthMethod,
} from "./chatgptAuth";

export type AssistantToolName = "read_diagram" | "edit_diagram" | "look_diagram";
export type AssistantToolAction = (name: AssistantToolName, args: Metadata) => Promise<Metadata>;
export type AssistantView = {
  entries: ReadonlyArray<{
    id: number;
    kind: string;
    data?: unknown;
    model?: ReadonlyArray<{ role: string; content: unknown }>;
  }>;
};

const keys: Record<"openai" | "anthropic", string> = {
  openai: "archboard-assistant-key-openai",
  anthropic: "archboard-assistant-key-anthropic",
};

export type AssistantApiFormat = "openai-completions" | "anthropic-messages";
export type AssistantApiConfiguration = {
  id: `custom-${string}`;
  name: string;
  apiKey: string;
  baseUrl: string;
  apiFormat: AssistantApiFormat;
  modelId: string;
  contextWindow: number;
  maxTokens: number;
  supportsImages: boolean;
};
export type AssistantApiConfigurationSummary = Omit<AssistantApiConfiguration, "apiKey"> & { hasApiKey: boolean };
export type AssistantApiConfigurationDraft = Omit<AssistantApiConfiguration, "apiKey"> & { apiKey?: string };

const apiConfigurationStorageKey = "archboard-assistant-api-configurations-v1";
const apiConfigurationSchema = z
  .object({
    id: z.custom<`custom-${string}`>((value) => typeof value === "string" && value.startsWith("custom-")),
    name: z.string().trim().min(1).max(80),
    apiKey: z.string().trim().min(1),
    baseUrl: z
      .string()
      .url()
      .refine((value) => {
        const endpoint = new URL(value);
        return (
          (endpoint.protocol === "https:" || endpoint.protocol === "http:") && !endpoint.username && !endpoint.password
        );
      }),
    apiFormat: z.enum(["openai-completions", "anthropic-messages"]),
    modelId: z.string().trim().min(1).max(200),
    contextWindow: z.number().int().min(1024).max(10_000_000),
    maxTokens: z.number().int().min(1).max(1_000_000),
    supportsImages: z.boolean(),
  })
  .strict();

function readApiConfigurations(): Array<AssistantApiConfiguration> {
  try {
    const saved = z.array(z.unknown()).parse(JSON.parse(localStorage.getItem(apiConfigurationStorageKey) ?? "[]"));
    return saved.flatMap((item) => {
      const result = apiConfigurationSchema.safeParse(item);
      return result.success ? [result.data] : [];
    });
  } catch {
    return [];
  }
}

function getKey(provider: AssistantProvider): string {
  try {
    if (provider.startsWith("custom-")) {
      return readApiConfigurations().find((configuration) => configuration.id === provider)?.apiKey ?? "";
    }
    if (provider === "openai" || provider === "anthropic") {
      return localStorage.getItem(keys[provider])?.trim() ?? "";
    }
    return "";
  } catch {
    return "";
  }
}

const auth = (provider: AssistantProvider): ReturnType<typeof openaiProvider>["auth"] => ({
  apiKey: {
    name: `${provider} browser key`,
    resolve: async (_input) => {
      const key =
        provider === "openai" && openAIAuthMethod() === "chatgpt" ? await chatGPTAccessToken() : getKey(provider);
      return key ? { auth: { apiKey: key }, source: "this browser" } : undefined;
    },
  },
});

function configuredApiProvider(configuration: AssistantApiConfiguration) {
  const modelBase = {
    id: configuration.modelId,
    name: configuration.modelId,
    provider: configuration.id,
    baseUrl: configuration.baseUrl,
    input: configuration.supportsImages ? (["text", "image"] as const) : (["text"] as const),
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    reasoning: false,
    contextWindow: configuration.contextWindow,
    maxTokens: configuration.maxTokens,
  };

  if (configuration.apiFormat === "anthropic-messages") {
    const model: Model<"anthropic-messages"> = {
      ...modelBase,
      api: "anthropic-messages",
      input: [...modelBase.input],
    };
    return createProvider({
      id: configuration.id,
      name: configuration.name,
      baseUrl: configuration.baseUrl,
      auth: auth(configuration.id),
      models: [model],
      api: anthropicMessagesApi(),
    });
  }

  const model: Model<"openai-completions"> = {
    ...modelBase,
    api: "openai-completions",
    input: [...modelBase.input],
  };
  return createProvider({
    id: configuration.id,
    name: configuration.name,
    baseUrl: configuration.baseUrl,
    auth: auth(configuration.id),
    models: [model],
    api: openAICompletionsApi(),
  });
}

function registerApiProviders(models: ReturnType<typeof createModels>) {
  const configurations = readApiConfigurations();
  const configuredIds = new Set<string>(configurations.map((configuration) => configuration.id));
  for (const provider of models.getProviders()) {
    if (provider.id.startsWith("custom-") && !configuredIds.has(provider.id)) {
      models.deleteProvider(provider.id);
    }
  }
  for (const configuration of configurations) {
    models.setProvider(configuredApiProvider(configuration));
  }
}

function buildModels() {
  const models = createModels({
    authContext: { env: async () => undefined, fileExists: async () => false },
  });
  const openai = openaiProvider();
  models.setProvider({ ...openai, auth: auth("openai") });
  const anthropic = anthropicProvider();
  models.setProvider({ ...anthropic, auth: auth("anthropic") });
  registerApiProviders(models);
  return models;
}

const textResult = (value: Metadata) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
});

const patchOperationSchema = Type.Union([
  Type.Object({
    op: Type.Literal("add"),
    path: Type.String({ minLength: 1 }),
    value: Type.Unknown(),
  }),
  Type.Object({
    op: Type.Literal("remove"),
    path: Type.String({ minLength: 1 }),
  }),
  Type.Object({
    op: Type.Literal("replace"),
    path: Type.String({ minLength: 1 }),
    value: Type.Unknown(),
  }),
  Type.Object({
    op: Type.Literal("move"),
    path: Type.String({ minLength: 1 }),
    from: Type.String({ minLength: 1 }),
  }),
  Type.Object({
    op: Type.Literal("copy"),
    path: Type.String({ minLength: 1 }),
    from: Type.String({ minLength: 1 }),
  }),
  Type.Object({
    op: Type.Literal("test"),
    path: Type.String({ minLength: 1 }),
    value: Type.Unknown(),
  }),
]);

const assistantSystemPrompt = (
  projectName: string,
) => `You are the Archboard diagram assistant. The current document is "${projectName}".

Use read_diagram before edits and edit_diagram for every change. Use exact IDs returned by read_diagram, never guessed IDs or stale array indexes. Child positions are relative to parentId; root positions and edge waypoints are absolute. The editor applies RFC 6902 patches and returns every lint error without changing the diagram. Repair all errors and retry.

Use look_diagram to inspect geometry. When matching a reference, iterate until edits pass, rendererLint reports no text overflow, and the render matches. Preserve intended content and connections, work only on the open diagram, and report unresolved differences plainly.

The renderer JSON Schema follows.

${loadDiagramContract()}`;

function createDiagramExtension(projectName: string, dispatch: AssistantToolAction, skill: () => ActiveAssistantSkill) {
  const diagramPrompt = assistantSystemPrompt(projectName);
  const invoke = (name: AssistantToolName) => async (args: Metadata) => textResult(await dispatch(name, args));
  const tools = [
    defineTool({
      name: "read_diagram",
      description:
        "Read the current diagram JSON exactly as stored: { nodes, edges }, with transient measured, selected, and dragging fields removed. Node positions are relative to parentId, and root nodes use absolute coordinates. Size lives in both style.width/height and data.width/height. Parents appear before their children in the nodes array.",
      replay: "safe",
      parameters: Type.Object({}),
      execute: async (args, _api, _context) => invoke("read_diagram")(metadataSchema.parse(args)),
    }),
    defineTool({
      name: "edit_diagram",
      description: `Apply an RFC 6902 JSON Patch array. The typed patch schema and diagram linter reject invalid changes without modifying the current diagram and return every error. A successful patch creates one undo entry. Use exact IDs from read_diagram.

Example: {"patch":[{"op":"replace","path":"/edges/3/data/arrow","value":"single"}]}`,
      replay: "unsafe",
      parameters: Type.Object({ patch: Type.Array(patchOperationSchema, { minItems: 1 }) }),
      execute: async (args, _api, _context) => invoke("edit_diagram")(args),
    }),
    defineTool({
      name: "look_diagram",
      description:
        "Render at the requested pixel size and scale without fitting to the viewport. Defaults are 1200x800 pixels, scale 1, origin (0,0). The result returns the actual transform mapping canvas coordinates to image pixels and renderer-measured text overflow node IDs.",
      replay: "safe",
      parameters: Type.Object({
        showIds: Type.Optional(Type.Boolean()),
        region: Type.Optional(
          Type.Object({ x: Type.Number(), y: Type.Number(), width: Type.Number(), height: Type.Number() }),
        ),
        width: Type.Optional(Type.Number({ minimum: 1, maximum: 8192 })),
        height: Type.Optional(Type.Number({ minimum: 1, maximum: 8192 })),
        scale: Type.Optional(Type.Number({ minimum: 0.05, maximum: 8 })),
        originX: Type.Optional(Type.Number()),
        originY: Type.Optional(Type.Number()),
        showReference: Type.Optional(Type.Boolean()),
      }),
      execute: async (args, _api, _context) => {
        const result = await dispatch("look_diagram", args);
        const image = typeof result.image === "string" ? result.image : "";
        if (!image.startsWith("data:image/png;base64,")) {
          return { content: [{ type: "text" as const, text: JSON.stringify(result) }], isError: true };
        }
        return {
          content: [
            { type: "text" as const, text: JSON.stringify({ ...result, image: undefined }) },
            { type: "image" as const, data: image.slice("data:image/png;base64,".length), mimeType: "image/png" },
          ],
        };
      },
    }),
  ];
  return defineExtension({
    name: "archboard-diagram",
    sections: [
      section("archboard-tools", () => diagramPrompt, { tag: false }),
      section("archboard-user-skill", () => customSkillContext(skill()) || undefined, { tag: false }),
    ],
    tools,
  });
}

type AssistantInstance = {
  setSkill(skill: ActiveAssistantSkill): void;
  send(
    content: string | Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }>,
    provider: AssistantProvider,
    modelId: string,
  ): Promise<void>;
  reset(): Promise<void>;
  spendToDate(): Promise<number>;
  forget(): Promise<void>;
  stop(): Promise<void>;
  close(): Promise<void>;
};
const instances = new Map<string, AssistantInstance>();
const assistantStoragePrefix = "archboard-pi-durable-assistant-v1-";

export async function forgetAllAssistantHistory() {
  if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") {
    throw new Error("This browser can't clear assistant storage automatically. Clear this site's data instead.");
  }
  const databases = await indexedDB.databases();
  const names = databases
    .map((database) => database.name)
    .filter((name): name is string => Boolean(name?.startsWith(assistantStoragePrefix)));
  for (const name of names) {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error("Could not delete assistant storage."));
      request.onblocked = () => reject(new Error("Close other Archboard tabs using the assistant, then try again."));
    });
  }
  return names.length;
}

export async function openArchboardAssistant(options: {
  projectId: string;
  projectName: string;
  dispatch: AssistantToolAction;
  onView: (view: AssistantView) => void;
}): Promise<AssistantInstance> {
  const existing = instances.get(options.projectId);
  if (existing) {
    return existing;
  }
  const storageName = `${assistantStoragePrefix}${encodeURIComponent(options.projectId)}`;
  const lockName = `${storageName}-lock`;
  let releaseLock: (() => void) | undefined;
  let acquireLock: (() => void) | undefined;
  const lockReady = new Promise<void>((resolve) => {
    acquireLock = resolve;
  });
  const lockRequest = navigator.locks.request(lockName, { ifAvailable: true }, async (lock) => {
    if (!lock) {
      throw new Error("The Archboard assistant is open in another tab. Close it there, then try again.");
    }
    acquireLock?.();
    await new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
  });
  void lockRequest.catch(() => {});
  await Promise.race([
    lockReady,
    lockRequest.then(() => {
      throw new Error("The assistant storage lock was released unexpectedly.");
    }),
  ]);

  let activeSkill: ActiveAssistantSkill = systemAssistantSkill;
  let volume: Awaited<ReturnType<typeof idbVolume>> | undefined;
  let harness: Harness | undefined;
  try {
    volume = await idbVolume(storageName);
    const fs = await openFiles(volume);
    const models = buildModels();
    const registry = createRegistry();
    registry.install(createDiagramExtension(options.projectName, options.dispatch, () => activeSkill));
    const storage = await JsonlStorage.open("/archboard-assistant", fs, BACKGROUND_CONTEXT);
    harness = await Harness.open(
      storage,
      {
        models,
        registry,
        settings: {
          extensions: registry.snapshot().installed(),
          retry: { maxRetries: 0 },
          stream: { timeoutMs: 120_000 },
        },
        onReport: (error) => logger.warn("Archboard assistant:", error),
      },
      BACKGROUND_CONTEXT,
    );
    harness.resume();
    const conversation = await harness.root(BACKGROUND_CONTEXT);
    const view = await conversation.viewState(BACKGROUND_CONTEXT);
    let queued = false;
    const unsubscribeView = view.subscribe((next) => {
      if (queued) {
        return;
      }
      queued = true;
      queueMicrotask(() => {
        queued = false;
        options.onView(next);
      });
    });
    options.onView(view.value);

    const opened = {
      conversation,
      models,
      setSkill(skill: ActiveAssistantSkill) {
        activeSkill = skill;
      },
      async send(content: string, provider: AssistantProvider, modelId: string) {
        registerApiProviders(models);
        const model = models.getModel(provider, modelId);
        if (!model) {
          throw new Error(`Model ${provider}/${modelId} is unavailable.`);
        }
        const key =
          provider === "openai" && openAIAuthMethod() === "chatgpt" ? await chatGPTAccessToken() : getKey(provider);
        if (!key) {
          throw new Error(`Add a ${provider} API key in assistant settings.`);
        }
        await conversation.configure({ model: { provider, modelId }, thinkingLevel: "low" }, BACKGROUND_CONTEXT);
        const submission = await conversation.submit(
          { type: "input", content, whenBusy: "followUp" },
          BACKGROUND_CONTEXT,
        );
        await submission.wait(BACKGROUND_CONTEXT);
      },
      async reset() {
        await conversation.reset(undefined, BACKGROUND_CONTEXT);
      },
      async spendToDate() {
        if (!harness) {
          throw new Error("Assistant harness is not available.");
        }
        const usage = await harness.usage(BACKGROUND_CONTEXT);
        return Object.values(usage.models).reduce((total, item) => {
          const cost = "cost" in item && isRecord(item.cost) ? item.cost.total : undefined;
          return total + (typeof cost === "number" ? cost : 0);
        }, 0);
      },
      async stop() {
        await conversation.abort(BACKGROUND_CONTEXT);
      },
      async close() {
        unsubscribeView();
        view.dispose();
        await harness?.close(BACKGROUND_CONTEXT).catch(() => {});
        volume?.close();
        releaseLock?.();
        await lockRequest;
        if (instances.get(options.projectId) === opened) {
          instances.delete(options.projectId);
        }
      },
      async forget() {
        unsubscribeView();
        view.dispose();
        await conversation.abort(BACKGROUND_CONTEXT).catch(() => {});
        await harness?.close(BACKGROUND_CONTEXT).catch(() => {});
        await volume?.destroy();
        releaseLock?.();
        await lockRequest;
        if (instances.get(options.projectId) === opened) {
          instances.delete(options.projectId);
        }
      },
    };
    instances.set(options.projectId, opened);
    return opened;
  } catch (error) {
    volume?.close();
    releaseLock?.();
    throw error;
  }
}

export function savedAssistantKey(provider: AssistantProvider) {
  return getKey(provider);
}
export function saveAssistantKey(provider: AssistantProvider, key: string) {
  if (provider !== "openai" && provider !== "anthropic") {
    return false;
  }
  try {
    if (key.trim()) {
      localStorage.setItem(keys[provider], key.trim());
    } else {
      localStorage.removeItem(keys[provider]);
    }
    return true;
  } catch {
    return false;
  }
}

export function savedAssistantApiConfigurations(): Array<AssistantApiConfigurationSummary> {
  return readApiConfigurations().map(({ apiKey, ...configuration }) => ({
    ...configuration,
    hasApiKey: Boolean(apiKey),
  }));
}

export function saveAssistantApiConfiguration(configuration: AssistantApiConfigurationDraft): boolean {
  const currentConfigurations = readApiConfigurations();
  const existing = currentConfigurations.find((item) => item.id === configuration.id);
  const apiKey = configuration.apiKey?.trim() || existing?.apiKey || "";
  const result = apiConfigurationSchema.safeParse({
    ...configuration,
    name: configuration.name.trim(),
    apiKey,
    baseUrl: configuration.baseUrl.trim().replace(/\/+$/, ""),
    modelId: configuration.modelId.trim(),
  });
  if (!result.success) {
    return false;
  }
  const nextConfigurations = [...currentConfigurations.filter((item) => item.id !== result.data.id), result.data];
  try {
    localStorage.setItem(apiConfigurationStorageKey, JSON.stringify(nextConfigurations));
    return true;
  } catch {
    return false;
  }
}

export function removeAssistantApiConfiguration(provider: `custom-${string}`): boolean {
  try {
    const nextConfigurations = readApiConfigurations().filter((item) => item.id !== provider);
    localStorage.setItem(apiConfigurationStorageKey, JSON.stringify(nextConfigurations));
    localStorage.removeItem(`archboard-assistant-model-${provider}`);
    return true;
  } catch {
    return false;
  }
}

const providerKey = "archboard-assistant-provider";
export function savedAssistantProvider(): AssistantProvider {
  try {
    const saved = localStorage.getItem(providerKey);
    if (saved === "openai") {
      return "openai";
    }
    return readApiConfigurations().find((configuration) => configuration.id === saved)?.id ?? "openai";
  } catch {
    return "openai";
  }
}
export function saveAssistantProvider(provider: AssistantProvider) {
  try {
    localStorage.setItem(providerKey, provider);
    return true;
  } catch {
    return false;
  }
}
export function savedAssistantModel(provider: AssistantProvider) {
  try {
    return localStorage.getItem(`archboard-assistant-model-${provider}`) ?? "";
  } catch {
    return "";
  }
}
export function saveAssistantModel(provider: AssistantProvider, modelId: string) {
  try {
    localStorage.setItem(`archboard-assistant-model-${provider}`, modelId);
    return true;
  } catch {
    return false;
  }
}
export function availableAssistantModels(provider: AssistantProvider) {
  const models = buildModels();
  return models.getModels(provider).map((model) => model.id);
}
export function assistantModelSupportsImages(provider: AssistantProvider, modelId: string) {
  return buildModels().getModel(provider, modelId)?.input.includes("image") ?? false;
}
export function assistantDefaultModel(provider: AssistantProvider) {
  const custom = provider.startsWith("custom-")
    ? readApiConfigurations().find((configuration) => configuration.id === provider)
    : undefined;
  if (custom) {
    return custom.modelId;
  }
  const preferred = provider === "anthropic" ? ["claude-sonnet-4-5"] : ["gpt-4o-mini", "gpt-4o"];
  const available = availableAssistantModels(provider);
  return preferred.find((id) => available.includes(id)) ?? available[0] ?? preferred[0] ?? "";
}

export {
  beginChatGPTSignIn,
  chatGPTConnection,
  chooseOpenAIAuthMethod,
  completeChatGPTSignIn,
  defaultChatGPTSignInRedirect,
  disconnectChatGPT,
  openAIAuthMethod,
};

export async function availableChatGPTAssistantModels() {
  const accountModels = await chatGPTModelIds();
  return buildModels()
    .getModels("openai")
    .filter((model) => accountModels.has(model.id))
    .map((model) => model.id);
}
