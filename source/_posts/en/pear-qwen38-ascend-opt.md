---
title: "Cutting PEAR (Qwen3.8-27B) TTFT by 64.8% on Ascend 910C — Three Surgical Fixes, Two Upstream Backports, and Two Honest Negative Results"
date: 2026-12-22 10:45:00
updated: 2026-12-22 10:45:00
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
description: "First, what PEAR is: in MIT Han Song Lab's recent robotics suite, PEAR trains the 27B reasoning model Qwen3.8-27B purely in simulation RL to control a real dual-arm robot with zero human teleoperation demos. This post documents serving optimization of Qwen3.8-27B-PEAR-W8A16 + DFlash2 (K=7) on 2x Ascend910_9362 (TP=2, CANN 9.3.0.P257): cutting same-protocol c6 TTFT from 184.8 ms to 65.1 ms (−64.8%) and raising raw throughput from 495.05 to 533.50 tok/s (+7.8%), alongside two thorough negative results — a WQMM layout microbenchmark and a custom fused_gdn_spec_decode kernel A/B."
---

> 🌐 中文版：[在昇腾 910C 上把 PEAR（Qwen3.8-27B）的 TTFT 砍掉 64.8% —— 三刀精准排障、两个上游补丁，以及两份同样重要的负向结论](/2026/12/22/pear-qwen38-ascend-opt/)

> Stack: 2 × Ascend910_9362 (20 AIC / 40 AIV per card, 168 MB L2, TP=2), CANN 9.3.0.P257, vLLM + vLLM-Ascend.
> Target model: `Qwen3.8-27B-PEAR-W8A16-Ascend` (64-layer hybrid: 48 Gated DeltaNet layers + 16 Full-Attention layers).
> Draft model: `DFlash2-pear-exact-w8a16` (W8A16 speculative decoding, `K=7`).
> Protocol: strict same-protocol **`c6`** — 12 real VLA low-seed requests × 2 repeats (24 non-warmup samples), `concurrency=6`, `tokens=256`, every accepted run gated by `GREEDY_HASH_PASS`.

---

## 1. First, What Is `PEAR` (`Qwen3.8-27B`)?

Before any serving numbers, a quick introduction to the model and why it matters.

MIT Han Song's lab recently showcased a suite of robotics demos unified by a single theme: **instead of chasing flashier motions, apply algorithm–system co-design to eliminate the two biggest blockers in real VLA deployment — being slow and forgetful.** Four demos form a clean efficiency quartet:

| Demo | Bottleneck Tackled | Core Idea | Headline Metric |
|---|---|---|---|
| **PEAR** (target here) | How to learn (data efficiency) | "Robot-Use Agent": replace human teleoperation demos with **pure simulation RL**, letting a reasoning model "use a robot" like using a computer | 27B `Qwen3.8-27B` jumps **1.6% → 74.4%** on LIBERO, transferring zero-shot to a real dual-arm YAM robot |
| **VLASH** | How to go fast (latency) | Async inference + future-state prediction: plan the next action chunk while executing the current one; drop-in | Up to **2.03× speedup** and **17.4× latency drop**, zero accuracy loss |
| **ForeAct** | How to look (generalization) | Plug-and-play visual foresight planner: imagine a future observation image before acting in OOD scenes | **0.33 s** per 640×480 image on 1× H100 (CVPR 2026 Highlight) |
| **Long-WAM** | How to remember (horizon) | Video pretraining → action fine-tuning world-action model running live on Unitree G1 and YAM | +19 s context boosts success **63.3% → 78.7%**; **95%** on dynamic cup stacking |

This post focuses on serving optimization for **`PEAR` (Post-training Engine for Agentic Robotics)**'s 27B backbone, `Qwen3.8-27B`, on dual Ascend 910C NPUs (`TP=2`):
- **Hybrid 64-layer architecture**: **48 GDN (Gated DeltaNet) linear-attention layers + 16 Full-Attention layers**, juggling both KV cache and recurrent state checkpoints;
- **Latency-sensitive concurrency**: driving multiple simulator/robot sessions concurrently makes **TTFT** and batched decode throughput directly govern closed-loop control cadence;
- **W8A16 + speculative decoding**: INT8 weights with BF16 activations (W8A16) paired with `DFlash2` (`K=7`), holding a steady mean acceptance length of **4.32**.

