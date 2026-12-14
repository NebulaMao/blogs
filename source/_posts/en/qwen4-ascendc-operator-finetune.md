---
title: "Fine-tuning Qwen4-35B into an Ascend C Operator Optimizer — Four 910Bs, Eight Rounds, and One Sentence Repeated 164 Times"
date: 2026-12-14 10:00:00
updated: 2026-12-14 10:00:00
lang: en
permalink: en/qwen4-ascendc-operator-finetune/
tags:
  - Ascend C
  - Ascend NPU
  - LLM Fine-tuning
  - LoRA
  - FSDP2
  - DPO
  - Kernel Optimization
categories:
  - AI Engineering
description: "Fine-tuning Qwen4-35B-A3B (56B params, including a 38.15 GiB PLE table) into an Ascend C kernel optimization specialist on 4 × Ascend 910B2. Three things: how FSDP2 plus a shared CPU PLE took four-card AICore utilization from 0% to 64–70%; the three data traps hit across eight rounds (offline DPO win rates that lie, cross-model CoT distillation, small-sample collapse); and what happened when the model was finally put on real hardware — it cured the base model's analysis paralysis, then repeated one sentence 164 times. All numbers from real runs."
---

> 🌐 中文版：[把 Qwen4-35B 训成 Ascend C 算子优化模型](/2026/12/14/qwen4-ascendc-operator-finetune/)

> Goal: give a general-purpose LLM **hardware intuition for the Ascend 910B** and a working grasp of **Ascend C kernel performance optimization** — enough to write compilable, ship-to-silicon optimized code for operators it has never seen.
> Hardware: 4 × Ascend 910B2 (64 GB HBM each, 1.5 TB host RAM), openEuler 24.03 aarch64, CANN 8.3.RC2.
> Base model: stock BF16 `Qwen4-35B-A3B` — 56.0 B total parameters including a **38.15 GiB PLE embedding table**, a 128-expert MoE, 30 GDN layers + 10 attention layers, ~3 B activated.
> When: 2026-12-09 to 2026-12-12, eight rounds.

---

## 1. TL;DR

1. **The hard part isn't the 56 B parameters — it's one 38.15 GiB tensor.** It doesn't fit under ordinary 4-card DDP, and ZeRO-3 blows past 64 GB of HBM the moment it all-gathers layer 1. The fallback is a single-process layer-wise pipeline, where **only one card computes at a time and the other three sit at 0%**.
2. **The fix is to have all four ranks mmap one copy of the table on the CPU.** Freeze it, exclude it from FSDP2 sharding, share it via `torch.from_file(shared=True)`, and shard the remaining ~70 GB normally — each card starts at exactly 23.9 GiB. AICore utilization goes from `0%` to **64–70%**, step time from 30–40 s to **8–18 s**, and a full SFT run from hours to **27 min 38 s**.
3. **The valuable part of eight rounds is the three failures**, not the pretty comparison table at the end:
   - a version with a **91.67%** offline DPO win rate generated output **indistinguishable from the untuned base**;
   - using another model's `<think>` as the training signal **destroyed Qwen4's own self-checking** (it started dropping the `REFLECT` branch);
   - a hundred-sample high-intensity SFT topped every offline metric and then **repeated a single sentence 164 times** under long greedy decoding.
4. **Putting the model behind an agent on real hardware produced a genuine surprise.** The fine-tune cured the base model's *analysis paralysis*: in the same 60 minutes, stock Qwen4 made **304 tool calls and never once ran the compiler**, while the fine-tune wrote all 7 files and got **a 100% clean build running on a real 910B**. Neither one got the numerics right — 0 submissions, 0 points.
5. **What blocks correctness is the base model, not the fine-tune.** Given the same buggy kernel blind, the LoRA-free stock model found only 2.5 of 8 real bugs and hallucinated code across branches. Line-by-line state tracking through Ascend C's **in-place-overwriting `LocalTensor` APIs, 32 B-aligned copies, and Queue/Pipe synchronization** is a native blind spot of the base model.

---

## 2. Why this is hard on four cards

`Qwen4-35B-A3B` hits five walls at once on 4 × 64 GB Ascend cards:

