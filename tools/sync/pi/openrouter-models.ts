import { existsSync, readFileSync } from "node:fs";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

// Pi lists every OpenRouter model once signed in. Only these are kept, so new ones never appear.
const KEEP = ["deepseek/deepseek-v4.1-flash-1214"];

export default function (pi: ExtensionAPI) {
  // Pi writes the store on its first start, and adds OpenRouter once it is signed in.
  const file = `${getAgentDir()}/models-store.json`;
  if (!existsSync(file)) return;
  const store = JSON.parse(readFileSync(file, "utf8"));
  const models = (store.openrouter?.models ?? []).filter((model: { id: string }) => KEEP.includes(model.id));
  // With no match, registering an empty list would remove OpenRouter from Pi entirely.
  if (models.length === 0) return;
  pi.registerProvider("openrouter", {
    baseUrl: "https://openrouter.ai/api/v1",
    api: "openai-completions",
    models,
  });
}
