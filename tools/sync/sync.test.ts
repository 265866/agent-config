import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Action } from "../codex/sync-lib.ts";
import { applyMachineSkills, currentMachine, excludedSkills, loadMachineSkills, machineName } from "./machine-skills.ts";
import { EXTENSION, SETTINGS, syncPi } from "./pi.ts";

const MAP = { machines: ["mac", "desk", "server"], skills: { "mac-skill": ["mac"], "desk-skill": ["desk"] } };
let home: string;
let profile: string;
let piDir: string;

function write(file: string, content: string): void {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, content);
}
const git = (...args: string[]) => {
  const result = Bun.spawnSync(["git", "-C", profile, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args]);
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
};
const kinds = (actions: Action[], kind: Action["kind"]) => actions.filter((a) => a.kind === kind).map((a) => a.path);
const has = (skill: string) => existsSync(join(profile, "skills", skill, "SKILL.md"));
const pi = (dryRun = false) => syncPi({ profileRoot: profile, piDir, platform: process.platform, dryRun });
const readJson = (name: string) => JSON.parse(readFileSync(join(piDir, name), "utf8"));

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "profile-sync-"));
  profile = join(home, ".claude");
  piDir = join(home, ".pi", "agent");
  write(join(profile, "CLAUDE.md"), "# Workflow\n\nLAST LINE OF CLAUDE.md\n");
  write(join(profile, "rules", "toolchains.md"), "# Toolchains\n\nLAST LINE OF RULES\n");
  for (const skill of ["everywhere", "mac-skill", "desk-skill"]) write(join(profile, "skills", skill, "SKILL.md"), "---\ndescription: x\n---\n");
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

test("each machine keeps its own skills, and moving the map moves them back", () => {
  applyMachineSkills(profile, "mac", MAP, false);
  expect([has("everywhere"), has("mac-skill"), has("desk-skill")]).toEqual([true, true, false]);
  expect(git("status", "--short")).toBe("");

  applyMachineSkills(profile, "server", MAP, false);
  expect([has("everywhere"), has("mac-skill"), has("desk-skill")]).toEqual([true, false, false]);

  expect(applyMachineSkills(profile, "server", MAP, false).map((a) => a.kind)).toEqual(["unchanged"]);

  applyMachineSkills(profile, "server", { ...MAP, skills: {} }, false);
  expect([has("mac-skill"), has("desk-skill")]).toEqual([true, true]);
});

test("a dry run leaves the checkout alone", () => {
  expect(kinds(applyMachineSkills(profile, "mac", MAP, true), "write")).toHaveLength(1);
  expect(has("desk-skill")).toBe(true);
});

test("an excluded skill with local edits survives and is reported on every run", () => {
  const skill = join(profile, "skills", "desk-skill");
  write(join(skill, "scripts", "run.ts"), "committed");
  git("add", "-A");
  git("commit", "-qm", "script");
  write(join(skill, "scripts", "run.ts"), "my edit");
  write(join(skill, "new.md"), "my file");
  for (const dryRun of [true, false, false]) {
    expect(kinds(applyMachineSkills(profile, "mac", MAP, dryRun), "conflict")).toEqual([skill]);
  }
  expect(has("desk-skill")).toBe(false);
  expect(readFileSync(join(skill, "scripts", "run.ts"), "utf8")).toBe("my edit");
  expect(readFileSync(join(skill, "new.md"), "utf8")).toBe("my file");
});

test("a machine the map does not list keeps the skills it has", () => {
  expect(kinds(applyMachineSkills(profile, "wifi-guest-42", MAP, false), "conflict")).toHaveLength(1);
  expect([has("mac-skill"), has("desk-skill")]).toEqual([true, true]);
});

test("a sparse checkout set up for something else is left alone", () => {
  git("sparse-checkout", "set", "--no-cone", "/*", "!/rules/");
  expect(kinds(applyMachineSkills(profile, "mac", MAP, false), "conflict")).toHaveLength(1);
  expect(has("desk-skill")).toBe(true);
});

test("a skill name that git does not track is reported", () => {
  expect(kinds(applyMachineSkills(profile, "mac", { ...MAP, skills: { ...MAP.skills, typo: ["mac"] } }, false), "warn")).toEqual([join(profile, "skills", "typo")]);
});

test("the real map names known machines", () => {
  expect(machineName("Coltons-MacBook-Air.local")).toBe("coltons-macbook-air");
  expect(machineName("coltons-macbook-air.tail7dd884.ts.net")).toBe("coltons-macbook-air");
  const map = loadMachineSkills();
  expect(Object.values(map.skills).flat().filter((name) => !map.machines.includes(name))).toEqual([]);
  expect(excludedSkills(map, "redwood")).toEqual(["control-ios", "listing-photos"]);
  expect(excludedSkills(map, "colton-desktop")).toEqual(["control-ios"]);
  expect(excludedSkills(map, "coltons-macbook-air")).toEqual(["listing-photos"]);
});

test("Pi gets the profile's instructions, models, and settings, and a second run changes nothing", () => {
  mkdirSync(piDir, { recursive: true });
  expect(kinds(pi(true), "write")).toHaveLength(3);
  expect(existsSync(join(piDir, "AGENTS.md"))).toBe(false);

  pi();
  const agentsMd = readFileSync(join(piDir, "AGENTS.md"), "utf8");
  expect(agentsMd).toContain(`The profile root is \`${profile}\``);
  expect(agentsMd).not.toContain("{{PROFILE_ROOT}}");
  expect(agentsMd.indexOf("# Pi adapter")).toBeLessThan(agentsMd.indexOf("LAST LINE OF CLAUDE.md"));
  expect(agentsMd.trimEnd().endsWith("LAST LINE OF RULES")).toBe(true);
  expect(readJson("settings.json")).toEqual({ ...SETTINGS, extensions: [EXTENSION] });
  expect(Object.keys(readJson("models.json").providers)).toEqual(["openrouter", "abliteration"]);
  expect(pi().every((a) => a.kind === "unchanged")).toBe(true);
});

