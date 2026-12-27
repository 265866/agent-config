// Applies this Claude Code profile to the machine it runs on: leaves out skills that belong to other
// machines, then sets up Codex (tools/codex/sync.ts) and Pi.
// Usage: bun ~/.claude/tools/sync/sync.ts [--dry-run]
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { Action } from "../codex/sync-lib.ts";
import { applyMachineSkills, currentMachine, loadMachineSkills } from "./machine-skills.ts";

const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--dry-run")) {
  console.error(`Usage: bun ${path.join(import.meta.dir, "sync.ts")} [--dry-run]`);
  process.exit(2);
}
const dryRun = args.includes("--dry-run");
const profileRoot = process.env.CLAUDE_CONFIG_DIR || path.resolve(import.meta.dir, "..", "..");
const machine = currentMachine();
let failed = false;

function report(name: string, actions: Action[]): void {
  const counts = new Map<string, number>();
  for (const { kind, path: target, detail } of actions) {
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    if (kind !== "unchanged") console.log(`${kind.padEnd(9)} ${target}${detail ? `  (${detail})` : ""}`);
  }
  failed ||= counts.has("conflict");
  console.log(`${name}: ${dryRun ? "dry run, nothing written: " : ""}${[...counts].map(([kind, n]) => `${n} ${kind}`).join(", ")}.`);
}

// A step that throws is reported, and the later steps still run.
async function step(name: string, run: () => Action[] | Promise<Action[]>): Promise<void> {
  try {
    report(name, await run());
  } catch (error) {
    failed = true;
    console.error(`${name}: failed: ${(error as Error).message}`);
  }
}

// First, because the Codex sync links the skills that are checked out.
await step(`skills on ${machine}`, () => applyMachineSkills(profileRoot, machine, loadMachineSkills(), dryRun));
if (dryRun) console.log("The Codex plan below does not count skills that this step would add or leave out.");

// Where T3 Code has its own Codex home, ~/.codex belongs to the ChatGPT app, which must stay on its
// ChatGPT sign-in instead of Taproot.
const t3CodexHome = path.join(homedir(), ".codex-t3");
const codexHome = existsSync(t3CodexHome) ? t3CodexHome : path.join(homedir(), ".codex");
const codex = Bun.spawnSync([process.execPath, path.join(import.meta.dir, "..", "codex", "sync.ts"), ...args], {
  env: { ...process.env, CODEX_HOME: codexHome },
  stdout: "inherit",
  stderr: "inherit",
});
failed ||= codex.exitCode !== 0;

await step("pi", async () => {
  // Imported here because it loads sync-lib.ts, whose dependency the Codex sync installs.
  const { syncPi } = await import("./pi.ts");
  return syncPi({
    profileRoot,
    piDir: process.env.PI_CODING_AGENT_DIR || path.join(homedir(), ".pi", "agent"),
    platform: process.platform,
    dryRun,
  });
});
process.exit(failed ? 1 : 0);
