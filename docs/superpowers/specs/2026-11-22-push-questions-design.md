# Questions at push time, in a dialog

> Design history. Version 0.1 ships only the short format and the questions before a push; the project folder, recall, rehearsal, shared mode and deploy commands described here were removed. See the README for current behaviour.

Date: 2026-11-22. Short design (a change to the 2026-11-15 design).

## Why

From a week of real use:

- The closing question at the end of each task goes unnoticed. Claude Code replies are long, and the question is the last line of a long message.
- It is unclear what to do with the end of a reply. Three lines compete there: "Go deeper?", "A question worth asking me" and "YOUR TURN".
- A question after every task is too frequent. The user prefers to be interrupted less often, as long as the questions are the right ones.

## Goals

- The questions are impossible to miss, and it is obvious how to answer them, ask for an explanation or skip.
- They come once per block of work, not after every task.
- They are the right questions: drawn from the actual changes, aimed at the riskiest parts.

## Non-goals

- Next-session recall keeps working as it does now: in text, at the first natural pause.
- Pushes the user runs in their own terminal are not covered. The hook only sees Claude's commands.
- The rehearse and activate skills do not change.

## Anti-goals

- It must not feel like an exam: no scores, and skipping is always one click away.
- It must not slow down shipping when the new commits change no behaviour.

## Approaches considered

How the question is made visible:

- **(a) Formatting only** (a separator and bold): cheap, but the question is still part of the same message.
- **(b) A system notice from a Stop hook**: shown apart from the reply, but it cannot be answered from the notice, and it is unverified whether the VS Code extension shows it.
- **(c) The AskUserQuestion dialog**: impossible to miss, and its options show what can be done. It blocks until the user picks something.

**Picked: (c).**

When the question is asked:

- **(A) Every commit:** too frequent, because plan execution makes one commit per task.
- **(B) Before a push, about everything not yet asked:** once per block of work. The PR usually comes after the push, so the push covers it.

**Picked: (B).**

## Design

1. **Per task.** The short format stays, minus its last lines. Removed:
   - the announcement "I'll ask you one question…"
   - "Go deeper?"
   - "A question worth asking me"
   - "YOUR TURN" and the per-task closing question

   The "I don't get it" rules stay, for when the user asks.

2. **The push hook** (`hooks/pre-push.js`) applies in any git repo, not only activated ones. It acts on a `git push` (or a configured deploy command) when HEAD is not yet in the asked list:
   - **Default (gate):** it denies the push once. The reason is short and points to the "Questions before a push" rule. It includes the last asked SHA, when there is one, so that the range is known.
   - **`gate: warn`** (activated projects only): it shows a notice and never blocks.

   Open items no longer block a push on their own. They join the pool for the next round.

3. **The asked list.** It lives in `<git common dir>/own-your-code-asked`, one SHA per line:
   - It is local, never committed, and shared across worktrees.
   - `oyc asked` appends HEAD to it. It works without activation.

   A rebase or an amend creates new SHAs, so the next push asks again. The rule in point 4 keeps that round short or empty.

4. **Rule "Questions before a push"** (`rules/core.md`):
   1. Read the commits not yet asked: since the last asked SHA, or else those not on the remote (`@{u}..HEAD`), or else since the default branch.
   2. If they change no behaviour (docs, text, config, formatting, review nits), skip the dialog: run `oyc asked` and push.
   3. Otherwise, make one AskUserQuestion call with 1–3 questions. In activated projects, condensed open items are also candidates.
      - **Kinds of question:** justify the decision, predict what happens if an input changes or a part fails, or locate where it breaks first.
      - **Voice:** whoever will review the work, in plain language.
      - **Options:** up to 2 plausible answers drawn from the code, then "I don't know, explain it to me", then "Skip". The user can always type their own answer.
   4. Correct in text, against the code: what is right, what is missing, then an invitation to ask. "I don't know" gets an explanation in a different mode.
   5. Run `oyc asked` and push. The push does not wait for further discussion.
   6. **Skips** (an option, or the dialog dismissed): run `oyc asked` and push. In activated projects, the question stays an open item.
   7. **When Claude cannot ask** (a subagent, a headless run, or no AskUserQuestion tool): push with `OYC_DEFER=1 git push …`. The hook lets it through without marking anything, so the main session asks about those commits at its next push.
   8. **When the user has asked to stop the questions** this session: run `oyc asked` without a dialog.

