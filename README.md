<p align="center">
  <img src="assets/banner.svg" alt="own-your-code: understand what your agent builds, well enough to defend it" width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-14213D?style=flat-square"></a>
  <img alt="Works with Claude Code, Codex and Antigravity" src="https://img.shields.io/badge/Claude%20Code%20%C2%B7%20Codex%20%C2%B7%20Antigravity-plugin-F2A93B?style=flat-square">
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

On macOS or Linux, with git and Node.js 18 or later.

**Claude Code**

```
/plugin marketplace add ManuFrauca/own-your-code
/plugin install own-your-code@own-your-code
```

**Codex**

```
codex plugin marketplace add ManuFrauca/own-your-code
codex plugin add own-your-code@own-your-code
```

Then open Codex, run `/hooks`, and review and trust the three hooks. Codex skips them until you do, and again after an update that changes them.

**Antigravity**

```
agy plugin install https://github.com/ManuFrauca/own-your-code
```

**Other agents:** copy `RULES.md` into the agent's instructions file. The short format, explained questions and explanation modes then work as instructions. The questions before a push do not happen there, because they need the push hook.

| | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Short format, reminder on every prompt | yes | yes | yes |
| Push stopped until you are asked | yes | yes | yes, not yet seen in a live session |
| Where the questions appear | dialog | Codex's question tool, or the chat | the chat |
| Notice in `warn` mode | yes | yes | no: the push goes ahead silently |
| Rehearsal | yes | yes | yes |

## How it works

Five moments:

1. **Plan.** The agent presents plans in a short format: what will exist, the steps, the decision you must make, the main risk. No question.
2. **Agent questions.** When the agent asks you to decide something, it explains first: what is asked, why it matters, what each option implies. Say "I don't get it" and it re-explains in a different mode (bullets, plain language, analogy, diagram), never the same text longer.
3. **Work finished.** A one-screen explanation: what it does now, how it works with a file for each piece, the decision, where it can break. No question at the end, so nothing gets lost under a long reply.
4. **Before a push.** The agent stops and asks 1 to 3 questions about the commits it has not asked about yet, all together, phrased as a reviewer would ask them. You answer, ask for an explanation, or skip. The agent checks your answer against the code and corrects it; it does not praise a wrong answer and gives no grades. Then it pushes.
5. **Before the meeting.** Tell the agent who will be asking ("I present this to an investor tomorrow"). It recaps what was built from the code, plays that person with 3 to 5 questions, and ends with a one-page cheat sheet in the chat. Nothing is saved unless you ask.

A push whose new commits change no behaviour (docs, text, configuration, formatting) asks nothing.

## Settings

The agent changes these when you ask ("only warn me before pushes"), or you can edit the files. They live in `~/.config/own-your-code/`, apply to every repository, and are never read from a repository you clone.

| File | Content |
|---|---|
| `mode` | One word. `gate` (default): stop the push and ask. `warn`: let it through and show a notice. `off`: no check before a push. |
| `profile.md` | Your self-description (role, how technical you are), so explanations fit you. The agent asks for it once. `declined` means do not ask. |

`OYC_DISABLE=1` turns the whole plugin off for a session. To avoid an approval prompt each time, allow the `node …/bin/oyc.js asked` command in your agent's permissions. In Codex that command writes in `.git`, which its sandbox protects, so it asks for the same approval as a commit.

## Questions before a push

In any git repository, when the agent is about to run `git push`, a hook acts before the command runs. It works out which commits the push sends: the current branch, the branches or tags named in the push, every branch for `--all`, every tag for `--tags`, both for `--mirror` or when the repository's git configuration changes what a plain `git push` sends. When it cannot tell (`:`, `"$BRANCH"`, a name that does not resolve), it takes every local branch: only commits not yet on a remote are asked about, so not understanding a push costs a question about unpushed work. If any of those commits has not been asked about, it stops the push once and tells the agent which repository, which commits, and the command that records them afterwards. No model is involved in that check.

- **The asked list.** One commit SHA per line in `own-your-code-asked` inside the repository's git folder (`.git`), shared by its worktrees and never pushed. The agent adds to it after the questions, answered or skipped; everything a listed commit builds on counts as asked. Commits already on a remote are not asked about, so a rebase onto a teammate's work does not ask about their commits, except those pushed earlier with `OYC_DEFER=1` (see below). A rebase or an amend makes new SHAs for your own commits, so the next push is checked again; if the changes are minor, the agent should decide to ask nothing.
- **One command at a time.** A push chained after a git command that can create a commit (`git commit … && git push`, also `merge`, `pull`, an alias…) is stopped and the agent is told to run the push on its own, because the hook runs before the whole command and would not see the new commit. Commands that only read or stage (`status`, `fetch`, `add`…) are fine before a push. Commands that move a branch or a tag (`switch`, `checkout`, `tag v1`…) are fine too, unless some local commit has not been asked about yet.
- **No one to ask.** A subagent, or a run with nobody at the screen (`claude -p`), retries with `OYC_DEFER=1` directly before `git push` (for example `cd <repo> && OYC_DEFER=1 git push`). The hook lets it through and notes those commits in `own-your-code-deferred` next to the asked list, so the main session asks about them at its next push, even though they are on the remote by then.
- **The way out.** Answer "Skip", tell the agent to stop asking for the rest of the session, or set `mode` to `warn` or `off`.

