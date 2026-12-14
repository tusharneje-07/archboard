import { ASSISTANT_DISABLED_MESSAGE, ASSISTANT_OPERATIONS_ENABLED } from "./assistant.constants";

/** Keep the assistant runtime out of the initial application bundle and unavailable in hosted builds. */
export async function loadAssistantModule() {
  if (!ASSISTANT_OPERATIONS_ENABLED) {
    throw new Error(ASSISTANT_DISABLED_MESSAGE);
  }

  return import("./assistantAgent");
}
