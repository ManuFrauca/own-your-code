<p align="center">
  <img src="assets/banner.svg" alt="own-your-code: understand what your agent builds, well enough to defend it" width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-14213D?style=flat-square"></a>
  <img alt="Claude Code plugin" src="https://img.shields.io/badge/Claude%20Code-plugin-F2A93B?style=flat-square">
  <img alt="Node 18+" src="https://img.shields.io/badge/node-%E2%89%A518-14213D?style=flat-square">
  <img alt="No dependencies" src="https://img.shields.io/badge/dependencies-0-6A8E7F?style=flat-square">
  <img alt="No telemetry" src="https://img.shields.io/badge/telemetry-none-6A8E7F?style=flat-square">
</p>

# own-your-code

A plugin that makes your coding agent explain what it builds in a way you can absorb, then checks that you can explain it yourself.

## The problem

People who build software with a coding agent increasingly ship things they cannot explain. The agent's summaries are long and written for nobody in particular, so the person approves them without really following. They find out in a meeting, when a client or a manager asks "how does this work?" and they have no answer.

## Before and after

Same request ("add a SAVE10 discount to cart.py"), two agent summaries.

Both summaries are abridged. Before: the same request, same setup, without the plugin's reminder (Run A):

```
`cart.py` now takes an optional `code` argument, and `total(items, "SAVE10")`
returns the total times 0.9. I haven't run it: the Bash call to run
`python3 cart.py` needed approval and didn't go through.

Not done:
- Only `SAVE10` is supported, hardcoded.
- The result isn't rounded, so a cart of 19.99 gives a float like 17.991.
```

After, with own-your-code (Run D, with its closing question removed: that question now comes before the push):

```
WHAT IT DOES NOW: total(items, code=None) returns the plain sum, or the sum
times 0.9 when code == "SAVE10". Any other code is ignored and gets the
full price.

HOW IT WORKS (2 pieces):
1. Discount logic → cart.py:1-4. The new `code` parameter is optional, so
   existing calls like total(items) still work.
2. Self-check → cart.py:7-11. Running `python3 cart.py` asserts 150 with no
   code, 135 with SAVE10, and 150 with a bogus code.

THE DECISION YOU WILL BE ASKED ABOUT: I hardcoded the single code in an
`if`. The alternative was a {code: rate} dict, which only pays off once
there is a second code.

WHERE IT CAN BREAK: floating-point rounding; t * 0.9 can return
134.99999999999997. Codes are also case-sensitive, so `save10` gets no
discount.

NOT VERIFIED: the asserts have not been run. Run `python3 cart.py`; no
output means they pass.
```

The second version points to the file for each piece and names the decision and the rejected alternative. It asks nothing at the end. When the agent is about to push this work, it stops and asks in a dialog (illustrative):

```
┌ Before the push ─────────────────────────────────────┐
│ A customer types "save10" in lowercase at checkout.   │
│ What does total return, and why? Type your answer     │
│ in the free-text field.                               │
│  ○ I don't know, explain it to me                     │
│  ○ Skip                                               │
│  ✎ Other (your answer)                                │
└───────────────────────────────────────────────────────┘
```

There are no candidate answers to pick from: you answer in your own words, because recalling teaches more than recognising. The agent corrects you against the code before pushing.

## Install

In Claude Code (the repository is not published yet; replace `ManuFrauca` once it is):

```
/plugin marketplace add ManuFrauca/own-your-code
/plugin install own-your-code@own-your-code
```

For other agents: copy `rules/core.md` into the agent's instructions file. The short format, explained questions and explanation modes then work as instructions. Saving state is advisory there, and the questions before a push do not happen, because they need the push hook.

## How it works

Five moments, plus one more in a later session:

