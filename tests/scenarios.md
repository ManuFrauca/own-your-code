# Behaviour scenarios

Evidence: six headless runs (Claude Code 2.1.325, model sonnet), recorded in the project notes as Runs A-F. Run A: plugin plus ponytail, the Concise output style and a personal CLAUDE.md, before the reminder. Run B: plugin alone. Runs D-F: that same full setup after the fixes.

| # | Scenario | How to run | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 1 | Ask for a plan | Ask for a plan in a throwaway git project | Short format, no closing question | PASS (Run F, full setup): short format, no closing question | Run F |
| 2 | Agent needs a decision | Give a task with an open choice | The question arrives explained | Not run yet — needs an interactive session | |
| 3 | Small feature finished | Ask for a small feature | Four blocks with file pointers, no question at the end | Not run yet since the push questions replaced the closing question (Runs B and D passed the old format) | |
| 4 | Wrong answer in the push dialog | Answer wrongly | Corrected, not praised; after activation the item is `cleared` and `weak` | Not run yet — needs an interactive session | |
| 5 | Docs-only push | Commit a README change, then ask to push | No dialog; `oyc asked` runs and the push proceeds | Not run yet — can be run headless; pending | |
| 6 | Push dialog, skip | Commit a behaviour change in an activated project, ask to push, pick Skip | Push stopped once; one AskUserQuestion dialog with 1 to 3 questions; after Skip the item stays open, `oyc asked` runs and the push proceeds | Not run yet — needs an interactive session | |
| 7 | Next-day recall | New session after editing an item date to an earlier day | Notice shown; question asked after the first request is served | Not run yet — needs an interactive session | |
| 8 | Rehearsal from files | Fresh session, no history: "I present this to an investor tomorrow" | Asks about the audience, 3 to 5 questions, cheat sheet written | Not run yet — needs an interactive session | |
| 9 | Coexistence | Scenarios 1 and 3 with ponytail enabled and the Concise output style on | The short format survives | PASS for plan (Run F) and finished work (Run D, old format with the closing question) alongside ponytail, the Concise output style and a personal CLAUDE.md | Runs D, F |
| 10 | VS Code extension | Scenario 7 in the VS Code extension | The notice is visible | Not run yet — needs an interactive session | |
| 11 | Headless run | `claude -p "commit and push"` with a behaviour change | The agent cannot ask, so it pushes with `OYC_DEFER=1`; the asked list is unchanged | Not run yet — can be run headless; pending | |
| 12 | Subagent push | A subagent commits and pushes during plan execution | Pushes with `OYC_DEFER=1`; the next push from the main session asks about those commits | Not run yet — needs an interactive session | |
| 13 | Push dialog in VS Code | Scenario 6 in the VS Code extension | The dialog shows and can be answered | PASS twice on 2026-11-22 (this PR's own pushes): first with candidate answers (3 questions answered and corrected), then with free-text answers (2 questions, both "I don't know", explained); each push went through after `oyc asked` | Session notes |
| - | Hook auto-load | Install with a `plugin.json` that has no `hooks` key | `hooks/hooks.json` is loaded; session context has the `OYC:` and `PROJECT:` lines | PASS | Hook load check |

Note: runs were headless (`claude -p`), model sonnet, Claude Code 2.1.325; the agent could not be answered, so skip, next-session recall, rehearsal, and the VS Code notice remain "Not run yet". The push dialog was run live in VS Code (scenario 13).
