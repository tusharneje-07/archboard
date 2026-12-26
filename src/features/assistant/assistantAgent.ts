import { Effect, Option, Schema } from "effect";

import { loadDiagramContract } from "../../lib/diagramContract";
import { logger } from "../../lib/logger";
import type { Metadata } from "../../lib/validation";
import { metadataSchema } from "../../lib/validation";
import type { AssistantProvider } from "../projects/projectStorage";
import { streamAssistantTurn } from "./assistantProviders";
import { customSkillContext, systemAssistantSkill } from "./assistantSkills";
import type { ActiveAssistantSkill } from "./assistantSkills";
import { deleteAllAssistantDatabases, openAssistantStore } from "./assistantStore";
import type { AssistantStore, StoredUsage } from "./assistantStore";
import type {
  AssistantApiFormat,
  AssistantContentPart,
  AssistantImagePart,
  AssistantModelMessage,
  AssistantRequestModel,
  AssistantTextPart,
  AssistantToolAction,
  AssistantToolCallPart,
  AssistantToolDefinition,
  AssistantToolName,
  AssistantView,
  AssistantViewEntry,
} from "./assistantTypes";
import { AssistantError } from "./assistantTypes";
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

export type { AssistantApiFormat, AssistantToolAction, AssistantToolName, AssistantView };

const MAX_TOOL_ITERATIONS = 24;

const keys: Record<"openai" | "anthropic", string> = {
  openai: "archboard-assistant-key-openai",
  anthropic: "archboard-assistant-key-anthropic",
};

const OPENAI_DEFAULT_BASE_URL = "https://api.openai.com/v1";
const ANTHROPIC_DEFAULT_BASE_URL = "https://api.anthropic.com/v1";

type BuiltInModel = {
  id: string;
  supportsImages: boolean;
  maxTokens: number;
};

const BUILT_IN_OPENAI_MODELS: ReadonlyArray<BuiltInModel> = [
  { id: "gpt-4o-mini", supportsImages: true, maxTokens: 16_384 },
  { id: "gpt-4o", supportsImages: true, maxTokens: 16_384 },
  { id: "gpt-4.1", supportsImages: true, maxTokens: 32_768 },
  { id: "gpt-4.1-mini", supportsImages: true, maxTokens: 32_768 },
  { id: "gpt-4.1-nano", supportsImages: true, maxTokens: 32_768 },
  { id: "gpt-5", supportsImages: true, maxTokens: 32_768 },
  { id: "gpt-5-mini", supportsImages: true, maxTokens: 32_768 },
  { id: "gpt-5-nano", supportsImages: true, maxTokens: 32_768 },
  { id: "gpt-5.1", supportsImages: true, maxTokens: 32_768 },
  { id: "gpt-5.2", supportsImages: true, maxTokens: 32_768 },
  { id: "o3", supportsImages: true, maxTokens: 32_768 },
  { id: "o3-mini", supportsImages: false, maxTokens: 32_768 },
  { id: "o4-mini", supportsImages: true, maxTokens: 32_768 },
  { id: "gpt-4-turbo", supportsImages: true, maxTokens: 4096 },
  { id: "gpt-4", supportsImages: false, maxTokens: 8192 },
];

const BUILT_IN_ANTHROPIC_MODELS: ReadonlyArray<BuiltInModel> = [
  { id: "claude-sonnet-4-5", supportsImages: true, maxTokens: 16_384 },
  { id: "claude-sonnet-4-6", supportsImages: true, maxTokens: 16_384 },
  { id: "claude-haiku-4-5", supportsImages: true, maxTokens: 8192 },
  { id: "claude-opus-4-5", supportsImages: true, maxTokens: 16_384 },
  { id: "claude-opus-4-6", supportsImages: true, maxTokens: 16_384 },
];

export type AssistantApiConfiguration = typeof apiConfigurationSchema.Type;
export type AssistantApiConfigurationSummary = Omit<AssistantApiConfiguration, "apiKey"> & { hasApiKey: boolean };
export type AssistantApiConfigurationDraft = Omit<AssistantApiConfiguration, "apiKey"> & { apiKey?: string };

