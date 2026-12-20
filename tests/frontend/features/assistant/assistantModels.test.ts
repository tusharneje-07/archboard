import { Effect, Fiber } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";

import { assistantModelSelection } from "../../../../src/features/assistant/assistantModels";

type Catalog = Awaited<ReturnType<Parameters<typeof assistantModelSelection>[0]>>;

function catalog() {
  return {
    savedAssistantProvider: () => "openai" as const,
    savedAssistantModel: () => "api-only",
    saveAssistantModel: vi.fn(() => true),
    availableAssistantModels: () => ["api-only", "account-model"],
    availableChatGPTAssistantModels: async () => ["account-model"],
    assistantDefaultModel: () => "api-only",
    openAIAuthMethod: () => "chatgpt" as const,
    chatGPTConnection: () => ({ connected: true, email: "account@example.test" }),
  } satisfies Catalog;
}

describe("assistant model selection", () => {
  it("uses the account model list for both display and submission when the API default is unavailable", async () => {
    const result = await Effect.runPromise(assistantModelSelection(async () => catalog()));
    expect(result.models).toEqual(["account-model"]);
    expect(result.selected).toBe("account-model");
  });

  it("preserves a saved model when it is available", async () => {
    const module = { ...catalog(), savedAssistantModel: () => "account-model" };
    expect((await Effect.runPromise(assistantModelSelection(async () => module))).selected).toBe("account-model");
  });

  it("uses the API catalog for API-key authentication", async () => {
    const module = { ...catalog(), openAIAuthMethod: () => "api_key" as const };
    const result = await Effect.runPromise(assistantModelSelection(async () => module));
    expect(result.selected).toBe("api-only");
  });

  it("reports unavailable models instead of silently sending an unsupported default", async () => {
    const module = { ...catalog(), availableChatGPTAssistantModels: async () => [] };
    await expect(Effect.runPromise(assistantModelSelection(async () => module))).rejects.toThrow(
      "No models are available",
    );
  });

  it("does not publish a stale model result after its load is interrupted", async () => {
    let finish: ((models: Array<string>) => void) | undefined;
    const delayed = new Promise<Array<string>>((resolve) => {
      finish = resolve;
    });
    const publish = vi.fn<(model: string) => void>();
    const old = { ...catalog(), availableChatGPTAssistantModels: vi.fn(() => delayed) };
    const loading = Effect.runFork(
      assistantModelSelection(async () => old).pipe(
        Effect.tap((result) => Effect.sync(() => publish(result.selected))),
      ),
    );
    await vi.waitFor(() => expect(old.availableChatGPTAssistantModels).toHaveBeenCalledOnce());
    await Effect.runPromise(Fiber.interrupt(loading));
    await Effect.runPromise(
      assistantModelSelection(async () => catalog()).pipe(
        Effect.tap((result) => Effect.sync(() => publish(result.selected))),
      ),
    );
    finish?.(["stale-model"]);
    await Promise.resolve();
    expect(publish.mock.calls).toEqual([["account-model"]]);
  });
});
