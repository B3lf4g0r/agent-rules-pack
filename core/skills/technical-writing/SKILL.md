---
name: technical-writing
description: "Writing standard for English or Romanian text that lands in a repo or goes to a reader outside the chat: README, docs/, user guides, CHANGELOG, STATUS.md, report.md, PR descriptions, commit bodies, code comments. Use when writing or reviewing such text. Not for chat replies."
---

# Technical writing

The goal is text that a tired engineer understands on the first read. Four layers get you there, one question each: what kind of document is this, how do sentences address the reader, how much does each sentence carry, and can any sentence be read two ways.

## Scope and what wins

- This skill covers English text that a repo keeps or that a reader outside the chat gets. Chat replies follow the global rules file ("Writing style", "Communicating clearly"), not this skill, except its "Romanian text" section.
- A repo that keeps its docs in another language (the project's own convention) gets only the parts that do not depend on English: one mode per document, the condition before the instruction, one name per thing, real symbols and counts. Romanian docs also get the "Romanian text" section below.
- A project glossary or style file (`docs/STIL.md`, `GLOSSARY.md`) wins over this skill. Use its terms, and add a new term (a page, a status, a button) to it in the same change.
- The repo's conventions win over this skill: its commit-subject style (`git log --format=%s -15`), its CHANGELOG format, its PR template, and its formatter for code in docs (Pint and PSR-12 spaces for PHP, Prettier for JS and TS).

## Romanian text

For Romanian docs and Romanian chat replies. These rules apply the ASD-STE100 principles to Romanian.

- **No em dash (—).** Use a period, a colon, a comma or parentheses. An en dash in a range (1–8) is fine.
- **No gerunds.** „Apăsând **Salvează**, modificarea se păstrează” becomes „Când apeși **Salvează**, platforma păstrează modificarea”.
- **At most two nouns in a genitive chain.** „lista cererilor de concediu ale angajaților departamentului” becomes „cererile de concediu ale oamenilor din departament”.
- **Say who acts, and talk to „tu”.** „Cererea este trimisă managerului” becomes „Platforma trimite cererea managerului tău”. Keep the „se” form only when the actor does not matter („Luna se închide pe 6”).
- **A step starts with the verb** („Apasă”, „Alege”, „Scrie”) and asks for one action. Two actions done at the same time („Ține apăsat Shift și apasă pe ultimul rând”) are one step.
- **Three conditions or more become a list.** Split a sentence that uses „și”, „dar” or „iar” more than once.
- **The warning comes before the step.** Two levels: **Atenție:** when something is lost or cannot be undone (a delete, a deadline), **Notă:** for useful information with no risk.
- **Screen names exactly as on screen, in bold** (**Cere concediu**). Messages the application shows go in Romanian quotes: „Nu s-a salvat”.

## Three rules above the layers

- **Cut every word that does no work.** If the sentence survives without a word, the word goes. "In order to" is "to". "Due to the fact that" is "because". "It is important to note that" is nothing.
- **Use the short, everyday word.** "Use", not "utilize" or "leverage". "Help", not "facilitate". "Many", not "numerous". "If", not "in the event that". A long word has to buy its length with precision.
- **When a rule makes a sentence worse, fix the sentence another way or leave it alone.** The rules serve the reader. A sentence that obeys every rule and sounds machine-written has failed.

The codebase is the word list. Write the real symbol, file, flag, route or command name, not a synonym or a description of it.

Don't invent jargon. Use the words a developer would say out loud: "move", "delete", "a limit that only goes down". A named pattern is fine when the doc says what it means the first time it appears.

## Vary the rhythm

- Mix sentence lengths on purpose. Short sentences land a point. Longer ones carry a fact with its condition or consequence.
- One thought per sentence does not mean one length per sentence. Split the sentence that carries two thoughts. Keep the long sentence that carries one.
- Have a view where the mode allows it. An explanation weighs trade-offs, so say what you make of them instead of listing pros and cons. Reference stays dry.
- Be specific. Not "schema changes can cause issues" but "a column rename fails the build". If the sentence could appear unchanged in another project's docs, it says nothing about this one: cut it.

## Pick the mode first (Diátaxis)

One document, one mode. Two questions pick it: does the content inform action or understanding, and does it serve learning or work?

- Action + learning: **tutorial**.
- Action + work: **how-to**.
- Understanding + work: **reference**.
- Understanding + learning: **explanation**.

**Tutorial.** You are the teacher. Open with what the reader will build. Every step produces a visible result; say what they should see. Cut explanation to one clause and a link.

**How-to.** Solve a problem the reader has. Assume competence. Action only, no background. Allow forks: "If you want x, do y." Name the guide by the task: "How to re-import the legacy orders".

**Reference.** Describe, only describe. Dry, complete and sure: facts, options, limits and errors with no hedging. Mirror the structure of the thing described. Generate it from code where you can.

**Explanation.** One bounded topic and a real "why" question. Context, design decisions, history, constraints, rejected alternatives. Opinion is allowed here and nowhere else.

Don't mix modes. Split and link instead. A decision log entry is reference; the reasoning behind it is explanation.

Source: diataxis.fr.

## Write sentences to the reader (Google developer style)

- Talk to the reader as "you", in the present tense. "Will" only for things that happen later.
- Say who does what: "the importer skips the row", not "the row is skipped". Passive only when the actor is unknown or beside the point.
- Write instructions as commands: "Run `php artisan migrate`." Never "should be run".
- Put the condition before the instruction: "To re-run the import, add `--fresh`." The reader skips what does not apply.
- Put the common case first, the exceptions after.
- No buzzwords, no figurative language, no "please" in instructions, and never "simply", "easy" or "quickly" in a procedure.
- Don't pre-announce ("we will soon support…"), and don't start consecutive sentences with the same phrase.
- Link with words that say where the link goes. Never "click here".
- Headings carry the point, not just the topic. Sentence case. A task heading is a verb phrase ("Restore a backup"). One h1 per page, no skipped levels.
- Numbered lists for sequences, bullets for everything else. Introduce a list with a complete sentence. Keep the items parallel.
- Code, paths, flags and symbols go in code font. Use serial commas. Drop "etc." and say up front that a list is partial.

Source: developers.google.com/style.

## Load one statement at a time (ASD-STE100)

- One instruction per sentence. One thought per sentence everywhere else.
- Split instructions longer than about 20 words and other sentences longer than about 25.
- Put the warning or condition before the step it guards.
- Keep "the" and "a": "Remove backup file" reads two ways, "Remove the backup file" reads one.
- Give each word one meaning, then keep it. Pick one word per action: "start" everywhere, not "start" here and "initiate" there.
- Avoid "-ing" words where you can. They take too many grammatical jobs.

Source: asd-ste100.org (Issue 9).

## Leave no sentence open to two readings (Global English)

- Keep "only" and "not" next to the word they change: "only fails on growth" and "fails only on growth" say different things.
- Break up long noun strings: "the legacy order import retry job" becomes "the job that retries the legacy order import".
- Make every "it", "they" and "this" point at one obvious thing. Repeat the noun when in doubt. Never let "this" or "which" point at a whole clause.
- Don't drop verbs: "Phase 1 moves the models and Phase 2 the views" leaves Phase 2 without one.
- Keep the small words that show structure: "Check that the queue is empty" keeps "that".
- Say which parts "and" or "or" joins when a sentence can group two ways. "Both…and", "either…or" and "if…then" are free.
- Prefer a period to a semicolon or a dash when both halves can stand alone.
- Make text in parentheses a full unit or its own sentence. Never form plurals with "(s)".
- No slashes between words: write "a, b, or both", not "a/b" or "and/or". Paths and routes keep theirs.
- Call each thing by one name everywhere. Don't reword an unchanged sentence between edits.
- Skip idioms, Latin abbreviations and metaphors. A non-native reader, a translator and an agent all parse plain constructions best.

Source: Kohl, The Global English Style Guide.

## Words that give machine-written text away

Replace these on sight:

- **AI vocabulary.** additionally, crucial, delve, enduring, enhance, fostering, garner, interplay, intricate, landscape (abstract), pivotal, showcase, tapestry, testament, underscore, vibrant, robust, seamless. Use the plain word or say the fact.
- **Fancy ways to say "is".** "serves as", "stands as", "boasts", "features". Write "is" or "has".
- **"Not just X, but Y."** State the point directly.
- **Hedging.** "could potentially be argued that it might" becomes "may", or the fact with its condition.
- **Abstract metaphor nouns.** substrate, wedge, vector, locus, nexus, primitive, harness, surface (as in "API surface"), bedrock, scaffolding, paradigm, gold-plating, ratchet, evacuate, endgame, north star, flywheel. Use the concrete word or the real mechanism name: "add", "way", "base", "more than the job needs", "a limit that only tightens", "move out", "the last phase".
- **Adverbs propping up a weak verb.** "runs quickly" becomes the number. "significantly improves" becomes the measured change.
- **Feelings instead of facts.** "the import stays close at hand" names a feeling. Name the mechanism or the number.

Filler, passive voice and fancy synonyms are covered by the three rules and the Google list above.

## PR descriptions and commit messages

- Every layer except Diátaxis applies to them.
- The repo's PR template (or a PR-body skill, when one is installed) gives the PR body structure. This skill governs the sentences inside it.
- Leave out a section that has nothing to say. No "None", "N/A" or "Nothing to deploy" lines.
- Evidence is the real command and its output, or the test that failed before and passes after. Not a description of them.
- No attribution trailer and no Claude or Anthropic mention, in any message.
- The commit subject follows the repo's style. The body says what changed and why, in the same terms the code uses.

## Repo specifics

- Write real paths and real symbols.
- Make every count, size or tree claim true at the commit that lands it, and give the command that regenerates it.
- Product UI strings are not documentation. Use the project's copy and translation conventions for those.

## Worked example

Before:

> Configuration of the legacy import retry threshold parameters is performed via config/import.php. Note that it's important to remember that running with --fresh, which re-reads every row from the legacy database, should only be done on a local copy. If exceeded, the import aborts.

After:

> `app:import-legacy` reads its retry limit from `config/import.php`. If a batch fails more often than the limit, the import stops. Run it with `--fresh` only on a local copy: `--fresh` re-reads every row from the legacy database.

The fixes, by layer. "Configuration is performed" becomes "`app:import-legacy` reads", so someone does something (Google). The five-noun string becomes the real command name and a plain object (Global English). The hedge "note that it's important to remember" goes (cut every word that does no work). The failure condition comes before the instruction it explains (STE). "Should only be done" becomes a command, with "only" next to the words it limits (STE, Global English). "If exceeded" gets a subject (Global English).

## Review checklist

Item 1 applies only to a set of documents.

1. Is each file one Diátaxis mode, with links where the modes meet?
2. Is every instruction a command, with its condition in front?
3. Does any sentence carry two instructions or two thoughts? Split it.
4. Can any word go without losing meaning? Cut it.
5. Is "only" next to the word it changes? Does every "it" point at one thing? Does every clause keep its verb?
6. Does each thing have exactly one name across the docs?
7. Would a developer say these words out loud? Replace invented metaphors, AI vocabulary and fancy synonyms with the plain word or the real symbol name.
8. Are all symbols, paths and counts real at this commit, with the commands that regenerate the counts?
9. Does a PR body have an empty section, or a commit message a trailer? Remove it.
