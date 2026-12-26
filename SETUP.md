# Reproduce Cueglass

The saved [five-step example](WALKTHROUGH.md) works without installing anything. Use the setup below to check its files programmatically or to run a new subtitle pair.

## Check saved results without weights

Tested with Windows 11 x64, PowerShell 7, Git, Node.js 24.15.0 with npm and Python 3.14.3 available through the Windows Python launcher. Use a new parent directory on a drive with sufficient space. This example uses E.

```powershell
New-Item -ItemType Directory -Path E:\cueglass-lab
Set-Location E:\cueglass-lab
git clone https://github.com/Ynotfound/cueglass.git
Set-Location cueglass
.\setup\prepare.ps1
node --test tests/host.test.mjs
node cueglass.mjs verify demo/cut
node cueglass.mjs verify demo/camera
node tests/score.mjs demo/cut tests/cut.key.json
node tests/score.mjs demo/camera tests/camera.key.json
node tests/challenge.mjs demo/cut
```

Review [the preparation script](setup/prepare.ps1) before running. It makes a fresh sibling `vendor` directory, checks out the pinned official Harness source with LF line endings, installs the [locked Node modules](setup/package-lock.json) without npm lifecycle scripts and creates an isolated Python environment using [these requirements](setup/requirements.txt). Package and temporary caches for this process live under `vendor/cache`. It stops if the sibling directory already exists. No admin, cloud key, paid API, GUI workbench or model is required for these verification commands.

The host uses the Harness libraries directly. Its version pin matters because internal interfaces can change between releases. The negative tests make isolated copies in ignored `out-*` folders next to the CLI. Keep the bundled examples unchanged. Use a separate directory for every run.

## Runtime

To run a new pair you also need an approved local model and a trusted copy of llama.cpp. **Check the size and obtain permission before downloading weights.** Reuse a matching file when available. The host never fetches one automatically.

| Component | Version used |
| --- | --- |
| [SparkACEHarness](https://github.com/XHToken/spark-ace-harness/tree/241b2d51e9c5c8c6a12287e90ab6e1eddf0f18a6) | `241b2d51e9c5c8c6a12287e90ab6e1eddf0f18a6`, core 0.1.0 |
| [Official GGUF](https://huggingface.co/XHToken/Spark-X2.6-1.7B-GGUF/tree/547ea7e236a6021ff027eab8e393f1bc38b6de81) | `Spark-X2.6-1.7B-Q8_0.gguf`, 1,820,113,440 bytes |
| HF revision | `547ea7e236a6021ff027eab8e393f1bc38b6de81` |
| GGUF SHA-256 | `8d96279c95ae2be111576f3f599880598be0922efee15069b4d7e4dd96ef6ed4` |
| [llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b13368) | `b13368`, commit `7b923e60a`, Windows x64 Vulkan build, CPU mode for the saved runs |
| Runtime archive | `llama-b13368-bin-win-vulkan-x64.zip`, 30,696,248 bytes |
| Runtime archive SHA-256 | `77549767d85ad0fa04d8c5823394baad7b24ee032e2f444b065c65d51e125a07` |

The original run used a first download from the official model repository after permission, plus the official llama.cpp release. Both digests were verified. Leave the DLLs beside the extracted executable. Set the two paths for your own installation in the current shell.

```powershell
$env:CUEGLASS_LLAMA = 'E:\cueglass-lab\llama\llama-server.exe'
$env:CUEGLASS_MODEL = 'E:\cueglass-lab\models\Spark-X2.6-1.7B-Q8_0.gguf'
$env:CUEGLASS_DEVICE = 'none'
node cueglass.mjs run examples/cut.en.srt examples/cut.zh.srt out-first
node cueglass.mjs verify out-first
node tests/score.mjs out-first tests/cut.key.json
```

Open `out-first/review.html` or `out-first/evidence.html`. Change the input pair for your own captions. Always select a new output directory. The saved scores apply only to the bundled synthetic examples. To repeat the camera run, use `examples/camera.en.srt` and `examples/camera.zh.srt` with `tests/camera.key.json`.

* Cueglass 1.0.0 runs locally with a single model slot, 4 CPU threads, CPU-only graphics setting `none`, 4,096 tokens of context, 256 MiB cache, Jinja, reasoning off and flash attention on. Sampling uses seed 42, temperature 0, top-k 1 and top-p 1. The classifier uses a JSON schema and a 32-token generation limit. Other hardware and runtime builds can produce different results.
* The transient llama-server and Harness gateway both bind to the IPv4 loopback interface. Per-run random keys are discarded. The server runs with offline mode, no tools, no web UI and no multimodal projector. The application performs no network fetch for model assets. We did not disable the laptop's network adapter.
* Configure an existing installation with `CUEGLASS_HARNESS` pointing to the pinned checkout and `CUEGLASS_PYTHON` pointing to an isolated Python executable with the listed dependencies. Keep LF checkouts of the Harness and skill source so executor digests agree. The official checkout must be clean. Install the JS dependencies in a parent of the checkout for Node resolution.
* Input is UTF-8 numbered SubRip with millisecond times, at most 3 MB and 8,000 cues per track. Start with a short section. Long jobs take roughly one model request per paired group. Oversize text, ambiguous timing and unmatched cues are queued without a model verdict. A service failure halts the run.
* Each run folder contains the original lines and must remain private for private work. The host omits absolute path prefixes and gateway keys from the receipts. Review the video and original directions before applying any changes.

## Attribution

* [SparkACEHarness](https://github.com/XHToken/spark-ace-harness) and [Spark-X2.6-1.7B-GGUF](https://huggingface.co/XHToken/Spark-X2.6-1.7B-GGUF) are from XHToken under Apache-2.0. Consult the [model guide](https://github.com/XHToken/Spark-X2.6) and the model card.
* [llama.cpp](https://github.com/ggml-org/llama.cpp) is from ggml-org under MIT. The pinned Python and Node dependencies retain their upstream licenses. These packages, model weights and runtime binaries are not bundled.
* The subtitle examples are original text. The screenshots show local reports for those examples. The only human entrant owns the project and authorized the task. OpenAI Codex produced the implementation, examples, test runs, walkthrough and documentation. The action labels come from the local Spark model.
