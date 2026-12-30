# own-your-code — design

> Design history. Version 0.1 ships only the short format and the questions before a push; the project folder, recall, rehearsal, shared mode and deploy commands described here were removed. See the README for current behaviour.

Status: draft for approval · 2026-11-15 · working name, may change

## Intent

People who build software with a coding agent (Claude Code and similar) increasingly ship things they cannot explain. The agent's plans and summaries are long and written for nobody in particular; the person approves them without really following, and finds out in a meeting, when a client or a manager asks "how does this work?" and they have no answer.

own-your-code makes the agent help the person understand what the agent is building, so that they can **explain and defend it** to someone else. It is not a code-review tool and does not judge code quality.

It was born from the author's own need: understanding the solutions he builds with Claude Code well enough to defend them in front of a client or his manager.

## Who it is for

- The person who builds with the agent.
- The person who has to explain the result. This may be someone else, who was not in the session. Both must be able to get there.

Users are not assumed to be senior engineers. Plain language is the default.

## Definition of done (for the user's understanding)

Without re-reading the agent's explanation, the person can:

1. **Explain** how the pieces make the thing work.
2. **Predict** what happens if something changes or fails.
3. **Locate** where it would break.
4. For key decisions, **justify** the choice against the alternative that was rejected.

Evidence basis: understanding comes from producing an explanation and being corrected, not from reading a clear one; reading mostly produces the feeling of understanding. The task types above are evidence-backed; how many questions to ask and where to set the bar are our own judgment.

## Goals

- Agent output a human can absorb: short, structured, one screen.
- The person produces something (an answer in their own words) and gets honest correction.
- Skipping is always possible in the moment, but skipped understanding is not lost: it comes back before production.
- Everything needed to catch up lives in files in the project, not in the conversation.
- Works on any agent that reads instruction files; enforcement where the agent supports it.

## Non-goals

- Reviewing code quality, finding bugs, enforcing style. (If the agent notices a defect while explaining, it says so; it does not go looking.) The README recommends pairing with a review tool such as ponytail; only tools we have tried alongside this one are recommended.
- Scores, points, streaks, grades.
- A spaced-repetition scheduler with growing intervals. (One recall question in a later session is in scope; a review calendar is not.)
- Making the user guess the plan before seeing it.
- Teaching programming in general.

## Anti-goals (would make it a failure even if it works)

- It feels like an exam. People abandon tools that examine them.
- The agent praises answers that are wrong or incomplete. The user then walks into the meeting believing they have it.
- It can hard-block a production push with no way out.
- It makes the agent more verbose.

## Activation

Mixed, decided by the author:

- **Everywhere, once installed:** the short format (plan and finished work), explained questions, explanation modes, and the closing question. These write nothing to the project. A question skipped in a non-activated project is simply gone.
- **Only in projects the user activates** (one command, once per project): the project folder (log, pending list, glossary) and the brake before production. Without the folder, the hook does nothing.

## Knowing the user

The right explanation depends on what the person already knows. On first use the agent asks once for a short self-description in the user's own words: what they do and how technical they are. It is stored at user level (not in any project), shown back, and editable at any time.

The agent uses it to choose the default depth and to draw analogies from the user's own field. It is a starting point, not a label: knowledge is topic-specific, so the agent adjusts when the user shows they know more or less about the topic at hand.

## The four moments

### 1. Plan

When the agent proposes a plan, it presents it in the short format (below), adapted: what will exist afterwards, the steps as a few pieces, the decision the user is actually being asked to make, and the main risk. No closing question here; friction at plan time is where it hurts most.

### 2. Agent questions

Whenever the agent asks the user to decide something, the question arrives already explained in plain language: what is being asked, why it matters, what each option implies. The user should not have to ask for the clarification.

At any time the user can say they did not follow ("I don't get it" or equivalent). The agent then re-explains **in a different mode**, never the same explanation made longer.

### 3. Work finished

When the agent finishes a piece of work, it gives the short explanation and then one closing question.

Short explanation, default shape (one screen):

```
WHAT IT DOES NOW
One or two sentences, in terms of what the user of the software gets.

HOW IT WORKS (n pieces)
1. … (→ file where this lives)
2. …
3. …

THE DECISION YOU WILL BE ASKED ABOUT
What was chosen, why, and the alternative that was rejected.

WHERE IT CAN BREAK
The most likely failure and what it would look like.

Go deeper? → more technical · analogy · diagram · step by step
```

After the modes, the agent suggests one concrete conceptual question worth asking about this piece of work ("why is the email sent separately and not straight away?"). In the one study of developers, those who asked the agent conceptual questions understood their code best; the groups were tiny, so this is a nudge, not a requirement.

Each piece points to the file where it lives, so the user can check the explanation against the code cheaply; explanations help most when verifying them is cheap. The explanation is derived from the actual changes, not from the agent's memory of what it intended.

