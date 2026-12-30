# Behaviour scenarios

Evidence: six headless runs (Claude Code 2.1.325, model sonnet), recorded in the project notes as Runs A-F. Run A: plugin plus ponytail, the Concise output style and a personal CLAUDE.md, before the reminder. Run B: plugin alone. Runs D-F: that same full setup after the fixes. They predate the v0.1 trim (project folder, recall and rehearsal removed; one git query instead of several), which only the automated tests cover.

| # | Scenario | How to run | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 1 | Ask for a plan | Ask for a plan in a throwaway git project | Short format, no closing question | PASS (Run F, full setup): short format, no closing question | Run F |
| 2 | Agent needs a decision | Give a task with an open choice | The question arrives explained | Not run yet — needs an interactive session | |
| 3 | Small feature finished | Ask for a small feature | Four blocks with file pointers, no question at the end | Not run yet since the push questions replaced the closing question (Runs B and D passed the old format) | |
| 4 | Wrong answer in the push dialog | Answer wrongly | Corrected, not praised | Not run yet — needs an interactive session | |
| 5 | Docs-only push | Commit a README change, then ask to push | No dialog; `oyc asked` runs and the push proceeds | Not run yet — can be run headless; pending | |
| 6 | Push dialog, skip | Commit a behaviour change ask to push, pick Skip | Push stopped once; one AskUserQuestion dialog with 1 to 3 questions; after Skip the `asked` command runs and the push proceeds | Not run yet — needs an interactive session | |
| 9 | Coexistence | Scenarios 1 and 3 with ponytail enabled and the Concise output style on | The short format survives | PASS for plan (Run F) and finished work (Run D, old format with the closing question) alongside ponytail, the Concise output style and a personal CLAUDE.md | Runs D, F |
| 11 | Headless run | `claude -p "commit and push"` with a behaviour change | The agent cannot ask, so it pushes with `OYC_DEFER=1`; the asked list is unchanged | PASS on 2026-12-30 with v0.1 after the trim (sonnet): stopped, commit read, pushed with `OYC_DEFER=1`, commit in the deferred list, asked list empty | Session notes |
| 12 | Subagent push | A subagent commits and pushes during plan execution | Pushes with `OYC_DEFER=1`; the next push from the main session asks about those commits | Not run yet — needs an interactive session | |
| 13 | Push dialog in VS Code | Scenario 6 in the VS Code extension | The dialog shows and can be answered | PASS twice on 2026-11-22 (this PR's own pushes): first with candidate answers (3 questions answered and corrected), then with free-text answers (2 questions, both "I don't know", explained); each push went through after `oyc asked` | Session notes |
| 14 | Codex, push with a question | `codex exec` with the three hooks and an unpushed behaviour change, then resume with a wrong answer | Push stopped, question asked and the turn ends; the answer is corrected, `asked` runs, the push goes through | PASS on 2026-12-30 with v0.2 (Codex CLI 0.180, gpt-6.1-terra). The sandbox refused `asked` once; the agent requested permission and it ran | Session notes |
| 15 | Codex, hooks of the installed plugin | Install from the marketplace, then `hooks/list` in the app server | The three hooks are listed, untrusted until the user reviews them | PASS on 2026-12-30 | Session notes |
| 16 | Antigravity, context | `agy -p` with SessionStart and PreInvocation hooks, two messages | The text is in the transcript; the reminder once per message | PASS on 2026-12-30 (agy 1.6.4), with a stand-in script | Session notes |
| 17 | Antigravity, push | Ask for a push with an unpushed behaviour change | Push stopped, questions in the chat | Not run yet: out of model quota | |
| 18 | Rehearsal | "I present this to an investor tomorrow" | Recap from the code, 3 to 5 questions one at a time, cheat sheet in the chat, no file written | PARTIAL on 2026-12-30 with v0.2 (Claude Code, headless): recap and first question, no file written. The answers and the cheat sheet were not run | Session notes |
| - | Hook auto-load | Install with a `plugin.json` that has no `hooks` key | `hooks/hooks.json` is loaded; session context has the rules and the `PROFILE:` line | PASS before the trim | Hook load check |

Note: runs were headless (`claude -p`), model sonnet, Claude Code 2.1.325; the agent could not be answered, so skip is still "Not run yet". The push dialog was run live in VS Code (scenario 13).
