---
title: "Cutting PEAR (Qwen3.8-27B) TTFT by 64.8% on Ascend 910C — Full Chronicle of 107 Runs, Four Optimization Waves, Custom Ascend C Top-p, and Every Negative Result"
date: 2026-12-22 10:45:00
updated: 2026-12-22 11:00:00
lang: en
permalink: en/pear-qwen38-ascend-opt/
tags:
  - Ascend C
  - Qwen3.8
  - PEAR
  - vLLM-Ascend
  - Embodied AI
  - Inference Optimization
  - TTFT
categories:
  - AI Engineering
description: "Five days, 107 run directories, 110 benchmark files, and 1,474 non-warmup samples optimizing PEAR (Qwen3.8-27B-W8A16 + DFlash2 K=7) on 2x Ascend 910C (TP=2, CANN 9.3.0.P257). Opens by introducing MIT Han Song Lab's four robotics efficiency demos and PEAR, then walks through every wave: DFlash sync elision (+22.8% on bs=3, aclrtSynchronizeStream 998→10), max4→max6 capacity alignment (+49.4%), prefill graphs & vision encoder OOM, fine-grained prefix caching, custom Ascend C exact top-p, three surgical TTFT cuts + two upstream backports (c6 TTFT 184.8 → 65.1 ms, −64.8%; raw 533.50 tok/s), and the full wall of negative experiments including WQMM microbenchmarks and custom fused_gdn_spec_decode A/B."
---

> 🌐 中文版：[在昇腾 910C 上把 PEAR（Qwen3.8-27B）的 TTFT 砍掉 64.8% —— 107 轮实验、四波全系统优化、手写 Ascend C 采样核与全部负向结论实录](/2026/12/22/pear-qwen38-ascend-opt/)

> **Stack**: 2 × `Ascend910_9362` (20 AIC / 40 AIV per card, 64 GB HBM, 168 MB L2, TP=2), `CANN 9.3.0.P257`, PyTorch `2.10.0` / `torch_npu 2.10.0.post7`, `vLLM 0.34.0` + `vLLM-Ascend`.
> **Target model**: `Qwen3.8-27B-PEAR-W8A16-Ascend` (64-layer hybrid: **48 GDN linear-attention layers + 16 Full-Attention layers**, hidden 5120, intermediate 17408, 24 attn heads, GQA 4 KV, vocab `V = 248,320`).
> **Draft model**: `DFlash2-pear-exact-w8a16` (W8A16 speculative decoding, `K = 7`).
> **Experiment scale**: **107 run directories, 110 valid benchmark files, 1,474 non-warmup samples** (Dec 17–22, 2026).

---

## 1. First, What Is `PEAR` (`Qwen3.8-27B`)?

Before any numbers, let's introduce the model and why it matters.

MIT Han Song's lab recently showcased a quartet of robotics demos driven by a unified philosophy: **instead of chasing flashier motions, apply algorithm–system co-design to eliminate the two biggest blockers in real VLA deployment — being slow and forgetful.**

