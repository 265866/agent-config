import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import path from "node:path";
import type { Action } from "../codex/sync-lib.ts";

// `skills` maps a skill to the machines that keep it. A skill that is not listed goes to every machine.
export type MachineSkills = { machines: string[]; skills: Record<string, string[]> };

export function loadMachineSkills(): MachineSkills {
  return JSON.parse(readFileSync(path.join(import.meta.dir, "machine-skills.json"), "utf8")) as MachineSkills;
}

export function machineName(host: string): string {
  return host.trim().toLowerCase().split(".")[0];
}

export function currentMachine(): string {
  if (process.platform === "darwin") {
    // Without a set HostName, macOS takes its hostname from the network, so it can change.
    const result = Bun.spawnSync(["/usr/sbin/scutil", "--get", "LocalHostName"], { stdout: "pipe", stderr: "ignore" });
    if (result.exitCode === 0) return machineName(result.stdout.toString());
  }
  return machineName(hostname());
}

export function excludedSkills(map: MachineSkills, machine: string): string[] {
  return Object.keys(map.skills).filter((skill) => !map.skills[skill].includes(machine)).sort();
}

export function sparsePatterns(excluded: string[]): string[] {
  return excluded.length ? ["/*", ...excluded.map((skill) => `!/skills/${skill}/`)] : [];
}

const isOurs = (pattern: string) => pattern === "/*" || /^!\/skills\/[^/]+\/$/.test(pattern);

function git(root: string, args: string[]): { ok: boolean; out: string; err: string } {
  const result = Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "pipe", timeout: 60_000 });
  return { ok: result.exitCode === 0, out: result.stdout.toString().trim(), err: result.stderr.toString().trim() };
}

// Leaves other machines' skills out of the checkout. Git still tracks them, so Claude Code, and the
// links that Codex and Pi read, never see them here while every commit keeps them.
export function applyMachineSkills(profileRoot: string, machine: string, map: MachineSkills, dryRun: boolean): Action[] {
  const target = path.join(profileRoot, "skills");
  if (!git(profileRoot, ["rev-parse", "--git-dir"]).ok) {
    return [{ kind: "warn", path: target, detail: "the profile is not a git checkout, so machine-only skills were left as they are" }];
  }
  if (!map.machines.includes(machine)) {
    return [{ kind: "conflict", path: target, detail: `machine-skills.json does not list ${machine} under machines, so its skills were left as they are` }];
  }
  const actions: Action[] = [];
  for (const skill of Object.keys(map.skills)) {
    if (!git(profileRoot, ["ls-files", "--", `skills/${skill}/SKILL.md`]).out) {
      actions.push({ kind: "warn", path: path.join(target, skill), detail: "machine-skills.json names it, but git tracks no such skill" });
    }
  }

  const list = git(profileRoot, ["sparse-checkout", "list"]);
  const current = list.ok ? list.out.split(/\r?\n/).filter(Boolean) : [];
  const excluded = excludedSkills(map, machine);
  const wanted = sparsePatterns(excluded);
  if (current.join("\n") === wanted.join("\n")) {
    actions.push({ kind: "unchanged", path: target });
  } else if (!current.every(isOurs)) {
    actions.push({ kind: "conflict", path: target, detail: "the sparse checkout holds patterns this sync did not write; left it alone" });
    return actions;
  } else {
    if (!dryRun) {
      const result = git(profileRoot, wanted.length ? ["sparse-checkout", "set", "--no-cone", ...wanted] : ["sparse-checkout", "disable"]);
      if (!result.ok) throw new Error(`git sparse-checkout failed: ${result.err}`);
    }
    actions.push({ kind: "write", path: target, detail: excluded.length ? `leaving out ${excluded.join(", ")}` : "every skill" });
  }
  // Git keeps an excluded file that has local edits.
  for (const skill of excluded) {
    if (git(profileRoot, ["status", "--porcelain", "--untracked-files=all", "--", `skills/${skill}`]).out) {
      actions.push({ kind: "conflict", path: path.join(target, skill), detail: `has local edits, so git keeps those files; the skill belongs on ${map.skills[skill].join(", ")}` });
    }
  }
  return actions;
}