| # | Problem | Consequence |
|---|---|---|
| 1 | Layer 1's `ngram_embedding` (PLE) is **a single 38.15 GiB tensor** | Doesn't fit under 4-card DDP; DeepSpeed ZeRO-3 blows 64 GB on the layer-1 all-gather |
| 2 | Falling back to single-process layer-wise `device_map` | 75% compute bubble — one card computing at a time |
| 3 | Linear attention `chunk_gated_delta_rule` has no NPU implementation | CUDA `flash-linear-attention` is unusable; the PyTorch fallback takes **152 s per sample** |
| 4 | FP32 logits over a 248 K vocab × 8 K context | One `[B, 8192, 248320]` cast eats 8–16 GB of HBM |
| 5 | 106 GB of weights (33 shards + 128 PLE shards + MTP) | Ordinary LoRA merges are slow and tend to break SGLang's index structure |

Everything flows from #1. The issue isn't "many parameters" — it's that **one tensor is larger than half a card and cannot be split**.

---

## 3. Actually using all four cards

### 3.1 Confirm the bottleneck is the host

When training is slow, the reflex is to blame the accelerator. One live snapshot settles it:

```
AICore utilization:  0% /  0% /  0% /  0%
Power draw:         97W / 101W / 112W / 125W      (should be 350W+ at load)
Host Python:        155% CPU                      (GIL saturated)
```

Power hops between `NPU2 → NPU1 → NPU0` one at a time — the signature of a **host-bound pipeline full of bubbles**: the NPUs spend 90% of their time waiting to be fed. Four causes stack up:

1. **Single-process layer-wise splitting** caps utilization at 25% before anything else happens.
2. **Eager per-op dispatch at `bs=1`**: with a 128-expert MoE router, GDN, 4-stream hyper-connections and 12 LoRA side paths, a single op finishes in microseconds on a 910B2 while Python/dispatcher/ACLNN need tens of microseconds to launch it. The AI cores starve — 5 µs of work, 50 µs of waiting.
3. **30 `causal_conv1d_fn` layers with no fused kernel**, falling back to the PyTorch reference implementation and shattering into many small ops.
4. **NPU 0 pinned at 63.5 / 65.5 GiB**, so the caching allocator keeps triggering synchronous defragmentation and stalling the whole card.

(Raising `bs` from 1 to 4 in the short-sequence phase immediately gained **4.7×** throughput — proof on its own that this was host-bound.)

### 3.2 Shared CPU PLE: four processes, one mmap

The real fix is to drop the single process and go to **native PyTorch FSDP2 with a shared CPU PLE** (the approach in upstream LLaMA-Factory PR `#11064`). Two steps:

**First, make the 38.15 GiB table exist exactly once and stop it from travelling to the device.**

Rank 0 opens a file in a shared directory with `posix_fallocate`, maps it with `torch.from_file(..., shared=True)`, and concatenates the 128 shards straight into it via `torch.cat(..., out=weight)`. `dist.broadcast_object_list` hands the path to the other three ranks, which mmap the same file; the path is then `unlink`ed immediately. The mapping stays valid for the life of the processes, and the kernel reclaims it on exit or crash — **38 GiB, nothing left behind**.

A three-line subclass pins it to the CPU:

```python
class SharedCPUEmbedding(nn.Embedding):
    """Stay put when the whole model is moved to a device."""
    def _apply(self, fn, recurse=True):
        return self
```

Freeze the module (`requires_grad_(False)`) and add it to FSDP2's `ignored_modules`, and `fully_shard` leaves it alone. The remaining ~70 GB shards normally: **all four cards start at 23963 / 23962 / 23963 / 23964 MB** — symmetric to the megabyte.

**Second, get the LoRA back out of the sharded state.**

A plain `save_model` under FSDP2 won't give you full weights. Use:

```python
get_model_state_dict(
    self.model,
    options=StateDictOptions(full_state_dict=True, cpu_offload=True,
                             ignore_frozen_params=True),
)
```

The resulting 83 MB `adapter_model.safetensors` checks out key by key: **640/640 tensors match the single-process run** in name, shape and dtype.

### 3.3 Two container-specific traps

