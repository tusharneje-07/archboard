import { Effect, Fiber, Schema } from "effect";
import { useCallback, useEffect, useRef, useState } from "react";

import type { Metadata } from "../../lib/validation";
import { isError } from "../../lib/validation";
import type { AssistantProvider } from "../projects/projectStorage";
import { assistantTextParts, defaultAssistantModel } from "../projects/projectStorage";
import { getSkillMarkdown } from "../skills/skills-api";
import { ASSISTANT_DISABLED_MESSAGE, ASSISTANT_OPERATIONS_ENABLED } from "./assistant.constants";
import type { ChatAttachment, ChatMessage, ChatPart } from "./AssistantChat";
import { loadAssistantModule } from "./assistantLoader";
import { assistantModelSelection } from "./assistantModels";
import { readActiveSkill, resolveAssistantSkill, systemSkillForVersion } from "./assistantSkills";
import type { ActiveAssistantSkill } from "./assistantSkills";
import { assistantContentParts } from "./contentParts";

const assistantMessageSchema = Schema.Struct({
  role: Schema.String,
  content: Schema.Unknown,
  errorMessage: Schema.optional(Schema.String),
  toolCallId: Schema.optional(Schema.String),
  toolName: Schema.optional(Schema.String),
  isError: Schema.optional(Schema.Boolean),
});

export type AssistantWorkingPhase =
  | "understanding"
  | "reading-diagram"
  | "inspecting-diagram"
  | "updating-diagram"
  | "reviewing-results"
  | "writing-response";

const assistantWorkingLabels: Record<AssistantWorkingPhase, string> = {
  understanding: "Understanding request",
  "reading-diagram": "Reading diagram",
  "inspecting-diagram": "Inspecting diagram",
  "updating-diagram": "Updating diagram",
  "reviewing-results": "Reviewing results",
  "writing-response": "Writing response",
};

function toolWorkingPhase(name: string): AssistantWorkingPhase {
  if (name === "read_diagram") {
    return "reading-diagram";
  }
  if (name === "look_diagram") {
    return "inspecting-diagram";
  }
  if (name === "edit_diagram") {
    return "updating-diagram";
  }
  return "understanding";
}

function workingPhaseForMessages(entries: ReadonlyArray<ChatMessage>): AssistantWorkingPhase {
  let currentTurnStart = 0;
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    if (entries[index]?.role === "user") {
      currentTurnStart = index + 1;
      break;
    }
  }
  const pendingTools = new Map<string, string>();
  let phase: AssistantWorkingPhase = "understanding";
  for (const entry of entries.slice(currentTurnStart)) {
    const message = entry;
    if (message.role === "assistant") {
      for (const part of message.parts) {
        if (part.type === "reasoning") {
          phase = "understanding";
        } else if (part.type === "text" && part.text?.trim()) {
          phase = "writing-response";
        } else if (part.type === "tool-call" && part.id && part.name) {
          if (part.status === "running") {
            pendingTools.set(part.id, part.name);
            phase = toolWorkingPhase(part.name);
          } else {
            pendingTools.delete(part.id);
            phase = "reviewing-results";
          }
        }
      }
    }
  }
  const activeTool = [...pendingTools.values()].at(-1);
  return activeTool ? toolWorkingPhase(activeTool) : phase;
}

export type AssistantDispatch = (name: string, args: Metadata) => Promise<Metadata>;

type AssistantControllerOptions = {
  projectId: string;
  projectName: string;
  dispatch: AssistantDispatch;
};