| Demo | Bottleneck | Core Approach | Headline Metric |
|---|---|---|---|
| **PEAR** (target here) | How to learn (data efficiency) | "Robot-Use Agent": replace human teleoperation demos with **pure simulation RL**, letting a reasoning model "use a robot" like using a computer | `Qwen3.8-27B` jumps **1.6% → 74.4%** on LIBERO, transferring zero-shot to a real dual-arm YAM (block alignment, drawing Van Gogh's *Starry Night* on a whiteboard) |
| **VLASH** | How to go fast (latency) | Async inference + future-state prediction: plan the next action chunk while executing the current one; drop-in | Up to **2.03× speedup** and **17.4× lower latency**, lossless accuracy |
| **ForeAct** | How to look (generalization) | Plug-and-play visual foresight planner: imagine a future observation image before acting in OOD scenes | **0.33 s** per 640×480 image on 1× H100 (CVPR 2026 Highlight) |
| **Long-WAM** | How to remember (horizon) | Video pretraining → action fine-tuning world-action model deployed live on Unitree G1 and YAM | +19 s context boosts success **63.3% → 78.7%**; **95%** on dynamic cup stacking (vs. 0/20 for π0.5 and Fast-WAM) |

![Figure 1: MIT Han Song Lab's four robotics efficiency demos, highlighting PEAR (Qwen3.8-27B) optimized on Ascend 910C](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig1-pear-context-en-ab3ebd.png)

Our optimization target is **`PEAR`'s 27B reasoning backbone, `Qwen3.8-27B`**, serving real closed-loop VLA evaluations on dual Ascend 910C NPUs (`TP=2`):
- **Hybrid 64-layer state**: **48 Gated DeltaNet (GDN) linear-attention layers + 16 Full-Attention layers**, juggling both KV cache and recurrent state checkpoints;
- **Multi-session closed-loop pressure**: PEAR's default eval runs `SESSIONS = 6` simulators concurrently, 2–4 images per turn; model latency accounts for **76.7%** of `(model + simulator)` time;
- **W8A16 + speculative decoding**: ModelSlim data-free MinMax symmetric per-channel **INT8 weights + BF16 activations** (vision, embedding, `lm_head`, and sensitive GDN tensors kept floating-point) paired with `DFlash2` (`K=7`), holding mean acceptance length around **4.32**.

---

## 2. Scoreboard & Strict Protocol Separation

Across 107 runs, protocols evolved — so we **never** mix denominators:
- **`bs=3` era**: 12 real VLA low-seed inputs, `concurrency=3`, `tokens=256`, `repeats=2` (`output_tokens=768`).
- **`c6` final era**: 12 real VLA low-seed inputs × 2 repeats (24 non-warmup samples), `concurrency=6`, `tokens=256` (`output_tokens=1536`).
- **Cold-reset long-prompt era**: 6 captured multimodal requests (3 first-turn 2-image + 3 second-turn 4-image, `10,587` total prompt tokens), resetting prefix/mm/encoder caches every iteration.
- **Hard correctness gate**: every accepted `c6` run must pass `GREEDY_HASH_PASS` (`first_tok_diff=None`, `first_logprob_diff=None`, `max_lp_absdiff_float=0.0`).

| Stage | Protocol | raw tok/s | norm tok/s | TTFT (ms) | TPOT (ms) | acc len | Key Change |
|---|---|---:|---:|---:|---:|---:|---|
| `upstream-default` | `bs=3`, no draft | 130.42 | — | 263.3 | 21.94 | — | Historical reference only |
| `DFlash2 K=7` base | `bs=3` | 236.15 | 54.02 | 209.6 | 11.39 | 4.3666 | Added speculative decoding |
| **Wave 1: `sync-elision v1`** | `bs=3` | **288.72** | **67.46** | 213.5 | **9.25** | 4.2813 | **`+22.78%`** (`StreamSync` 998→10) |
| `prefill [512,1024,2048]` | `bs=3` | 290.65 | 67.60 | **182.8** | 9.23 | 4.2966 | `bs=3` TTFT `−24.0%` |
| `finecache2` (`u=4`) | `bs=3` | **298.79** | **70.63** | **109.8** | **9.12** | 4.2306 | Fine-grained prefix cache + fix |
| Wave 2: `max4 @ c6` | `c6` (`max4`) | 285.62 | 66.58 | 1,215.3 | 9.91 | 4.2894 | 2 sessions queued idle |
| **Wave 2: `max6 @ c6`** | `c6` (`max6`) | **426.60** | **100.15** | **329.2** | 11.90 | 4.2584 | **`+49.38%` / TTFT `−72.9%`** |
| Wave 3: `c6-fixed` | `c6` | 464.07 | 109.30 | 186.1 | 12.01 | 4.2437 | Tail-prefill placeholder draft fix |
| Wave 3: `qdraft` | `c6` | 473.54 | 110.50 | 181.8 | 11.78 | 4.2854 | Draft W8A16 + quant `lm_head` |
| **Wave 3: `fasttopp` baseline** | `c6` | **495.05** | **114.85** | **184.8** | **11.14** | 4.3088 | **Custom Ascend C top-p (`+4.5%`)** |
| Wave 4a: CoW Triton | `c6` | 501.98 | 117.62 | 125.7 | 11.20 | 4.2662 | CoW device `~77 → 3.6 ms` |
| Wave 4b: GDN uniform flatten | `c6` | 507.79 | 117.58 | 116.6 | 11.14 | 4.3127 | Bypass 48× AICPU index prep |
| Wave 4c: Drop `.contiguous()` | `c6` | 515.85 | 119.42 | 101.8 | 11.09 | 4.3174 | Allreduce `~33 → 1.95 ms` |
| Wave 4d: Coalesce `12 ms` | `c6` | 529.86 | 122.67 | 70.3 | 11.04 | 4.3200 | Clean run, single `new=6` batch |
| **Wave 4e: `Next-wave` final** | **`c6`** | **533.50** | **123.51** | **65.1** | **10.98** | **4.3200** | **PR `#26379` + `#23401` backports** |

Against the `c6-fasttopp-spec` denominator: **TTFT `−64.8%` (`184.8 → 65.1 ms`), raw `+7.8%`, acceptance-normalized `+7.5%`, TPOT `−1.4%`**, with **12/12 per-input TTFT improvements** during the TTFT wave (mean `−61.59%`, median `−62.21%`).

---

## 3. Wave 1 (`bs=3` Era): Killing 998 Stream Syncs & Respecting Amdahl's Law

Profiling the initial `DFlash2 (K=7)` stack (`7.542 s` window) exposed **`25.0%` full-window free time** and **`998` `aclrtSynchronizeStream` calls totaling `4.064 s`** (127 calls lasting `20–30 ms`!).

![Figure 2: Earlier bs=3 throughput progression and 250 ms-bucketed pre-v1 vs. v1 compute / comm / free breakdown](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig5-bs3-era-en-d37be7.png)

**`DFlash sync-elision v1`** touched just two files (`attention/utils.py` + `dflash/speculator.py`): skipping dead `_build_uniform_attn_metadata` in `FULL` graphs, injecting CPU `seq_lens` via `_draft_attn_build_tls` + target mirroring, and moving the 4-byte `seq_lens` D2H copy onto a side stream launched alongside the draft graph:
- `base`: `236.15 tok/s`
- `v2` (without target mirror): `248.22 tok/s` (`+5.45%`)
- **`v1` (with target mirror): `288.72 tok/s` (`+22.78%` raw, `+24.99%` normalized, 12/12 positive)**
- `aclrtSynchronizeStream`: **`998 calls / 4.064 s` → `10 calls / 13.7 ms` (0 calls ≥10 ms!)**

The post-`v1` full-system profile (`6.751 s`, `225,353` kernel rows) debunked three common traps:
1. **Startup vs. steady decode**: steady-decode `free` plunged **`23.2–23.9% → 10.4–11.0%`** (compute `81.8%`), while the fixed `0.75 s` startup/prefill bucket (`22%` of wall clock) stayed stuck at **`31.3–32.8%` free**.
2. **The `aclrtSynchronizeEvent` mirage**: `434` calls totaling **`3,342.6 ms`** looked scary, *but* **`96.7%` overlapped with busy device time** — only **`113.7 ms`** landed in device `free`!
3. **Amdahl hard cap**: eliminating *all* remaining steady-decode `free` (`11%`) yields at most **`+12.4%`** — proving further sync tuning could never hit `+20%`. We had to raise batch `M` or cut compute (`WQMM` / `GDN` / `sampling`).
4. **Engine skew & core-time**: `AIC+AIV` overlapped only **`42.6%`** of wall time; **`31.1%` was `AIV-only`** (incl. comm), `10.5%` `AIC-only`, `15.8%` `idle`. On `AIC`, `WQMM` took **`78.5%`** and `MatMul` **`19.3%`**; on `AIV`, `WQMM` took `61.4%`, `GDN` `14.0%`, `SwiGlu` `4.0%`, `CausalConv` `2.6%`, `Sort` `2.5%`, `AddRmsNorm` `2.0%`.
5. **Real VLA end-to-end split** (6 turns): model requests **`99.2 s` (`76.7%`)** vs. MuJoCo simulator **`30.132 s` (`23.3%`)**.

---

## 4. Wave 2: Capacity Alignment, Prefill Graphs, Vision OOM & Fine-Grained Prefix Cache

- **Capacity alignment (`max4 → max6` at `c6`)**: PEAR defaults to `SESSIONS=6` while the server capped `MAX_NUM_SEQS=4`. Aligning them jumped throughput **`285.62 → 426.60 tok/s` (`+49.38%`, 12/12 positive, norm `+50.48%`)** and slashed TTFT **`1,215.3 → 329.2 ms` (`−72.9%`)** with identical `37.19 GiB` KV cache.
- **Prefill graph capture plot twist**: `2-token + with_stack` showed startup was compiled piecewise prefill (`130–145` calls/round, `424.6 ms` `npu_fx_compiler inference`), missing legacy capture grid `[8,16,24,32]`. Adding `PREFILL_CUDAGRAPH_CAPTURE_SIZES=512,1024,2048` cut **`bs=3` TTFT `240.6 → 182.8 ms` (`−24.0%`)**, *but* on cold-reset `max6` long prompts (`10,587` tokens) that same grid **regressed TTFT `+7.0%` (`1,423.4 → 1,523.7 ms`)**, and bumping `MAX_NUM_BATCHED_TOKENS` `8192 → 16384` lost `−2.0%` normalized. So default uses `[512,1024,2048]`, while `s6` explicitly sets `null` and keeps `8192`.
- **Vision encoder graph OOM**: `CUDAGRAPH_MM_ENCODER=true` OOMed at startup (`tried 194 MiB`, `83.6 MiB free`) even with prefill graphs disabled, under `0.92` mem util and `37.19 GiB` KV cache. Kept off.
- **Fine-grained prefix cache (`PREFIX_MATCH_UNIT=4`) + scheduler bugfix**: enabled `supports_fine_grained_hash_lookup = True` on `SlidingWindowManager` (`bs=3` `finecache2` hit **`298.79 tok/s` / `109.8 ms` TTFT**), and fixed a subtle numerics bug in `vllm/v1/core/sched/scheduler.py` by gating decode padding with `num_computed_tokens >= request.num_prompt_tokens` so 1-token prefix-cached prompt tails don't receive placeholder drafts.

---

## 5. Wave 3: Quantized Draft (`qdraft`) & Custom Ascend C Exact Top-p

1. **`qdraft`**: quantized `DFlash2`'s `MLP`, `o_proj`, and `fc` to W8A16 (`QKV` kept BF16), enabled zero-offset omission + `(1,N)` scale and draft-only W8A16 `lm_head` (`PEAR_ASCEND_DRAFT_QUANT_LMHEAD=1`), reaching **`473.54 tok/s`** / `181.8 ms` TTFT.
2. **Custom Ascend C exact top-p (`fast_topp_kernel.cpp`)**: baseline `npu_top_k_top_p` on `(48, 248320)` FP32 burned **`2,764.0 µs`** (`Sort` `1,711 µs` + `ApplyTopKTopPWithSorted` `1,053 µs`, **`5.51%`** of decode kernel time). Because `47.68 MiB` logits fit **100% inside the 910C's `168 MB` L2 cache**, we replaced $O(V \log V)$ sorting with a specialized **4-stage L2-resident W-space binary-search Ascend C kernel** (`V=248,320`, `S=5`, `40 AIV`, `TILE=8192` ping-pong, inline `ScalarExpf`/`ScalarLogf`, zero CPU-NPU syncs, UB `<= 66,560 B` = 36% of cap).
   - End-to-end `c6-quantdraft → c6-fasttopp-spec`: raw **`473.54 → 495.05 tok/s` (`+4.5%`)**, normalized **`+3.9%`**, TPOT **`11.78 → 11.14 ms` (`−5.4%`)**, `GREEDY_HASH_PASS`.

---

## 6. Wave 4: Three Surgical TTFT Cuts (`184.8 → 70.3 ms`) + Upstream Backports (`→ 65.1 ms`)

![Figure 3: Same-protocol c6 TTFT reduction and throughput progression](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig2-ttft-progression-en-e6e6a1.png)

![Figure 4: The three profile-identified TTFT bottlenecks and before/after impact](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig3-ttft-bottlenecks-en-df7e95.png)

1. **Vectorized Triton CoW page-copy (`184.8 → 125.7 ms`, `−32.0%`)**: replaced `torch.stack` + Python per-block `.copy_()` (**1,620 `ViewCopy/Slice` ops, `~77 ms`**) in `worker/utils.py` with `_copy_cache_pages_kernel` (keeping fallback for non-contiguous MLA views). Device copy plunged **`~77 ms → 3.6 ms`**.
2. **48-layer GDN uniform flatten + drop `.contiguous()` (`125.7 → 101.8 ms`)**: set `uniform_spec_sequence_length=1` in `gdn_attn_builder.py` when lengths match, returning the `state_indices[:, 0]` strided view directly into the recurrent kernel and bypassing 48 layers of AICPU `cumsum/searchsorted/arange/clamp`. Prefill allreduce dropped **`~33 ms → 1.95 ms` / 130 calls**.
3. **Idle prefill coalescing (`101.8 → 70.3 ms`)**: scheduler logs caught 6 concurrent requests arriving only **`7–11 ms`** apart, getting split into `1+5` / `4+2` serial prefill steps with `100–276 ms` tail spikes. Adding `_coalesce_idle_prefills()` in `vllm/v1/engine/core.py` (`PEAR_PREFILL_COALESCE_MS=12`, opt-in) merged every burst into a single `total=6 new=6` prefill step.
4. **Next-wave upstream `vllm-ascend` backports (`70.3 → 65.1 ms`, `−7.4%`)**: PR `#26379` (tiled Triton SwiGLU) + PR `#23401` (`fused_gdn_prepare`) finished the stack at **`65.1 ms` TTFT (`−64.8%` vs. `fasttopp`)**, **`533.50` raw tok/s (`+7.8%`)**, **`123.51` norm tok/s (`+7.5%`)**, **`10.98 ms` TPOT**, and **`GREEDY_HASH_PASS`**.

**VLA 5-episode solvable A/B (`libero_goal`, same inputs/trials)**: `B_optimized` **1/5** (avg 23.2 turns, 21,301 tokens, `875.6 s`) vs. `A_baseline` **1/5** (avg 19.6 turns, 16,027 tokens, `605.2 s`) — identical task-by-task (`task_1` 0/2, `task_4` 1/2, `task_7` 0/1), fast gate only (does not replace full 200-episode eval).

---

## 7. Complete Wall of Negative, Swept & Reverted Experiments

| Experiment | Protocol | raw tok/s | norm tok/s | TTFT (ms) | Verdict |
|---|---|---:|---:|---:|---|
| `ab-nz1` vs `ab-nz2` | `bs=3`, n=6 | 238.49 → 241.81 | 54.60 → 55.36 | 175.5 → 172.9 | Keep `nz2` |
| `ab-gdn_strided` / `gdn-varlen` | `bs=3`, n=6 | 239.19 / 239.86 | 54.76 / 54.92 | 180.3 / 174.6 | No gain |
| `replayssm` | `bs=3`, n=6 | **209.13** | 45.73 | **328.0** | Rejected |
| `async-sched` | `bs=3`, n=24 | 237.08 vs 234.01 | 54.11 vs 53.45 | 214.8 vs 207.2 | Noise |
| `hccl-b1024-confirm` | `bs=3`, n=24 | 234.45 vs 236.70 | 53.64 vs 54.05 | 209.6 vs 209.3 | No gain |
| `k-concurrency` (`K=5/6/7`) | `bs=3`, n=6 | 223.6 / 216.0 / **241.7** | 57.7 / 53.5 / 55.3 | 172.8 / 243.8 / **172.6** | `K=7` wins |
| `ksweep` (`K=5/9`) | `bs=3`, n=24 | 274.41 / 289.73 | 69.25 / 61.52 | 192.3 / 175.3 | `K=7` wins |
| `cudagraph_mode=FULL` | `c6`, n=24 | 493.82 | 115.48 | **201.7** | Reverted |
| Target `q=1 FULL graph` | `c6`, n=24 | 486.98 | 115.36 | 94.0 | **Greedy FAIL**, deleted |
| `FlashComm1` / `K=9` | `c6`, n=24 | 493.32 / 433.90 | 110.65 / **93.82** | 173.2 / 196.8 | Rejected |

![Figure 5: WQMM layout microbenchmark and custom fused_gdn_spec_decode NPU A/B](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig4-negative-results-en-ab42a9.png)

### 7.1 WQMM 18-Shape Layout Microbenchmark (Keep Live)

`aclnnWeightQuantBatchMatmulV2` consumes **`49.34% / 50.64%`** of kernel time (37,264 calls, 13 unique shapes), strictly **MTE2 weight-bandwidth bound** (`aic_mte2_ratio` **`0.81–0.91`** on `M=48`, vs. MAC `0.21–0.23`). Across 18 shapes × 8–10 candidates in cold streaming (>L2 working set: 503–954 MB vs. 168 MB L2):
- **Live `FRACTAL_NZ + stride(N,1) + scale(1,N) + omitted zero-offset` is optimal (`0.00%`)**;
- `nz_scale1d` `+0.25%`, `nz_ip1` `+0.74%` (noise, bitwise identical);
- `nd_trans` **`+10.14%`**, `nz_from_view` / `nz_nk_transpose` **`+21.75% / +22.08%`** (only `(48,25600,5120)` gains `−18%`, worth `<0.1%` total decode), `nd_contig` **`+56.19%`**;
- `npu_weight_quant_preprocess` fails on `Ascend910_9362` (`Unsupported NPU architecture: 255`).

### 7.2 Custom `fused_gdn_spec_decode` Kernel (`NO-GO as-is`)

![Figure 6: fused_gdn_spec_decode block sweep (wave cliff at 48) and post-v1 AIC/AIV engine skew](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig6-gdn-engine-en-da0c68.png)

After building the C ABI wrapper (`144B` tiling) and fixing a `STATE_FP32` manual `SetFlag/WaitFlag` vs. `TQue` conflict (`max state diff 0.24 → PASS`), the kernel passed **12/12 CPU** and **5/5 CANN** tests (`out diff ≤ 6.10e-5`, `state diff ≤ 9.77e-4` = 1 bf16 ULP). Yet on real NPU device events (optimal **40 AIV blocks**; 48 blocks falls straight into a second wave at **`212.7 µs`**!):
- **`verify (6×8)`**: CANN op `122.0 µs`, live full **`138.0 µs`**, custom **`144.8 µs`** (~5% slower than live);
- **`decode (6×1)`**: CANN op `27.1 µs`, custom **`30.5 µs`** vs. live `42.0 µs` (small-T win only).

Root causes: **`36 MiB` (BF16) / `72 MiB` (FP32) state checkpoint writes per verify call** (`≥ 260–525 GB/s` store lower bound alone) plus duplicated q/k norm across `vTiles=2` and heavy scalar/barrier codegen (static audit via `acu`: `.text=61,256 B`, `ST[X30]=769`, `LD[X30]=899`, `CTRL=188`, `BAR.V=424`). Also documented two `CANN 9.3.0.P257` `npu_recurrent_gated_delta_rule` quirks: `actual_seq_lengths` needs `[0]+lengths`, and back-to-back identical calls trigger `0x800000`.

---

## 8. Remaining Profile, `acu` Feedback & Takeaways

In the post-coalesce prefill profile, device time is led by `WQMM` (`14.64 ms / 256`), `RecurrentGatedDeltaRuleV2` (`1.50 ms / 48`), `CausalConv1d` (`0.76 ms`), `FIA` (`0.60 ms`), `AddRmsNorm` (`0.50 ms`), and `SwiGlu` (`0.49 ms`); host time is led by `qwen_gdn_attention_core` (`28.0 ms / 48`). The WQMM/GDN runs also exercised `acu` (still in preparation, not released yet), surfacing four refinement items around multi-TilingKey merged `.text`, macro-folded empty kernels, overlapping loop listings, and `TQue`-lowered sync pairing.

Three takeaways:
1. **Bucket first, code second.** `aclrtSynchronizeEvent` looked terrifying at `3.34 s` yet was `96.7%` busy overlap; the real `114.5 ms` TTFT win sat in 1,620 CoW micro-copies, 48-layer GDN AICPU prep, and `7–11 ms` arrival jitter.
2. **Negative results save more engineering time than positive ones.** The WQMM sweep and `NO-GO` GDN A/B prevented wasteful rewrites while pinpointing the `36–72 MiB/layer` checkpoint bandwidth wall.
3. **Never ship speed without hard correctness & workload gates.** `q=1 FULL graph` nearly halved TTFT and broke greedy determinism; `[512,1024,2048]` helped `bs=3` by `24%` and hurt `max6` long prompts by `7%`. Keep defaults conservative and presets opt-in.
