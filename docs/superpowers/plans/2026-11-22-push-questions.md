# Push Questions Implementation Plan

> Design history. Version 0.1 ships only the short format and the questions before a push; the project folder, recall, rehearsal, shared mode and deploy commands described here were removed. See the README for current behaviour.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ask the understanding questions once per push, in a dialog, instead of once per task as the last line of a reply.

**Architecture:**

- A local "asked" list of HEAD SHAs is kept in the git common dir.
- The PreToolUse push hook denies a push whose HEAD is not in that list, in any git repo.
- The rules tell the agent to ask 1–3 questions in one AskUserQuestion call, then run `oyc asked` and retry.

**Tech Stack:** Node ≥18, CommonJS, `node --test`, no dependencies.

**Spec:** `docs/superpowers/specs/2026-11-22-push-questions-design.md`

## Global Constraints

- No new dependencies. Git is called with `execFileSync`, as `gitUser` does: a 2000 ms timeout, stdio ignored on failure.
- Hooks fail open. On any error they exit 0 with no output.
- `CI` set or `OYC_DISABLE=1` means the hooks are silent.
- `rules/core.md` stays at 60 lines or fewer.
- A symlinked asked file is never read or written.

## Review Focus

1. **Push from a repo with no commits** (no HEAD). The hook must stay silent, because it fails open. Test: in Task 2.
2. **Push from a linked worktree.** The asked list is the same file as in the main checkout, because it lives in `--git-common-dir`. Test: in Task 1.
3. **`OYC_DEFER=1` on a different segment than the push** (`OYC_DEFER=1 true && git push`). The push must still be gated. Test: in Task 2.
4. **A garbage or oversized asked file.** Invalid lines are ignored and nothing throws. Test: in Task 1.
5. **Not activated, but a git repo.** The hook now gates, which it did not before. Test: in Task 2.

---

### Task 1: Asked list in state, and the `oyc asked` command

**Files:**

- Modify: `lib/state.js`. Add the functions below and export them.
- Modify: `bin/oyc.js`. Handle `asked` before the "not activated" check.
- Test: `tests/state.test.js`, `tests/cli.test.js`
- Modify: `tests/skills.test.js:40`. Add `'asked'` to the allowed command list.

**Interfaces:**

- Produces:
  - `gitHead(cwd: string): string | null` runs `git -C cwd rev-parse HEAD`. It returns null on failure.
  - `askedPath(cwd: string): string | null` resolves `git -C cwd rev-parse --git-common-dir` against `cwd` and appends `own-your-code-asked`. It returns null when `cwd` is not a git repo.
  - `readAsked(cwd: string): string[]` returns the valid SHAs in file order.
    - A valid SHA matches `/^[0-9a-f]{40}$|^[0-9a-f]{64}$/`.
    - It returns `[]` when the file is missing or a symlink.
    - It reads at most the last 64 KB of the file.
  - `markAsked(cwd: string): string | null` appends HEAD and a newline, then returns the SHA.
    - It returns null when there is no HEAD.
    - It throws when the file is a symlink.
- CLI `oyc asked`:
  - Prints `{"asked":"<sha>"}` and exits 0.
  - Outside a git repo, or with no HEAD, it prints `not a git repository with commits` to stderr and exits 1.

- [ ] **Step 1: Write the failing tests.** Use a helper `repo()` that runs `git init` in `tmp()`, sets `user.name`/`user.email` locally and makes one empty commit (`git commit --allow-empty -m x`).
  - `markAsked then readAsked contains HEAD`
  - `readAsked ignores garbage lines and a symlinked file returns []`
  - `worktree shares the asked list`: in a `git worktree add` checkout, `askedPath(wt) === askedPath(main)`.
  - `gitHead is null outside git and in a repo with no commits`
  - CLI: `oyc asked works without .own-your-code`: exit 0, and the output has `asked` equal to the HEAD SHA.
  - CLI: `oyc asked outside git: exit 1`
- [ ] **Step 2:** Run `node --test tests/state.test.js tests/cli.test.js`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement the four functions and the CLI branch.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit: `feat: asked list and oyc asked`.

### Task 2: Push hook gates on unasked HEAD, in any git repo

**Files:**

- Modify: `hooks/pre-push.js`. Rework `main` and add `isDeferred`.
- Test: `tests/pre-push.test.js`. Rewrite the hook-behaviour tests. Keep every `isShipCommand` test.

**Interfaces:**

- Consumes: `gitHead`, `readAsked` and `markAsked` from Task 1, plus `findProject`, `readConfig` and `openCount`.
- Produces: `isDeferred(command: string, deployCommands: string[]): boolean`, exported. It is true when every ship segment carries `OYC_DEFER=1` among its leading `VAR=value` tokens.

