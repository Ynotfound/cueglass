# Cueglass

**Catch a reversed instruction before it goes on screen.** Cueglass compares English and Chinese tutorial subtitles on a local machine. It lines up speech by time, asks Spark-X2.6 whether the actions agree, then checks numbers, units and missing cues independently.

[中文说明](README.zh-CN.md) · [Five-step walkthrough](WALKTHROUGH.md) · [Try the CSV](demo/cut/review.csv) · [Setup](SETUP.md) · [Results and failure cases](RESULTS.md)

![The editor at five seconds. Do not overwrite the original is translated as an instruction to overwrite it.](demo/images/04-review.jpg)

At **00:00:05**, “Do not overwrite the original” became “请覆盖原文件。” A viewer following the translation could lose the only copy. The review queue shows both lines at the same timecode. An editor can mark **Needs edit**, jump to the next open item, and copy the list of decisions for the person editing the SRT.

## Try it without a model

Download [the self-contained walkthrough](https://raw.githubusercontent.com/Ynotfound/cueglass/main/demo/cut/evidence.html) and open it locally in a browser. On GitHub you can also open [evidence.html](demo/cut/evidence.html) and use **Download raw file**. Use the five tabs to follow the selected interval. Choose **中文** to switch languages.

* **#02** shows a missing prohibition. Compare the original SRT, model response and the row delivered to the editor.
* **#05** shows an actual miss by Spark. The secondary wording check highlights *Leave* and *取消*.
* **#07** changes 500 ms into 500 seconds. **#06** correctly converts 1.5 seconds into 1500 ms. Select **All** to see unflagged intervals.
* **#14** and **#15** join split captions in either direction. **#17** and **#18** have only one track.

All example lines are original synthetic text. The demo reads its embedded records without a server. Decisions survive only while the tab remains open. Copy **Review notes** before closing. The source tracks stay unchanged.

## Run on your own files

Follow [SETUP.md](SETUP.md) for a pinned SparkACEHarness checkout, Python environment, llama.cpp and the official Spark Q8_0 GGUF. The command uses an **unused** output directory.

```sh
node cueglass.mjs run examples/cut.en.srt examples/cut.zh.srt out
node cueglass.mjs verify out
node tests/score.mjs out tests/cut.key.json
```

Only the last command needs a synthetic answer key. For a real pair, supply the two UTF-8 SRT files and skip scoring. The host checks the model digest and starts a temporary authenticated loopback server. It closes the server after the run.

| File in the run directory | What to inspect |
| --- | --- |
| `review.html` | Search, timecodes, paired wording and editor notes |
| `review.csv` | One record per interval, including unflagged rows and both source positions |
| `review.json` | Full cue groups, model labels and normalized measurements |
| `evidence.html` | Interactive walkthrough with the saved model responses and file checks |
| `aligned.json`, `spark.json`, `receipts.json` | Time alignment, per-pair output and digests from the Harness |
| `source.srt`, `target.srt`, `view.html` | Input copies and report template for verification |

**Keep private runs private.** The outputs contain text from the original subtitles. Do not share a run directory without permission. Cueglass sends no captions to a remote model. Review all consequential instructions against the video.

## What runs where

1. [The host](lib/harness.mjs) loads the [skill](skills/cueglass/SKILL.md) with the official SparkACEHarness catalog. File routing selects it. The unmodified structured executor requests reads, prepares the operation, checks inputs again and returns file receipts.
2. [The aligner](skills/cueglass/scripts/audit.py) groups overlapping cues. It preserves the original lines and masks measured values in a separate view for the model.
3. [The model step](lib/direction.mjs) sends just the two action strings through the Harness edge gateway to local Spark. A constrained JSON response proposes `same`, `opposite` or `unclear`. No model output is used as a command or a file path.
4. The skill compares exact decimal values, checks for a missing side or a state conflict, and builds the report. A missing or ambiguous side stays visible.
5. The built-in CSV check catches an empty file. The skill then reconstructs every row and checks the CSV, JSON, embedded page and coverage of both source tracks. [Failure tests](demo/negative-checks.json) include a missing final row that passed the generic check.

## Evidence and limits

On the 20-interval editing example, Spark detected 3 of 4 reversals. The complete queue included all 10 high-risk intervals and one ambiguous line. On a separate 24-interval camera example, Spark detected 8 of 8 reversals and missed one of the four incomplete translations. These are small authored examples. [The report](RESULTS.md) includes the baseline, time measurements, false alarms and limitations.

Made for [HER Hack-Astron #10](https://github.com/XHToken/spark-ace-harness/issues/7). Individual entry by [Ynotfound](https://github.com/Ynotfound). The entrant selected an AI open-source project and approved the task, local run and publication. OpenAI Codex designed and implemented Cueglass, authored the synthetic cases, ran the checks and prepared the documentation and screenshots. Spark-X2.6 performed the local subtitle comparison. See [dependencies and attribution](SETUP.md#attribution).

[MIT](LICENSE) for the original project files. External models and runtimes retain their own licenses.
