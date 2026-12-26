# What the checks caught

These are **two original synthetic subtitle pairs with 44 review intervals**. They exercise a concrete editing task. There is no claim about accuracy on real production captions, human time savings, or the model in other settings.

## Protocol

[The plan and both answer keys](tests/PLAN.md) were committed at [f10b69f](https://github.com/Ynotfound/cueglass/commit/f10b69fc942245afd65b82771280016c60ed7c95) before the first model inference. The editing example was used during development. The action policy, deterministic checks and report were fixed at [6960522](https://github.com/Ynotfound/cueglass/commit/6960522384193f6fb543421282522ee5aab040e8) before running the camera example once. Both sets were written by the same AI assistant. The second example provides a small transfer check, without independent annotation or blinding.

A **reversal** asks a viewer to do the opposite thing. A **queue hit** means the system asked the editor to review an interval for any reason. A model abstention counts as a review request and earns no credit as an explicit reversal. The lexical baseline compares the presence of English and Chinese negation markers. It runs only on paired cues. Scores are calculated after inference from separate answer keys.

| Observed measure | Editing, 20 intervals | Camera, 24 intervals |
| --- | ---: | ---: |
| Model calls | 18 | 24 |
| True reversals found by marker mismatch | 1 of 4 | 2 of 8 |
| False reversal alerts from marker mismatch | 1 | 2 |
| True reversals found by Spark | 3 of 4 | 8 of 8 |
| False reversal alerts from Spark | 0 | 0 |
| Value or unit differences found | 5 of 5 | None present |
| Missing sides retained | 2 of 2 | None present |
| Ambiguous translations queued | 1 of 1 | 3 of 4 |
| High-risk intervals queued | 10 of 10 | 8 of 8 |
| Clean controls queued | 0 of 9 | 0 of 12 |
| Total review queue | 11 | 11 |

High risk is the union of a reversed instruction, a changed measurement and an unmatched cue. Editing interval 11 has two of these problems. Each interval counts once in the queue. The state check recovered editing interval 5 without changing the model prediction. The model missed camera interval 11 entirely, where “Check the second battery” became “检查一下。” Neither the baseline nor the unit checks can recover the missing object.

[Editing scores](demo/cut/scores.json) · [Camera scores](demo/camera/scores.json) · [Scoring code](tests/score.mjs)

## What changed during development

In the first editing pilot, raw values led Spark to mark three numeric-only changes as opposite actions. It also missed a mute toggle. For the next pilot we masked quantity spans with X for the semantic comparison, kept original tokens for arithmetic, and clarified the prompt with state and direction examples. The three numeric false alarms disappeared. Several things changed together, so there is no causal claim about any single change. The mute toggle was still missed. A separate, narrow preserve/remove wording check now queues it. The model output remains `same`.

### File-level failure test

The same verified editing run was copied into separate test directories. Only the CSV bytes were varied. The generic check inspects file validity and nonempty content. Our skill also knows the expected records.

| CSV copy | Built-in Harness check | Cueglass read-back |
| --- | --- | --- |
| Empty | Rejected | Rejected |
| Header only | Accepted | Rejected |
| Last interval missing | Accepted | Rejected |
| Original | Accepted | Accepted |

[Results](demo/negative-checks.json) · [Reproduce the four variants](tests/challenge.mjs)

## Timing

The two recorded runs used an Intel Core i9-14900HX, Windows 11 x64 build 26300, 32 GB RAM, four CPU threads, no GPU offload, Node 24.15.0, Python 3.14.3, llama.cpp b13368 and official Q8_0 weights. [Runtime settings](SETUP.md#runtime) were fixed across both runs.

| Milliseconds | Editing | Camera |
| --- | ---: | ---: |
| Model check and service startup | 7,346 | 7,497 |
| Sum of local request times | 26,573 | 36,612 |
| Median request | 1,147.5 | 1,287 |
| Slowest request, including the first | 6,503 | 6,764 |
| Run start through output verification | 53,793 | 63,688 |

The host times each local gateway request through response parsing with a monotonic clock. Totals include fresh service startup, input copying and file verification. They exclude dependency installation and final packaging of the evidence page. Single runs on a shared laptop can vary. No remote inference was used.

## Remaining limitations

* Timestamp overlap joins cues when at least one fifth of the shorter interval overlaps. Weak overlap, long groups and many-to-many joins need manual review. A translation that drifts out of overlap cannot be reliably recovered.
* The classifier sees one group at a time. It cannot see the video, hear speech, inspect tone or restore missing context. A short misleading paraphrase may receive `same`.
* The unit list handles common Latin abbreviations, digits, Chinese units and a subset of equivalent quantities. Quantities are compared as a multiset. Swapped objects carrying the same values, decimal commas, Chinese number words and unsupported units may defeat this check.
* A saved receipt supports a local consistency check. The check makes no assertion about authorship or semantic correctness. Opening an untrusted checkout or HTML file is outside that check.
* Original captions, aligned text and results live together in the output folder. Keep private jobs local. Use a human reviewer before publishing instructions.
