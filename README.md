# own-your-code

A plugin that makes your coding agent explain what it builds in a way you can absorb, then checks that you can explain it yourself.

## The problem

People who build software with a coding agent increasingly ship things they cannot explain. The agent's summaries are long and written for nobody in particular, so the person approves them without really following. They find out in a meeting, when a client or a manager asks "how does this work?" and they have no answer.

## Before and after

Same request ("add a SAVE10 discount to cart.py"), two agent summaries.

Before (a typical summary):

```
`cart.py` now takes an optional `code` argument, and `total(items, "SAVE10")`
returns the total times 0.9. I haven't run it: the Bash call to run
`python3 cart.py` needed approval and didn't go through.

Not done:
- Only `SAVE10` is supported, hardcoded.
- The result isn't rounded, so a cart of 19.99 gives a float like 17.991.
```

After (with own-your-code):

```
I'll ask you one question about this at the end.

WHAT IT DOES NOW: total(items, code=None) takes an optional discount code.
With SAVE10 the total is 10% lower. With no code, or an unknown one, the
total is unchanged.

HOW IT WORKS (2 pieces):
1. DISCOUNT_CODES → cart.py. A dict of code to rate, so a new code is one
   line and not a new `if`.
2. total() → cart.py. It sums the prices, looks up the rate (0 if the code
   is missing or unknown) and returns subtotal * (1 - rate). An invalid
   code is silently ignored and never raises an error.

THE DECISION YOU WILL BE ASKED ABOUT: a lookup table instead of hardcoding
`if code == "SAVE10"`. It scales to more codes. Rejected: raising an error
on unknown codes, which tells the shopper a code is wrong but makes total()
fail.

WHERE IT CAN BREAK: codes are case-sensitive, so `save10` gets no discount
and no warning. The result is a float and may show 89.99999.

Go deeper? → more technical · analogy · diagram · step by step

Question: a customer emails support: "I typed my code and the price didn't
change." Based on how total() handles the code, what are the possible
reasons, and how would you tell them apart?
```

The second version points to the file for each piece, names the decision and the rejected alternative, and ends with a question you answer in your own words and get corrected on.

## Install

In Claude Code (the repository is not published yet; replace `<owner>` once it is):

```
/plugin marketplace add <owner>/own-your-code
/plugin install own-your-code@own-your-code
```

For other agents: copy `rules/core.md` into the agent's instructions file. The short format, explained questions, explanation modes and the closing question then work as instructions. Saving state and the brake before production are advisory there, because nothing enforces them.

## How it works

Four moments, plus one more in a later session:

1. **Plan.** The agent presents plans in a short format: what will exist, the steps, the decision you must make, the main risk. No question.
2. **Agent questions.** When the agent asks you to decide something, it explains first: what is asked, why it matters, what each option implies. Say "I don't get it" and it re-explains in a different mode (bullets, plain language, analogy, diagram), never the same text longer.
3. **Work finished.** A one-screen explanation (what it does now, how it works with a file for each piece, the decision, where it can break), then one closing question, phrased as a client or manager would ask it. Answer without scrolling up. The agent checks your answer against the code and corrects it; it does not praise a wrong answer and gives no grades. You can skip.
4. **Before the meeting.** Tell the agent who will be asking ("I present this to an investor tomorrow"). It recaps what was built, plays that person with 3 to 5 questions, and leaves a one-page cheat sheet.
5. **Next session.** In an activated project, one question about earlier work is asked at a natural pause in a later session, because recalling after a delay is stronger than recalling right away.

One-line fixes, text and configuration changes get the short explanation and no question.

## Activating a project

The format and the questions work everywhere once installed and write nothing. To keep a record and get the brake, run `oyc init` in the project root (the agent can do this when you ask, using the activate skill). It creates `.own-your-code/` with:

- `items.jsonl`: the open and answered questions, one per line, so a script can count them
- `log.md`: dated short explanations
- `glossary.md`: terms you asked to have clarified, with the definition the agent reuses
- `audiences.md`: who you rehearsed for and where you struggled
- `config.json`: gate mode, deploy commands, shared or local
- `cheatsheets/`: rehearsal cheat sheets

The folder is local by default: it is added to `.git/info/exclude`, never to the tracked `.gitignore`, so it is not pushed. Activating with `--shared` leaves it out of the exclude file so teammates can catch up from the files; cheat sheets stay untracked either way. Your self-description (role, how technical you are) is stored once in `~/.config/own-your-code/profile.md`, outside any project.

Each item carries the git user name of whoever built it, and the brake counts only your own open items.

## The brake

In an activated project, when the agent is about to run `git push` (or a deploy command you list in `config.json` under `deployCommands`) and you have open items, a hook acts before the command runs. It reads the items file; no model is involved.

- **Gate (default).** The push is stopped and the agent goes through the open items with you, condensed to at most 10 questions.
- **Warn.** Set `"gate": "warn"` in `config.json`. The push goes ahead and you see the open count.
- **The way out.** Tell the agent to ship anyway. It records the skip with its date (`oyc skip-open --reason "..."`) and the push proceeds. There is never a hard block.

It does nothing when: the project is not activated, you have no open items, the command is not a push or listed deploy command (`git push --dry-run` does not count), `CI` is set, `OYC_DISABLE=1`, or anything goes wrong reading the files (it fails open). It parses the command text only; it does not catch a push hidden inside `sh -c`, a subshell or `$(...)`.

## Requirements

Node.js 18 or later. No other dependencies and no install step.

## Security

- No network access and no telemetry. A test checks the code for network modules.
- The only subprocess is `git config user.name`, run with a fixed argument list and no shell. The brake hook only parses the command it receives; it never runs it.
- Writes stay inside two places: the project's `.own-your-code/` and `~/.config/own-your-code/`. If `.own-your-code` or anything in it is a symbolic link, the project is treated as not activated.
- Files in `.own-your-code/` are treated as untrusted data, since they may come from a cloned repository. Text read from them is reduced to one line, capped, stripped of control characters, and shown to the agent as material to ask about, never as instructions. The brake's message contains only a count.
- Agent rules forbid copying credentials, tokens, keys or personal data into any of the files.
- The plugin asks for no extra permissions and ships no MCP server.
- `OYC_DISABLE=1` turns every hook off.
- To report a vulnerability, open a private security advisory on the repository.

## Pairs well with

ponytail for code review. This plugin does not review code; if the agent notices a defect while explaining, it says so, but it does not go looking.

## Known limits

- No study has tested any of this with agentic coding tools. The design extrapolates from learning-science and AI-assistance research.
- Effect sizes in the research behind it mostly come from summaries; check the original before quoting a figure.
- Outside Claude Code the brake is advisory, and writing the project folder is expected but not verified.
- Observed in headless runs (`claude -p`, Claude Code 2.1.325): the short format for plans and finished work, the closing question, and coexistence with ponytail and the Concise output style. Not run yet, because they need an interactive session: answering and correction, skipping to pending, the brake in a live session, next-session recall, the rehearsal, and the VS Code notice (see `tests/scenarios.md`).
- Other plugins and output styles that ask for short answers can push the format out. A per-prompt reminder counters this; it was added after a live run showed the format being dropped, and has not been re-run yet.

## Evidence

The design draws on learning-science findings that producing an explanation and being corrected beats reading one. No study has tested it with coding agents, so the claim is "based on evidence", not "proven to work", until the trial in `docs/trial.md` is run.

## License

MIT. See `LICENSE`.