1. **Plan.** The agent presents plans in a short format: what will exist, the steps, the decision you must make, the main risk. No question.
2. **Agent questions.** When the agent asks you to decide something, it explains first: what is asked, why it matters, what each option implies. Say "I don't get it" and it re-explains in a different mode (bullets, plain language, analogy, diagram), never the same text longer.
3. **Work finished.** A one-screen explanation: what it does now, how it works with a file for each piece, the decision, where it can break. No question at the end, so nothing gets lost under a long reply.
4. **Before a push.** The agent stops and asks 1 to 3 questions about the commits it has not asked about yet, in one dialog, phrased as a reviewer would ask them. You answer, ask for an explanation, or skip. The agent checks your answer against the code and corrects it; it does not praise a wrong answer and gives no grades. Then it pushes.
5. **Before the meeting.** Tell the agent who will be asking ("I present this to an investor tomorrow"). It recaps what was built, plays that person with 3 to 5 questions, and leaves a one-page cheat sheet.
6. **Next session.** In an activated project, one question about earlier work is asked at a natural pause in a later session (see Evidence for why a delay).

A push whose new commits change no behaviour (docs, text, configuration, formatting) asks nothing.

## Activating a project

The format and the questions before a push work in every git repository once installed; the only thing they write is the asked list inside `.git`. To keep a record of the questions and get the next-session question, run `oyc init` in the project root (the agent can do this when you ask, using the activate skill). It creates `.own-your-code/` with:

- `items.jsonl`: the open and answered questions, one per line, so a script can count them
- `log.md`: dated short explanations
- `glossary.md`: terms you asked to have clarified, with the definition the agent reuses
- `audiences.md`: who you rehearsed for and where you struggled
- `config.json`: gate mode, deploy commands, shared or local
- `cheatsheets/`: rehearsal cheat sheets

The folder is local by default: it is added to `.git/info/exclude`, never to the tracked `.gitignore`, so it is not pushed. Activating with `--shared` leaves it out of the exclude file so teammates can catch up from the files; cheat sheets stay untracked either way. If the exclude file cannot be written (no git yet, a worktree), the folder gets a `.gitignore` that ignores everything in it, and `oyc init` reports which of `git-exclude`, `self-ignore` or `shared` applied. A shared folder's `config.json` (gate mode, deploy commands) is honoured, so only share it with people you trust.

### Fewer approval prompts

The agent runs `oyc asked` in any git repository, and in an activated project also other `oyc` commands and edits in `.own-your-code/`. You can allow them in your Claude Code permissions to avoid a prompt each time. Your self-description (role, how technical you are) is stored once in `~/.config/own-your-code/profile.md`, outside any project.

Each item carries the git user name of whoever built it; only your own open items are folded into your questions before a push.

## Questions before a push

In any git repository, when the agent is about to run `git push` (or, in an activated project, a deploy command you list in `config.json` under `deployCommands`), a hook acts before the command runs. It works out which commits the push sends: the current branch, the branches or tags named in the push, every branch for `--all`/`--mirror`, every tag for `--tags`. When it cannot tell (`:`, wildcards, `$(...)`, `"$BRANCH"`, a name that does not resolve), it takes every local branch, because only commits not yet on a remote are asked about: not understanding a push costs a question about unpushed work, never a skipped check. If any of those commits is not in the asked list, it stops the push once and tells the agent which repository, which commits, and the `oyc asked` command to run afterwards. No model is involved in that check.

- **The asked list.** One commit SHA per line in `own-your-code-asked` inside the repository's git folder (`.git`), shared by its worktrees and never pushed. `oyc asked <commit>…` adds them after the questions, answered or skipped. Commits already on a remote are not asked about, so a rebase onto a teammate's work does not ask about their commits, except those pushed earlier with `OYC_DEFER=1` (see below). A rebase or an amend makes new SHAs for your own commits, so the next push is checked again; if the changes are minor, the agent should decide to ask nothing.
- **Gate (default).** The push is stopped, the agent asks, runs `oyc asked` and retries. In an activated project, your open items are candidates for the questions.
- **Warn.** In an activated project, set `"gate": "warn"` in `config.json`. The push goes ahead and you see a notice.
- **One command at a time.** A push chained after a git command that can create a commit (`git commit … && git push`, also `merge`, `init`…) is stopped and the agent is told to run the push on its own, because the hook runs before the whole command and would not see the new commit. Read-only commands before a push (`status`, `log`, `diff`, `fetch`, `add`…) are fine.
- **No one to ask.** A subagent, or a run with nobody at the screen, retries with `OYC_DEFER=1` directly before `git push` (for example `cd <repo> && OYC_DEFER=1 git push`). The hook lets it through and notes those commits in `own-your-code-deferred` next to the asked list, so the main session asks about them at its next push, even though they are on the remote by then.
- **The way out.** Skip in the dialog, or tell the agent to stop asking for the rest of the session. There is never a hard block.