**New `main` flow:**

1. Return if `CI` is set or `OYC_DISABLE=1`.
2. Parse the input. Take `cwd` as the current code does.
3. Set `root = findProject(cwd)`. Take `cfg` from `readConfig(root)` when there is a root, or the defaults otherwise.
4. Return unless `isShipCommand(command, cfg.deployCommands)`.
5. Return if `isDeferred(...)`.
6. Return if `gitHead(cwd)` is null.
7. Return if `readAsked(cwd)` includes HEAD.
8. If `cfg.gate === 'warn'`, output `{systemMessage: 'own-your-code: new commits not yet asked about. Shipping anyway.'}`.
9. Otherwise, deny with the reason below.

**Deny reason (exact):**

```
own-your-code: before this push, ask the user about the commits not yet asked about, as the rule "Questions before a push" says (one AskUserQuestion dialog, 1 to 3 questions). Last asked: <sha or none>.<N part> Then run `oyc asked` and retry. If you cannot ask the user (subagent, headless, no AskUserQuestion tool), retry as OYC_DEFER=1 git push … without running oyc asked.
```

- `<sha or none>` is the last entry of `readAsked`.
- `<N part>` is ` Open items to fold in: N.` when the project is activated and `openCount > 0`. Otherwise it is empty.

- [ ] **Step 1: Write the failing tests.** Use a `repo()` helper like Task 1's.
  - `unasked HEAD in a plain git repo: deny, reason names the rule and "Last asked: none"`
  - `after oyc asked: silent`
  - `new commit after oyc asked: deny, reason names the previous sha`
  - `OYC_DEFER=1 git push: silent and asked list unchanged`
  - `OYC_DEFER=1 true && git push: deny`
  - `warn config in activated repo: systemMessage, no deny`
  - `activated with 2 open items: reason contains "Open items to fold in: 2"`
  - `git repo with no commits: silent`
  - `not a git repo: silent`
  - `deployCommands from config are gated`
  - Keep, adapted to a git repo: CI, OYC_DISABLE, bad stdin, item text never in the reason, subfolder cwd.
- [ ] **Step 2:** Run `node --test tests/pre-push.test.js`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement the flow above. Remove the old count-only gate message.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit: `feat: push hook asks about unasked commits in any repo`.

### Task 3: Rules, reminder and pending skill

**Files:**

- Modify: `rules/core.md`
- Modify: `hooks/prompt-reminder.js`
- Modify: `skills/pending/SKILL.md`
- Test: `tests/rules.test.js`, `tests/prompt-reminder.test.js`, `tests/skills.test.js`

The copy is written by the main session, because the wording is the product.

- [ ] **Step 1: Update the tests.**
  - `rules.test.js`:
    - Drop `'YOUR TURN:'` and `'A question worth asking me'`.
    - Add `'Questions before a push'`, `'AskUserQuestion'`, `'oyc asked'` and `'OYC_DEFER=1'`.
    - Add a `doesNotMatch` assertion for `/YOUR TURN|Go deeper\?|worth asking me/`.
    - Reword the PROFILE string to match the new rule.
  - `prompt-reminder.test.js`: the new REMINDER.
- [ ] **Step 2: Rewrite the rules.**
  - Remove the closing-question lines from the format and the announcement.
  - Replace the "Closing question" section with "Questions before a push" (spec point 4). Keep the correction bullets.
  - Update the precedence line, the State section, the Profile section and the Recall references.
- [ ] **Step 3: Pending skill.** Ask through one AskUserQuestion dialog, at most 4 questions per dialog. Note that open items no longer block a push.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit: `feat: questions move from end of task to push dialog`.

### Task 4: README and scenarios

**Files:**

- Modify: `README.md`, at lines 40, 60–66, 81, 89, 116–122, 137 and 152.
- Modify: `tests/scenarios.md`

- [ ] **Step 1: README.**
  - Show the example output without its last three lines.
  - Describe the push dialog with a text sketch of it.
  - Rewrite "the brake" as "questions before a push": any git repo, gate or warn, `OYC_DEFER=1`, and the asked list in `.git`.
  - Keep the "not a security control" caveat.
- [ ] **Step 2: Scenarios.** Add scenarios for:
  - a push dialog in a live session (VS Code)
  - a docs-only push with no dialog
  - a subagent push deferred

  Mark them "Not run yet".
- [ ] **Step 3:** Run `npm test`. Expected: all pass.
- [ ] **Step 4:** Commit: `docs: push questions`.