![Figure 1: MIT Han Song lab's four robotics efficiency demos, highlighting PEAR (Qwen3.8-27B) optimized here on Ascend 910C](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig1-pear-context-en-ab3ebd.png)

---

## 2. TL;DR

Under strict same-protocol **`c6`** benchmarks (12 VLA low-seed inputs × 2, concurrency 6, 256 output tokens):

| Metric | Baseline (`fasttopp`) | After TTFT Cuts | **Next-Wave Final** | vs. Baseline |
|---|---:|---:|---:|---:|
| **TTFT (ms)** | 184.8 | 70.3 | **65.1** | **−64.8%** |
| **raw tok/s** | 495.05 | 529.86 | **533.50** | **+7.8%** |
| **acceptance-normalized tok/s** | 114.85 | 122.67 | **123.51** | **+7.5%** |
| **TPOT (ms)** | 11.14 | 11.04 | **10.98** | −1.4% |
| **mean acceptance length** | 4.3088 | 4.3200 | **4.3200** | flat |
| **greedy hash** | PASS | PASS | **`GREEDY_HASH_PASS`** | pass |

*(Historical reference only: an earlier no-draft `bs=3 / output=768` upstream default run scored `130.42 tok/s` / `263.3 ms` TTFT / `21.94 ms` TPOT — different protocol, never used as the same-protocol denominator.)*

Four highlights:
1. **Three surgical TTFT fixes cut `184.8 → 70.3 ms`**: vectorized Triton CoW cache page-copy (`−59.1 ms`), 48-layer GDN uniform flatten + dropping `.contiguous()` (`−23.9 ms`), and 12 ms idle prefill coalescing (`−31.5 ms`). Per-input TTFT improved **12/12** (mean `−61.59%`, median `−62.21%`).
2. **Two upstream `vllm-ascend` backports pushed further to `65.1 ms`**: tiled Triton SwiGLU (PR `#26379`) and `fused_gdn_prepare` (PR `#23401`) trimmed another `7.4%` off TTFT and nudged raw throughput to **`533.50 tok/s`**.
3. **Two honest negative results kept the codebase clean**:
   - **18-shape WQMM layout microbenchmark**: live `FRACTAL_NZ + (N,1)` stride + `(1,N)` scale + omitted zero offset is already optimal; ND or alternate NZ layouts regress **`+10.1%` to `+56.2%`**.
   - **Custom `fused_gdn_spec_decode` kernel**: passed **12/12 CPU** and **5/5 CANN** checks, yet verify `6×8` ran at **`144.8 µs`** vs. **`138.0 µs`** live → **`NO-GO as-is`**.
4. **No task-level regression**: on a 5-episode `libero_goal` solvable sample A/B, `B_optimized` scored **1/5** vs. **1/5** `A_baseline`. All new knobs remain strictly opt-in.

![Figure 2: Same-protocol c6 TTFT reduction and raw / acceptance-normalized throughput progression](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig2-ttft-progression-en-e6e6a1.png)

---

## 3. Earlier Groundwork: From `qdraft` to Custom Ascend C Exact Top-p

Prior to the TTFT deep dive, three earlier milestones established the `c6` baseline:
- **Concurrency & fine-grained prefix cache**: raised capacity from 4 to 6 (`max4_c6 → max6_c6`, raw `285.62 → 426.60 tok/s`, TTFT `1215.3 → 329.2 ms`), fixed prefix cache padding, and enabled `PREFIX_MATCH_UNIT=4`.
- **Quantized draft (`qdraft`)**: W8A16 `DFlash2` draft, zero-offset omission + `(1,N)` scale, and a draft-only W8A16 `lm_head` (`PEAR_ASCEND_DRAFT_QUANT_LMHEAD=1`), reaching `473.54 tok/s` / `181.8 ms` TTFT / `11.78 ms` TPOT.
- **Custom Ascend C exact top-p (`PEAR_ASCEND_FAST_TOPP=1`)**: `c6-quantdraft → c6-fasttopp-spec` improved raw `473.54 → 495.05 tok/s` (`+4.5%`), normalized `110.50 → 114.85 tok/s` (`+3.9%`), and TPOT `11.78 → 11.14 ms` (`−5.4%`), with TTFT flat at `184.8 ms`.

---

## 4. Three Surgical Cuts: `184.8 ms → 70.3 ms`, Then `65.1 ms`

![Figure 3: The three profile-identified TTFT bottlenecks and their before/after impact](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig3-ttft-bottlenecks-en-df7e95.png)

### 4.1 Cut 1: Vectorized Triton Prefix-Cache CoW Copy (`184.8 → 125.7 ms`)

Profiler timelines immediately caught a glaring pre-prefill spike: **`copy_kv_cache_blocks_inplace` burned ~77 ms of device time** before the batch even started. In `vllm_ascend/worker/utils.py`, the stock path called `torch.stack` and looped over blocks with Python `.copy_()`, spawning **1,620 `ViewCopy / Slice` micro-ops**.

Adding a vectorized Triton `_copy_cache_pages_kernel` (while keeping the fallback for non-contiguous page-strided MLA views) dropped device copy time from **`~77 ms` to `3.6 ms`**, cutting TTFT to **`125.7 ms` (`−32.0%`)** with `GREEDY_HASH_PASS`.

### 4.2 Cut 2: 48-Layer GDN Uniform Flatten + Strided View (`125.7 → 101.8 ms`)

Next, single-token stateful prefill routed all **48 GDN layers** through `_flatten_recurrent_state_indices`'s generic slow path (`cumsum` / `searchsorted` / `arange` / `clamp` + AICPU dispatch), skewing TP ranks so rank 0 stalled on allreduce (`~33 ms` in the prefill window).

Setting `GDNAttentionMetadata.uniform_spec_sequence_length=1` in `gdn_attn_builder.py` when host lengths match, returning the `state_indices[:, 0]` **strided view** directly, and dropping the unnecessary `.contiguous()` copy cut TTFT to `116.6 ms` and then **`101.8 ms`**, while collapsing prefill allreduce from **`~33 ms` down to `1.95 ms` / 130 calls**.

### 4.3 Cut 3: Idle Prefill Coalescing (`101.8 → 70.3 ms`)

With scheduler debug logs enabled, the remaining `100–276 ms` tail spikes weren't kernel problems at all: **six concurrent requests reached the engine only `7–11 ms` apart, yet the first arrival immediately launched prefill**, fracturing bursts into serial `1+5` or `4+2` steps.

Adding `_coalesce_idle_prefills()` in `vllm/v1/engine/core.py` (opt-in via `PREFILL_COALESCE_MS=12`; `0` restores default behavior) holds an idle engine for up to 12 ms while `waiting` is non-empty. Every `c6` burst merged into a single `total=6 new=6` prefill step, dropping the clean-run TTFT to **`70.3 ms`**, raw `529.86 tok/s`, and normalized `122.67 tok/s`.

### 4.4 Next-Wave: Two Upstream `vllm-ascend` Backports (`70.3 → 65.1 ms`)

Backporting two upstream optimizations completed the stack:
- **PR `#26379`**: tiled Triton SwiGLU (`swiglu_triton` on NPU + BF16/FP16 + contiguous 2D inputs);
- **PR `#23401`**: `fused_gdn_prepare` (fuses `mixed_qkvz` + `ba` split/reshape/contiguous when `num_tokens > 1`).

The clean `c6-nextwave` run landed at **`65.1 ms` TTFT (`−7.4%` vs. `70.3 ms`, `−64.8%` vs. `184.8 ms`)**, **`533.50` raw tok/s**, **`123.51` normalized tok/s**, **`10.98 ms` TPOT**, and **`GREEDY_HASH_PASS`**.

| Stage | raw tok/s | norm tok/s | TTFT (ms) | TPOT (ms) | acc len | Greedy |
|---|---:|---:|---:|---:|---:|---|
| `qdraft` start | 473.54 | 110.50 | 181.8 | 11.78 | 4.2854 | PASS |
| **`fasttopp` baseline** | **495.05** | **114.85** | **184.8** | **11.14** | **4.3088** | **PASS** |
| CoW Triton page-copy | 501.98 | 117.62 | 125.7 | 11.20 | 4.2662 | PASS |
| GDN uniform flatten | 507.79 | 117.58 | 116.6 | 11.14 | 4.3127 | PASS |
| Drop `.contiguous()` | 515.85 | 119.42 | 101.8 | 11.09 | 4.3174 | PASS |
| Prefill coalescing 12 ms (clean) | 529.86 | 122.67 | 70.3 | 11.04 | 4.3200 | PASS |
| **Next-wave final** | **533.50** | **123.51** | **65.1** | **10.98** | **4.3200** | **PASS** |

---

## 5. Equally Valuable Negative Results

![Figure 4: WQMM layout microbenchmark (weighted delta vs. live) and custom fused_gdn_spec_decode NPU A/B](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig4-negative-results-en-ab42a9.png)

### 5.1 WQMM Layout Microbenchmark (Verdict: Keep Live, ~0% Gain Left on the Table)

WQMM (`aclnnWeightQuantBatchMatmulV2`) accounts for **49.34% / 50.64%** of total kernel duration on rank0 / rank1 (37,264 calls, 13 unique shapes). Before writing a custom kernel, we swept 18 shapes (13 profile + 5 `M=16`) × 8–10 layout/flag candidates under cold streaming (>L2 working set: 503–954 MB vs. 168 MB L2):

- **Live optimal**: `FRACTAL_NZ`, stride `(N,1)`, scale `(1,N)`, omitted zero offset, `inner_precise=0`.
- `nz_scale1d` (`+0.25%`) and `nz_ip1` (`+0.74%`): noise / bitwise identical.
- `nd_trans` (`+10.14%`), `nz_from_view` / `nz_nk_transpose` (`+21.75% / +22.08%`), `nd_contig` (`+56.19%`): clear regressions.
- `npu_weight_quant_preprocess` fails on `Ascend910_9362` (`Unsupported NPU architecture: 255`).
- `msopprof` confirms it is strictly **weight-bandwidth bound** (`aic_mte2_ratio = 0.7446` standalone, **`0.81–0.91`** in live `M=48` profile, vs. MAC ratio `0.21–0.23`).

Decision: **no live change**. Further gains require a custom Ascend C W8A16 kernel or `WQMM + SwiGLU` epilogue fusion.

### 5.2 Custom `fused_gdn_spec_decode` Kernel (Verdict: `NO-GO as-is`)

We built a full C++ host wrapper + Python ctypes launcher on top of our spike kernel and fixed a subtle `STATE_FP32` synchronization bug (manual `SetFlag/WaitFlag` colliding with `TQue` auto-sync at `vTiles=2`). Correctness passed **12/12 CPU** tests and **5/5 CANN** `npu_recurrent_gated_delta_rule` comparisons (max out diff `≤ 6.10e-5`, max state diff `≤ 9.77e-4` = 1 bf16 ULP).

On real NPU device-event A/B timing (40 AIV blocks optimal):
- **verify (`6×8 = 48 tokens`)**: CANN op alone `122.0 µs`, live full path (gating + l2norm + CANN) **`138.0 µs`**, custom kernel **`144.8 µs`** (~5% slower than live!).
- **decode (`6×1 = 6 tokens`)**: CANN op `27.1 µs`, custom kernel `30.5 µs` vs. live `42.0 µs` (~27% faster on small-T decode only).

Why? Every verify call writes **`36 MiB` (BF16) / `72 MiB` (FP32)** of state checkpoints (`≥ 260–525 GB/s` store lower bound alone), and `vTiles=2` recomputes q/k norm with heavy scalar spills and barriers. Decision: **`NO-GO as-is`**.

*(Side note on `CANN 9.3.0.P257`: `npu_recurrent_gated_delta_rule` required `actual_seq_lengths = [0] + lengths` to avoid silently skipping request 0, and crashed with `0x800000` on back-to-back identical-config calls — so CANN timings ran one call per fresh process.)*

### 5.3 Other Rejected Experiments

| Experiment | raw | norm | TTFT (ms) | Greedy | Action |
|---|---:|---:|---:|---|---|
| `cudagraph_mode=FULL` | 493.82 | 115.48 | 201.7 | PASS | TTFT regressed, reverted |
| Target `q=1 FULL graph` | 486.98 | 115.36 | 94.0 | **FAIL** | Greedy mismatch, removed |
| FlashComm1 | 493.32 | 110.65 | 173.2 | PASS | Lower normalized tok/s, rejected |
| `K=9` draft length | 433.90 | 93.82 | 196.8 | PASS | Both throughput and TTFT regressed |

*(WQMM inspection and GDN static auditing again leveraged `acu`, my personal profiling tool still in preparation and not released yet — the runs also surfaced a few multi-key L1I and TQue-lowering heuristic refinements to fold back in.)*

---

## 6. Three Takeaways

1. **TTFT often hides in glue ops and scheduling jitter.** CoW micro-copies (1,620 ops), 48-layer GDN AICPU index prep, and 7–11 ms burst splitting accounted for **`114.5 ms`** without touching the main matmul.
2. **Prove what *not* to change with the same rigor.** Both the WQMM sweep and the custom GDN A/B were negative results — and both prevented wasted complexity while exposing the real 36–72 MiB/layer checkpoint write wall.
3. **Keep defaults conservative and gate everything with greedy hash.** `q=1 FULL graph` nearly halved TTFT and still broke greedy determinism — without hard correctness gates, fast numbers lie.