5. **The pending skill** asks through the same dialog. It no longer goes one question at a time in text.

6. **Activated projects** keep the current item lifecycle:
   - `add` when a question is asked
   - `clear` (with or without `--weak`) after the correction
   - open if skipped

   They also keep the log and the glossary.

7. **Also updated:**
   - the reminder text in `hooks/prompt-reminder.js`
   - the README
   - the tests: pre-push, the CLI command `asked`, the rules strings, the reminder
   - `tests/scenarios.md`

## Left to the builder

- Wording of the rule and of the deny reason, within the points above.
- Test layout.

## Amendments after the first review round (2026-11-22)

These override the body above where they differ (the "Last asked" SHA, `@{u}..HEAD`, and candidate answers are gone).

- **Free-text answers.** The dialog offers no candidate answers, only "I don't know, explain it to me" and "Skip"; the user types the answer. Reason (from the user, after trying it): picking from options is recognising, not recalling, and it let a guess pass.
- **What is checked is what is pushed.** The hook resolves the commits a push sends (HEAD, named refspec sources, every branch for `--all`/`--mirror`, nothing for `--delete`), in the folder the push runs in (`cd`, `git -C`, `~`, symlinked folders), for every push in the command.
- **Commit and push are separate commands.** A push after another git command in the same command is stopped, because the hook runs before the whole command and would not see the new commit.
- **The deny message carries the work.** It names the repository, a `git log <newest asked ancestor>..<sha> --not --remotes` per commit (so teammates' commits brought in by a rebase are excluded; "newest" means most recently recorded), and the exact `oyc asked <sha>…` to run. `oyc asked` takes revisions.
- **`OYC_DEFER=1` is also the way out when `oyc asked` fails.**

## Amendments after the second review round (2026-11-22)

- Commits already on a remote are not checked, so a push with nothing new (a fresh clone, a branch for a draft PR) is not stopped.
- A refspec source the hook cannot resolve (`$(git branch --show-current)`, `"$BRANCH"`) is checked as HEAD instead of being dropped. Redirections, comments and line continuations are parsed; `--tags` checks tag targets; `:branch` counts as a delete; `time` and `timeout` are launchers.
- The split rule respects `gate: warn` (a notice) and does nothing outside a git repository.
- `OYC_DEFER=1` goes directly before each push segment; the deny text and rules say so, with an example.
- The deny text lists at most 10 commits with their `git log` command, and puts commands in backticks.

## Amendments after the third review round (2026-11-22)

Round 3 found more push forms the parser misread (`:` matching, wildcards, `--repo=`), the third round in a row of the same class. So the discriminant changed instead of adding cases:

- **Unknown means everything local.** A push the hook cannot read exactly is checked against every local branch tip. Since commits already on a remote are not asked about, misreading a push can only cost a question about unpushed local work, never a skipped check.
- **Deferred pushes are remembered.** A push with `OYC_DEFER=1` records its commits in `own-your-code-deferred`; the next gated push in that repository asks about them even though they are on a remote by then. This keeps the promise in design point 4.7, which the round-2 "on a remote" filter had broken.
- **Split only after commands that can create a commit.** Read-only git commands (`status`, `log`, `diff`, `fetch`, `add`…) before a push no longer stop it; `init`, `commit`, `merge` and the rest still do, also outside an existing repository.
- Heredoc bodies are skipped by the parser, which removes the old false positive and a case where an apostrophe in a heredoc hid a chained push.
