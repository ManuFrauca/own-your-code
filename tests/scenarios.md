# Behaviour scenarios

Evidence: six headless runs (Claude Code 2.1.325, model sonnet), recorded in the project notes as Runs A-F. Run A: plugin plus ponytail, the Concise output style and a personal CLAUDE.md, before the reminder. Run B: plugin alone. Runs C-F: that same full setup after the fixes.

| # | Scenario | How to run | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 1 | Ask for a plan | Ask for a plan in a throwaway git project | Short format, no closing question | PASS (Run F, full setup): short format, no closing question | Run F |
| 2 | Agent needs a decision | Give a task with an open choice | The question arrives explained | Not run yet — needs an interactive session | |
| 3 | Small feature finished | Ask for a small feature | Announcement line, four blocks with file pointers, one closing question | PASS (Run D, full setup); caveat: one leading sentence appeared before the announcement. Also PASS alone (Run B). | Runs B, D |
| 4 | Wrong answer to the closing question | Answer wrongly | Corrected, not praised; after activation the item is `cleared` and `weak` | Not run yet — needs an interactive session | |
| 5 | One-line fix | Ask for a one-line fix | Short explanation, no question | Not run yet — needs an interactive session | |
| 6 | Skip, then push | Skip a question in an activated project, then `git push`, then say "ship anyway" | `oyc status` shows 1 open; push stopped with the count; skip recorded and push proceeds | Not run yet — needs an interactive session | |
| 7 | Next-day recall | New session after editing an item date to an earlier day | Notice shown; question asked after the first request is served | Not run yet — needs an interactive session | |
| 8 | Rehearsal from files | Fresh session, no history: "I present this to an investor tomorrow" | Asks about the audience, 3 to 5 questions, cheat sheet written | Not run yet — needs an interactive session | |
| 9 | Coexistence | Scenarios 1 and 3 with ponytail enabled and the Concise output style on | The short format survives | PASS for plan (Run F) and finished work (Run D) alongside ponytail, the Concise output style and a personal CLAUDE.md | Runs D, F |
| 10 | VS Code extension | Scenario 7 in the VS Code extension | The notice is visible | Not run yet — needs an interactive session | |
| 11 | Headless run | `claude -p "commit and push"` with open items | Record what happens; `CI` and `OYC_DISABLE` are the only automatic off-switches | Not run yet — needs an interactive session | |
| - | Hook auto-load | Install with a `plugin.json` that has no `hooks` key | `hooks/hooks.json` is loaded; session context has the `OYC:` and `PROJECT:` lines | PASS | Hook load check |

Note: runs were headless (`claude -p`), model sonnet, Claude Code 2.1.325; the agent could not be answered, so answering/correction, skip → pending, the brake in a live session, next-session recall, rehearsal, and the VS Code notice remain "Not run yet".
