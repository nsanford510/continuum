# Can a learned capability survive a change of model?

**Trial 01 · 16 December 2026 · Synthetic fixtures only**

The harness carried three small programs to a new runtime and reproduced all 12 expected procedure outputs when given the right program. The receiving model, choosing among the same three names without filtering, selected a program that produced the correct answer only three times. Correct execution, retrieval and choosing the right operation are separate measurements.

## Protocol

The teacher was [Qwen2.5-0.5B-Instruct, Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF). The receiver was [SmolLM2-360M-Instruct, Q8_0](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct-GGUF). Both ran through [llama.cpp build 13385](https://github.com/ggml-org/llama.cpp/releases/tag/b13385) on CPU. The scripts use one local server at a time, six threads, a 4,096-token context, temperature zero, seed 101 and a 120-token reply limit. The models are small, quantized and weak at structured generation. These results say little about frontier models.

The two stages used different model processes. The teacher database was closed, its history exported and a fresh database constructed from that history before the receiver ran. A separate offline replay imports the same record under a different world and actor. There was no weight update. Each task had a synthetic expected answer and exact-match scoring. A dedicated adapter constrained factual and numeric replies to a string-valued JSON field. Invalid responses and abstentions on answerable cases count as misses.

## 1. Remembering the wrong thing

The teacher extracted an uppercase marker from each of 12 fictional station records. A trusted fixture checked every extraction. Only correct answers became active facts. Unverified notes were excluded from automatic context.

- **First run, 1/12 verified.** Broad word overlap brought an earlier correct GLASS record into unrelated questions. The model continued to output GLASS. The first run also exposed a provider failure during a later arithmetic task. The saved first capsule covers the encoding phase, not a completed comparison.
- **Revised run, 11/12 verified.** Automatic context required the entity name or an alias. The teacher still dropped the first letter in UMBER. That answer never entered the trusted record set. The revised script treats exhausted model calls as abstentions.

The changed retrieval rule was developed on these inputs. This is an engineering comparison, not an independent randomized trial.

| How the receiver answered the same 12 questions | Exact results |
| --- | ---: |
| SmolLM with no verified records | 0/12 |
| SmolLM given automatically recalled text | 7/12 |
| Engine exact key lookup from the restored record | 11/12 |

Four present facts were lost in generation. Three answers were station names and one had the wrong case. Exact lookup returned unknown for the missing record. Accuracy cannot exceed the quality of the evidence supplied to this path.

## 2. Transferring procedures

Each of three contracts had four training examples, three private validation inputs and four further test inputs. The teacher was requested to propose a program. Its replies were individual answers rather than executable programs. **All three accepted programs came from bounded synthesis over the labelled examples.** The examples and target descriptions came from the experiment, independently of the models.

| Contract | Inferred Intent program | New inputs |
| --- | --- | ---: |
| Final pipe-delimited field in uppercase | `[["upper"],["split","\|"],["at",-1]]` | 4/4 |
| Sum of distinct numbers | `[["unique"],["sum"]]` | 4/4 |
| Sum the v fields of samples | `[["get","samples"],["map",[["get","v"]]],["sum"]]` | 4/4 |

| Execution path | Correct |
| --- | ---: |
| SmolLM given a task description | 0/12 |
| SmolLM given the description and training pairs | 0/12 |
| SmolLM chose a name from the three contracts or skip, engine executed | 3/12 |
| Correct contract supplied, engine executed | 12/12 |
| Later closed-set replay using input shape and executable compatibility | 12/12 |

These rows test different interventions. Routing used paraphrases and an enumerated response. Direct generation used the original task description. Shape-based routing was added after inspecting the model’s errors. The string, numeric array and nested object inputs made these particular contracts easy to separate. A fourth text procedure in replay creates an ambiguous match, which closed-set dispatch declines. Input shape alone does not establish intent.

## 3. References versus full actions

Two tiny models were each given three supported requests and, in the expanded run, two unsupported ones. The open controller had to emit JSON actions and return a final answer in up to four steps. It got zero of the initial six supported cases right. Failure modes included invalid output, exhausted budgets and unsupported operations. A selector controller instead received a bounded menu generated from eligible memories and procedures. The model returned an identifier, and the engine checked its eligibility again and returned a precise value.

On the expanded development cases, the open controller passed 3/10, including abstentions on unanswerable prompts. The first selector passed 5/10. Both models applied a text transformation to a translation request. Requiring the contract name or two informative overlapping description terms and changing the choice prompt improved the revised selector to 10/10. These were development prompts. The host can decline without calling the model when no choices remain.

## 4. Fresh probes after development

Both models saw the same 12 additional requests, using the original transferred capsule. They got the same nine right. This is 12 distinct prompts and 24 decisions.

| Result per model | Count |
| --- | ---: |
| Correct results on answerable prompts | 6/8 |
| Appropriate abstentions | 3/4 |
| Valid paraphrases declined | 2 |
| Unsupported question answered with an irrelevant fact | 1 |
| Total | **9/12** |

The lexical gate missed two paraphrases. When asked for the population of Quartz both models returned its marker BASIL. The value was stored accurately, but the requested property was wrong.

A later host-authored correction qualified each station record with appropriate property phrases. The separate qualification replay suppressed the population and height lookups and retained three legitimate marker or registry lookups. It tested retrieval alone. The original 9/12 score stands. The qualification rule can still miss synonyms and fail on questions mentioning more than one property.

## What can improve without editing code?

The interpreter can retain verified programs, reject worse candidates, monitor outcomes, quarantine a failed version, restore a tested ancestor and search for a repair when fresh labels arrive. Run `node lab/demo.ts` for an example where whitespace breaks a learned transformation and the next version adds a trim step. Corrections to facts, scope rules and retrieval feedback are portable. The initial retrieval fix and selector design were engineering changes made during this work. The models did not rewrite the engine.

These are small, deliberately simple tasks and one development sequence. They establish that exact learned operations can survive a handoff in this setup. They do not establish unbounded cumulative improvement, general transfer, safe autonomous deployment or superior intelligence.

## Evidence and reproduction

- `evidence/first-capsule.json` retains the initial encoding failure.
- `evidence/agent.json` is the original successful transfer. `evidence/qualified.json` is a separate post-trial revision with stricter retrieval.
- `evidence/trial.json` contains labels, proposals, program provenance, raw answers, new test inputs and results. `lab/audit.ts` recomputes counts and verifies both history links and replay outputs.
- `evidence/native-initial.json`, `native.json`, `select-initial.json` and `select.json` show controller decisions across development. `holdout.json` records the fresh probes.
- `node lab/qualify.ts` replays the property rule without changing the original capsule. Pass a path as the first argument to write a new revision.

For a new live run on Windows x64, execute these commands from the project directory. Download size is about 905 MB. Weights and inference executables are excluded from this distribution. Inspect the pinned URLs and checksums in `lab/fetch.mjs` before downloading.

```powershell
node lab/fetch.mjs .lab
Expand-Archive -LiteralPath .lab/llama.zip -DestinationPath .lab/llama
node lab/transfer.ts .lab .trial
node lab/replay.ts .trial
node lab/native.ts .lab .trial/native.json
node lab/native.ts .lab .trial/select.json --select
node lab/holdout.ts .lab .trial/holdout.json
```

On other platforms set `LLAMA_SERVER` to your own compatible llama-server binary. The download helper fetches weights on all platforms and the CPU binary archive only on Windows x64. The script verifies hashes for the weights before loading. Native and holdout scripts use the bundled original capsule so the controller comparison always starts with the same evidence. The transfer script generates a new capsule. IDs, timestamps, inference build and processor differences may change hashes or outcomes. The failed early implementations are recorded as traces. The shipped code runs the revised algorithm.