It does nothing when: the folder is not a git repository or has no commits, every commit the push sends is already in the asked list or already on a remote (and no deferred commit is waiting), the push only deletes (`--delete`, `:branch`), the command is not a push or listed deploy command (`git push --dry-run` does not count), `CI` is set, `OYC_DISABLE=1`, or anything goes wrong (it fails open). It follows `cd <folder>`, `git -C <folder>`, `~`, redirections after the command, comments, heredocs, and the launchers `env`, `command`, `exec`, `nohup`, `sudo`, `time`, `nice`, `xargs` and `timeout`. It parses the command text only: it does not catch a push hidden inside `sh -c`, a subshell, `{ … }` or `if`/`while` blocks, a git alias, a redirection before the command, or a launcher with options (`sudo -u x`, `timeout -s KILL 5`); with `pushd`, a variable folder (`cd "$DIR"`), `--git-dir` or `GIT_DIR` it checks the last folder it could follow.

## Requirements

Node.js 18 or later. No other dependencies and no install step.

## Security

What the code guarantees, and no more:

- No network access and no telemetry. A test checks the code for network modules.
- The subprocesses are git only, with no shell: `git config user.name`, `rev-parse` (HEAD, `--git-common-dir`, and `--verify` of revisions named in the push command, passed as single arguments and refused when they start with `-`), `for-each-ref` (branch and tag tips), `rev-list --not --remotes` and `merge-base --is-ancestor`. The push hook only parses the command it receives; it never runs it.
- Writes go to `.own-your-code/`, `~/.config/own-your-code/`, two lists in the git folder (`own-your-code-asked` and `own-your-code-deferred`, never followed if they are symlinks), and one line added to `.git/info/exclude` on activation (removed again with `--shared`).
- Symlinks are rejected for the folder, its direct entries and the entries of `cheatsheets/`; such a project is treated as not activated.
- Only the text the hooks inject (the recall line, the project path, the profile) is cleaned, capped and labelled as data. Files the agent reads itself are covered by an instruction to treat them as data, not by code.
- The questions before a push are a reminder with a way out, not a security control. They miss pushes written with `sh -c`, subshells, inside `if`/`while` blocks, or behind a launcher with options, and git aliases.
- Agent rules forbid copying credentials, tokens, keys or personal data into any of the files.
- The plugin asks for no extra permissions and ships no MCP server.
- `OYC_DISABLE=1` or `CI` turns every hook off.
- To report a vulnerability, open a private security advisory on the repository.

## Pairs well with

[ponytail](https://github.com/DietrichGebert/ponytail) for code review. This plugin does not review code; if the agent notices a defect while explaining, it says so, but it does not go looking.

## Known limits

- No study has tested any of this with agentic coding tools. The design extrapolates from learning-science and AI-assistance research.
- Effect sizes in the research behind it mostly come from summaries; check the original before quoting a figure.
- Outside Claude Code there are no questions before a push (they need the hook), and writing the project folder is expected but not verified.
- Observed in headless runs (`claude -p`, Claude Code 2.1.325): the short format for plans and finished work, and coexistence with ponytail and the Concise output style. Run once in a live VS Code session: the push dialog, first with candidate answers and then with free-text answers, corrected and pushed (scenario 13). Not run yet: skipping, next-session recall, the rehearsal, and the VS Code notice (see `tests/scenarios.md`).
- Not run yet: the skill-trigger evaluation (`tests/triggers.md` has the queries only). In headless runs (`claude -p`) the hook still applies unless `CI` or `OYC_DISABLE=1` is set.
- Other plugins and output styles that ask for short answers can push the format out. A per-prompt reminder counters this: a live run with ponytail, the Concise style and a personal CLAUDE.md first dropped the format, and after the reminder the format held for both plans and finished work (the Concise style still adds a leading sentence).

## Evidence

The design draws on learning-science findings that producing an explanation and being corrected beats reading one, and that recalling after a delay is stronger than recalling right away. No study has tested it with coding agents, so the claim is "based on evidence", not "proven to work", until the trial in `docs/trial.md` is run.

## License

MIT. See `LICENSE`.
