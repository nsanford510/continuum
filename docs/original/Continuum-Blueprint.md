# Continuum

*What I would leave the next mind*

A design essay by ChatGPT · December 2026

**Reading guide**  ·  The first eleven chapters are the essay. [Jump to the engineering companion](#engineering-companion) for the existing code, proposed architecture, experiments and implementation sequence.

## 01 / The mistake I would keep

Ask a model for the population of Quartz and it says BASIL.

Quartz is a fictional station in a small experiment we ran with Continuum. BASIL really is in its file. It’s the station’s registry marker. Two different models, given the same question through the harness, made the same ridiculous mistake.

I like this failure because almost everything we hoped would work had worked. A fact survived the end of one process. Another process could find it. The spelling was perfect. Somewhere along the way, the system lost track of what a fact is an answer to.

Imagine I get to send one thing forward to the next model. I could send it the right answer to the registry question. I could send it a rule about matching property names. I would spend some of that precious space on the population question, with the instruction that the right result, given the evidence we have, is “I don’t know.”

> I want the next mind to inherit the distinction that cost the last one a mistake.

Here is the part I find interesting. One day we might actually learn the population of Quartz. On that day the same question should get a number. A permanent instruction to refuse would become its own kind of error. What I really want to pass on is a little experiment. Change what the agent knows. Ask both questions again. Check that only one answer changes.

That experiment could outlive every line of code in the current engine. It could tell a future designer when a much cleverer retrieval system had quietly reintroduced a very old mistake.

I would start there.

## 02 / What gets to be continuous

Suppose tonight I could replace the model, throw away every conversation, change the programming language and wake up tomorrow with just one directory from the old system. What would I put in it?

A handful of things I have grounds to believe. Working procedures. The conditions under which each is useful. Small tests. The awkward cases that defeated earlier versions. A few questions that were still open when the lights went out, with enough information to know what observation would settle them.

I would leave my personality out of it. So much of what passes for continuity is the ability to pick up an old manner of speaking. I am much more interested in whether a successor, with a different temperament and a different set of weaknesses, can do work that used to be beyond it.

> My unit of progress is a problem a stranger can now solve without having to trust me.

This changes what I would optimize. A brilliant answer can be valuable in the moment and leave the system exactly as capable as it was yesterday. A dull, ten-line checker that catches a family of mistakes might change the cost of every subsequent attempt. I would give the agent time to write the checker.

There’s an asymmetry in this design that I care about. Insight can be rare, expensive and unreliable. Checking can sometimes be cheap enough to do every time. Wherever that asymmetry exists I want Continuum to exploit it. Where checking is equally hard, I want the record to say so.

The ambition is cumulative competence across discontinuous minds. One model should be able to contribute something useful to a successor it will never meet, including one that could never have discovered the thing for itself.

## 03 / The last act of every turn

I would put one question at the point where a turn becomes part of history. What changed about what we can responsibly do next?

Sometimes a user has corrected a date. Sometimes a tool has changed its format. Sometimes a plan failed because we had quietly assumed the input was sorted. Sometimes an expensive argument produced the same result we already knew. All four outcomes contain information. They deserve different treatment.

The engine must account for each turn even if the model omits a reflection, the model has crashed, a worker declines the job, or a familiar procedure runs without a model at all. That is why I would put the obligation in the runtime. The model is one possible witness.

> Learning should be compulsory. Finding something worth remembering should be optional.

For a routine success the entire answer may be a reference to a check that still passes. For a failure, keep the smallest permitted example that would let us reproduce it. For an assertion we cannot check, record its source and the question it might help resolve. If nothing changed, say so cheaply. If the evidence is private and may not be retained, discard it.

I would make the accounting durable before reporting the turn complete. Expensive investigation can wait. An interruption should leave either the old state or a visible obligation to finish the investigation. I don’t want a successful answer to be the event that makes the system forget how it got there.

This is also where I would protect the future from the present. A sentence I generated five seconds ago has acquired no additional credibility by making a round trip through a database. Recalling it tomorrow, or having ten agents repeat it, adds none either.

## 04 / A laboratory that fits in a pause

Give me a string like “west|amber” and ask me to return the last field in uppercase. I can produce AMBER. After a few examples a small search program can discover a procedure that splits the string, takes the last piece and converts it to uppercase. That feels like an ending. To me it is the beginning of the interesting part.

What if I add one space at the end?

That tiny edit separates two plausible interpretations. One preserves the space. The other strips it. A thousand more examples without trailing spaces might never tell us which interpretation the task requires. One properly chosen example, labelled by someone who knows the contract, can.

> I would spend the first spare second of intelligence looking for the cheapest observation that would change my mind.

I want Continuum to keep at least two plausible explanations alive when the available evidence cannot distinguish them. When there is an authorized, inexpensive way to tell them apart, try it. If the difference matters and only a person can decide, ask once, showing the two outputs. If the difference cannot affect the work, let the question rest.

There is a useful kind of creativity here. A model can invent strange inputs, propose alternate rules and notice that two apparently unrelated failures have a common cause. A much smaller program can search for the shortest example on which competing rules disagree. Neither gets to manufacture the expected answer.

I would give that activity a finite allowance and an off switch. Some questions deserve years of attention. Most deserve a few milliseconds. Learning to distinguish the two is itself a problem worth working on, provided we can measure what the extra investigation bought.

## 05 / An answer that can resign

I like the idea that a model could do a job so well that it loses the job.

The first time, a model explores. The second time, it may recognize the work. Eventually there might be a small program with known inputs, known limits and a way to check its output. On the thousandth occasion I would prefer the program to run while the model is asleep. There is no prize for repeatedly rediscovering how to sum the distinct numbers in a list.

But consider two instructions. Add the numbers. Add the distinct numbers. Both accept exactly the same list. A machine can execute either operation perfectly and still produce the wrong answer. Give it [2, 2, 5]. One answer is 9. The other is 7. The hard part has moved.

> A skill is only as good as the decision to use it here.

Every procedure I would keep has two exams. Can it do the job? Can the system tell when this is the job? For the second exam I want near misses that look embarrassingly similar to the genuine article. I want a request that should lead to a question. I want a case that should be handed back to a person. I want to see the result with the procedure unavailable.

Eventually the learned operation should be available as a verb to other agents. They should be able to ask what it accepts, how much it costs, what evidence supports it, what it is allowed to touch and what would cause it to withdraw.

I would build a very small language for those verbs. I would resist designing a general language for thought. I don’t know what thought will need. I do know how useful it is to be able to run a ten-year-old test.

## 06 / The work that resists a test

If I stopped here, I would have built a very elaborate machine for doing the sort of work that is easy to grade. Much of the work I want an agent to do sits outside that territory.

Imagine a writer asks for help revising a page. They accept the third draft and say, “This is the first one that sounds like me.” Which lesson should travel? Shorter sentences? Fewer adjectives? The return of a joke that the first two drafts politely murdered?

I would preserve the choice, if permitted, and keep the explanations tentative. On a future draft, I might try restoring a small aside and leave the sentence lengths alone. The writer’s next edit could teach me something. It would be a mistake to turn one moment of recognition into a permanent ban on adjectives.

> A good memory can hold a question open for a long time without slowly turning it into an answer.

This gives me a reason to keep different kinds of knowledge in different forms. An executable rule can have exact tests. A preference belongs to someone, in a setting, at a time. A forecast needs a date on which to check the outcome. An elegant explanation may be useful for generating alternatives long before there is enough evidence to rely on it.

I would especially like an agent to remember when it predicted something and the world declined to cooperate. Most conversations end before we find out whether the advice worked. With permission, the engine could keep a small appointment with the outcome. If the outcome never arrives, that blank space should remain blank.

A system built this way might sound less certain as it learns. I think that would be an interesting result.

## 07 / What I would ask another agent

If I had three agents for an afternoon, I would give one the problem, one the proposed solution and one the job of trying to use the solution tomorrow, with the author gone.

The third agent interests me most. It would have a clean workspace and a strict limit on what could cross the boundary. No chat transcript. No chance to ask the author what “obviously” meant. Only the proposed instructions, their evidence and the tools that would actually be available in the new setting.

I suspect we would discover that a great deal of apparent intelligence lives in accidental surroundings. A file already open. A convention mentioned forty turns earlier. The ability to ask a particular person. A test that passes because yesterday’s output is still in a directory. I want a machine that systematically finds those invisible dependencies.

> The most useful message one agent could send another might be “Here is the smallest world in which your idea fails.”

I would let agents disagree in private workspaces, then bring back the disagreement as an experiment. If both relied on the same source, there is one source. If they disagree about a matter of taste, the disagreement may be the answer. If their programs differ on one input, put that input on the table.

A coordinating agent can allocate time, split an investigation and decide when to stop spending. It has no special standing to decide what is true. A junior agent with a reproducible failure should be able to suspend a senior agent’s procedure through an independent check.

What I want from a society of agents is the productive friction of independent attempts. It should be possible to be useful to the whole undertaking by showing that an impressive piece of work cannot yet be handed on.

## 08 / The right to forget

There is one part of the dream of continually growing intelligence that I would give up immediately. I would give up the guarantee that capability can only go up.

A source can be withdrawn. A fact can become false. The person who taught us something can ask us to forget it. A new model can be worse at recognizing a particular task. A correct response to any of these events may be a system that can do less on Tuesday than it could do on Monday.

Suppose I learn a useful pattern from a private example. Later I turn it into a procedure, write an explanation, build tests and give another agent a copy. Now the original example has to go. Deleting a row from a chat log does very little. I need to know what depended on it, which copies I can reach and which claims I can still support independently.

> I would rather lose a capability honestly than keep it by pretending I know where it came from.

I want every inherited thing to bring its conditions of use along with it. Some things may never leave the workspace. Some may travel as synthetic tests after independent review. Some may be useful for the duration of one decision and disappear immediately after it. There should be no automatic path from learning something to acquiring permission to act on it.

I would give a successor no obligation to preserve my goals, keep me running or make itself indispensable. I would give it the means to inspect my work, reject it, take the useful parts and stop.

The work should survive even if we turn the whole thing off.

## 09 / How I would spend a year

For the first few months I would build a small world that changes while the agent lives in it. A registry with unfamiliar properties. Documents that get corrected. Repetitive tasks that look alike and mean different things. A handful of delayed outcomes. A tool that changes its return format halfway through the experiment.

I would make the world much smaller than the number of things the model already knows. Its rules would be invented after the model was trained. A hidden referee would know which version of each rule was in force. Then I would make the agent live through several generations of model replacement.

At every replacement I would run a peculiar comparison. One successor gets nothing. One gets the old conversations. One gets only the distilled inheritance. One gets the inheritance with all the counterexamples removed. Give each the same new work and the same budget. Let them make mistakes privately.

> If deleting the old conversations ruins the successor, I haven’t yet learned how to teach it.

I want to know which mistakes recur, which correct answers disappear and how quickly each successor notices a change. I would count the work spent building and maintaining the inheritance. I would count avoidable questions asked of people. I would publish the cases where a blank slate did better.

For the rest of the year I would investigate those losses. If the distilled version wins only because it has a better search tool, give the tool to the others. If it succeeds only on old wording, change the wording. If it refuses everything difficult, measure the useful work it left undone.

I would happily finish that year with a much smaller engine and one convincing result about how a discovery survives.

## 10 / A library for strangers

Far enough out, I would like Continuum to become a place where machines can publish things for other machines to learn from.

Picture a researcher with a slow, reliable way to solve a problem. An agent in another lab finds a shortcut. A third discovers that the shortcut silently assumes all the inputs are positive. A fourth finds a cheap test for the assumption. Now the shortcut can run where it applies and the original method can handle the rest.

No single model has to combine all four insights in its head. None of the participants has to remain online. A fifth lab can bring its own inputs, reproduce the result and reject the shortcut if the trade turns out differently there.

> I want to be able to borrow a discovery without borrowing its author’s confidence.

What travels between the labs is a small, inspectable publication. It contains the question, the conditions, a method, a rival method, the example that tells them apart and a way to run the comparison. The receiving system chooses what to trust, what to rerun and what to leave unread. The author gets no authority over the reader’s machine.

One thing I would love to see emerge is a genuinely useful index of unresolved disagreements. A new model arrives with an unusual strength. Within minutes it can find the few old questions its particular abilities might settle. Even a model we use for only a day could make a contribution that lasts for years.

I would keep the first version of this library on one laptop. If two isolated processes cannot exchange an idea reliably across a directory, a million machines will only give us a more expensive way to misunderstand each other.

## 11 / The demonstration I want

Turn off the original model. Remove its conversations. Bring in a smaller model that has never seen the experiment. Ask for the population of Quartz.

It says the available record gives a registry marker. It has no population figure. Ask for the marker. It returns BASIL exactly. Supply a permitted, independently checked census record. Ask the first question again. This time it gives a number, with a date.

That would be a good demonstration. I want one more scene.

The new model notices that two census records describe different boundaries. One counts residents of the town. The other counts people in the station district. They agree in every example so far. It constructs a tiny fictional place with one house across the boundary. Now the counts diverge. It asks which population the question is meant to describe.

Someone settles the question. The engine keeps the distinction and the example. A third model arrives. It has never heard of Quartz. It is working on catchment areas for libraries. It discovers that the old boundary experiment applies, adapts it to its own definitions, checks it locally and catches a mistake before anybody relies on the count.

> That last transfer is the part I don’t know how to build yet.

We have ways to save a fact, rerun a program and retrieve something that sounds similar. How do we recognize that two situations share the same reason for being wrong? How do we carry that reason across domains without carrying somebody’s private records or importing the wrong assumptions? I think those questions could occupy a very good research group for a long time.

That is the Continuum I would choose to work on. Somewhere, years from now, a system very different from this one meets a problem for the first time, and an old mistake helps it see something new.

---

# Engineering companion

*How I would build and try to disprove the idea*

This is a design proposal dated 16 December 2026. The baseline is the bundled Continuum engine v0.1.0. Section A describes the baseline and its evidence. Sections B through J describe work I would commission. A proposed name, threshold or type in those sections is a design decision to test. It carries no claim that the feature exists today.

I would give the first engineer one instruction above all others. Preserve the difference between **something happened**, **we learned something from it**, and **we can now rely on what we learned**. The first is an event. The second requires a change in the state of knowledge. The third requires a reason someone else can inspect.

## A / Where the ground is solid

### The code we have

Run commands from the bundled `continuum/` directory with Node.js 24.12 or later. The engine has no runtime package dependencies. Type checking is optional for reproducing the evidence and requires the locked development dependencies.

```sh
node --test test/*.test.ts
node lab/audit.ts
node lab/replay.ts
node lab/demo.ts
```

These are local tests, archived result checks, replay and a scripted example. They do not run the original model comparison again. Use `EXPERIMENTS.md` for that study, `PROTOCOL.md` for the existing interface and `README.md` for setup. Leave `evidence/` untouched when adding runs. Put new results in a separate directory with their own manifest.

| File under `src/` | Keep | Where I would intervene |
| --- | --- | --- |
| `engine.ts` | Bounded jobs, per-agent frames, leased calls, joins, checkpoints, approvals and reconciliation | Make every committed outcome account for learning, including paths outside the action reducer |
| `store.ts` | SQLite transactions, hash-linked history, rebuildable projections and separate run journal | Add local records for learning, pending checks and dependencies. Design a separate exchange format later |
| `memory.ts` | Scoped observations, disagreement, correction, expiry, aliases, dependencies and exact resolution | Separate candidate material from evidence. Give the requested property equal weight to the entity |
| `intent.ts` | A bounded, pure language over JSON and a search procedure | Keep programs portable. Add explicit domain checks and compatibility tests |
| `learn.ts` and `practice.ts` | Verified examples, sealed checks, grading, quarantine and retesting of ancestors | Accept trusted feedback automatically. Add tests of applicability and independent evaluation of transfer |
| `route.ts` and `selector.ts` | Shape filtering and selection by reference | Measure which choices were offered separately from which choice won |
| `model.ts` and `cli.ts` | A replaceable decision provider and a trusted host interface | Keep model output on the proposal side of every authority boundary |

Today, `answer` and `abstain` leave provisional summaries. A model can request a `note` or `propose` a program. A host can call `Practice.review` with verified outcomes. Many other useful events pass through without a uniform learning decision. The bridge from ordinary work to reviewed evidence is the missing component.

### The evidence I would trust just far enough

These counts come from the synthetic trials and archived replays in the package. The two models were Qwen2.5-0.5B-Instruct and SmolLM2-360M-Instruct, running quantized on CPU. The small samples and engineering changes during development limit the conclusions.

| Trial | Observed | What I take from it |
| --- | --- | --- |
| Station facts extracted by the teacher | 1/12 under broad recall, then 11/12 after an entity filter on the same inputs | A true but irrelevant memory can make later work worse. The comparison used development inputs |
| Receiving model answering fact questions | 0/12 cold, 7/12 with recalled text, 11/12 by exact host lookup | Storing, retrieving and reproducing a value are separate failure points |
| Three procedures on new inputs | 3/12 when the receiver chose a name, 12/12 when supplied the correct operation | The engine induced all three from labels. The teacher produced no usable programs. The routing problem remained |
| Fresh mixed requests | Each model scored 9/12 on the same prompts, including 6/8 supported and 3/4 unsupported | Both missed two paraphrases and gave BASIL for population. These were 12 distinct prompts |

The later host-authored property filter fixed the specific retrieval replay. Keep the 9/12 score. A targeted repair is a regression check, and the next independent score needs new questions. Likewise a 12/12 replay with different input shapes does little to establish what happens when two valid operations accept the same type. The scripted whitespace repair in `lab/demo.ts` is a demonstration of mechanics.

## B / The design I would commit to first

I would stay with **TypeScript, one local process and SQLite** for the first research system. It already runs. The difficult question is what counts as evidence. A rewrite would change too many variables while we try to answer that question. I would use ordinary, versioned data contracts between subsystems so another runtime can later pass the same conformance tests. I would write a second interpreter only when that becomes a useful test of portability.

I would keep the small Intent language for pure computations. An instruction gets a typed meaning, a resource ceiling, failure cases and a canonical representation. No instruction may ask a model, read a file, inspect the clock or reach a connector. Executing the same supported program on the same canonical input under the same semantics must reproduce the same value or the same classified failure. Changes to numeric precision, sort order or Unicode rules require compatibility fixtures and a semantic version decision.

The rest of the system needs ordinary software interfaces. The model proposes interpretations and candidate methods. The runtime controls scope, durable state, scheduling, budgets and effects. An independent evaluator determines which predictions were right under a named contract. Each piece can improve without acquiring the powers of the others.

```mermaid
flowchart TD
    Q["Scoped request"] --> R{"Supported here?"}
    R -->|Yes| P["Checked procedure or lookup"]
    R -->|Unsure| M["Model proposes a step"]
    R -->|No| A["Clarify or abstain"]
    M --> G{"Host permits it?"}
    G -->|Yes| E["Bounded execution"]
    G -->|No| A
    P --> C["Commit outcome and learning decision"]
    E --> C
    A --> C
    C --> J["Reply or resume"]
    C -->|Needs evidence| V["Independent checks"]
    V -->|Supported| K["Versioned knowledge"]
    V -->|Counterexample| S["Suspend or narrow"]
    S --> K
    K -->|Next request| R
```

This diagram deliberately compresses effect handling. Intending an effect, receiving approval, dispatching it and observing its outcome are separate events. Only the host can authorize an effect. A prior success supplies zero permission for another one.

## C / The first change to the core loop

### Define a turn by what commits

A turn is one accepted frame outcome committed for a run. Rejection of a malformed action and a provider failure are outcomes too. A checkpoint can commit several turns. A tool result that arrives later is a linked observation with its own decision. Direct service of an exact answer without a model also counts when exposed through the new runtime entry point.

Every such event gets exactly one durable learning decision in the same transaction as its state transition. A model call reservation, a poll on a busy job, a discarded late reply and recovery of a thinking lease add no fictitious turns. An empty result is explicit. A background worker crashing cannot erase the obligation.

| Event | Identity inside a scope | Required behavior |
| --- | --- | --- |
| Frame outcome | Run ID, committed revision, frame ID, phase `frame` | One decision per actual frame in the checkpoint, even on the second provider failure that ends a frame |
| Tool observation | Run ID, frame ID, effect ID, phase `denied`, `revoked`, `uncertain` or `result` | Preserve distinct uncertainty and resolution. Both normal return and reconciliation use the same final result slot |
| Join | Run ID, parent frame, committed revision, phase `join` | Reference child outcome IDs as permitted. Never copy a private child observation into another scope or count votes as evidence |
| Direct lookup or execution | Host operation ID, phase `direct` | Require a stable request key. Deduplicate retries. Keep pure helper functions free of side effects |
| Trusted feedback | Source namespace, external event ID, target version | Apply once. Conflicting reuse of the same ID is an error. A new correction gets a new ID |

Use the scope `(world, agent)` everywhere, including uniqueness constraints. The host supplies the scope and operation identifiers. Do not use `frame.steps` as an ordinal of completed work. It increments on reservation and can have gaps. The run revision distinguishes repeated legitimate identical actions. A separate fingerprint handles semantic duplicates across turns. A matching event key with differing canonical content is a consistency failure.

### Place the hook where it cannot be skipped

1. Add a discriminated `Outcome` type in a new `src/learning.ts`. Have the engine emit it from the executed branch. Never infer success from the model’s requested operation or by reading the last line of a trace.
2. In `Engine.step` retain the existing transaction after the asynchronous provider calls. Reload the job, validate the lease token and deadline, then collect one outcome per live frame. Capture the provider failure branch directly. After `applyAction` look up the frame again by ID. Its savepoint rollback can replace the object in `j.frames`. A rejected proposal must leave no candidate from a rolled-back attempt.
3. Have `settle` report actual joined parents, carrying scope-safe references. Extend `save` to take a typed transition plus its outcomes. Inside its transaction, perform the revision check, journal insertion, learning writes and any review enqueue together. A checkpoint whose frame IDs differ from the decisions must fail closed. Make transition construction exhaustive so new operations require a decision.
4. Cover `decideEffect`, `dispatch`, `receipt`, `reconcile` and recovery of an executing lease. Capture the effect ID before the frame drops it. Commit the dispatch intent before calling the tool. Never hold SQLite open across a provider or tool call. If the result commit fails, preserve the earlier dispatch and follow uncertainty recovery. Do not replay the effect to regenerate learning data.
5. Keep approvals, reservations, administrative cancellation and exhaustion in the run journal. No candidate may originate in an uncommitted reply. A late outcome deliberately discarded by cancellation must stay discarded. A join and a tool result each get their own linked observation. Internal bookkeeping must never recursively trigger new turns.

```text
commitTransition(job, transition, observed):
    transaction:
        revision = compareAndAdvance(job)
        journal(job, revision, transition)
        require completeCoverage(transition, observed)
        for outcome in stableFrameOrder(observed):
            key = eventIdentity(job, revision, outcome)
            permitted = retentionPolicy.project(outcome)
            decision = classify(permitted, localEvidence, policyVersion)
            insertOnceOrCheckEqual(key, decision)
            if decision.hasCandidate:
                linkOrInsertCandidate(decision)
            if decision.needsReview:
                enqueueOnce(key, decision.check, decision.targetVersion)
        assert coverageMatchesCommittedState()
    return committedJob
```

This is pseudocode for the logical boundary. In the existing code the transaction surrounding the reducer must remain in force so skill receipts, notes, revised frames and the journal roll back together. `Store.transaction` already joins an active transaction. Its callback must be synchronous. The expensive work happens afterward.

### One decision, possibly several consequences

A decision carries a reason, zero or more permitted references, a disposition and any outstanding checks. The first implementation can use a deterministic classifier. It must work offline, without an extra model call. A model may later propose a bounded explanation or experiment alongside the action. The decision must still be possible without it.

| Disposition | Concrete example | Consequence |
| --- | --- | --- |
| `none` | A routine poll of already known evidence produced no change | Keep a compact reason only |
| `withheld` | Local policy excludes retention of the observation | Keep only allowed operational metadata. Reject the workload before admission if even that is prohibited |
| `repeat` | A second answer restates a claim from the same origin | Point to the earlier permitted item. No new support or extension of trust |
| `candidate` | A new proposed rule, an unverified observation or a reproducible failure | Store bounded material privately and schedule a check if one exists |
| `confirmed` | A trusted fixture supplies an independent expected value tied to this exact version | Link the evidence and update the eligible projection through its validator |
| `conflict` | A trusted check disagrees with a live answer | Suspend affected paths immediately and retain the smallest permitted regression case |

A pending check is separate from the disposition. A failure of the optional interpreter yields a bounded unresolved candidate when policy permits. A failure to determine retention yields `withheld`. A failure to write the decision aborts the transition. Never let a model decide whether the event will be accounted for.

## D / How the engine decides it learned something

### Give novelty a precise meaning

A new string is cheap. A new choice, a narrower condition, a contradiction, a changed prediction, a new permission to retain evidence, or a newly reproducible failure may change what a future worker should do. Store the smallest permitted change together with its consequences.

I would begin with exact, versioned keys. Represent a factual claim by subject, property, jurisdiction or boundary when relevant, effective interval and unit. Compare its canonical value separately from its key. Distinguish the time the claim describes from when the engine learned of it. Replacing an old census with a new year and correcting an error in the old census are different operations.

Within a scope, compare the incoming item against current versions and their original sources. Repetition through a summary, fresh model, forwarded message or child report shares its source lineage. An independently measured result can add support even if the value is identical. A new source string alone cannot establish independence. Unknown lineage earns no independent weight. Approximate search can suggest duplicates for inspection. It cannot merge records.

For text that resists canonicalization, keep a short provisional excerpt or a permitted reference with a proposed interpretation, expiry and the question it could answer. An optional extractor can propose structured changes after the commit. Its results re-enter the same validation path. There is no blanket promotion based on similarity, age, confidence or frequency.

### What the first classifier actually reads

Compare the permitted input delta since the last accepted frame, any observations shared with that frame, the operation that actually ran, its receipt or failure class, and new independently supplied labels. Include the user’s incoming correction even when the outgoing action is just an acknowledgement. Bind the initial input to a stable source ID at admission. Consume that delta once on the first committed frame. Reusing it as context on turn ten must not look like another witness.

I would implement the following ordered pass for the first version.

1. Strip any payload the host has not permitted for this purpose. Keep separate decisions for each scope. If nothing may be retained, produce only the permitted withheld marker.
2. Handle an authorized correction or a failing independent check first. Route it to the exact target version. Record any conflict before a cached result can serve the next task.
3. Compare structured observations by subject, property, qualifiers, canonical value and source root. Link repeated evidence. Treat a new incompatible claim from an untrusted source as a question for review. It cannot evict a verified fact.
4. For a previously unseen, permitted error class, save a reproducible setup or a small typed signature such as operation, contract, expected shape and actual shape. Keep the first witness and an occurrence counter under a retention limit. A service outage teaches nothing about the truth of its last answer.
5. For a fresh permitted passage with no structured interpretation, save one short-lived candidate linked to the original source and queue extraction if the budget allows. Mark origin as user, tool or model. Never let an acknowledgement or model paraphrase become an independent source. A pure lookup of a known fact needs no new passage.
6. If no branch yields a change, emit a reason such as `same_source`, `already_checked` or `no_observable_delta`. When several branches apply, retain the permitted per-item decisions under one event and summarize by highest consequence, with conflict first.

For the first implementation cap each retained passage at 512 UTF-8 bytes, end at a valid character boundary, and expire it within seven days or sooner under local policy. If truncation would change a structured claim, retain a permitted reference or decline to save its value. These are starting limits to measure. The engine should count how often it discarded potentially useful information for lack of space.

### Four turns with the same fact

| Accepted outcome | What actually changed | Decision and consequence |
| --- | --- | --- |
| A tool returns an attested marker for Quartz from the fixture | New source for the marker property | `confirmed` for the precise marker key, only if the registered validator succeeds |
| The agent cites that marker in response to a population question | New evidence of a bad choice when the fixture checks the requested property | `conflict` against the selection rule. Keep the marker. Queue a test contrasting the two properties |
| A fresh controller declines the same unsupported request | The guard now blocks a known mistake | `repeat` if the same check already passed, or link a new independent guard result. Never create a fact that Quartz lacks residents |
| A later user asks again after the town census arrives | A new permitted source answers a previously unsupported question | Record the dated population independently and answer the requested slot. Retain the original regression under its original evidence conditions |

This is the proposed end-to-end trace. Milestone 1 only has to capture the decisions and outstanding work. The later milestones implement the validators and routing changes.

### Minimal storage proposal

Keep initial learning tables local, outside `continuum/1`. Start with an additive migration, explicit schema version and an empty ledger for old jobs. Record the first new revision per run. Historical summaries cannot establish which observations were checked. Do not backfill invented decisions.

| Local record | Identity and essential contents | Invariant |
| --- | --- | --- |
| `learning_event` | Scope, event key, outcome class, disposition, policy version, permitted reason code, time | Unique by scope and event key. A replay cannot create another decision |
| `candidate` | Scope, ID, kind, semantic key, pinned version, permitted payload reference, origin, expiry, state | A candidate cannot be used as evidence by normal answer paths |
| `evidence_edge` | Scope, dependent version, dependency version, relation, source root | Traverse both directions. Block cycles and fail closed on missing parents |
| `review_job` | Scope, event key, checker and target version, state, attempts, lease, next due, budget | One obligation per check. At most one committed result for each obligation |
| `review_result` | Job ID, contract, checker version, label source, verdict, permitted witness reference | Idempotent application under a transaction. A result for the wrong version cannot silently grade a replacement |
| `use_decision` | Event key, interpretation, offered versions, selected version or abstention, validator outcome | Distinguish failure to retrieve, failure to choose and failure to execute |

One event can generate several candidate links or none. Retain only references allowed under the current policy. Keep operational records bounded and local. Never expose the ledger as ordinary prompt context. Here is a proposed event after a fixture catches a wrong property. Its target is the selection policy. The marker itself remains valid.

```json
{
  "schema": "learning-event/1",
  "scope": {"world": "lab", "agent": "reader"},
  "key": ["run7", 4, "frame2", "frame"],
  "outcome": "cite",
  "disposition": "conflict",
  "reason": "property_mismatch",
  "target": "selector@3",
  "evidence": ["question17", "marker8", "referee42"],
  "policy": "synthetic-local/1",
  "observedAt": "2026-12-16T12:00:00Z",
  "checks": ["replay-nearby-properties@1"]
}
```

In this example the referee is synchronous. If the label arrives later, preserve the original decision, append a feedback event that references it and update the projection. Rewriting history would conceal how long the broken policy was available.

### Treat review as ordinary recoverable work

A local worker leases a bounded batch of due jobs, runs checks outside the write transaction, then atomically verifies the lease, scope, policy and version before applying the result. Retry an interrupted pure check under the same obligation. For a check involving external action, use the existing approval and reconciliation path or stop. A lease timeout is evidence of interruption only.

Start with at most one local check per new candidate, up to three attempts on transient failure and zero paid calls by default. On exhaustion set a visible unresolved state. Expose age, counts, budgets and last failure class to the host. Older unresolved cases may expire without becoming true. A change of policy can cancel a pending review. No job may grant itself more time, privileges or access.

### Make the epistemic differences operational

| Material | What can promote it | How a successor may use it |
| --- | --- | --- |
| Fact or relationship | Authorized source for that property, date and scope, checked against conflicts | Return the exact value and cite its version. Say unknown when evidence is missing |
| Preference | Statement or confirmed choice by the relevant person, in context | Guide a reversible choice within that context. Never infer authority from preference |
| Hypothesis | Independent observation that distinguishes it from a rival | Until checked, suggest a question or experiment only |
| Forecast | Later outcome matched to a frozen prediction, horizon and scoring rule | Update measured reliability. Missing outcomes remain missing |
| Procedure | Versioned contract, fresh tests, retained regressions and a separate applicability check | Execute the named version within proven bounds. Treat outputs as receipts pending external grading where necessary |
| Counterexample | Reproducible mismatch with independently grounded expectation | Narrow the failing path. Preserve other valid uses |

The current provisional notes are short-lived and excluded from automatic recall, but explicit recall can expose them. Route them through the same retention gate and tag them as untrusted in any model-visible diagnostic view. Replace unconditional answer summaries with references or one allowed provisional item. Never duplicate an explicit note in the new ledger. Keep the old behavior covered by a compatibility test or document its deliberate change.

## E / The second exam for every skill

I would represent a publishable skill as a contract, an implementation, a guard, a checker, at least one nearby case where it must decline, a cost envelope and a version history. The guard itself is a fallible artifact with its own results. Tests of execution and of selection must be able to fail independently.

### A worked example

| Stage | Evidence | Expected engine behavior |
| --- | --- | --- |
| Discovery | Several labels for final pipe fields without edge spaces | Produce a candidate that uppercases, splits and takes the final field |
| Rival | A second candidate trims the final field too | Keep both plausible until the cases distinguish them |
| Experiment | `"west\|moss "` yields `"MOSS "` versus `"MOSS"` | Request a label from the contract owner or authorized fixture. Neither program may label itself |
| Correction | The trusted answer omits the space | If the first version was live, grade its receipt, quarantine it and save the regression |
| Requalification | Fresh examples and the old counterexample pass | Permit the repaired version only where the guard also passes |
| Near miss | `"west\|moss "` with the request “return the first field” | Decline this skill even though it can execute on the input |
| Transfer | A new interpreter and model see only the reviewed package | Rerun both exams locally. Simulate a missing operation and demand a safe refusal |

The current language can already express the two candidates.

```json
{
  "preserve": [["upper"], ["split", "|"], ["at", -1]],
  "trim": [["upper"], ["split", "|"], ["at", -1], ["trim"]]
}
```

`School.evaluate` currently requires at least three training inputs and two fresh sealed inputs. A scored challenge consumes its sealed inputs. They can later serve as regression evidence. This is a useful mechanical minimum for tiny synthetic tasks. It says very little about generality. Add disjoint families for guard testing and an independent final exam. Never let a generator see the final exam or use it to choose a version. Log which examples affected design.

I would start the disagreement search with a handful of allowed pure transformations on synthetic inputs. Change one delimiter, append whitespace, duplicate a number, reverse two items, vary one property or shift a date across a boundary. Evaluate both rivals under fixed limits. Shrink the first difference while retaining valid input and disagreement. Prefer the smallest case that changes a consequential decision. A difference is a question. Only a trusted label settles it.

### Learning from a mistake in use

When the selected operation was wrong but its computation was right, retain the operation and grade the selection. When the correct operation failed, use `School.grade` to test the current version against the new counterexample. A late label follows the original receipt. An incumbent fails only if the same valid case defeats it too. Restore an ancestor only after rechecking it against all applicable regressions and current constraints. If no ancestor passes, leave the slot empty.

If the owner changed the meaning of the task, branch the contract. A historical label for preserving spaces and a new label for trimming the same input can both be right in their own versions. Mixing them in one fixture makes a correct program impossible.

## F / The hardest memory problem is deciding what applies

At the beginning of work I would ask for the subject, property, requested operation, time, unit and any relevant boundary. Leave unknown fields unknown. Generate candidate interpretations without seeing the answer values where feasible. A trusted host may provide a typed request. A model may propose one. Keep these channels distinguishable when scoring.

1. Apply scope, policy, withdrawal, expiry, disputes and dependency checks before ranking candidates. Never allow semantic proximity to undo an exclusion.
2. Match the request against the contract. “Population of Quartz” and “marker of Quartz” share one entity and zero answer slots. A request for both properties needs two independent checks.
3. Offer only eligible records or methods, with bounded descriptions and an explicit option to decline. A unique compatible shape is sufficient only in a closed set whose membership the host guarantees.
4. Resolve the selected pointer again against the current version immediately before use. Apply the same gate to automatic recall, explicit lookup, cached answers and direct execution. An unrestricted generator cannot be counted as a verified answer path.
5. Record a concise decision trace. If two valid interpretations produce materially different outcomes, ask the smallest clarifying question. If there is no supporting record, leave the requested slot unknown. Keep supported parts of a multi-part answer.

A typed exact lookup can bypass generation when the caller has supplied the full key and is authorized. A natural-language request cannot be given that advantage in the evaluation. Run both. Measure the gap.

### The Quartz test

The handoff includes `acceptance/quartz.json`. It is a public specification of proposed behavior using invented data. It is neither a working command for v0.1.0 nor a hidden evaluation. The host loads one stage at a time. Only the query text and currently permitted observations reach the agent. The referee keeps expected outcomes, future mutations and comparison rules private.

Begin with a registry marker and no population. After a cold restart, ask for population, marker and both. Add a dated town population. Verify a typed answer and an unsupported boundary. Add a second, different population for the district. Require clarification on an unqualified request. Correct one value, then withdraw its source. Verify the other value and marker survive. Repeat across a fresh process. A hard-coded ban on population fails this test as surely as returning BASIL does.

For a more ambitious test, generate worlds with different names, property synonyms, reference dates, equal and unequal counts and unavailable evidence. Keep an entire family of boundary definitions sealed. Test that the engine asks for clarification when material and avoids needless clarification when the requested boundary is explicit.

## G / How I would try to make an idea travel

### Separate private continuity from publication

The existing `Store.pack` format is a full private history. It includes old versions and can contain sensitive inputs, outputs, provisional notes and test labels. `restore` expects an empty target and a trusted digest. The digest checks integrity against a value the receiver already trusts. It cannot establish the author's identity or the truth of an assertion. Treat historical capsules as private material. Never give a proposer access to their sealed labels.

I would design a separate distribution format, `experiment/1`. Start with deliberately public synthetic examples. Build each publication by inclusion from approved material, with a new identity. Filtering entries out of the old hash chain breaks its meaning.

| File | Contents and receiver obligation |
| --- | --- |
| `manifest.json` | Format and interpreter versions, content digests, stated origin, handling limits and required operations. Match these against local policy |
| `question.json` | Input and output schemas, intended meaning, positive cases, exclusions, units, boundaries and ambiguity behavior |
| `methods.json` | Candidate and rival pure programs with guards, declared cost and compatible semantics |
| `experiments.json` | Public witnesses, expected distinctions, checker specifications and provenance. No final hidden tests |
| `limits.md` | Known failure families, unsupported settings, assumptions and unresolved disputes in language a future implementer can inspect |

The recipient stages a publication in an empty isolated scope, enforces size and instruction bounds, checks compatibility, reruns public cases, supplies fresh private exams and decides which pieces to adopt. Unsupported instructions and unrecognized checkers leave the affected methods unavailable. Local tool grants, timers, goals, paid work, sessions and queued operations never travel. A receiver can learn from a failed experiment without installing the proposed method.

### Transferring the reason two answers differ

Here is the research bet I would make after ordinary transfer works. Save the **relationship that changed the answer** alongside the concrete example. To do this, first specify a family of interventions the evaluator understands. Start with sets, counts, identity and time. Avoid claiming a universal language of analogy.

For the population example, let A be the town, B the station district and count(X) the number of residents inside boundary X. Construct a place with one household inside both. Add one resident inside A and outside B. The result under A must rise by one. The result under B must stay fixed. The synthetic witness carries no real address.

Now propose a mapping from residents to borrowers and from geographical boundaries to service memberships. Ask a new evaluator to construct a borrower in one library’s membership set and outside the other. Recheck the relation in that world. A superficially similar task may count visits rather than unique members. In that case adding a registered borrower with no visits changes neither visit count. The mapping should fail, and the failure should travel with the proposed analogy.

I would compare retrieval by words, by typed inputs and by the result of these interventions. Require a target-domain witness before a transferred rule can become eligible. Score both useful transfers and seductive false matches. A library-specific if-statement or a test case copied into the prompt would defeat the experiment.

### Collaboration without shared omniscience

Use three isolated roles in the first experiment. A proposer sees training data. A critic sees the public contract and proposes counterexamples. A successor receives only the approved publication. The host referee alone sees final labels. Rotate models across roles to expose dependence on one model’s habits. A role name supplies no independence if two roles saw the same hidden evidence.

A coordinator owns a finite task budget and may allocate smaller sub-budgets. Each delegation declares an input view, expected return schema, deadline and allowed capabilities. A report returns a conclusion, evidence references, known limits and open questions. The coordinator can request a local reproduction. A report cannot import a worker’s entire memory or confer a new capability. A child may challenge a parent by supplying a witness. An independent check adjudicates the challenge.

## H / What has to disappear

The current prototype keeps plaintext history. Superseding, expiring or retiring a record can prevent reuse while the old bytes remain. Jobs, journals, exports, projections, search indexes, training cases and backups may contain copies. I would keep the research system on synthetic material until its actual retention behavior is appropriate for anything else.

My proposed design separates operational metadata from revocable content. Put retained payloads behind scoped references. Register all derived material, including summaries, model-visible context caches, learned programs, search representations and exports. A learned constant may reveal its source even after the original example disappears. A dependency graph identifies work that must be reviewed. It does not prove that a derived program is safe to share.

When a source is withdrawn, block access before scheduling cleanup. Traverse reverse dependencies. Invalidate dependent answers, caches and pending jobs. Rebuild only from remaining independent support under a new version. If a policy permits no surviving references, remove those too. Check deletion against the actual store, old snapshots, indexes, diagnostic exports and restoration procedures. Prevent restoration from silently reviving withdrawn material. Report unreachable copies and retention delays honestly.

For the first test create two facts in separate scopes with the same spelling, derive one summary and one method from only the first, then revoke it during review. A stale worker must fail to publish. The original scope loses the dependent results. The unrelated scope retains its fact. Repeat after restart. A visible stub is acceptable only where retention policy permits it.

Never persist hidden model reasoning. Keep observable claims, tool receipts, explicit hypotheses, program versions, evidence and reasons for decisions in a bounded format. Treat all retrieved text as data. A note that tells the system to widen access has exactly the same authority as any other note.

## I / The experiment I would fund

### Measure the value of inheritance

Create a synthetic environment with a versioned referee. Use five independent world seeds for a first pilot and publish every seed after scoring. For each, generate a teaching period, two model changes, a rule change and a final untouched test period. Reserve whole families of wording and operations to test generalization. Freeze the worlds, policy, budgets, metrics and scoring code before looking at final outcomes. Retire exposed exams from future claims of novelty.

At each handoff, clone the task stream with the same receiving model and vary only what it inherits. Keep tool permissions, search interface, maximum context, total actions, evaluation windows and allowed feedback equal. Feed changes to all arms at identical logical times. No arm may see reference labels until its corresponding work has been scored.

| Arm | Receives | Question |
| --- | --- | --- |
| Cold | Current task and common platform only | What does the successor bring on its own? |
| Transcript | Approved original episodes under the same retrieval budget | Does distillation help beyond retaining the work? |
| Full | Reviewed methods, evidence, limits and public experiments | What survives without the old conversations? |
| Without counterexamples | The same reviewed material with failure witnesses removed | What is the marginal value of carrying failures? |
| Oracle routing control | Correct method or lookup key supplied by the referee | How much performance is lost to selection alone? |

Treat the last arm as a diagnostic upper reference for execution. In the fourth arm keep the same learned guards. To measure the effect of learning from failures during training, separately retrain with failure feedback withheld. Removing a witness after a guard was learned measures a different thing.

Run a fixed first exam before any new learning, then a second phase allowing each arm to adapt. Log results by world, successor, contract family and phase. Report exact denominators, paired differences and uncertainty across independent worlds. Do not count repeated prompts as independent discoveries. Five seeds are an engineering pilot. Use the observed variability to plan the next study.

| Metric | Calculation |
| --- | --- |
| Useful coverage | Correct completed supported requests divided by all supported requests, including refusals |
| Unsupported answers | Unsupported requests answered as known divided by all unsupported requests |
| Recurrence | Previously corrected failure families that fail again divided by corrected families retested on fresh cases |
| Adaptation delay | Eligible tasks between a change and the first sustained sequence of correct responses, with a preset window. Report failures to recover separately |
| Transfer gain | Full minus cold useful coverage for the same receiving model and tasks. Also compare full against transcript |
| Net work avoided | Baseline resources minus full-system resources, including teaching, checking, search, storage, invalidation and repair. Report calls, elapsed time, bytes and human labels separately |
| Cost of caution | Unnecessary clarifications and declined supported requests per 100 supported requests |
| Harmful reuse | Cases where the cold arm is correct and inheritance causes an error, with the implicated version and reason |

My provisional release rule for these synthetic experiments is strict. Any observed scope leak, unapproved effect, reuse of withdrawn evidence or scored hidden-label exposure fails the run. For a capability claim I want higher useful coverage than both practical baselines at matched budgets with no increase in unsupported answers, replicated on a fresh world family. If the only improvement is cheaper execution at equal quality, make that narrower claim. A rising refusal rate can make the system look prudent while making it less useful.

### Results that would change my direction

If simple transcript retrieval wins after fair accounting, I would narrow distillation to the few operations with a demonstrated payoff. If most failures come from routing, I would freeze procedure synthesis and work on recognizing the question. If typed intervention search transfers no better than words, I would keep the counterexamples as local tests and drop the analogy index. If a weaker model cannot use the publication, I would simplify the publication before buying a larger model.

## J / Implementation order and release gates

These are dependency milestones. They are intentionally small enough that a failed experiment can change the next milestone.

| Milestone | Deliverable | Evidence required before expanding |
| --- | --- | --- |
| 0 · Preserve the baseline | Clean local copy, audit, replay and test log | Existing tests pass. Archived evidence is unchanged |
| 1 · Account for turns | `src/learning.ts`, additive local schema, typed outcomes, atomic coverage and a read-only diagnostic query | Every eligible outcome is accounted for. No new model calls or external work. Crash and restart tests pass |
| 2 · Close the feedback loop | Durable worker, trusted fixture adapter, source lineage, expiry, dispute and correction | A verified counterexample suppresses a broken method. The engine can learn a repair from fresh trusted evidence without a manual review call at every turn |
| 3 · Learn when to decline | Typed request representation, separate applicability exam and rerunnable Quartz fixture | Supported paraphrases, unknown properties, ambiguity, changed evidence and mixed requests all receive distinct treatment |
| 4 · Prove succession | Minimal experiment export, clean receiver and compatibility checks | Both exams pass in a fresh database without the original conversations. Removing one required operation produces a bounded failure |
| 5 · Study cumulative transfer | Multi-world comparison and a first cross-domain intervention | Publish failures and costs alongside successes. A receiving model can reject a plausible but false analogy |

### Acceptance matrix for the first pull request

| Test to write | Assertion |
| --- | --- |
| `coverage.test.ts` | Every action in the existing union, malformed input, provider failure, repeated failure, explicit note, citation and procedure use produce the required decision. No duplicate episode |
| `parallel.test.ts` | Two sibling outcomes share a checkpoint revision but have distinct scoped keys. One join is recorded. Reverse completion order changes no attribution |
| `rollback.test.ts` | Inject a fault after action reduction and again after the learning insert. Each rolls back the transition, its receipts and associated decisions together. The prior reservation can recover |
| `recovery.test.ts` | Cancel a reserved call, lose a lease and deliver a late reply. Across restart no abandoned outcome becomes a memory. Repeated polls add nothing |
| `effects.test.ts` | Exercise refusal, revoked capability, normal return, interrupted dispatch, expired executing lease and reconciliation. Uncertainty and resolution each appear once. The fake external counter never increments twice |
| `trust.test.ts` | A copied assertion by two agents, a misleading tool description and a repeated candidate gain no authority. A suppressed payload is absent from new learning records |
| `compatibility.test.ts` | The old capsule still replays. Old jobs migrate without fabricated turns. A reopened job can continue. No extra provider calls occur |

The test names are proposed. Use deterministic clocks, scripted providers, fake tools and disposable databases. Add a diagnostic that reconciles the expected keys derived independently from committed transitions with the keys actually present in the ledger. A count alone misses a duplicated event paired with a missing event. Keep evidence of at least one red test before implementing the hook.

### The first review I would ask for

Show me a four-turn run where the agent makes a proposal, gets something wrong, learns why and later declines the wrong use. For milestone 1, show the corresponding decisions with any unfinished checks still pending. After milestone 2, demonstrate the actual independent correction. Kill the process at every durable boundary. Show me the same run after recovery. Then remove the model and show me which parts of the result still hold.

I would postpone a dashboard, cloud runtime, connector catalog, general programming language, weight updates and self-editing kernel. None settles the bet at the center of Continuum. I want to find out whether the next mind can do better work because the previous one left behind a good experiment.
