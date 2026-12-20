import { Effect } from "effect";

import type { loadAssistantModule } from "./assistantLoader";

type ModelCatalog = Pick<
  Awaited<ReturnType<typeof loadAssistantModule>>,
  | "savedAssistantProvider"
  | "savedAssistantModel"
  | "saveAssistantModel"
  | "availableAssistantModels"
  | "availableChatGPTAssistantModels"
  | "assistantDefaultModel"
  | "openAIAuthMethod"
  | "chatGPTConnection"
>;

export function assistantModelSelection<T extends ModelCatalog>(load: () => Promise<T>) {
  return Effect.gen(function* () {
    const module = yield* Effect.tryPromise({ try: load, catch: (error) => error });
    const provider = module.savedAssistantProvider();
    const models = yield* Effect.tryPromise({
      try: async () =>
        provider === "openai" && module.openAIAuthMethod() === "chatgpt" && module.chatGPTConnection().connected
          ? module.availableChatGPTAssistantModels()
          : module.availableAssistantModels(provider),
      catch: (error) => error,
    });
    const saved = module.savedAssistantModel(provider);
    const fallback = module.assistantDefaultModel(provider);
    const selected = models.includes(saved) ? saved : models.includes(fallback) ? fallback : models[0];
    if (!selected) {
      return yield* Effect.fail(new Error("No models are available for the selected assistant provider."));
    }
    return { module, provider, models, selected };
  });
}
