# Pi adapter

The instructions after this section were written for Claude Code. In Pi, read them with these mappings.

- The profile root is `{{PROFILE_ROOT}}`. Relative paths such as `playbooks/…`, `references/…`, `rules/…`, `agents/…`, and `tools/…` resolve there, not in the Pi agent directory.
- Skills are linked from `{{PROFILE_ROOT}}/skills/<name>`. In a skill, `${CLAUDE_SKILL_DIR}` means `{{PROFILE_ROOT}}/skills/<name>`, the directory that holds the SKILL.md you are reading. Pi does not substitute it, so substitute it yourself, and do not resolve `..` from the linked path.
- Claude tool names map to Pi tools:
  - Agent, `subagent_type`, a named agent such as engineer, commit-agent, or source-docs-researcher, and Workflow: start a subagent with T3's `delegate_task`, which you have in T3 Code. For a named agent, tell it to follow `{{PROFILE_ROOT}}/agents/<name>.md`. Without that tool, Pi has no subagents, so do the work yourself, following `{{PROFILE_ROOT}}/agents/<name>.md` for a named agent. Work you checked yourself is not an independent review, so say that no fresh reviewer saw it.
  - AskUserQuestion: T3's question tool when it is present; otherwise ask in your final message.
  - TaskCreate and TaskUpdate (native Tasks): keep the steps as a short list in your messages.
  - Skill: read that skill's SKILL.md and follow it.
  - WebFetch and WebSearch: a web tool when one is present; otherwise curl for a known URL. Without a search tool, say what you could not look up.
- Pi asks for no permission before it runs a tool, so nothing but you enforces the ask-first list under Authorization and ownership.
- Claude-only mechanics do not apply: settings.json, its hooks and permission modes, `CLAUDE_CONFIG_DIR`, and Claude model names.