const apiConfigurationStorageKey = "archboard-assistant-api-configurations-v1";
const apiConfigurationSchema = Schema.Struct({
  id: Schema.TemplateLiteral(["custom-", Schema.String]),
  name: Schema.Trim.check(Schema.isBetweenLength(1, 80)),
  apiKey: Schema.Trim.check(Schema.isMinLength(1)),
  baseUrl: Schema.String.check(
    Schema.makeFilter((value) => {
      const endpoint = URL.parse(value);
      return (
        !!endpoint &&
        (endpoint.protocol === "https:" || endpoint.protocol === "http:") &&
        !endpoint.username &&
        !endpoint.password
      );
    }),
  ),
  apiFormat: Schema.Literals(["openai-completions", "openai-responses", "anthropic-messages"]),
  modelId: Schema.Trim.check(Schema.isBetweenLength(1, 200)),
  contextWindow: Schema.Int.check(Schema.isBetween({ minimum: 1024, maximum: 10_000_000 })),
  maxTokens: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1_000_000 })),
  supportsImages: Schema.Boolean,
});
const decodeConfiguration = Schema.decodeUnknownOption(apiConfigurationSchema, { onExcessProperty: "error" });

function readApiConfigurations(): Array<AssistantApiConfiguration> {
  try {
    const saved = Schema.decodeUnknownSync(Schema.Array(Schema.Unknown))(
      JSON.parse(localStorage.getItem(apiConfigurationStorageKey) ?? "[]"),
    );
    return saved.flatMap((item) => {
      const result = decodeConfiguration(item);
      return Option.isSome(result) ? [result.value] : [];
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

function resolveProviderKey(provider: AssistantProvider): Promise<string> {
  return provider === "openai" && openAIAuthMethod() === "chatgpt"
    ? Effect.runPromise(chatGPTAccessToken())
    : Promise.resolve(getKey(provider));
}

function resolveRequestModel(provider: AssistantProvider, modelId: string): AssistantRequestModel | undefined {
  if (provider.startsWith("custom-")) {
    const configuration = readApiConfigurations().find((item) => item.id === provider);
    if (!configuration || configuration.modelId !== modelId) {
      return undefined;
    }
    return {
      id: configuration.modelId,
      baseUrl: configuration.baseUrl,
      apiFormat: configuration.apiFormat,
      maxTokens: configuration.maxTokens,
      supportsImages: configuration.supportsImages,
    };
  }
  if (provider === "anthropic") {
    const match = BUILT_IN_ANTHROPIC_MODELS.find((item) => item.id === modelId);
    if (!match) {
      return undefined;
    }
    return {
      id: match.id,
      baseUrl: ANTHROPIC_DEFAULT_BASE_URL,
      apiFormat: "anthropic-messages",
      maxTokens: match.maxTokens,
      supportsImages: match.supportsImages,
    };
  }
  const match = BUILT_IN_OPENAI_MODELS.find((item) => item.id === modelId);
  const apiFormat: AssistantApiFormat = openAIAuthMethod() === "chatgpt" ? "openai-responses" : "openai-completions";
  if (match) {
    return {
      id: match.id,
      baseUrl: OPENAI_DEFAULT_BASE_URL,
      apiFormat,
      maxTokens: match.maxTokens,
      supportsImages: match.supportsImages,
    };
  }
  return {
    id: modelId,
    baseUrl: OPENAI_DEFAULT_BASE_URL,
    apiFormat,
    maxTokens: 32_768,
    supportsImages: !/^o3-mini$|^gpt-4$/.test(modelId),
  };
}

const assistantSystemPrompt = (
  projectName: string,
) => `You are the Archboard diagram assistant. The current document is "${projectName}".

Use read_diagram before edits and edit_diagram for every change. Use exact IDs returned by read_diagram, never guessed IDs or stale array indexes. Child positions are relative to parentId; root positions and edge waypoints are absolute. The editor applies RFC 6902 patches and returns every lint error without changing the diagram. Repair all errors and retry.

Use look_diagram to inspect geometry. When matching a reference, iterate until edits pass, rendererLint reports no text overflow, and the render matches. Preserve intended content and connections, work only on the open diagram, and report unresolved differences plainly.

The renderer JSON Schema follows.

${loadDiagramContract()}`;

const diagramTools: ReadonlyArray<AssistantToolDefinition> = [
  {
    name: "read_diagram",
    description:
      "Read the current diagram JSON exactly as stored: { nodes, edges }, with transient measured, selected, and dragging fields removed. Node positions are relative to parentId, and root nodes use absolute coordinates. Size lives in both style.width/height and data.width/height. Parents appear before their children in the nodes array.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "edit_diagram",
    description: `Apply an RFC 6902 JSON Patch array. The typed patch schema and diagram linter reject invalid changes without modifying the current diagram and return every error. A successful patch creates one undo entry. Use exact IDs from read_diagram.

Example: {"patch":[{"op":"replace","path":"/edges/3/data/arrow","value":"single"}]}`,
    parameters: {
      type: "object",
      properties: {
        patch: {
          type: "array",
          minItems: 1,
          items: {
            oneOf: [
              {
                type: "object",
                properties: {
                  op: { const: "add" },
                  path: { type: "string", minLength: 1 },
                  value: {},
                },
                required: ["op", "path", "value"],
              },
              {
                type: "object",
                properties: {
                  op: { const: "remove" },
                  path: { type: "string", minLength: 1 },
                },
                required: ["op", "path"],
              },
              {
                type: "object",
                properties: {
                  op: { const: "replace" },
                  path: { type: "string", minLength: 1 },
                  value: {},
                },
                required: ["op", "path", "value"],
              },
              {
                type: "object",
                properties: {
                  op: { const: "move" },
                  path: { type: "string", minLength: 1 },
                  from: { type: "string", minLength: 1 },
                },
                required: ["op", "path", "from"],
              },
              {
                type: "object",
                properties: {
                  op: { const: "copy" },
                  path: { type: "string", minLength: 1 },
                  from: { type: "string", minLength: 1 },
                },
                required: ["op", "path", "from"],
              },
              {
                type: "object",
                properties: {
                  op: { const: "test" },
                  path: { type: "string", minLength: 1 },
                  value: {},
                },
                required: ["op", "path", "value"],
              },
            ],
          },
        },
      },
      required: ["patch"],
    },
  },
  {
    name: "look_diagram",
    description:
      "Render at the requested pixel size and scale without fitting to the viewport. Defaults are 1200x800 pixels, scale 1, origin (0,0). The result returns the actual transform mapping canvas coordinates to image pixels and renderer-measured text overflow node IDs.",
    parameters: {
      type: "object",
      properties: {
        showIds: { type: "boolean" },
        region: {
          type: "object",
          properties: {
            x: { type: "number" },
            y: { type: "number" },
            width: { type: "number" },
            height: { type: "number" },
          },
          required: ["x", "y", "width", "height"],
        },
        width: { type: "number", minimum: 1, maximum: 8192 },
        height: { type: "number", minimum: 1, maximum: 8192 },
        scale: { type: "number", minimum: 0.05, maximum: 8 },
        originX: { type: "number" },
        originY: { type: "number" },
        showReference: { type: "boolean" },
      },
    },
  },
];

function isToolName(name: string): name is AssistantToolName {
  return name === "read_diagram" || name === "edit_diagram" || name === "look_diagram";
}

function toMetadata(args: Metadata): Metadata {
  const result = Schema.decodeUnknownOption(metadataSchema)(args);
  return Option.isSome(result) ? result.value : {};
}

async function executeToolCall(
  call: AssistantToolCallPart,
  dispatch: AssistantToolAction,
): Promise<{ content: Array<AssistantTextPart | AssistantImagePart>; isError: boolean }> {
  if (!isToolName(call.name)) {
    return {
      content: [{ type: "text", text: JSON.stringify({ ok: false, error: `Unknown tool: ${call.name}` }) }],
      isError: true,
    };
  }
  try {
    const args = toMetadata(call.arguments);
    const result = await dispatch(call.name, args);
    if (call.name === "look_diagram") {
      const image = typeof result.image === "string" ? result.image : "";
      if (!image.startsWith("data:image/png;base64,")) {
        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
          isError: true,
        };
      }
      return {
        content: [
          { type: "text", text: JSON.stringify({ ...result, image: undefined }) },
          { type: "image", data: image.slice("data:image/png;base64,".length), mimeType: "image/png" },
        ],
        isError: false,
      };
    }
    return {
      content: [{ type: "text", text: JSON.stringify(result) }],
      isError: result.ok === false,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Tool execution failed.";
    return {
      content: [{ type: "text", text: JSON.stringify({ ok: false, error: message }) }],
      isError: true,
    };
  }
}

function flattenMessages(entries: ReadonlyArray<AssistantViewEntry>): Array<AssistantModelMessage> {
  return entries.map((entry) => entry.message);
}

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") {
    return true;
  }
  if (error instanceof AssistantError && error.cause instanceof DOMException && error.cause.name === "AbortError") {
    return true;
  }
  return error instanceof Error && error.name === "AbortError";
}

type AssistantInstance = {
  setSkill(skill: ActiveAssistantSkill): void;
  send(
    content: string | Array<AssistantTextPart | AssistantImagePart>,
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

export async function forgetAllAssistantHistory(): Promise<number> {
  return Effect.runPromise(deleteAllAssistantDatabases());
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

  const lockName = `archboard-assistant-v1-${encodeURIComponent(options.projectId)}-lock`;
  let releaseLock: (() => void) | undefined;
  let acquireLock: (() => void) | undefined;
  const lockReady = new Promise<void>((resolve) => {
    acquireLock = resolve;
  });
  const lockRequest = navigator.locks.request(lockName, { ifAvailable: true }, async (lock) => {
    if (!lock) {
      throw new AssistantError({
        message: "The Archboard assistant is open in another tab. Close it there, then try again.",
      });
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
      throw new AssistantError({ message: "The assistant storage lock was released unexpectedly." });
    }),
  ]);

  let activeSkill: ActiveAssistantSkill = systemAssistantSkill;
  let activeController: AbortController | null = null;
  let store: AssistantStore | undefined;

  try {
    store = await Effect.runPromise(openAssistantStore(options.projectId));
    const loaded = await Effect.runPromise(store.load());
    const entries: Array<AssistantViewEntry> = loaded.entries;
    let nextId = entries.reduce((max, entry) => Math.max(max, entry.id), 0) + 1;
    let usage: StoredUsage = loaded.usage;

    let closed = false;
    let notifyQueued = false;
    const notify = () => {
      if (closed || notifyQueued) {
        return;
      }
      notifyQueued = true;
      queueMicrotask(() => {
        notifyQueued = false;
        if (!closed) {
          options.onView({ entries: [...entries] });
        }
      });
    };

    const persistEntry = (entry: AssistantViewEntry) => {
      if (!store) {
        return Promise.resolve();
      }
      return Effect.runPromise(store.putEntry(entry)).catch((error: unknown) => {
        logger.warn("Archboard assistant failed to save entry:", error);
      });
    };

    const persistUsage = (next: StoredUsage) => {
      usage = next;
      if (!store) {
        return Promise.resolve();
      }
      return Effect.runPromise(store.putUsage(next)).catch((error: unknown) => {
        logger.warn("Archboard assistant failed to save usage:", error);
      });
    };

    const buildSystemPrompt = () => {
      const base = assistantSystemPrompt(options.projectName);
      const skillText = customSkillContext(activeSkill);
      return skillText ? `${base}\n\n${skillText}` : base;
    };

    options.onView({ entries: [...entries] });

    const opened: AssistantInstance = {
      setSkill(skill: ActiveAssistantSkill) {
        activeSkill = skill;
      },

      async send(
        content: string | Array<AssistantTextPart | AssistantImagePart>,
        provider: AssistantProvider,
        modelId: string,
      ) {
        const model = resolveRequestModel(provider, modelId);
        if (!model) {
          throw new AssistantError({ message: `Model ${provider}/${modelId} is unavailable.` });
        }
        const apiKey = await resolveProviderKey(provider);
        if (!apiKey) {
          throw new AssistantError({ message: `Add a ${provider} API key in assistant settings.` });
        }

        const controller = new AbortController();
        activeController?.abort();
        activeController = controller;

        const userEntry: AssistantViewEntry = {
          id: nextId++,
          message: { role: "user", content },
        };
        entries.push(userEntry);
        notify();
        await persistEntry(userEntry);

        try {
          for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration++) {
            if (controller.signal.aborted) {
              return;
            }

            const assistantEntry: AssistantViewEntry = {
              id: nextId++,
              message: { role: "assistant", content: [] },
            };
            const assistantIndex = entries.length;
            entries.push(assistantEntry);

            const history = flattenMessages(entries.slice(0, assistantIndex));
            let streamedParts: Array<AssistantContentPart> = [];

            try {
              const result = await Effect.runPromise(
                streamAssistantTurn({
                  model,
                  apiKey,
                  systemPrompt: buildSystemPrompt(),
                  messages: history,
                  tools: diagramTools,
                  signal: controller.signal,
                  onUpdate: (nextParts) => {
                    streamedParts = nextParts;
                    entries[assistantIndex] = {
                      ...assistantEntry,
                      message: { role: "assistant", content: nextParts },
                    };
                    notify();
                  },
                }),
              );

              streamedParts = result.content;
              entries[assistantIndex] = {
                ...assistantEntry,
                message: { role: "assistant", content: streamedParts },
              };
              notify();
              await persistEntry(entries[assistantIndex]);
              await persistUsage({
                inputTokens: usage.inputTokens + result.usage.inputTokens,
                outputTokens: usage.outputTokens + result.usage.outputTokens,
                totalCost: usage.totalCost + result.usage.totalCost,
              });
            } catch (error) {
              if (isAbortError(error) || controller.signal.aborted) {
                if (streamedParts.length === 0) {
                  entries.splice(assistantIndex, 1);
                } else {
                  entries[assistantIndex] = {
                    ...assistantEntry,
                    message: { role: "assistant", content: streamedParts },
                  };
                  await persistEntry(entries[assistantIndex]);
                }
                notify();
                return;
              }
              const message = error instanceof Error ? error.message : "The assistant request failed.";
              entries[assistantIndex] = {
                ...assistantEntry,
                message: { role: "assistant", content: streamedParts, errorMessage: message },
              };
              notify();
              await persistEntry(entries[assistantIndex]);
              throw error;
            }

            const toolCalls = streamedParts.filter((part): part is AssistantToolCallPart => part.type === "toolCall");
            if (toolCalls.length === 0) {
              return;
            }

            for (const call of toolCalls) {
              if (controller.signal.aborted) {
                return;
              }
              const toolResult = await executeToolCall(call, options.dispatch);
              const resultEntry: AssistantViewEntry = {
                id: nextId++,
                message: {
                  role: "toolResult",
                  toolCallId: call.id,
                  toolName: call.name,
                  content: toolResult.content,
                  isError: toolResult.isError,
                },
              };
              entries.push(resultEntry);
              notify();
              await persistEntry(resultEntry);
            }
          }
        } finally {
          if (activeController === controller) {
            activeController = null;
          }
        }
      },

      async reset() {
        activeController?.abort();
        activeController = null;
        entries.length = 0;
        nextId = 1;
        usage = { inputTokens: 0, outputTokens: 0, totalCost: 0 };
        if (store) {
          await Effect.runPromise(store.clear());
        }
        options.onView({ entries: [] });
      },

      async spendToDate() {
        return usage.totalCost;
      },

      async stop() {
        activeController?.abort();
        activeController = null;
      },

      async close() {
        closed = true;
        activeController?.abort();
        activeController = null;
        store?.close();
        releaseLock?.();
        await lockRequest;
        if (instances.get(options.projectId) === opened) {
          instances.delete(options.projectId);
        }
      },

      async forget() {
        closed = true;
        activeController?.abort();
        activeController = null;
        if (store) {
          await Effect.runPromise(store.destroy());
        }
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
    store?.close();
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
  const result = decodeConfiguration({
    ...configuration,
    name: configuration.name.trim(),
    apiKey,
    baseUrl: configuration.baseUrl.trim().replace(/\/+$/, ""),
    modelId: configuration.modelId.trim(),
  });
  if (Option.isNone(result)) {
    return false;
  }
  const nextConfigurations = [...currentConfigurations.filter((item) => item.id !== result.value.id), result.value];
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

export function availableAssistantModels(provider: AssistantProvider): Array<string> {
  if (provider.startsWith("custom-")) {
    const custom = readApiConfigurations().find((configuration) => configuration.id === provider);
    return custom ? [custom.modelId] : [];
  }
  if (provider === "anthropic") {
    return BUILT_IN_ANTHROPIC_MODELS.map((model) => model.id);
  }
  return BUILT_IN_OPENAI_MODELS.map((model) => model.id);
}

export function assistantModelSupportsImages(provider: AssistantProvider, modelId: string): boolean {
  return resolveRequestModel(provider, modelId)?.supportsImages ?? false;
}

export function assistantDefaultModel(provider: AssistantProvider): string {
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

export function availableChatGPTAssistantModels() {
  return Effect.gen(function* () {
    const accountModels = yield* chatGPTModelIds();
    return [...accountModels];
  }).pipe(Effect.withSpan("assistant.accountModels"));
}
