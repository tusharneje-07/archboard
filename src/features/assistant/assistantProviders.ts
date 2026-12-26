import { Effect } from "effect";

import type { Metadata } from "../../lib/validation";
import { isRecord } from "../../lib/validation";
import type {
  AssistantContentPart,
  AssistantImagePart,
  AssistantModelMessage,
  AssistantRequestModel,
  AssistantTextPart,
  AssistantToolCallPart,
  AssistantToolDefinition,
  AssistantUsage,
} from "./assistantTypes";
import { AssistantError, toAssistantError } from "./assistantTypes";

export type StreamResult = {
  content: Array<AssistantContentPart>;
  usage: AssistantUsage;
};

export type StreamTurnOptions = {
  model: AssistantRequestModel;
  apiKey: string;
  systemPrompt: string;
  messages: ReadonlyArray<AssistantModelMessage>;
  tools: ReadonlyArray<AssistantToolDefinition>;
  signal: AbortSignal;
  onUpdate: (content: Array<AssistantContentPart>) => void;
};

export type SseEvent = {
  event: string;
  data: string;
};

type OpenAIContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
type OpenAIToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
type OpenAIWireMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | Array<OpenAIContentPart> }
  | { role: "assistant"; content: string | null; tool_calls?: Array<OpenAIToolCall> }
  | { role: "tool"; tool_call_id: string; content: string };

type OpenAIRequestBody = {
  model: string;
  messages: Array<OpenAIWireMessage>;
  stream: true;
  tools: Array<{
    type: "function";
    function: { name: string; description: string; parameters: Metadata };
  }>;
  max_tokens?: number;
  max_completion_tokens?: number;
  stream_options?: { include_usage: true };
};

type OpenAIResponsesContentPart = { type: "input_text"; text: string } | { type: "input_image"; image_url: string };

type OpenAIResponsesInputItem =
  | { role: "user"; content: string | Array<OpenAIResponsesContentPart> }
  | { role: "assistant"; content: Array<{ type: "output_text"; text: string }> }
  | { type: "function_call"; call_id: string; name: string; arguments: string }
  | { type: "function_call_output"; call_id: string; output: string | Array<OpenAIResponsesContentPart> };

type OpenAIResponsesRequestBody = {
  model: string;
  store: false;
  stream: true;
  instructions?: string;
  input: Array<OpenAIResponsesInputItem>;
  tools: Array<{
    type: "function";
    name: string;
    description: string;
    parameters: Metadata;
  }>;
};

type AnthropicMediaBlock =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

type AnthropicWireBlock =
  | AnthropicMediaBlock
  | { type: "tool_use"; id: string; name: string; input: Metadata }
  | { type: "tool_result"; tool_use_id: string; is_error: boolean; content: Array<AnthropicMediaBlock> };

type AnthropicWireMessage = {
  role: "user" | "assistant";
  content: Array<AnthropicWireBlock>;
};

type AnthropicRequestBody = {
  model: string;
  max_tokens: number;
  stream: true;
  messages: Array<AnthropicWireMessage>;
  tools: Array<{ name: string; description: string; input_schema: Metadata }>;
  system?: string;
};

export async function readSseEvents(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  onEvent: (event: SseEvent) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let eventName = "";
  let dataLines: Array<string> = [];

  const flush = () => {
    if (dataLines.length > 0) {
      onEvent({ event: eventName || "message", data: dataLines.join("\n") });
    }
    eventName = "";
    dataLines = [];
  };

  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      let newlineIndex = buffer.indexOf("\n");
      while (newlineIndex >= 0) {
        const rawLine = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
        if (line === "") {
          flush();
        } else if (line.startsWith("event:")) {
          eventName = line.slice("event:".length).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice("data:".length).trimStart());
        }
        newlineIndex = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      const line = buffer.endsWith("\r") ? buffer.slice(0, -1) : buffer;
      if (line.startsWith("data:")) {
        dataLines.push(line.slice("data:".length).trimStart());
      }
    }
    flush();
  } finally {
    reader.releaseLock();
  }
}

