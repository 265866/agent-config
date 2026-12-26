import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { type Action, type Platform, Writer, buildAgentsMd, generatedNote, ownedOrAbsent } from "../codex/sync-lib.ts";

const GENERATED_BY = "tools/sync/sync.ts";
const PI_SOURCE = path.join(import.meta.dir, "pi");

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => !!value && typeof value === "object" && !Array.isArray(value);

export const SETTINGS = {
  defaultProvider: "openrouter",
  defaultModel: "deepseek/deepseek-v4.1-flash-1214",
  defaultThinkingLevel: "high",
};

// Pi expands ~ in resource paths, so one entry works on every machine whose profile is ~/.claude.
export const EXTENSION = "~/.claude/tools/sync/pi/openrouter-models.ts";

export function mergeSettings(existing: Json): Json {
  const extensions = Array.isArray(existing.extensions) ? existing.extensions : [];
  return { ...existing, ...SETTINGS, extensions: extensions.includes(EXTENSION) ? extensions : [...extensions, EXTENSION] };
}

// Sets only the fields the profile defines, so a provider keeps an API key or header added on this machine.
export function mergeModels(existing: Json, managed: Json): Json {
  const providers: Json = isObject(existing.providers) ? { ...existing.providers } : {};
  for (const [name, provider] of Object.entries(managed.providers as Record<string, Json>)) {
    providers[name] = { ...(isObject(providers[name]) ? providers[name] : {}), ...provider };
  }
  return { ...existing, ...managed, providers };
}

function mergeFile(target: string, merge: (existing: Json) => Json, w: Writer): void {
  let existing: unknown = {};
  if (existsSync(target)) {
    try {
      existing = JSON.parse(readFileSync(target, "utf8"));
    } catch (error) {
      w.note("conflict", target, `could not parse it, so it was left alone: ${(error as Error).message}`);
      return;
    }
    if (!isObject(existing)) {
      w.note("conflict", target, "is not a JSON object; left it alone");
      return;
    }
  }
  const merged = merge(existing as Json);
  // An unchanged file keeps its own formatting.
  if (existsSync(target) && JSON.stringify(merged) === JSON.stringify(existing)) w.note("unchanged", target);
  else w.file(target, `${JSON.stringify(merged, null, 2)}\n`);
}

export type PiOptions = { profileRoot: string; piDir: string; platform: Platform; dryRun: boolean };

// Skills need no step here: Pi reads ~/.agents/skills, which the Codex sync links.
export function syncPi({ profileRoot, piDir, platform, dryRun }: PiOptions): Action[] {
  const w = new Writer(dryRun);
  if (!existsSync(piDir)) {
    w.note("skip", piDir, "Pi is not set up on this machine");
    return w.actions;
  }
  const override = path.join(piDir, "AGENTS.override.md");
  if (existsSync(override)) w.note("warn", override, "Pi reads it instead of AGENTS.md, so the profile instructions are not loaded");
  const copy = path.join(piDir, "extensions", path.basename(EXTENSION));
  if (existsSync(copy)) w.note("warn", copy, `Pi loads it as well as ${EXTENSION}, and it can win; delete it`);
  const agentsMd = path.join(piDir, "AGENTS.md");
  if (ownedOrAbsent(agentsMd, generatedNote(profileRoot, platform, GENERATED_BY), w)) {
    w.file(agentsMd, buildAgentsMd(profileRoot, platform, path.join(PI_SOURCE, "preamble.md"), GENERATED_BY));
  }
  const models = JSON.parse(readFileSync(path.join(PI_SOURCE, "models.json"), "utf8")) as Json;
  mergeFile(path.join(piDir, "models.json"), (existing) => mergeModels(existing, models), w);
  mergeFile(path.join(piDir, "settings.json"), mergeSettings, w);
  return w.actions;
}