A block with nothing real to say is left out. If there was no decision, there is no decision block; the agent never invents filler to complete the shape.

Before explaining, one line announces that a question will follow ("I'll ask you one question about this at the end"). Expecting to explain improves retention.

Closing question:

- Exactly one, phrased the way a client or a manager would ask it, not as a quiz item.
- The agent picks the type (explain / predict / locate the failure / justify the decision) according to what is riskiest in that piece of work.
- The user answers in their own words, without scrolling up.
- Correction, in this order: name specifically what they got right, **only if it matches the code**; say what is missing or wrong, in the same friendly tone; invite questions about anything unclear. No grade.
- The agent checks the answer against the actual code, not against its own earlier summary, and may say "I'm not sure" rather than validate.
- Skippable. A skipped question is recorded as pending.

It appears once per finished **task that changes how the software behaves**, not once per message. A one-line fix, a text change or a configuration change gets the short explanation and no question. This is the author's decision: always for real work, with skipping as the release valve.

No question is asked when nobody can answer (headless runs, work done by subagents); the item goes straight to pending.

Life of a pending item:

- A question that is skipped, or never asked, is **open**.
- It is **cleared** when the user gives an answer in their own words and has received the correction. The agent does not grade: the attempt plus the correction is the mechanism. An answer that was wrong or incomplete clears the item but is flagged **weak**, so the rehearsal starts with it.
- It is **skipped at the gate** when the user explicitly tells the agent to ship anyway. The agent records the skip with its date. It covers the items open at that moment, not future ones, and those items stay flagged for the rehearsal.
- Each item carries the git user name of whoever built it. The brake counts only the current user's open items, so one person's pending list never stops a teammate's push.

### Next-session recall

Asking right after the explanation is the moment everything feels clear. The strongest evidence in the research is for recalling after a delay, so in an activated project the user gets one question about earlier work at the start of a later session.

- Each logged explanation carries its date. At session start a hook compares dates with no model involved: if there is work from an earlier day that has not been recalled yet, it shows the user a one-line notice ("1 question from yesterday's work is waiting") and tells the agent.
- The agent serves the user's request first and asks the recall question at the first natural pause, not before. The user can also ask for it straight away or skip it.
- One question per session at most, same tone and correction as the closing question. A weak answer is flagged for the rehearsal.
- No separate interface: the notice and the question appear in the normal conversation.

### 4. Before the meeting (rehearsal)

Invoked by the user ("tomorrow I present this to my manager", "client meeting on Thursday", "I have to defend this to my professor"). The agent first asks who will be asking and what they care about, unless it already knows. The audience can be anyone: a client, a manager, an investor, a teacher, a teammate taking over.

In an activated project the agent remembers each audience (who they are, what they tend to ask, where the user struggled with them last time) and builds on it in later rehearsals. This lives with the local project files.

Then the agent:

1. Gives a short recap of what was built, from the project files and the code.
2. Plays that person and asks 3 to 5 questions, one at a time, pitched at what that audience cares about. Pending and previously weak items come first.
3. Corrects each answer with the same tone as the closing question.
4. Leaves a one-page cheat sheet: key points, the questions where the user was weak with a good answer for each, and the project glossary.

Must work for someone who was not in the building session, from files and code alone.

The cheat sheet is saved in the project folder but not committed by default, because it lists where the user was weak.

## Explanation modes

On request, at any point: longer, bullet points, plain language, more technical, analogy, visual (diagram).

Rules that come from the evidence:

- Modes are different tools, not personal styles. Do not infer that the user "is visual", and do not claim a chosen format teaches more.
- What decides the right mode is how much the user already knows about that specific topic.
- An analogy states its mapping and where it stops being true.
- Diagrams are minimal and structural.
- Keep causal links ("because", "so that") even in bullets.

## Persistence

A folder in the project, **local by default**: activation adds it to the project's ignore file so it is not pushed anywhere. Sharing it with the team is an explicit choice the user can make at activation or later; that is what lets a second person catch up from files. The project itself can live in git or any other repository host; nothing here depends on GitHub.

Contents:

- **Explanations log**: each short explanation, dated, with the piece of work it refers to.
- **Pending**: skipped or failed closing questions, in a form a script can count without a model.
- **Glossary**: every term the user asked to have clarified, with its plain definition. The agent reuses these definitions so a term is always explained the same way.
- **Audiences**: who the user rehearses for (see rehearsal).
- **Settings**: gate mode (below), shared or local.

The README says exactly what gets written, so users can decide whether to share it.

## Before production

When the agent is about to push or deploy and there are pending items for the work being shipped:

Pending items are not replayed one by one. The agent condenses them into as many questions as the shipped work needs, **never more than 10**: a small change gets one or two, a large release more. Answering the condensed set clears the items it covers.

