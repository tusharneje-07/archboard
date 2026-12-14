import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";

import type { Metadata } from "../../lib/validation";
import { isError } from "../../lib/validation";
import type { AssistantProvider } from "../projects/projectStorage";
import { assistantContentParts, assistantTextParts, defaultAssistantModel } from "../projects/projectStorage";
import { ASSISTANT_DISABLED_MESSAGE, ASSISTANT_OPERATIONS_ENABLED } from "./assistant.constants";
import type { ChatAttachment, ChatMessage, ChatPart } from "./AssistantChat";
import { loadAssistantModule } from "./assistantLoader";

const assistantMessageSchema = z.object({
  role: z.string(),
  content: z.unknown(),
  errorMessage: z.string().optional(),
  toolCallId: z.string().optional(),
  toolName: z.string().optional(),
  isError: z.boolean().optional(),
});

export type AssistantDispatch = (name: string, args: Metadata) => Promise<Metadata>;

type AssistantControllerOptions = {
  projectId: string;
  projectName: string;
  dispatch: AssistantDispatch;
};

export function useAssistantChat({ projectId, projectName, dispatch }: AssistantControllerOptions) {
  const [chatMessages, setChatMessages] = useState<Array<ChatMessage>>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatAttachments, setChatAttachments] = useState<Array<ChatAttachment>>([]);
  const [chatModel, setChatModel] = useState(defaultAssistantModel);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState("");
  const assistantRef = useRef<{
    send(content: string, provider: AssistantProvider, modelId: string): Promise<void>;
    spendToDate(): Promise<number>;
    reset(): Promise<void>;
    forget(): Promise<void>;
    stop(): Promise<void>;
    close(): Promise<void>;
  } | null>(null);
  const assistantModuleRef = useRef<Awaited<ReturnType<typeof loadAssistantModule>> | null>(null);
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
      const chatProvider = module.savedAssistantProvider();
      const agent = await module.openArchboardAssistant({
        projectId,
        projectName,
        dispatch: (name, args) => dispatch(name, args),
        onView: (view) => {
          const next: Array<ChatMessage> = [];
          for (const entry of view.entries) {
            for (const [messageIndex, rawMessage] of (entry.model ?? []).entries()) {
              const message = assistantMessageSchema.parse(rawMessage);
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
          setChatMessages((previous) =>
            next.map((message) => {
              const old = previous.find((item) => item.id === message.id);
              return old?.status ? { ...message, status: old.status } : message;
            }),
          );
        },
      });
      assistantRef.current = agent;
      const lists = module.availableAssistantModels(chatProvider);
      const savedModel = module.savedAssistantModel(chatProvider);
      let nextModel = lists.includes(savedModel)
        ? savedModel
        : lists.includes(chatModel)
          ? chatModel
          : module.assistantDefaultModel(chatProvider);
      if (
        chatProvider === "openai" &&
        module.openAIAuthMethod() === "chatgpt" &&
        module.chatGPTConnection().connected
      ) {
        try {
          const accountModels = await module.availableChatGPTAssistantModels();
          const [firstModel] = accountModels;
          if (firstModel !== undefined && !accountModels.includes(nextModel)) {
            nextModel = firstModel;
          }
        } catch (error) {
          setChatError(isError(error) ? error.message : "Couldn't load models for this ChatGPT account.");
        }
      }
      setChatModel(nextModel);
      return agent;
    } catch (error) {
      setChatError(isError(error) ? error.message : "The assistant could not start.");
      throw error;
    }
  };
  const sendChatMessage = async (rawText = chatInput, includedAttachments = chatAttachments) => {
    if (!ASSISTANT_OPERATIONS_ENABLED) {
      setChatError(ASSISTANT_DISABLED_MESSAGE);
      return;
    }
    const prompt = rawText.trim();
    if ((!prompt && includedAttachments.length === 0) || chatBusy) {
      return;
    }
    const settingsModule = assistantModuleRef.current ?? (await loadAssistantModule());
    assistantModuleRef.current = settingsModule;
    const chatProvider = settingsModule.savedAssistantProvider();
    const availableModels = settingsModule.availableAssistantModels(chatProvider);
    const savedModel = settingsModule.savedAssistantModel(chatProvider);
    const selectedModel = availableModels.includes(savedModel)
      ? savedModel
      : settingsModule.assistantDefaultModel(chatProvider);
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
    const epoch = ++chatRequestEpoch.current;
    chatRequestActive.current = true;
    setChatMessages((items) => [...items, { id: `pending-${crypto.randomUUID()}`, role: "user", parts: messageParts }]);
    setChatInput("");
    setChatAttachments([]);
    setChatError("");
    setChatBusy(true);
    try {
      const agent = await initializeAssistant();
      if (epoch !== chatRequestEpoch.current) {
        return;
      }
      await agent.send(requestContent, chatProvider, selectedModel);
    } catch (error) {
      if (epoch === chatRequestEpoch.current) {
        setChatError(isError(error) ? error.message : "The request failed.");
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
    } finally {
      if (epoch === chatRequestEpoch.current) {
        chatRequestActive.current = false;
        setChatBusy(false);
      }
    }
  };
  return {
    chatMessages,
    chatInput,
    chatAttachments,
    chatBusy,
    chatError,
    setChatInput,
    setChatAttachments,
    sendChatMessage,
    stopAssistantRequest,
    initializeAssistant,
  };
}