test("Pi keeps this machine's other settings and providers", () => {
  write(join(piDir, "settings.json"), '{"theme":"dark","defaultModel":"other","extensions":["./mine.ts"]}');
  write(join(piDir, "models.json"), '{"providers":{"local":{"baseUrl":"http://127.0.0.1:1"},"openrouter":{"apiKey":"mine","modelOverrides":{}}}}');
  pi();
  expect(readJson("settings.json")).toEqual({ theme: "dark", ...SETTINGS, extensions: ["./mine.ts", EXTENSION] });
  expect(readJson("models.json").providers.local).toEqual({ baseUrl: "http://127.0.0.1:1" });
  expect(readJson("models.json").providers.openrouter.apiKey).toBe("mine");
  expect(Object.keys(readJson("models.json").providers.openrouter.modelOverrides)).toHaveLength(2);
});

test("hand-written or broken Pi files are reported, not overwritten", () => {
  write(join(piDir, "AGENTS.md"), "my notes\n");
  write(join(piDir, "models.json"), "{ nope");
  write(join(piDir, "settings.json"), "[]");
  expect(kinds(pi(), "conflict")).toHaveLength(3);
  expect(readFileSync(join(piDir, "AGENTS.md"), "utf8")).toBe("my notes\n");
  expect(readFileSync(join(piDir, "models.json"), "utf8")).toBe("{ nope");
});

test("a second copy of the extension is reported", () => {
  const copy = join(piDir, "extensions", "openrouter-models.ts");
  write(copy, "old");
  expect(kinds(pi(), "warn")).toEqual([copy]);
});

test("the extension keeps only the chosen OpenRouter models, and loads before Pi has any", async () => {
  mkdirSync(piDir, { recursive: true });
  mock.module("@earendil-works/pi-coding-agent", () => ({ getAgentDir: () => piDir }));
  const { default: extension } = await import("./pi/openrouter-models.ts" as string);
  const registered: { models: { id: string }[] }[] = [];
  const load = () => extension({ registerProvider: (_: string, provider: { models: { id: string }[] }) => registered.push(provider) });
  load();
  write(join(piDir, "models-store.json"), "{}");
  load();
  expect(registered).toEqual([]);
  write(join(piDir, "models-store.json"), JSON.stringify({ openrouter: { models: [{ id: "other" }, { id: SETTINGS.defaultModel }] } }));
  load();
  expect(registered.map((p) => p.models.map((m) => m.id))).toEqual([[SETTINGS.defaultModel]]);
});

function runSync(...args: string[]) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: profile, PI_CODING_AGENT_DIR: piDir };
  const result = Bun.spawnSync([process.execPath, join(import.meta.dir, "sync.ts"), ...args], { env, stdout: "pipe", stderr: "pipe" });
  return { exit: result.exitCode, out: result.stdout.toString() + result.stderr.toString() };
}

test("the whole command sets up skills, Codex, and Pi", () => {
  const map = loadMachineSkills();
  for (const skill of Object.keys(map.skills)) write(join(profile, "skills", skill, "SKILL.md"), "---\ndescription: x\n---\n");
  git("add", "-A");
  git("commit", "-qm", "machine skills");
  mkdirSync(piDir, { recursive: true });

  expect(runSync("--dry-run").exit).toBe(0);
  expect(existsSync(join(home, ".codex", "AGENTS.md"))).toBe(false);

  const { exit, out } = runSync();
  expect({ exit, out }).toMatchObject({ exit: 0 });
  for (const file of [".codex/AGENTS.md", ".pi/agent/AGENTS.md"]) expect(existsSync(join(home, file))).toBe(true);
  const excluded = excludedSkills(map, currentMachine());
  for (const skill of Object.keys(map.skills)) {
    expect(existsSync(join(home, ".agents", "skills", skill, "SKILL.md"))).toBe(!excluded.includes(skill));
  }
});

test("a separate T3 Code Codex home is the only one synced, so the ChatGPT app keeps ~/.codex", () => {
  const appConfig = join(home, ".codex", "config.toml");
  write(appConfig, 'model = "app-choice"\n');
  mkdirSync(join(home, ".codex-t3"), { recursive: true });
  const { exit, out } = runSync();
  expect({ exit, out }).toMatchObject({ exit: 0 });
  expect(readFileSync(join(home, ".codex-t3", "config.toml"), "utf8")).toContain("taproot");
  expect(readFileSync(appConfig, "utf8")).toBe('model = "app-choice"\n');
  expect(readdirSync(join(home, ".codex"))).toEqual(["config.toml"]);
});

test("a failed skills step still lets Codex and Pi sync, and the command exits 1", () => {
  write(join(profile, ".git", "index.lock"), "");
  mkdirSync(piDir, { recursive: true });
  const { exit, out } = runSync();
  expect(exit).toBe(1);
  expect(out).toContain("failed: git sparse-checkout failed");
  expect(existsSync(join(home, ".codex", "AGENTS.md"))).toBe(true);
  expect(existsSync(join(piDir, "AGENTS.md"))).toBe(true);
});

test("a machine without Pi is skipped", () => {
  expect(pi().map((a) => a.kind)).toEqual(["skip"]);
  expect(existsSync(piDir)).toBe(false);
});
