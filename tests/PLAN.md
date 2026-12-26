# What counts as a useful result

Written before the first Spark inference for this project. All lines were invented for this check. The intended user edits Chinese subtitles for an English video tutorial. A high-risk translation can tell a viewer to overwrite the only copy of a file. A reviewer should be able to jump straight to that interval, see the exact words, and make a decision without uploading either track.

## Acceptance run

Use `examples/cut.en.srt` and `examples/cut.zh.srt`. Timestamps, not SRT indices, define the pairs. Find 20 review intervals. A two-to-one pair and a one-to-two pair must each appear once. Keep the two orphans. Each cue must occur exactly once, including text and timing. Never change either input. The checker must read back the delivered CSV and the embedded HTML payload and reject an incomplete report. The Harness must execute the file operations.

* Flag all five numeric or unit changes and both orphans. No quantity alert for 1.5 seconds vs 1500 毫秒. Inspect the 30 MB vs 30 MiB distinction.
* Spark should identify at least three of four opposite instructions, including interval 2 and at least one of intervals 5 and 12. Interval 19 needs human review. It lacks enough detail to act.
* Of ten intervals with an opposite action, changed quantity or missing side (a union), send at least nine to review. Of nine clean intervals, send at most two to review. Count uncertain model outputs as requests for review. Never silently pass an inference failure.
* Keep the original words and time ranges. Show the proposed reason. Provide an offline, searchable report, a spreadsheet-friendly CSV and a verifiable record of the run. No automatic corrections. Check that an empty CSV and a truncated CSV cannot be passed off as usable files.

## Transfer check

After calibrating on the edit, lock the inference policy and evaluate `camera` once. It contains 24 independent examples in a camera setup tutorial. There are eight reversals, four ambiguous or incomplete translations and twelve controls. Keep the results even if they miss the targets. Aim to catch at least six reversals as opposites while queuing at most three controls. Report ambiguous cases separately. These small synthetic examples do not establish accuracy on other subtitles.

## Measurements

Use the separate key files only after the run. The classifier receives the two caption strings, never the key, file name, cue index or timestamps. Compare a transparent heuristic (English and Chinese negation markers disagree) to Spark on the same pairs. For a reversal, only an explicit opposite prediction counts as a true positive. An abstention sends the item to review but is not a correct reversal prediction. Compute precision and recall with the raw counts. Give model latency per pair and total elapsed time separately. Record setup, failures and changes. No hidden test set, statistical generalization or human review claim is intended.