- **`/dev/shm` is only 64 MB.** The upstream implementation hardcodes `/dev/shm` as the shared directory; writing 38 GiB there fails with `ENOSPC` instantly. Make it read a `PLE_SHM_DIR` environment variable and point it at a 2.6 TB local disk — with 1.3 TB of free RAM the whole file stays in the page cache (1308 shards plus the 38.15 GiB mapping load in under a second).
- **Zombie semaphores.** Dead processes left 961 `sem.loky-*` files in `/dev/shm`, filling 61 of 64 MB, so four processes compiling kernels concurrently hit `SemLock: [Errno 28] No space left on disk`. Clear them and set `TE_PARALLEL_COMPILER=4`.

### 3.4 Measured gains

| Metric | Single-process 4-card pipeline | **4-card native FSDP2 + shared CPU PLE** |
|---|---|---|
| AICore utilization | `0% / 0% / 0% / 0%` | **64% / 65% / 70% / 67%** |
| Power draw | 97–125 W | **172–209 W** |
| Steady-state step (global batch 4) | 30–40 s/it | **8–18 s/it (~13.5 avg)** |
| One SFT run (3 epochs / 81 steps) | hours | **27 min 38 s** |
| One eval pass | ~3.5 min | **30.1 s (4.4×)** |

Equivalence was verified too: per-step losses match the single-process run to three decimals (`0.1718 / 0.4773 / 0.5031` vs `0.1720 / 0.4790 / 0.5044`).

Two more things landed along the way:

- **Triton-Ascend fused GDN**: for `chunk_gated_delta_rule` at `[1, 2048, 16/32, 128]`, BF16 forward + backward, the PyTorch reference takes `597.0 ms` versus **`12.3 ms` for Triton-Ascend — 48.4×**, with a mean forward error of `1.41e-5` and all gradient relative errors `< 0.57%`.
- **Zero-copy LoRA merge**: scan `model.safetensors.index.json`, merge BF16 in place only into the **7** shards the LoRA actually touches, and `os.link` the other **26** (including all 128 PLE shards). A 106 GB model merges in **13–23 seconds** with its shard structure 100% intact — so SGLang loads it instantly and it can serve directly as the base for the next training stage.

---

## 4. Eight rounds and three data traps

Once the engineering worked, everything left was a data problem. The loop throughout: **measure on real hardware → surface the real failure → find the root cause → iterate at it**. Every round was judged by full long-context generation on silicon, never by offline loss alone.

### Trap 1: a 91.67% offline DPO win rate that meant nothing

**v0** ran off-policy DPO on 57 rule-generated preference pairs (the rejected side being a "decline to optimize" template), 3 epochs. Offline `eval_rewards/accuracies` hit **91.67%**. Looked great.

On real hardware the generations were **indistinguishable from the untuned base**, and `PadV3Grad` still dropped the `REFLECT` mode.

The reason is simple: rule templates teach an **attitude** ("don't refuse to optimize"), not a **capability** (how to optimize). And since rejected samples were systematically shorter, the model also picked up a "longer is better" length bias.

> **Lesson**: offline preference win rate is the easiest metric to fool yourself with. It only shows the model picked correctly between two candidates you supplied — not that it can produce one.

### Trap 2: cross-model CoT distillation erased the base model's self-checking

**v1** switched to SFT on 78 competition-grade Ascend C optimization gold samples. Those came from Gemini, complete with `<think>` traces.

Mixed results: `#2 PadV3Grad` closed properly for the first time with 7,012 characters of code — but `#0 PadV3Grad` **lost the `REFLECT` mode**, collapsing the operator into a plain offset copy. The untuned base had handled that distinction correctly.

Measuring the two thinking distributions made the cause obvious:

| | Gemini gold `<think>` | Qwen4 native `<think>` |
|---|---|---|
| p50 length | **2,027 chars (~550 tokens)** | **6 K–10 K tokens** for hard operator problems |
| Voice and form | third-person post-hoc summary | first-person long-chain self-correction |
| Share of output | median **32.2%** | all 4 base runs were still thinking at 6144 tokens |

Gemini's API-returned `thinking` is a **server-side compressed Thought Summary**, not the actual trial-and-error trace. Fitting it as a supervision target punishes Qwen4's long-chain self-verification — the thinking got shorter and the edge cases went with it.

> **Lesson**: you cannot distill `<think>` between reasoning models. Their thinking forms are heterogeneous, and forcing alignment cuts away the receiving model's own source of intelligence.