function parseJsonObject(raw: string): Metadata {
  if (!raw.trim()) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function readErrorMessage(status: number, bodyText: string): string {
  const parsed = parseJsonObject(bodyText);
  if (isRecord(parsed.error) && typeof parsed.error.message === "string" && parsed.error.message.trim()) {
    return parsed.error.message;
  }
  if (typeof parsed.message === "string" && parsed.message.trim()) {
    return parsed.message;
  }
  const trimmed = bodyText.trim();
  return trimmed ? `Request failed (${status}): ${trimmed.slice(0, 300)}` : `Request failed (${status}).`;
}

function calculateCost(model: AssistantRequestModel, inputTokens: number, outputTokens: number): number {
  const inputCost = ((model.inputCostPerMillion ?? 0) * inputTokens) / 1_000_000;
  const outputCost = ((model.outputCostPerMillion ?? 0) * outputTokens) / 1_000_000;
  return inputCost + outputCost;
}

function joinEndpoint(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}${path}`;
}

function usesMaxCompletionTokens(modelId: string, baseUrl: string): boolean {
  if (!baseUrl.includes("api.openai.com")) {
    return false;
  }
  return /^(o1|o3|o4|gpt-5|gpt-6)\b/.test(modelId);
}

// ---------------------------------------------------------------------------
// OpenAI Chat Completions adapter
// ---------------------------------------------------------------------------

export function buildOpenAIMessages(
  systemPrompt: string,
  messages: ReadonlyArray<AssistantModelMessage>,
): Array<OpenAIWireMessage> {
  const out: Array<OpenAIWireMessage> = [];
  if (systemPrompt.trim()) {
    out.push({ role: "system", content: systemPrompt });
  }
  let pendingToolImages: Array<AssistantImagePart> = [];

  const flushToolImages = () => {
    if (pendingToolImages.length === 0) {
      return;
    }
    out.push({
      role: "user",
      content: [
        { type: "text", text: "Image output from the preceding tool call:" },
        ...pendingToolImages.map((image): OpenAIContentPart => ({
          type: "image_url",
          image_url: { url: `data:${image.mimeType};base64,${image.data}` },
        })),
      ],
    });
    pendingToolImages = [];
  };

  for (const message of messages) {
    if (message.role === "toolResult") {
      const texts: Array<string> = [];
      for (const part of message.content) {
        if (part.type === "text") {
          texts.push(part.text);
        } else if (part.type === "image") {
          pendingToolImages.push(part);
        }
      }
      out.push({
        role: "tool",
        tool_call_id: message.toolCallId,
        content: texts.join("\n") || (message.isError ? "Tool execution failed." : "{}"),
      });
      continue;
    }

    flushToolImages();

    if (message.role === "user") {
      if (typeof message.content === "string") {
        out.push({ role: "user", content: message.content });
      } else {
        out.push({
          role: "user",
          content: message.content.map((part): OpenAIContentPart =>
            part.type === "text"
              ? { type: "text", text: part.text }
              : { type: "image_url", image_url: { url: `data:${part.mimeType};base64,${part.data}` } },
          ),
        });
      }
      continue;
    }

    const textParts: Array<string> = [];
    const toolCalls: Array<OpenAIToolCall> = [];
    for (const part of message.content) {
      if (part.type === "text") {
        textParts.push(part.text);
      } else if (part.type === "toolCall") {
        toolCalls.push({
          id: part.id,
          type: "function",
          function: { name: part.name, arguments: JSON.stringify(part.arguments) },
        });
      }
    }
    const assistantMessage: Extract<OpenAIWireMessage, { role: "assistant" }> = {
      role: "assistant",
      content: textParts.length > 0 ? textParts.join("") : null,
    };
    if (toolCalls.length > 0) {
      assistantMessage.tool_calls = toolCalls;
    }
    out.push(assistantMessage);
  }

  flushToolImages();
  return out;
}

type OpenAIToolAccumulator = { id: string; name: string; rawArgs: string };

function buildAssistantParts(
  reasoning: string,
  text: string,
  toolCalls: ReadonlyArray<OpenAIToolAccumulator>,
): Array<AssistantContentPart> {
  const parts: Array<AssistantContentPart> = [];
  if (reasoning) {
    parts.push({ type: "reasoning", text: reasoning });
  }
  if (text) {
    parts.push({ type: "text", text });
  }
  for (const call of toolCalls) {
    if (!call.name && !call.id) {
      continue;
    }
    parts.push({
      type: "toolCall",
      id: call.id || `call_${parts.length}`,
      name: call.name,
      arguments: parseJsonObject(call.rawArgs),
    });
  }
  return parts;
}

async function runOpenAICompletions(options: StreamTurnOptions): Promise<StreamResult> {
  const body: OpenAIRequestBody = {
    model: options.model.id,
    messages: buildOpenAIMessages(options.systemPrompt, options.messages),
    stream: true,
    tools: options.tools.map((tool) => ({
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    })),
  };
  if (usesMaxCompletionTokens(options.model.id, options.model.baseUrl)) {
    body.max_completion_tokens = options.model.maxTokens;
  } else {
    body.max_tokens = options.model.maxTokens;
  }
  if (options.model.baseUrl.includes("api.openai.com")) {
    body.stream_options = { include_usage: true };
  }

  const response = await fetch(joinEndpoint(options.model.baseUrl, "/chat/completions"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${options.apiKey}`,
    },
    body: JSON.stringify(body),
    signal: options.signal,
  });

  if (!response.ok) {
    throw new AssistantError({ message: readErrorMessage(response.status, await response.text()) });
  }
  if (!response.body) {
    throw new AssistantError({ message: "The assistant API returned an empty response." });
  }

  let text = "";
  let reasoning = "";
  let inputTokens = 0;
  let outputTokens = 0;
  const toolMap = new Map<number, OpenAIToolAccumulator>();

  const emit = () => {
    const orderedCalls = [...toolMap.entries()].sort((a, b) => a[0] - b[0]).map(([, call]) => call);
    options.onUpdate(buildAssistantParts(reasoning, text, orderedCalls));
  };

  await readSseEvents(response.body, options.signal, (sse) => {
    if (sse.data === "[DONE]") {
      return;
    }
    const chunk = parseJsonObject(sse.data);
    if (isRecord(chunk.error)) {
      throw new AssistantError({
        message: typeof chunk.error.message === "string" ? chunk.error.message : "OpenAI stream error.",
      });
    }
    if (isRecord(chunk.usage)) {
      if (typeof chunk.usage.prompt_tokens === "number") {
        inputTokens = chunk.usage.prompt_tokens;
      }
      if (typeof chunk.usage.completion_tokens === "number") {
        outputTokens = chunk.usage.completion_tokens;
      }
    }
    if (!Array.isArray(chunk.choices) || chunk.choices.length === 0) {
      return;
    }
    const choice: unknown = chunk.choices[0];
    if (!isRecord(choice) || !isRecord(choice.delta)) {
      return;
    }
    const delta = choice.delta;
    let changed = false;

    if (typeof delta.reasoning_content === "string" && delta.reasoning_content) {
      reasoning += delta.reasoning_content;
      changed = true;
    }
    if (typeof delta.content === "string" && delta.content) {
      text += delta.content;
      changed = true;
    }
    if (Array.isArray(delta.tool_calls)) {
      for (const rawCall of delta.tool_calls) {
        if (!isRecord(rawCall)) {
          continue;
        }
        const index = typeof rawCall.index === "number" ? rawCall.index : toolMap.size;
        const current = toolMap.get(index) ?? { id: "", name: "", rawArgs: "" };
        if (typeof rawCall.id === "string" && rawCall.id) {
          current.id = rawCall.id;
        }
        if (isRecord(rawCall.function)) {
          if (typeof rawCall.function.name === "string" && rawCall.function.name) {
            current.name += rawCall.function.name;
          }
          if (typeof rawCall.function.arguments === "string" && rawCall.function.arguments) {
            current.rawArgs += rawCall.function.arguments;
          }
        }
        toolMap.set(index, current);
        changed = true;
      }
    }

    if (changed) {
      emit();
    }
  });

  const orderedCalls = [...toolMap.entries()].sort((a, b) => a[0] - b[0]).map(([, call]) => call);
  return {
    content: buildAssistantParts(reasoning, text, orderedCalls),
    usage: {
      inputTokens,
      outputTokens,
      totalCost: calculateCost(options.model, inputTokens, outputTokens),
    },
  };
}