- **Default — brake with a way out.** The agent does not proceed until the condensed questions are answered, unless the user explicitly says to skip. The skip is recorded with its date.
- **Optional setting — warning only.** The agent reports the pending count, offers to go through them, and proceeds if told to.
- **Never a hard block.** There is always a way to ship.
- **Never when nobody is there.** In non-interactive runs (automation, CI, background agents) the hook does nothing, so it cannot break a deployment.

In Claude Code this is enforced by a hook that inspects the pending file deterministically, with no model involved. In other agents it is an instruction the agent usually follows, with no guarantee; the README says so plainly.

Outside Claude Code, version 1 delivers the short format, explained questions, modes and the closing question through the portable instructions file, and the rehearsal as a standard skill for agents that support skills. Writing the project folder is expected there too but not verified; the brake is advisory.

## First use

The first time it runs in a project, one short note explains why the closing question exists: the explanation that asks least of you feels best and leaves least behind. Telling people this improves how they take the effort.

## Language

Everything in the repository is in English. At run time the agent answers in the user's language.

## Approaches considered

1. **A single skill the user invokes.** Simplest and portable, but it only acts when the user remembers to call it. Cannot deliver "always" or the pre-production brake. Rejected.
2. **A plugin: a few always-on rules, the rest on demand.** Short core rules are loaded at session start (short format, explained questions, closing question). Rehearsal and pending review are small skills that cost context only when used. A hook provides the brake; a project folder holds state. The same core rules are shipped as a text file for other agents. **Chosen** — the only option that meets the decisions above; it is also how the most-used behaviour plugins work.
3. **A Claude Code output style.** Good for the short format, but Claude Code only, cannot gate or persist, and the documentation says styles are not guaranteed to be followed. Rejected.

Constraint on approach 2: the core rules are written once and shared between the Claude Code plugin and the file for other agents.

## Decided by the author

- Definition of done (four capabilities).
- The four moments, and that the plan gets the short format without a question.
- Closing question after every finished piece of work; skippable; skipped items return before production.
- Tone of correction: credit what is right, say what is missing, invite questions.
- Gate: brake-with-exit by default, warning-only optional, never hard.
- Builder and explainer may be different people.
- Mixed activation: format everywhere, persistence and brake per activated project.
- One closing question per behaviour-changing task, none for trivial changes.
- The closing question works everywhere; activation only adds persistence and the brake.
- Before production, pending items are condensed to what the work needs, at most 10 questions.
- First use asks for a short self-description (role and technical level).
- Rehearsal works for any audience and remembers each one.
- Project files stay local by default; sharing is opt-in.
- One recall question at the start of a later session; one suggested conceptual question after each explanation.
- Recommend pairing with a review tool in the README.
- Public, English, published under the author's personal GitHub account. Nothing is pushed until he says so.

## Calls made by the designer (correct me)

- Praise must match the code; wrong answers are corrected in the same tone.
- Announce the question beforehand; first-use note; project glossary.
- A pending item clears on an answer plus correction, with no grading; wrong answers are flagged weak for the rehearsal.
- The brake counts only the current git user's open items.
- A gate skip is recorded by the agent on the user's explicit word and covers the items open at that moment.
- Outside Claude Code: behaviours and rehearsal, advisory brake.
- "About to go to production" means `git push` by default, plus a user-configurable list of deploy commands.
- Working name `own-your-code`, folder `~/own-your-code`.

## Left to the builder

- Exact wording of the core rules, kept as short as possible (they are loaded every session).
- File names and formats inside the project folder, provided pending items are countable by a script.
- Hook implementation language, with no install step beyond what Claude Code already requires.
- Skill names and descriptions, tested with should-trigger / should-not-trigger queries.
- Install path for other agents.

## Verification

- The hook has a self-test covering: no pending → proceeds; pending in gate mode → stops with a message naming the count and the way out; pending in warning mode → proceeds with a notice; session start with earlier un-recalled work → notice shown once; same-day work → no notice; recorded skip → proceeds; non-push commands → untouched.
- Skill descriptions are evaluated for triggering.
- A small set of scripted scenarios checks behaviour: a plan is presented in the short format; a question arrives explained; a wrong user answer is corrected and not praised; a skipped question lands in pending; a rehearsal run from files alone, with no conversation history, produces questions and a cheat sheet.

- It is run alongside ponytail and Claude Code's Concise output style, since all three instruct the response format; the short format must survive both.

## Trial before publishing

The checks above show it behaves as designed, not that it helps. Before the first public release, three people use it for a week on real work, at least one of them non-technical. For a sample of tasks done with and without it, each is asked cold the next day to explain, predict and locate. The README claims "works" only if they do better with it; otherwise it says "based on evidence" and reports what was observed.

## Known limits (to state in the README)

- No study has tested any of this with agentic coding tools; the design extrapolates from learning-science and AI-assistance research.
- Effect sizes in the research report mostly come from summaries; open the original before quoting a figure.
- Outside Claude Code the brake is advisory.