It does nothing when: the folder is not a git repository or has no commits, every commit the push sends is already asked about or on a remote (and no deferred commit is waiting), the push only deletes (`--delete`, `:branch`), the command is not a push (`git push --dry-run` does not count), `CI` is set, `OYC_DISABLE=1`, or something goes wrong (it fails open; if git fails or takes over 8 seconds you see a notice).

**What it misses.** It follows `cd <folder>`, `git -C <folder>`, `~`, redirections after the command, comments, heredocs, and the launchers `env`, `command`, `exec`, `nohup`, `sudo`, `time`, `nice`, `xargs` and `timeout`. It parses the command text only, so it does not catch a push hidden inside `sh -c`, a script, a subshell, `{ … }` or `if`/`while` blocks, a git alias for `push`, `git subtree push`, `gh repo create --push`, a redirection before the command, or a launcher with options (`sudo -u x`). With `pushd`, a variable folder (`cd "$DIR"`), `--git-dir` or `GIT_DIR` it checks the last folder it could follow.

## Requirements

macOS or Linux, git, and Node.js 18 or later. No other dependencies and no install step. Windows is not supported yet: the push check does not understand its paths or PowerShell.

## Security

What the code guarantees, and no more:

- No network access and no telemetry. A test checks the code for network modules.
- The subprocesses are git only, with no shell: `rev-parse`, `cat-file`, `rev-list` and `config --get-regexp`. Revisions named in the push command are passed on standard input and refused when they start with `-`. git is told never to contact a remote (`GIT_NO_LAZY_FETCH`, `GIT_ALLOW_PROTOCOL`), because a repository's own configuration can name a command as its remote. The push hook only parses the command it receives; it never runs it.
- The code writes only inside the git folder: two lists (`own-your-code-asked` and `own-your-code-deferred`) and, when a push has too many branches to list in a message, a file `own-your-code-shown-<id>` that is deleted once those commits are recorded. None is followed if it is a symlink. The agent writes the two settings files in `~/.config/own-your-code/`.
- Nothing in a repository configures the plugin.
- The profile is cleaned, capped and labelled as data. Commit messages and files the agent reads are covered by an instruction to treat them as data, not by code.
- The questions before a push are a reminder with a way out, not a security control. See "What it misses".
- The plugin asks for no extra permissions and ships no MCP server.
- `OYC_DISABLE=1` or `CI` turns every hook off.
- To report a vulnerability, open a private security advisory on the repository.

## Pairs well with

[ponytail](https://github.com/DietrichGebert/ponytail) for code review. This plugin does not review code; if the agent notices a defect while explaining, it says so, but it does not go looking.

## Known limits

- No study has tested any of this with agentic coding tools. The design extrapolates from learning-science and AI-assistance research.
- Effect sizes in the research behind it mostly come from summaries; check the original before quoting a figure.
- Outside Claude Code, Codex and Antigravity there are no questions before a push (they need the hook).
- Seen in live sessions of version 0.2: Codex CLI 0.180 stopping a push, asking in the chat, correcting a wrong answer, recording it and pushing; Claude Code in a headless run deferring the questions.
- Antigravity 1.6: the plugin installs, its real hook input is what the tests use, and the text the hooks add reaches the conversation. The stop itself follows its documentation and has not been seen live.
- In automation with Codex (`codex exec`) or Antigravity (`agy -p`), the agent may ask in its final message and leave the push undone. Set `OYC_DISABLE=1` or `CI` there.
- Observed in headless runs (`claude -p`, Claude Code 2.1.325): the short format for plans and finished work, and coexistence with ponytail and the Concise output style. Run once in a live VS Code session: the push dialog, first with candidate answers and then with free-text answers, corrected and pushed (scenario 13). Not run yet: skipping, and a subagent's deferred push (see `tests/scenarios.md`).
- In headless runs (`claude -p`) the hook still applies unless `CI` or `OYC_DISABLE=1` is set.
- Other plugins and output styles that ask for short answers can push the format out. A per-prompt reminder counters this: a live run with ponytail, the Concise style and a personal CLAUDE.md first dropped the format, and after the reminder the format held for both plans and finished work (the Concise style still adds a leading sentence).

## Evidence

The design draws on learning-science findings that producing an explanation and being corrected beats reading one, and that recalling after a delay is stronger than recalling right away. No study has tested it with coding agents, so the claim is "based on evidence", not "proven to work", until the trial in `docs/trial.md` is run.

## License

MIT. See `LICENSE`.