// ---------------------------------------------------------------------------
// OpenAI Responses API adapter (used for Sign in with ChatGPT / SIWC)
// ---------------------------------------------------------------------------

export function buildOpenAIResponsesInput(
  messages: ReadonlyArray<AssistantModelMessage>,
): Array<OpenAIResponsesInputItem> {
  const out: Array<OpenAIResponsesInputItem> = [];

  for (const message of messages) {
    if (message.role === "user") {
      if (typeof message.content === "string") {
        out.push({ role: "user", content: message.content });
      } else {
        out.push({
          role: "user",
          content: message.content.map((part): OpenAIResponsesContentPart =>
            part.type === "text"
              ? { type: "input_text", text: part.text }
              : { type: "input_image", image_url: `data:${part.mimeType};base64,${part.data}` },
          ),
        });
      }
      continue;
    }

    if (message.role === "toolResult") {
      const hasImages = message.content.some((part) => part.type === "image");
      if (!hasImages) {
        const texts = message.content.flatMap((part) => (part.type === "text" ? [part.text] : []));
        out.push({
          type: "function_call_output",
          call_id: message.toolCallId,
          output: texts.join("\n") || (message.isError ? "Tool execution failed." : "{}"),
        });
      } else {
        out.push({
          type: "function_call_output",
          call_id: message.toolCallId,
          output: message.content.map((part): OpenAIResponsesContentPart =>
            part.type === "text"
              ? { type: "input_text", text: part.text }
              : { type: "input_image", image_url: `data:${part.mimeType};base64,${part.data}` },
          ),
        });
      }
      continue;
    }

    const textParts: Array<string> = [];
    for (const part of message.content) {
      if (part.type === "text") {
        textParts.push(part.text);
      } else if (part.type === "toolCall") {
        if (textParts.length > 0) {
          out.push({ role: "assistant", content: [{ type: "output_text", text: textParts.join("") }] });
          textParts.length = 0;
        }
        out.push({
          type: "function_call",
          call_id: part.id,
          name: part.name,
          arguments: JSON.stringify(part.arguments),
        });
      }
    }
    if (textParts.length > 0) {
      out.push({ role: "assistant", content: [{ type: "output_text", text: textParts.join("") }] });
    }
  }

  return out;
}

