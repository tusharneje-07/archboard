import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadEnv() {
  try {
    const envFile = readFileSync(resolve(process.cwd(), ".env"), "utf8");
    for (const line of envFile.split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      const key = match?.[1];
      let value = match?.[2];
      if (!key || value === undefined || process.env[key]) {
        continue;
      }
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  } catch {
    // Hosting platforms provide process.env directly.
  }
}

loadEnv();

const configuredEnvironment = process.env.ENVIRONMENT?.trim().toLowerCase() || "prod";
if (configuredEnvironment !== "dev" && configuredEnvironment !== "prod" && configuredEnvironment !== "production") {
  throw new Error(`ENVIRONMENT must be either "dev" or "prod"; received "${configuredEnvironment}".`);
}

export const environment = configuredEnvironment === "dev" ? "dev" : "prod";
export const isDev = environment === "dev";
export const isProduction = !isDev;
const stageWorkosClientId = process.env.STAGE_WORKOS_CLIENT_ID?.trim() ?? "";
const stageWorkosApiKey = process.env.STAGE_WORKOS_API_KEY?.trim() ?? "";
const productionTestingWorkosClientId = process.env.PROD_TEST_WORKOS_CLIENT_ID?.trim() ?? "";
const productionTestingWorkosApiKey = process.env.PROD_TEST_WORKOS_API_KEY?.trim() ?? "";
export const workosClientId = isDev ? stageWorkosClientId : productionTestingWorkosClientId;
export const workosApiKey = isDev ? stageWorkosApiKey : productionTestingWorkosApiKey;
export const workosApiBaseUrl = "https://api.workos.com";

if (isProduction) {
  if (!workosClientId) {
    throw new Error("Production mode: PROD_TEST_WORKOS_CLIENT_ID is required.");
  }
  if (!workosApiKey) {
    throw new Error("Production mode: PROD_TEST_WORKOS_API_KEY is required.");
  }
  if (!process.env.TURSO_DATABASE_URL) {
    throw new Error("Production mode: TURSO_DATABASE_URL is required.");
  }
  if (!process.env.TURSO_AUTH_TOKEN) {
    throw new Error("Production mode: TURSO_AUTH_TOKEN is required.");
  }
}

export const devUserId = "dev-user";
export const devUserEmail = "dev@localhost";
export const devProfileHash = "098f6bcd4621d373cade4e832627b4f6";
