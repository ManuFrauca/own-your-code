# Trial protocol

Purpose: find out whether people understand their work better with own-your-code than without it. Until this is run, the README claims "based on evidence" only.

## Who

- [ ] Three people who build with a coding agent on real work.
- [ ] At least one of them non-technical.
- [ ] Each has the plugin installed and has read the README.

## How long

- [ ] One week per person.

## What to do

- [ ] Each person picks tasks from their real work. For each task, note the date and whether the plugin was on or off (`OYC_DISABLE=1` turns it off).
- [ ] Do a sample of tasks with the plugin and a sample without, on similar kinds of work. Alternate where possible so the plugin is not always on the easier tasks.
- [ ] Do not tell the person in advance which tasks will be tested.

## Cold questions, the next day

For each sampled task, with no access to the agent's explanation and no re-reading of the code, ask three questions:

- [ ] **Explain:** how do the pieces make this work?
- [ ] **Predict:** what happens if this input changes or this part fails?
- [ ] **Locate:** where would it break first, and what would you see?

## What to record

- [ ] Per task: person, date, plugin on or off, task kind, time spent.
- [ ] Per cold question: the answer given, and whether it matches the code (checked against the code, not against the agent's summary): right, partly, wrong.
- [ ] Per person, afterwards: did it feel like an exam, was the format too long or too short, did they skip questions and why.
- [ ] Anything that went wrong (hook errors, wrong corrections, the format being dropped).

## What result changes the README

- [ ] Compare right / partly / wrong answers with and without the plugin, per person and overall.
- [ ] If people answer better with it, and nobody found it an exam or a burden, the README may say it helped in this trial, with the numbers and the sample size.
- [ ] If there is no clear difference, or it is worse, the README keeps "based on evidence" and reports what was observed, including the cases where it did not help.
- [ ] Either way, state that the sample was three people for one week.
