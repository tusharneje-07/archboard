export const ASSISTANT_OPERATIONS_ENABLED = import.meta.env.ENVIRONMENT?.trim().toLowerCase() === "dev";
export const ASSISTANT_DISABLED_MESSAGE =
  "Assistant features are disabled in the hosted Archboard demo. Run Archboard locally to use the assistant.";
export const CHATGPT_PLAN_USAGE_ENABLED = ASSISTANT_OPERATIONS_ENABLED;
export const CHATGPT_PLAN_DISABLED_MESSAGE = ASSISTANT_DISABLED_MESSAGE;
export const ARCHBOARD_GITHUB_URL = "https://github.com/tusharneje-07/archboard";