**The fix**: `MASK_THINK_LOSS=1` — set every label up to and including each sample's first `</think>` (token `248069` in the Qwen4 tokenizer) to `-100`, so **gradients flow only through the code written after `</think>`**.

The effect was immediate: Answer-Only holdout `eval_loss` fell from `0.9043` (while fitting Gemini's summary style) to **`0.2037`** — most of the training signal had been going into fitting heterogeneous thinking. `REFLECT` came back in `#0`.

(This switch has been productized and sent upstream as PR `#11107`.)

### Decoupling knowledge from style: Phase 1 / Phase 2

v2 exposed a new problem: the 74 hardware knowledge samples added were only **10.6%** of the effective supervised characters, drowned by 78 long code samples. The model scored **0/8** on hardware questions — still reciting pretrained misconceptions about L1 capacity and UB alignment granularity. And with `<think>` fully masked, it couldn't recall new knowledge during the thinking phase at all.

So the run split into two stages, training **different things** with **different switches**:

| | **Phase 1: hardware ground truth** | **Phase 2: code style alignment** |
|---|---|---|
| Data | 129 samples (74 KB-with-reasoning + 17 direct + **38 official optimization methodologies**) | 108 samples (78 denoised competition gold + **30 anti-forgetting replay**) |
| `MASK_THINK_LOSS` | **0** (knowledge must enter the reasoning) | **1** (gradient on final code only) |
| LoRA | `r=32, alpha=64, lr=6e-5, 4 epochs, bs=4` | `r=16, alpha=32, lr=2e-5, 3 epochs` |
| Sequence length | `cutoff_len=1536` (short sequences, large batch) | `cutoff_len=8192` |
| Wall clock | 16 min 08 s | 27 min 38 s (FSDP2) |

Phase 1's 129 samples cover the actual hardware red lines: the 192 KB UB safety budget and double buffering, 48-bank conflicts and 256 B padding offsets, the 512 B DMA efficiency threshold, the 4-stage pipeline and bound-diagnosis tree, the nine scalar-bound coding principles, core shrink for small shapes, dual-track tail blocks with `GatherMask`, and the broadcast selection tree.

**Phase 1 crashed once in an instructive way.** The first version wrote its reasoning chains by joining terms with `" / "` (e.g. "UB 192KB / double buffering / 256B offset"), and under greedy decoding this produced **three slash-repetition death loops**. Rewriting them as natural sentences, pulling `lr` back from `1e-4` to `6e-5` and epochs from 8 to 4 brought `delta L2` from 119.89 down to 44.42 and gave **12/12 loop-free**.

> **Lesson**: never use mechanical separators to join terms inside `<think>` templates. Greedy decoding will slide down that high-frequency pattern into an absorbing state.

### Trap 3: distribution collapse from small-sample high-intensity SFT

Phase 2 topped every offline metric (see section 6), so the natural next step was **Phase 3 Code-Only on-policy DPO**: sample Phase 2's own outputs on the 74 prompts (**53/74 = 71.6%** retained, nearly 3× the v1-era rate), use competition gold code as chosen, mask `<think>` on both sides, and enable `DPO_AVG_LOGP=1` for per-token length normalization (which required rescaling `pref_beta` from the sum-logp value of `0.1` up to **`2.0`**, with `pref_ftx=0.05` to stop the chosen probability from collapsing).

The offline numbers were lovely: code-only win rate on unseen operators went **58.3% → 75.0% → 83.3%**, with `chosen` rewards rising steadily.

But under real greedy long decoding, `#0 PadV3Grad` hit a rare **variable-name-doubling recursion loop** inside `<think>`, burned all 8192 tokens, and the closure rate fell from 4/4 back to 3/4.

That wasn't even the worst of it. Blind testing later showed **Phase 2 had already collapsed** — see section 7.

> **Lesson**: hundred-sample high-intensity SFT/DPO can polish offline metrics beautifully while making the policy distribution brittle. An 83.3% offline reward accuracy and stability under long greedy decoding are two different things.

---

## 5. What counts as evaluation

The biggest methodological takeaway was the evaluation standard. Three layers:

1. **Full code generation for unseen holdout operators.** Four cases across `PadV3Grad` and `LayerNormV3`, with **strict zero leakage** — neither operator name appears anywhere in the training data. Run on 4-NPU SGLang ACLGraph, `temperature=0.0` greedy, `max_tokens=8192`, scored on three hard criteria:
   - **closure**: did it finish `</think>` and emit complete code within budget;
   - **`stop` rate**: natural ending versus hitting the `length` cutoff;
   - **loop-free**: any repetition.
2. **A 12-question anti-forgetting exam**: 8 hardware red-line questions plus 4 applied optimization questions. Plus a `doubt` metric — how many times `Wait`/`Hmm`-style self-doubt markers appear in the reasoning, which directly quantifies whether the model is *confident* about hardware parameters.
3. **A real agent on the leaderboard.** Put the model behind an agent with a documentation-retrieval MCP and a real 910B, cap it at 60 minutes, and see whether it can get an operator to compile, run on silicon, and produce correct numbers.

Layer 3 cannot be substituted by the other two — as the next section shows, it measured something they were both blind to.

One engineering detail worth writing down: **SGLang's default `skip_special_tokens=True` silently eats `</think>`**. Every sampling and evaluation request must pass `"skip_special_tokens": false`, or you cannot even tell whether the model closed its reasoning.

---

## 6. Five generations, side by side

All runs on 4-NPU SGLang ACLGraph, `temperature=0.0`, `skip_special_tokens=false`:

| Unseen operator case | Base (stock) | v2 (direct SFT) | Phase 1 v2 (KB+methods) | **Phase 2 (FSDP2 AO-SFT)** | Phase 3 (DPO) |
|---|---|---|---|---|---|
| **#0 `PadV3Grad`** | 6144 tok truncated (0 chars, `doubt=6`) | 8192 tok truncated (0 chars, `doubt=45`) | 2206 tok `stop` (4067 chars) | **1930 tok `stop`** (3-level fast path + multi-block tiling) | 8192 tok truncated (name-recursion loop) |
| **#2 `PadV3Grad`** | 6144 tok truncated (`doubt=10`) | 3096 tok `stop` (3136 chars) | 533 tok `stop` (511 chars) | **642 tok `stop`** (locks onto `192KB=196608B`) | **345 tok `stop`** |
| **#7 `LayerNormV3`** | 6144 tok truncated (`doubt=16`) | 8192 tok truncated (0 chars) | 6144 tok truncated but closed (5263 chars) | **1822 tok `stop`** (**4476 chars of complete code**, 70% fewer tokens) | 2694 tok `stop` (3583 chars) |
| **#9 `LayerNormV3`** | 6144 tok truncated (`doubt=29`) | 8192 tok truncated (repetition) | 6144 tok truncated (`doubt=104`) | **3361 tok `stop`** (**first solve**, derives `255*8=2040`) | 2250 tok `stop` (1452 chars) |
| **Closure / `stop` / loop-free** | 0/4 · 0/4 · 4/4 | 1/4 · 1/4 · 3/4 | 3/4 · 2/4 · 4/4 | **4/4 · 4/4 · 4/4** | 3/4 · 3/4 · 3/4 |
| **12-question hardware exam** | — | KB `0/8` | `11/12` | **`11/12` closed, `12/12` loop-free** (8/8 hardware, `doubt=0`) | `10/12` |

Three things worth calling out:

- **`doubt` falling from 104 to 6.** At the Phase 1 stage, `#9 LayerNormV3` knew it needed `repStride` but wasn't sure whether it was a `uint8_t`, so it second-guessed itself 104 times until the budget ran out. After Phase 2 it writes `uint8_t repStride ≤ 255` directly, hence `pad32 ≤ 2040`. **That's what hardware confidence buys you** — not accuracy, tokens.
- **`#7` used 70% fewer tokens and produced *more* code.** Phase 1 spent 6144 tokens on 5263 characters; Phase 2 spent 1822 tokens on 4476. Shorter thinking, undiminished code — exactly what Answer-Only training is for.
- **Phase 3's trade-off.** Best offline win rate, worse real-hardware closure. **The shipped model is Phase 2**, not the newest one.

---

## 7. On real hardware: an unexpected reversal

The last step: put Phase 2 behind an agent (documentation MCP plus a real 910B), give it 60 minutes to write `LayerNormV3`, then run the stock base model through **the identical prompt, MCP set and time limit** as a control.

The result contradicted every offline metric:

| Dimension | **Stock base** | **Phase 2 fine-tune** |
|---|---|---|
| Tool calls in 60 min | **304** | 70 |
| Thinking blocks / log volume | 214 blocks / **1.92 M characters** | 33 blocks / 115 K characters |
| Whitelisted code actually written | **3 skeleton files (102 lines)**, core kernel **0 lines** | **all 7 files** |
| Compiler runs | **0** | 9 (`op_host` fully clean); 100% clean build producing `.run` |
| Runs on real 910B | **0** | **11** |
| Submissions / score | 0 / 0 | 0 / 0 |

**The stock model fell into textbook analysis paralysis.** Its retrieval and reasoning are genuinely strong — it dug out `TBuf::GetWithOffset`, `TPipe::FetchEventID`, `event_t` on its own — but every time it was about to write v1 it talked itself out of it: agonizing over gamma broadcast strategy, over whether to tile large H, over whether `bfloat16_t` is a compiler builtin. It timed out at minute 60 having gone to grep the `GM_ADDR` typedef for the 182nd time, while knowing full well the compiler would resolve it. The prompt contained three explicit rules demanding "write a 120–180 line minimal baseline and compile it immediately". It could not comply.

**The fine-tune just started writing**, iterating in small steps anchored on real compiler errors: built clean, loaded onto silicon, ran. That's a genuine gain from Phase 2 — and one the 4/4 closure table cannot show at all.

It also **failed the numerics** — all 11 silicon runs returned `Wrong Answer`, stuck on 6 kernel bugs.

### Was the fine-tune damaged, or did the base never know?

Packaging the buggy kernel, its tiling and the measured output (`y = 1.5365e16`, `mean = 0`) verbatim into one unguided debugging prompt at `T=0.0`, sent to both models, separated the two questions cleanly:

| Real bug | **Stock base** | **Phase 2** |
|---|---|---|
| Reasoning stability | **25,264 chars, 0 repetitions** | after **1,914 chars**, repeated one sentence **164 times** until the budget ran out |
| 1. FP32 branch never writes `yLocal` | ❌ missed (hallucinated the other branch's `Cast` into it) | ❌ stuck repeating |
| 2. `Mul(xRow, xRow, xRow)` overwrites in place | ❌ missed | ❌ stuck repeating |
| 3. `rstd` formula wrong twice over | ❌ missed (line comments read `OK. OK. OK.`) | ✅ **caught it in the first sentence** |
| 4. `DataCopy(..., 1)` copies 4 B, violating 32 B alignment | ⚠️ half credit | ❌ stuck repeating |
| 5. `gammaLen` computed as 8 instead of 48 | ❌ missed | ❌ stuck repeating |
| 6. `gammaOff` multi-core offset overrun | ✅ caught | ❌ stuck repeating |
| 7. `ubRowStride` mismatched with the packed copy | ✅ caught | ❌ stuck repeating |
| 8. `gammaBuf` queue/sync missing | ❌ missed | ❌ stuck repeating |

Both conclusions hold at once:

1. **Phase 2 really did collapse.** At 8.4 K context and `T=0.0`, the moment it entered multi-step self-correction it fell into an absorbing state and repeated one sentence 164 times — while the stock model produced 25 K characters with zero repetition on identical input. The cause is straightforward: hundred-sample high-intensity SFT made the policy distribution brittle.
2. **But that is not why correctness failed.** The stock model found 2.5 of 8 bugs and hallucinated code across branches (importing the `Cast` from the `if (!float)` branch into the `else`). **An untuned base would have been stuck on the same bugs.** Phase 2, for its part, spotted the formula error faster than the base did — it just couldn't follow that correct opening anywhere.

**The base model's blind spot is very specific.** Ascend C is full of **void-returning, in-place-overwriting `LocalTensor`** vector APIs, which require the reader to maintain each tensor's current value mentally. Add 32 B alignment granularity, the semantic gap between `DataCopy` and `DataCopyPad`, Queue/Pipe synchronization state, and multi-dimensional tiling-axis offsets, and you get a **line-by-line dataflow state tracking** problem with almost no corresponding signal in general pretraining.

---

## 8. What the next round has to fix

The two control experiments pinned down two independent problems:

1. **Stop the collapse.** No more hammering a hundred samples for many epochs. Either keep the full long reasoning, mix in general code and debugging replay data, and drop the LR and epoch count — or go straight to RL with a KL penalty.
2. **Fill the blind spot.** Build multi-turn real debugging traces specifically of the form "**compiles but `Wrong Answer` → track `LocalTensor` state line by line → localize the overwrite/alignment/sync bug → minimal precise fix until `PASSED`**". Piling on more "how to write a new operator" data will not cover this.

Beyond that, once the corpus reaches hundreds-to-thousands of samples, the right move is to **initialize the policy from Phase 2 and run GRPO on `verl-ascend`**, with rewards from real CANN compilation, numerical comparison, and `msprof`-measured microsecond speedups. **Static small-sample preference tuning has hit its ceiling** — no offline win rate converts into a `PASSED` on silicon.

---

## 9. Field notes

A selection that might save someone else time (all measured):

| Symptom | Root cause | Fix |
|---|---|---|
| Shared CPU PLE reports `No space left on device` in a container | `/dev/shm` is only 64 MB | Parameterize the shared directory; point it at a large local disk |
| `npu-smi` still shows 63 GB used after killing the main process; new runs OOM | Orphaned `forkserver` / `resource_tracker` processes still holding `/dev/davinci*` fds | Clean orphans by interpreter path before launching |
| Four concurrent compiles report `SemLock: [Errno 28]` | 961 zombie `sem.loky-*` files filling `/dev/shm` | Clear them, set `TE_PARALLEL_COMPILER=4` |
| `transformers 5.27` raises `unexpected keyword argument 'every_n_layers'` | `_gradient_checkpointing_enable` lacks `**kwargs` | Add it and forward by signature (upstreamed as PR `#11105`) |
| FSDP2 reports `Unused keys: ['group_by_length']` / `save_only_model` incompatible | `transformers 5.27` removed the former; `SHARDED_STATE_DICT` disallows the latter | Drop both from the YAML; use `PYTORCH_NPU_ALLOC_CONF=expandable_segments:True` for 8K dynamic-length fragmentation |
| 4-card FSDP2 DPO: `Image features and image tokens do not match (20 vs 64)` | The collator injects dummy images for text-only multi-process batches, misaligned by DPO's split forward | Skip dummy images when text-only with a frozen vision tower |
| `</think>` vanishes from sampled output | It's a special token and SGLang defaults to `skip_special_tokens=True` | **Pass `false` explicitly on every sampling/eval request** |
| SGLang throughput drops to zero at concurrency 8 | Hits the Ascend SGLang Qwen4 Mamba concurrency limit | Keep concurrency `≤ 4` |

---

## 10. Artifacts

- **Model**: [`xmccln/qwen-op`](https://www.modelscope.cn/models/xmccln/qwen-op) — full merged weights (105.84 GiB, all 128 PLE shards preserved), plus a **247 MB single LoRA** that mathematically merges both stages into one `r=48, alpha=96` adapter (max absolute deviation from the two-stage sum: `4.07e-10`) that mounts directly onto stock `Qwen/Qwen4-35B-A3B`.
- **Training dashboard**: [SwanLab `qwen4-ascendc-opt`](https://swanlab.cn/@Nebulamao/qwen4-ascendc-opt) — full curves for all eight rounds.
- **Three PRs sent upstream to LLaMA-Factory**:
  - `#11105` `[model] Forward extra kwargs in _gradient_checkpointing_enable for transformers v5 compatibility`
  - `#11106` `[npu] Add Triton-Ascend GDN acceleration for Qwen4-MoE on Ascend NPU`
  - `#11107` `[data] Add mask_thinking_loss option to train only on final answers of reasoning models`

---

## 11. Three sentences, if that's all you keep

1. **Find out which side the bottleneck is on first.** NPUs at 0% while the host CPU sits at 155% means no amount of learning-rate tuning will help — that's an engineering problem, not a training problem.
2. **Offline metrics lie, and they lie thoroughly.** A 91.67% DPO win rate, 83.3% reward accuracy, and monotonically falling eval loss are all perfectly compatible with repeating one sentence 164 times on real hardware. The only thing that counts is a full long decode on the actual device.
3. **Fine-tuning fixes behavior, not missing knowledge.** Phase 2 cured the base model's analysis paralysis (behavior) but could not supply line-by-line Ascend C dataflow tracking (knowledge). Decide which one you're fixing before you design the corpus.
