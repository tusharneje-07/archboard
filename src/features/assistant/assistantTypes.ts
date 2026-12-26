import { Data } from "effect";

import type { Metadata } from "../../lib/validation";

export type AssistantToolName = "read_diagram" | "edit_diagram" | "look_diagram";
export type AssistantToolAction = (name: AssistantToolName, args: Metadata) => Promise<Metadata>;

export type AssistantApiFormat = "openai-completions" | "openai-responses" | "anthropic-messages";

export type AssistantTextPart = { type: "text"; text: string };
export type AssistantImagePart = { type: "image"; data: string; mimeType: string };
export type AssistantReasoningPart = { type: "reasoning"; text: string };
export type AssistantToolCallPart = {
  type: "toolCall";
  id: string;
  name: string;
  arguments: Metadata;
};

export type AssistantContentPart =
  | AssistantTextPart
  | AssistantImagePart
  | AssistantReasoningPart
  | AssistantToolCallPart;

export type AssistantModelMessage =
  | {
      role: "user";
      content: string | Array<AssistantTextPart | AssistantImagePart>;
    }
  | {
      role: "assistant";
      content: Array<AssistantContentPart>;
      errorMessage?: string;
    }
  | {
      role: "toolResult";
      toolCallId: string;
      toolName: string;
      content: Array<AssistantTextPart | AssistantImagePart>;
      isError?: boolean;
    };

export type AssistantViewEntry = {
  id: number;
  message: AssistantModelMessage;
};

export type AssistantView = {
  entries: ReadonlyArray<AssistantViewEntry>;
};

export type AssistantToolDefinition = {
  name: AssistantToolName;
  description: string;
  parameters: Metadata;
};

export type AssistantUsage = {
  inputTokens: number;
  outputTokens: number;
  totalCost: number;
};

export type AssistantRequestModel = {
  id: string;
  baseUrl: string;
  apiFormat: AssistantApiFormat;
  maxTokens: number;
  supportsImages: boolean;
  inputCostPerMillion?: number;
  outputCostPerMillion?: number;
};

export class AssistantError extends Data.TaggedError("AssistantError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export function toAssistantError(cause: unknown, fallback = "Assistant request failed."): AssistantError {
  if (cause instanceof AssistantError) {
    return cause;
  }
  return new AssistantError({
    message: cause instanceof Error ? cause.message : fallback,
    cause,
  });
}
