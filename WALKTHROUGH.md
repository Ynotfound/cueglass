# Follow one line through Cueglass

At five seconds, a tutorial tells a viewer to preserve an original file. The Chinese subtitle tells the viewer to overwrite it. This walkthrough follows that same three-second interval in one saved CPU run.

Open [the offline walkthrough](demo/cut/evidence.html) locally to inspect another interval. The tabs replay real files from the run. The screenshots below are the application's evidence viewer. The original records are linked under each step.

## 1 · Find the two lines in time

Both cues start at 00:00:05.000 and end at 00:00:08.000. Across the tracks, one English cue may span two Chinese cues or vice versa. The aligner keeps a connected group together and retains unmatched cues.

![Input SRT blocks and the resulting counts](demo/images/01-input.jpg)

[English](examples/cut.en.srt) · [Chinese](examples/cut.zh.srt) · [Alignment](demo/cut/aligned.json)

## 2 · Ask a local model about the action

The host sends the two action strings via SparkACEHarness's loopback gateway. The model returned `{"relation":"opposite"}` in 1,106 ms. The model receives no file paths, answer key or cue numbers. It cannot write subtitles or take actions.

![Local Spark returned opposite for the two lines](demo/images/02-spark.jpg)

[Actual replies, token counts and elapsed times](demo/cut/spark.json) · [Prompt and response schema](lib/direction.mjs)

## 3 · Turn the result into files

The Harness chose the Cueglass skill, validated the operation arguments and requested permission for a fixed set of reads and writes. The skill checked values and state changes separately and wrote the CSV, JSON and HTML reports. Eleven of twenty intervals went to review.

![Structured skill receipts and the output digests](demo/images/03-harness.jpg)

[Operation contract](skills/cueglass/operations.json) · [Run receipts with path prefixes removed](demo/cut/receipts.json)

## 4 · Put the decision with the editor

The report shows the original claim and the translation at the same timestamp. The editor can confirm the intended wording against the video, mark this interval **Needs edit**, and copy the list. No subtitle is automatically changed.

![Editor queue showing the reversed instruction at five seconds](demo/images/04-review.jpg)

[All 20 rows](demo/cut/review.csv) · [Offline report](demo/cut/review.html) · [Row-level evidence](demo/cut/review.json)

## 5 · Reopen and check

The skill read the tracks again and confirmed that all forty input cues occur once. It matched all twenty CSV records with the expected rows, checked the JSON and parsed the embedded HTML data. The verification checks file consistency. A human still decides whether the translation is right.

![Results of reading the delivered files back](demo/images/05-verify.jpg)

Try `node cueglass.mjs verify demo/cut` from a [configured checkout](SETUP.md). To repeat the empty-file, header-only and missing-last-row tests, run `node tests/challenge.mjs demo/cut`. See [observed outcomes](demo/negative-checks.json).

## The miss worth inspecting

At seventeen seconds, Spark said that leaving the music muted and cancelling mute were consistent. The wording check saw *Leave* and *取消* and asked for a second look. The report keeps the model's original answer and labels the warning separately. This rule was added during calibration. It can miss other expressions and may also flag a legitimate paraphrase.

![The model returned same. The review page flags a state conflict anyway.](demo/images/06-miss.jpg)

For a different failure, look at interval 11 in the [camera run](demo/camera/review.csv). The instruction to check the second battery lost its object. This went unflagged. [Measurements and limits](RESULTS.md) cover both examples.