async function runOpenAIResponses(options: StreamTurnOptions): Promise<StreamResult> {
  const body: OpenAIResponsesRequestBody = {
    model: options.model.id,
    store: false,
    stream: true,
    input: buildOpenAIResponsesInput(options.messages),
    tools: options.tools.map((tool) => ({
      type: "function",
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    })),
  };
  if (options.systemPrompt.trim()) {
    body.instructions = options.systemPrompt;
  }

  const response = await fetch(joinEndpoint(options.model.baseUrl, "/responses"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${options.apiKey}`,
    },
    body: JSON.stringify(body),
    signal: options.signal,
  });

  if (!response.ok) {
    throw new AssistantError({ message: readErrorMessage(response.status, await response.text()) });
  }
  if (!response.body) {
    throw new AssistantError({ message: "The assistant API returned an empty response." });
  }

  let text = "";
  let reasoning = "";
  let inputTokens = 0;
  let outputTokens = 0;
  const toolMap = new Map<number, OpenAIToolAccumulator>();

  const emit = () => {
    const orderedCalls = [...toolMap.entries()].sort((a, b) => a[0] - b[0]).map(([, call]) => call);
    options.onUpdate(buildAssistantParts(reasoning, text, orderedCalls));
  };

  await readSseEvents(response.body, options.signal, (sse) => {
    if (sse.data === "[DONE]") {
      return;
    }
    const payload = parseJsonObject(sse.data);
    const eventType = typeof payload.type === "string" ? payload.type : sse.event;

    if (eventType === "error") {
      const message =
        isRecord(payload.error) && typeof payload.error.message === "string"
          ? payload.error.message
          : typeof payload.message === "string"
            ? payload.message
            : "OpenAI Responses stream error.";
      throw new AssistantError({ message });
    }

    if (eventType === "response.failed") {
      const errObj = isRecord(payload.response) && isRecord(payload.response.error) ? payload.response.error : null;
      const message =
        errObj && typeof errObj.message === "string" ? errObj.message : "OpenAI Responses request failed.";
      throw new AssistantError({ message });
    }

    if (eventType === "response.output_text.delta" && typeof payload.delta === "string" && payload.delta) {
      text += payload.delta;
      emit();
      return;
    }

    if (eventType === "response.reasoning_summary_text.delta" && typeof payload.delta === "string" && payload.delta) {
      reasoning += payload.delta;
      emit();
      return;
    }

    if (
      eventType === "response.output_item.added" &&
      typeof payload.output_index === "number" &&
      isRecord(payload.item) &&
      payload.item.type === "function_call"
    ) {
      const item = payload.item;
      toolMap.set(payload.output_index, {
        id:
          typeof item.call_id === "string" && item.call_id
            ? item.call_id
            : typeof item.id === "string"
              ? item.id
              : `call_${payload.output_index}`,
        name: typeof item.name === "string" ? item.name : "",
        rawArgs: typeof item.arguments === "string" ? item.arguments : "",
      });
      emit();
      return;
    }

    if (
      eventType === "response.function_call_arguments.delta" &&
      typeof payload.output_index === "number" &&
      typeof payload.delta === "string"
    ) {
      const current = toolMap.get(payload.output_index);
      if (current) {
        current.rawArgs += payload.delta;
        emit();
      }
      return;
    }

    if (
      eventType === "response.function_call_arguments.done" &&
      typeof payload.output_index === "number" &&
      typeof payload.arguments === "string"
    ) {
      const current = toolMap.get(payload.output_index);
      if (current) {
        current.rawArgs = payload.arguments;
        emit();
      }
      return;
    }

    if (eventType === "response.completed" && isRecord(payload.response) && isRecord(payload.response.usage)) {
      const usage = payload.response.usage;
      if (typeof usage.input_tokens === "number") {
        inputTokens = usage.input_tokens;
      }
      if (typeof usage.output_tokens === "number") {
        outputTokens = usage.output_tokens;
      }
    }
  });

  const orderedCalls = [...toolMap.entries()].sort((a, b) => a[0] - b[0]).map(([, call]) => call);
  return {
    content: buildAssistantParts(reasoning, text, orderedCalls),
    usage: {
      inputTokens,
      outputTokens,
      totalCost: calculateCost(options.model, inputTokens, outputTokens),
    },
  };
}

// ---------------------------------------------------------------------------
// Anthropic Messages adapter
// ---------------------------------------------------------------------------

function toAnthropicContentPart(part: AssistantTextPart | AssistantImagePart): AnthropicMediaBlock {
  if (part.type === "text") {
    return { type: "text", text: part.text };
  }
  return {
    type: "image",
    source: { type: "base64", media_type: part.mimeType, data: part.data },
  };
}

export function buildAnthropicMessages(messages: ReadonlyArray<AssistantModelMessage>): Array<AnthropicWireMessage> {
  const out: Array<AnthropicWireMessage> = [];

  const pushUserBlocks = (blocks: Array<AnthropicWireBlock>) => {
    if (blocks.length === 0) {
      return;
    }
    const previous = out.at(-1);
    if (previous?.role === "user") {
      previous.content.push(...blocks);
    } else {
      out.push({ role: "user", content: blocks });
    }
  };

  for (const message of messages) {
    if (message.role === "user") {
      const blocks: Array<AnthropicWireBlock> =
        typeof message.content === "string"
          ? [{ type: "text", text: message.content }]
          : message.content.map(toAnthropicContentPart);
      pushUserBlocks(blocks);
      continue;
    }

    if (message.role === "toolResult") {
      pushUserBlocks([
        {
          type: "tool_result",
          tool_use_id: message.toolCallId,
          is_error: Boolean(message.isError),
          content: message.content.map(toAnthropicContentPart),
        },
      ]);
      continue;
    }

    const blocks: Array<AnthropicWireBlock> = [];
    for (const part of message.content) {
      if (part.type === "text") {
        blocks.push({ type: "text", text: part.text });
      } else if (part.type === "toolCall") {
        blocks.push({ type: "tool_use", id: part.id, name: part.name, input: part.arguments });
      }
    }
    if (blocks.length > 0) {
      out.push({ role: "assistant", content: blocks });
    }
  }

  return out;
}

type AnthropicBlockAccumulator =
  | { kind: "text"; text: string }
  | { kind: "reasoning"; text: string }
  | { kind: "toolCall"; id: string; name: string; rawJson: string };

function materializeAnthropicBlocks(blocks: ReadonlyArray<AnthropicBlockAccumulator>): Array<AssistantContentPart> {
  const out: Array<AssistantContentPart> = [];
  for (const block of blocks) {
    if (block.kind === "text" && block.text) {
      out.push({ type: "text", text: block.text });
    } else if (block.kind === "reasoning" && block.text) {
      out.push({ type: "reasoning", text: block.text });
    } else if (block.kind === "toolCall") {
      const part: AssistantToolCallPart = {
        type: "toolCall",
        id: block.id,
        name: block.name,
        arguments: parseJsonObject(block.rawJson),
      };
      out.push(part);
    }
  }
  return out;
}

async function runAnthropicMessages(options: StreamTurnOptions): Promise<StreamResult> {
  const body: AnthropicRequestBody = {
    model: options.model.id,
    max_tokens: options.model.maxTokens,
    stream: true,
    messages: buildAnthropicMessages(options.messages),
    tools: options.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters,
    })),
  };
  if (options.systemPrompt.trim()) {
    body.system = options.systemPrompt;
  }

  const response = await fetch(joinEndpoint(options.model.baseUrl, "/messages"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": options.apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify(body),
    signal: options.signal,
  });

  if (!response.ok) {
    throw new AssistantError({ message: readErrorMessage(response.status, await response.text()) });
  }
  if (!response.body) {
    throw new AssistantError({ message: "The assistant API returned an empty response." });
  }

  const blocks = new Map<number, AnthropicBlockAccumulator>();
  let inputTokens = 0;
  let outputTokens = 0;

  const currentParts = () =>
    materializeAnthropicBlocks([...blocks.entries()].sort((a, b) => a[0] - b[0]).map(([, block]) => block));

  await readSseEvents(response.body, options.signal, (sse) => {
    const payload = parseJsonObject(sse.data);
    const eventType = typeof payload.type === "string" ? payload.type : sse.event;

    if (eventType === "error") {
      const errorMessage =
        isRecord(payload.error) && typeof payload.error.message === "string"
          ? payload.error.message
          : "Anthropic stream error.";
      throw new AssistantError({ message: errorMessage });
    }

    if (eventType === "message_start" && isRecord(payload.message) && isRecord(payload.message.usage)) {
      if (typeof payload.message.usage.input_tokens === "number") {
        inputTokens = payload.message.usage.input_tokens;
      }
      return;
    }

    if (eventType === "message_delta" && isRecord(payload.usage)) {
      if (typeof payload.usage.output_tokens === "number") {
        outputTokens = payload.usage.output_tokens;
      }
      return;
    }

    if (eventType === "content_block_start" && typeof payload.index === "number" && isRecord(payload.content_block)) {
      const block = payload.content_block;
      if (block.type === "text") {
        blocks.set(payload.index, { kind: "text", text: typeof block.text === "string" ? block.text : "" });
        options.onUpdate(currentParts());
      } else if (block.type === "thinking") {
        blocks.set(payload.index, {
          kind: "reasoning",
          text: typeof block.thinking === "string" ? block.thinking : "",
        });
        options.onUpdate(currentParts());
      } else if (block.type === "tool_use") {
        blocks.set(payload.index, {
          kind: "toolCall",
          id: typeof block.id === "string" ? block.id : `tool_${payload.index}`,
          name: typeof block.name === "string" ? block.name : "",
          rawJson: "",
        });
        options.onUpdate(currentParts());
      }
      return;
    }

    if (eventType === "content_block_delta" && typeof payload.index === "number" && isRecord(payload.delta)) {
      const accumulator = blocks.get(payload.index);
      const delta = payload.delta;
      if (!accumulator) {
        return;
      }
      if (accumulator.kind === "text" && delta.type === "text_delta" && typeof delta.text === "string") {
        accumulator.text += delta.text;
        options.onUpdate(currentParts());
      } else if (
        accumulator.kind === "reasoning" &&
        delta.type === "thinking_delta" &&
        typeof delta.thinking === "string"
      ) {
        accumulator.text += delta.thinking;
        options.onUpdate(currentParts());
      } else if (
        accumulator.kind === "toolCall" &&
        delta.type === "input_json_delta" &&
        typeof delta.partial_json === "string"
      ) {
        accumulator.rawJson += delta.partial_json;
        options.onUpdate(currentParts());
      }
    }
  });

  return {
    content: currentParts(),
    usage: {
      inputTokens,
      outputTokens,
      totalCost: calculateCost(options.model, inputTokens, outputTokens),
    },
  };
}

export function streamAssistantTurn(options: StreamTurnOptions): Effect.Effect<StreamResult, AssistantError> {
  const runner =
    options.model.apiFormat === "anthropic-messages"
      ? runAnthropicMessages
      : options.model.apiFormat === "openai-responses"
        ? runOpenAIResponses
        : runOpenAICompletions;
  return Effect.tryPromise({
    try: () => runner(options),
    catch: (cause) => toAssistantError(cause, "The assistant request failed."),
  }).pipe(Effect.withSpan(`assistant.stream.${options.model.apiFormat}`));
}