export function useAssistantChat({ projectId, projectName, dispatch }: AssistantControllerOptions) {
  const [chatMessages, setChatMessages] = useState<Array<ChatMessage>>([]);
  const [chatAttachments, setChatAttachments] = useState<Array<ChatAttachment>>([]);
  const [chatModel, setChatModel] = useState(defaultAssistantModel);
  const [modelChoices, setModelChoices] = useState<Array<string>>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [workingPhase, setWorkingPhase] = useState<AssistantWorkingPhase>("understanding");
  const [chatError, setChatError] = useState("");
  const [activeSkill, setActiveSkill] = useState<ActiveAssistantSkill>(() => readActiveSkill(projectId));
  const chooseSkill = useCallback(
    (skill: ActiveAssistantSkill & { href?: string }) => {
      const systemSkill = skill.source === "system" ? systemSkillForVersion(skill.id.split(":")[1] ?? "") : skill;
      const selected = resolveAssistantSkill(systemSkill);
      const next = selected.source === "system" ? { ...selected, content: "" } : selected;
      setActiveSkill(next);
      try {
        localStorage.setItem(
          `archboard-assistant-skill:${projectId}`,
          JSON.stringify(next.source === "system" ? { id: next.id, name: next.name, source: next.source } : next),
        );
      } catch {
        setChatError("Skill selected for this session, but browser storage could not save it.");
      }
    },
    [projectId],
  );
  useEffect(() => {
    if (activeSkill.source !== "system" || activeSkill.content?.trim()) {
      return;
    }
    const metadata = systemSkillForVersion(activeSkill.id.split(":")[1] ?? "");
    const fiber = Effect.runFork(
      getSkillMarkdown(metadata.href).pipe(
        Effect.match({
          onSuccess: (content) =>
            setActiveSkill((current) => (current.id === metadata.id ? { ...current, content } : current)),
          onFailure: () => setChatError(`Could not load ${metadata.name}.`),
        }),
      ),
    );
    return () => {
      Effect.runFork(Fiber.interrupt(fiber));
    };
  }, [activeSkill]);
  const assistantRef = useRef<{
    send(content: string, provider: AssistantProvider, modelId: string): Promise<void>;
    setSkill(skill: ActiveAssistantSkill): void;
    spendToDate(): Promise<number>;
    reset(): Promise<void>;
    forget(): Promise<void>;
    stop(): Promise<void>;
    close(): Promise<void>;
  } | null>(null);
  const assistantModuleRef = useRef<Awaited<ReturnType<typeof loadAssistantModule>> | null>(null);
  const modelProvider = useRef<AssistantProvider | undefined>(undefined);
  useEffect(() => {
    if (!ASSISTANT_OPERATIONS_ENABLED) {
      return;
    }
    const load = Effect.gen(function* () {
      const { module, provider, models, selected } = yield* assistantModelSelection(loadAssistantModule);
      assistantModuleRef.current = module;
      modelProvider.current = provider;
      setModelChoices(models);
      setChatModel(selected);
    }).pipe(Effect.catch((error) => Effect.sync(() => setChatError(error.message))));
    let loading = Effect.runFork(load);
    const refresh = () => {
      Effect.runFork(Fiber.interrupt(loading));
      loading = Effect.runFork(load);
    };
    window.addEventListener("archboard-assistant-settings-changed", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      Effect.runFork(Fiber.interrupt(loading));
      window.removeEventListener("archboard-assistant-settings-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  const chooseAssistantModel = useCallback(
    (modelId: string) => {
      const module = assistantModuleRef.current;
      if (!module || modelProvider.current !== module.savedAssistantProvider() || !modelChoices.includes(modelId)) {
        return;
      }
      if (module.saveAssistantModel(modelProvider.current, modelId)) {
        setChatModel(modelId);
      }
    },
    [modelChoices],
  );
  const chatRequestActive = useRef(false);
  const chatRequestEpoch = useRef(0);
  const stopAssistantRequest = useCallback((reason?: string, updateUi = true) => {
    chatRequestEpoch.current += 1;
    if (updateUi && chatRequestActive.current) {
      chatRequestActive.current = false;
      setChatBusy(false);
      if (reason) {
        setChatMessages((items) => {
          let index = items.length - 1;
          while (index >= 0 && items[index]?.role !== "user") {
            index -= 1;
          }
          return index < 0
            ? items
            : items.map((item, itemIndex) => (itemIndex === index ? { ...item, status: reason } : item));
        });
      }
      void assistantRef.current
        ?.stop()
        .catch((error: unknown) =>
          setChatError(isError(error) ? error.message : "The assistant could not stop cleanly."),
        );
    }
  }, []);
  useEffect(
    () => () => {
      stopAssistantRequest(undefined, false);
      void assistantRef.current?.close();
    },
    [stopAssistantRequest],
  );
  const initializeAssistant = async () => {
    if (!ASSISTANT_OPERATIONS_ENABLED) {
      throw new Error(ASSISTANT_DISABLED_MESSAGE);
    }
    if (assistantRef.current) {
      return assistantRef.current;
    }
    try {
      const module = assistantModuleRef.current ?? (await loadAssistantModule());
      assistantModuleRef.current = module;
      const agent = await module.openArchboardAssistant({
        projectId,
        projectName,
        dispatch: (name, args) => dispatch(name, args),
        onView: (view) => {
          const next: Array<ChatMessage> = [];
          for (const entry of view.entries) {
            for (const [messageIndex, rawMessage] of (entry.model ?? []).entries()) {
              const message = Schema.decodeUnknownSync(assistantMessageSchema)(rawMessage);
              const rawParts = assistantContentParts(message.content);
              if (message.role === "user" || message.role === "assistant") {
                const parts: Array<ChatPart> = [];
                if (typeof message.content === "string") {
                  parts.push(...assistantTextParts(message.content));
                } else {
                  for (const part of rawParts) {
                    if (part.type === "text" && typeof part.text === "string") {
                      parts.push(...assistantTextParts(part.text));
                    } else if (
                      (part.type === "thinking" || part.type === "reasoning") &&
                      (typeof part.thinking === "string" || typeof part.text === "string")
                    ) {
                      parts.push({ type: "reasoning", text: String(part.thinking ?? part.text) });
                    } else if (part.type === "toolCall") {
                      parts.push({
                        type: "tool-call",
                        id: String(part.id ?? `${entry.id}-${messageIndex}-${parts.length}`),
                        name: String(part.name ?? "unknown_tool"),
                        args: part.arguments ?? {},
                        status: "running",
                      });
                    } else if (part.type === "image" && typeof part.data === "string") {
                      parts.push({
                        type: "image",
                        data: part.data,
                        mimeType: String(part.mimeType ?? "image/png"),
                        alt: "Attached image",
                      });
                    } else if (part.type === "file") {
                      const size = Number(part.size);
                      const filePart: ChatPart = {
                        type: "file",
                        name: String(part.name ?? "Attachment"),
                        mimeType: String(part.mimeType ?? ""),
                      };
                      if (size) {
                        filePart.size = size;
                      }
                      parts.push(filePart);
                    }
                  }
                }
                if (!parts.length && message.errorMessage) {
                  parts.push({
                    type: "text",
                    text: `The assistant could not complete this response: ${message.errorMessage}`,
                  });
                }
                if (parts.length) {
                  next.push({ id: `${entry.id}-${messageIndex}`, role: message.role, parts });
                }
                continue;
              }
              if (message.role === "toolResult" || message.role === "tool_result" || message.role === "tool") {
                const result: Array<ChatPart> = rawParts.flatMap((part): Array<ChatPart> => {
                  if (part.type === "text" && typeof part.text === "string") {
                    return [{ type: "text", text: part.text }];
                  }
                  if (part.type === "image" && typeof part.data === "string") {
                    return [
                      {
                        type: "image",
                        data: part.data,
                        mimeType: String(part.mimeType ?? "image/png"),
                        alt: "Diagram export",
                      },
                    ];
                  }
                  return [];
                });
                if (!result.length && typeof message.content === "string") {
                  result.push({ type: "text", text: message.content });
                }
                if (!result.length && (message.errorMessage || message.isError)) {
                  result.push({
                    type: "text",
                    text: message.errorMessage ?? "The diagram tool failed without returning a result.",
                  });
                }
                const toolFailed =
                  Boolean(message.isError) ||
                  result.some((part) => part.type === "text" && /"ok"\s*:\s*false/.test(part.text));
                const callId = String(message.toolCallId ?? "");
                let found = false;
                for (let index = next.length - 1; index >= 0 && !found; index--) {
                  const assistant = next[index];
                  if (assistant?.role !== "assistant") {
                    continue;
                  }
                  const callIndex = assistant.parts.findIndex(
                    (part) => part.type === "tool-call" && part.id === callId,
                  );
                  const call = assistant.parts[callIndex];
                  if (call?.type !== "tool-call") {
                    continue;
                  }
                  assistant.parts[callIndex] = { ...call, result, status: toolFailed ? "error" : "done" };
                  found = true;
                }
                if (!found) {
                  next.push({
                    id: `${entry.id}-${messageIndex}`,
                    role: "assistant",
                    parts: [
                      {
                        type: "tool-call",
                        id: callId || `${entry.id}-${messageIndex}`,
                        name: String(message.toolName ?? "tool"),
                        args: {},
                        result,
                        status: toolFailed ? "error" : "done",
                      },
                    ],
                  });
                }
              }
            }
          }
          setWorkingPhase(workingPhaseForMessages(next));
          setChatMessages((previous) => {
            const previousById = new Map(previous.map((item) => [item.id, item]));
            let unchanged = previous.length === next.length;
            const mapped = next.map((message) => {
              const old = previousById.get(message.id);
              if (!old) {
                unchanged = false;
                return message;
              }
              const nextStatus = old.status ?? message.status;
              if (
                old.role === message.role &&
                old.status === nextStatus &&
                JSON.stringify(old.parts) === JSON.stringify(message.parts)
              ) {
                return old;
              }
              unchanged = false;
              return old.status ? { ...message, status: old.status } : message;
            });
            return unchanged && mapped.every((message, index) => message === previous[index]) ? previous : mapped;
          });
        },
      });
      assistantRef.current = agent;
      return agent;
    } catch (error) {
      setChatError(isError(error) ? error.message : "The assistant could not start.");
      throw error;
    }
  };
  const sendChatMessage = async (rawText: string, includedAttachments = chatAttachments) => {
    if (!ASSISTANT_OPERATIONS_ENABLED) {
      setChatError(ASSISTANT_DISABLED_MESSAGE);
      return;
    }
    const prompt = rawText.trim();
    if ((!prompt && includedAttachments.length === 0) || chatBusy || chatRequestActive.current) {
      return;
    }
    const epoch = ++chatRequestEpoch.current;
    chatRequestActive.current = true;
    setWorkingPhase("understanding");
    setChatBusy(true);
    setChatError("");
    let submitted = false;
    try {
      const settingsModule = assistantModuleRef.current ?? (await loadAssistantModule());
      assistantModuleRef.current = settingsModule;
      const { selected: selectedModel, provider: chatProvider } = await Effect.runPromise(
        assistantModelSelection(async () => settingsModule),
      );
      setChatModel(selectedModel);
      const usingChatGPT = chatProvider === "openai" && settingsModule.openAIAuthMethod() === "chatgpt";
      const chatGPT = settingsModule.chatGPTConnection();
      if (usingChatGPT ? !chatGPT.connected : !settingsModule.savedAssistantKey(chatProvider).trim()) {
        setChatError(
          usingChatGPT
            ? "Sign in with ChatGPT in your profile settings first."
            : "Add an API configuration in your profile assistant settings first.",
        );
        return;
      }
      const textFiles = includedAttachments.filter((attachment) => attachment.textContent !== undefined);
      const images = includedAttachments.filter((attachment) => attachment.mimeType.startsWith("image/"));
      if (images.length) {
        const module = assistantModuleRef.current ?? (await loadAssistantModule());
        if (!module.assistantModelSupportsImages(chatProvider, selectedModel)) {
          setChatError(
            `${selectedModel} does not accept image attachments. Choose a vision-capable model or remove the image.`,
          );
          return;
        }
      }
      const attachedText = textFiles
        .map(
          (attachment) => `\n[Attached file: ${attachment.name}]\n${attachment.textContent ?? ""}\n[End attached file]`,
        )
        .join("\n");
      const requestText = `${prompt || (images.length ? "Please inspect the attached image." : "Please review the attached files.")}${attachedText}`;
      const requestContent = images.length
        ? [
            { type: "text" as const, text: requestText },
            ...images.map((attachment) => ({
              type: "image" as const,
              data: attachment.dataUrl.split(",")[1] ?? "",
              mimeType: attachment.mimeType,
            })),
          ]
        : requestText;
      const messageParts: Array<ChatPart> = [
        ...(prompt ? [{ type: "text" as const, text: prompt }] : []),
        ...includedAttachments.map((attachment): ChatPart =>
          attachment.mimeType.startsWith("image/")
            ? {
                type: "image",
                data: attachment.dataUrl.split(",")[1] ?? "",
                mimeType: attachment.mimeType,
                alt: attachment.name,
              }
            : {
                type: "file",
                name: attachment.name,
                mimeType: attachment.mimeType,
                size: attachment.size,
                dataUrl: attachment.dataUrl,
              },
        ),
      ];
      if (epoch !== chatRequestEpoch.current) {
        return;
      }
      submitted = true;
      setChatMessages((items) => [
        ...items,
        { id: `pending-${crypto.randomUUID()}`, role: "user", parts: messageParts },
      ]);
      setChatAttachments([]);
      const agent = await initializeAssistant();
      if (epoch !== chatRequestEpoch.current) {
        return;
      }
      agent.setSkill(resolveAssistantSkill(activeSkill));
      await agent.send(requestContent, chatProvider, selectedModel);
    } catch (error) {
      if (epoch === chatRequestEpoch.current) {
        setChatError(isError(error) ? error.message : "The request failed.");
        if (submitted) {
          setChatMessages((items) =>
            items.map((item, index) =>
              index === items.length - 1 && item.role === "user"
                ? {
                    ...item,
                    status:
                      "The request did not complete. Your prompt remains visible; retry it after addressing the error.",
                  }
                : item,
            ),
          );
        }
      }
    } finally {
      if (epoch === chatRequestEpoch.current) {
        chatRequestActive.current = false;
        setChatBusy(false);
        setWorkingPhase("understanding");
      }
    }
  };
  return {
    chatMessages,
    chatAttachments,
    chatModel,
    chatBusy,
    workingPhase,
    workingLabel: assistantWorkingLabels[workingPhase],
    chatError,
    setChatAttachments,
    sendChatMessage,
    activeSkill,
    chooseSkill,
    modelChoices,
    chooseAssistantModel,
    stopAssistantRequest,
    initializeAssistant,
  };
}
