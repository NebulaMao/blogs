---
title: "Optimizing GridSample3D on Ascend 310P3 up to 220× — 15-Core Concurrency, 466 Eliminated MOV CTRL Flushes, and acu"
date: 2026-12-21 11:30:00
updated: 2026-12-21 11:30:00
lang: en
permalink: en/ascend-310p-gridsample3d-and-acu/
tags:
  - Ascend C
  - Ascend 310P
  - GridSample3D
  - Operator Optimization
  - CANN
  - Profiling
categories:
  - AI Engineering
description: "Four waves of Ascend C optimization for GridSample3D on Ascend 310P3 (dav-m200, 8 AIC + 7 AIV): starting from stock CANN 9.2.2 falling back 100% to AI_CPU (0.04–2.01 GB/s), through hardware micro-probes, 3D UB tile vgather + cross-C Strided-DMA, BiSheng disassembly forensics that eliminated 466 hot-loop MOV CTRL flushes, 15-core heterogeneous concurrency (99.5%–100% overlap), native FP16 zero-VCONV MAC, and a cross-core cacheline race fix — reaching 46.89× median, 39.25× geomean, and up to 220.17× speedup across 29 real 3D workloads. Also introduces acu, a self-built Ascend counterpart to NVIDIA ncu (still in preparation, not released yet)."
---

> 🌐 中文版：[在 Ascend 310P3 上把 GridSample3D 压出 220× —— 15 核异构并发、466 条 MOV CTRL 排障，以及打磨已久的昇腾版 ncu（acu）](/2026/12/21/ascend-310p-gridsample3d-and-acu/)

> Hardware: Ascend 310P3 (`dav-m200` / `dav-m200-vec`, 8 AIC @ 1060–1080 MHz + 7 AIV @ 1000 MHz, 256 KB UB, 16 MB L2, 204.8 GB/s theoretical DDR), 96-core Kunpeng-920 host, CANN 9.2.2 (measured on Device 1).
> Benchmark suite: 29 real 3D production shapes (autonomous driving BEV/Occupancy, 3D medical registration/segmentation, 3D vision/reconstruction/flow + stock `ops-cv` UTs), plus 6 unaligned & short-tail edge cases.
> All timings come from real-device `msprof`; memory safety verified with `mssanitizer --tool=memcheck` (0 errors).

---

## 1. What Is `GridSample3D` and Why Is It Hard to Optimize?

Before diving into numbers, a quick primer on what `GridSample3D` (the 5D/3D form of PyTorch `F.grid_sample`, or `aclnnGridSampler3D` in CANN) actually does: **given a 3D feature volume and a table of sampling coordinates, resample the volume at those coordinates.**

- **Inputs & math**: It takes a 5D feature volume `x` of shape `[N, C, D_in, H_in, W_in]` and a normalized coordinate grid `grid` of shape `[N, D_out, H_out, W_out, 3]` with `(x, y, z) ∈ [-1, 1]`. After unnormalizing coordinates into voxel space, it samples via `bilinear` (**trilinear interpolation** across 8 surrounding corners) or `nearest`, applying `zeros / border / reflection` padding and `align_corners` semantics, producing `[N, C, D_out, H_out, W_out]`.
- **Where it shows up in production**: Virtually anywhere 3D spatial features need alignment or warping:
  - **Autonomous driving**: 3D BEV / Occupancy models (SurroundOcc, FB-OCC, TPVFormer, UniAD, Voxel-RCNN) projecting features into 3D voxel grids;
  - **3D medical imaging**: CT/MRI registration and segmentation (VoxelMorph, TransMorph, MONAI) warping 3D volumes by deformation fields;
  - **3D vision & reconstruction**: Multi-view stereo cost-volume warping (MVSNet), TSDF fusion (NeuralRecon), ray sampling (Plenoxels), and 3D video flow.
- **Why it is notoriously hard on NPUs**: Unlike regular compute (MatMul) or contiguous streaming (Elementwise), every output point performs **irregular 3D coordinate lookup + 8-corner trilinear accumulation**. Worse, memory locality splits sharply by workload: BEV and medical registration cluster tightly, while Voxel-RCNN and Plenoxels scatter randomly across the entire volume.

On **Ascend 310P3**, stock CANN 9.2.2 simply falls back to `AI_CPU` for this operator, turning it into a glaring bottleneck across 3D pipelines. Here is the summary first, followed by all four optimization waves.

---

## 2. TL;DR

1. **Why is stock `aclnnGridSampler3D` painfully slow on Ascend 310P3?** In CANN 9.2.2, the built-in Ascend C kernel under `__CCE_AICORE__ == 200` only compiles 2D FP32 Bilinear; `CheckAiCoreSuppport()` returns `false` on 310P3, forcing **29/29 real scenarios (100%) to fall back to `AI_CPU`** with 0% AI Core / Vector Core utilization. Worse, **FP16 is 2.8×–3.4× slower than FP32 on `AI_CPU`**, taking up to `1,785.8 ms` at `0.04 GB/s` effective bandwidth.
2. **Four optimization waves push 28 non-tiny real scenarios to Min `5.00×` / Geomean `39.25×` / Median `46.89×` / Max `220.17×`.** Autonomous-driving `FB-OCC FP16` drops from `1,785.8 ms` to **`8.11 ms` (`220.17×`)**, `MVSNet FP16` drops from `430.0 ms` to **`2.25 ms` (`190.99×`)**, with 35/35 accuracy passes and zero `memcheck` errors.
3. **Three microarchitectural breakthroughs drove the real gains**:
   - Disassembly forensics exposed **24 hidden `MOV CTRL` CSR flushes per channel (466 total in hot loops)** emitted by high-level `AscendC::Gather + MulAddDst`; rewriting to a zero-`CTRL` raw CCE pipeline pushed 8 AIC straight into the `99.0% VGATHER` physical throughput wall.
   - With 8 AIC pinned at 99% while **7 independent AIV (`dav-m200-vec`) cores sat 100% idle**, dual-stream + dual-ELF dispatch split by frequency ratio (`55.2% : 44.8%`) achieved **`99.5% – 100.0%` real hardware overlap**.
   - Fixed a textbook hardware concurrency bug on unaligned short tails: Block 1's scalar D-Cache flush collided with Block 0's `MTE3` DMA write on the same 64B/128B cacheline, causing intermittent `0xCCCCCCCC` corruption.
4. **This project also put `acu` (Ascend Compute Utility) to work — an Ascend counterpart to NVIDIA `ncu` that I have been building for a long time.** Zero-dependency pure Rust (`< 1 MB` single binary) unifying `msprof` CSVs, BiSheng `llvm-objdump` disassembly, and C++ source into SOL, Roofline, auto-diagnostic rules, and line-level C++↔SASS hotspots. **`acu` is still in preparation and not released yet** — this post introduces its design and real diagnostic output from this project.

![Figure 1: Four-wave speedup trajectory of GridSample3D across 29 real production workloads on Ascend 310P3](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig1-speedup-en-f00b02.png)

---

## 3. Wave 0 & 0.5: Stock Baseline X-Ray and Hardware Micro-Probes

### 3.1 Stock CANN 9.2.2 Baseline: 100% `AI_CPU` Fallback

Inspecting CANN 9.2.2 `ops-cv` source and running `msprof --task-time=on` on Device 1 made the root cause unmistakable:

- Under `__CCE_AICORE__ == 200` (Ascend 310P), `grid_sample.cpp` only compiles 2D FP32 Bilinear; all 3D kernels live in `#else`.
- `CheckAiCoreSuppport()` returns `false`, so all 29 workloads (145/145 launches) execute on `AI_CPU` (`Block Num = 0`).

To avoid synthetic benchmarks, I assembled **29 real 3D production shapes**:
- **Stock `ops-cv` UTs (3)**: `id=0..2`
- **Autonomous Driving 3D BEV / Occupancy / Voxel-RCNN (12)**: SurroundOcc, FB-OCC, TPVFormer, BEVFormer/SimpleBEV, UniAD, BEVDet C256, Voxel-RCNN 16k/8k sparse queries, Occ3D Nearest
- **3D Medical Registration / Segmentation (8)**: VoxelMorph `128³` and `160×192×224`, TransMorph `96³`, MONAI 3D U-Net / Reflection / anisotropic CT
- **3D Vision / Reconstruction / Flow (6)**: MVSNet FP32/FP16/high-res, NeuralRecon TSDF, 3D Flow Warp, Plenoxels 64k ray sampling

Stock numbers were brutal: `FB-OCC FP32` took `612.9 ms` (`0.22 GB/s`), and `FB-OCC FP16` took **`1,785.8 ms` (`0.04 GB/s`)** due to software half-precision conversion on `AI_CPU` — under 1% of the 204.8 GB/s DDR ceiling.

### 3.2 Five Hardware Micro-Probes Before Writing Line One

Before writing a single line of operator code, five standalone micro-probes calibrated `dav-m200` on Device 1 (zero guesswork):

| # | Probe | Measured Result (`mssanitizer` 0 errors) | Design Implication |
|---|---|---|---|
| 1 | Streaming DDR bandwidth (64MB R + 64MB W) | **8 AIC = `158.23 GB/s`**; 7 AIV = `158.05 GB/s`; 8 AIC + 7 AIV = `154.36 GB/s` | 8 AIC alone saturates 77.3% of peak DDR — 15 cores help compute-bound paths, not pure streaming |
| 2 | Unaligned GM `DataCopy` | `RD gmSrc+4B` and `WR gmDst+68B` exact to the element with no neighbor clobber | No forced 32B left-padding on 3D bounding boxes; exact writeback for arbitrary `DHW_out` |
| 3 | Hardware `Gather` (`vgather`) | Native `uint32_t` byte-offset support for both FP32 and FP16 | Eliminates scalar point loops for both `grid(P,3)` de-interleaving and 8-corner UB tile sampling |
| 4 | `CAST_FLOOR` / `CAST_RINT` / `Select` | `CAST_RINT` matches IEEE-754 round-to-even (PyTorch `nearbyint`) | 100% vectorized coordinate math, reflection, zero-masking, and nearest rounding |
| 5 | Safe UB budget & atomics | `240 KB` passes cleanly; allocating the full `256 KB` hangs the NPU | **Hard UB ceiling locked at `<= 224 KB`** (32 KB safety margin) |

> Standalone build note: compiling a standalone `dav-m200` kernel with `bisheng` requires linking via `ld.lld -m aicorelinux -Ttext=0` into an `EXEC` ELF, and `aclrtLaunchKernel` must receive a device-side `dargs` pointer (passing a host stack pointer throws `507015`).

---

## 4. Wave 1: Three-Tier Adaptive Ascend C Engine (15.5× Geomean)

### 4.1 Single 216 KB Static UB + Adaptive Dual Paths

3D GridSample workloads split sharply in memory locality: BEV and medical registration queries cluster tightly inside small 3D bounding boxes, whereas Voxel-RCNN and Plenoxels scatter randomly across the entire volume.

Wave 1 allocates one `216 KB` static `TBuf` (`<= 224 KB`, with `+256 B` bank-group staggering) and splits execution into:
- **Phase A (100% vectorized, reused across all `C` channels)**: `Gather` de-interleave `grid(P,3)` → unnormalize → Border / exact `Div` Reflection → axis-factored 3D out-of-bounds mask → tight bounding box `ReduceMin/Max` + all-OOB early exit.
- **Phase B (Adaptive Dual Paths)**:
  - **Path 1 (`P1_SLAB` / `P1_COMPACT`)**: when the 256-point 3D bounding box fits in UB (`<= 80 KB`/slot double-buffered or `<= 160 KB` single-buffered), load the entire 3D tile into UB once, batch-sample all 8 corners with `vgather`, accumulate, and stream back via contiguous `MTE3`.
  - **Path 2A (`P2A_STRIDED_C`)**: for sparse random queries (Voxel-RCNN / Plenoxels), issue one cross-`C` strided `DataCopy` to fetch `(x, x+1)` pairs across 64 channels at once, cutting `MTE2` instruction count by `128×`.
  - **Path 2B (`P2B_GEN`)**: general 4-pair 32B fallback.

### 4.2 Two Subtle Traps Hit in Wave 1

1. **`Cast<half, float>(..., CAST_RINT)` silently drops instructions on `dav-m200`.** FP16 outputs came back completely wrong; disassembly showed CANN 9.2.2 `bisheng` emitted **zero `VCONV.f322f16` instructions** for `CAST_RINT`. Switching to `RoundMode::CAST_NONE` immediately emitted 5 `VCONV.f322f16` instructions and brought FP16 `max_abs` down to `2.44e-4` (6× more accurate than stock `AI_CPU`'s `1.49e-3`).
2. **Clamp order when `ix0 == -1` in `zeros` mode.** `ix1 = clamp(ix0 + 1, xMin, xMax)` must be computed *before* clamping `ix0`, otherwise clamping `ix0 = -1` to `0` first shifts `ix1` to `1` instead of `0`.

### 4.3 The Wave 1 Surprise: 90% VEC-Bound?

Wave 1 passed 35/35 accuracy checks with 0 `memcheck` errors, already reaching **Min `1.75×` / Median `14.44×` / Geomean `15.54×` / Max `88.66×`**. Yet `msprof PipeUtilization` looked baffling:

- `SurroundOcc f32`: `vec = 86.2%`, `mte2 = 19.6%`
- `FB-OCC f32`: `vec = 90.3%`, `mte2 = 18.1%`
- `FB-OCC f16`: `vec = 88.2%`, `mte2 = 12.2%` — and **FP16 was 40% slower than FP32** (`20.1 ms` vs `14.4 ms`)!
- `VoxelMorph 160×192×224` (`id=22`): only `1.75×`, because linear 1D `P=256` wrapped across `W/D` boundaries, exploding the bounding box to `688 KB` and falling back to `P2B`.

---

## 5. Wave 2: Disassembly Forensics — 466 Hidden `MOV CTRL` Flushes

Dumping Wave 1's `grid_sample_3d_fp32.o` with `llvm-objdump -d` solved the mystery immediately.

![Figure 2: Disassembly forensics — 24 hidden MOV CTRL flushes per channel in Wave 1 vs. zero-CTRL raw CCE pipeline in Wave 2/3](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig2-mov-ctrl-en-cf55b6.png)

High-level `AscendC::Gather` executes in `NORMAL` mask mode, whereas `AscendC::MulAddDst` flips to `COUNTER` mode and flips back to `NORMAL` on every single corner — emitting **3 serializing `MOV CTRL` CSR writes + 2–3 `BAR.V` barriers per corner**. Across 8 corners, every channel paid **24 `MOV CTRL` pipeline flushes + 16–24 `BAR.V` barriers**, completely invisible in C++ source.

Wave 2 landed four targeted upgrades:
1. **Zero `MOV CTRL` inside hot loops**: lock `set_mask_norm(); set_vector_mask(~0ULL, ~0ULL);` once before the loop, then issue raw CCE `8× vgather` back-to-back → `1× BAR.V` → `1× vmul` → 3-step tree `vadd` (`8→4→2→1`). Disassembly verified **`MOV CTRL = 0`** inside `RunPath1Bilinear`, eliminating **466 hot-loop `MOV CTRL` instructions** (`dCTRL_L = -466`).
2. **Adaptive BBox sub-chunking (`P_SUB = 64/128`)**: when a 256-point bounding box exceeds `152 KB`, split into 64/128-point sub-chunks and retry Path 1. `VoxelMorph 160×192×224` jumped from `273.95 ms` to **`20.70 ms` (`13.24×` in one wave!)**, and `TPVFormer 200²` gained `2.23×`.
3. **Modular `noinline` decomposition**: split into 6 sub-kernels, shrinking `.text` from `35.8/38.2 KB` to `28.7/31.8 KB`.
4. **Double-buffered `pairBuf` + vectorized GM offsets in `Path 2A`**.

Wave 2 pushed the 29-case suite to **Min `4.76×` / Median `26.02×` / Geomean `24.00×` / Max `116.61×`**.

### Hitting the True Physical Wall: 8 AIC at 99% `VGATHER` While 7 AIV Cores Sit Idle

Wave 2's `msprof` revealed the real hardware ceiling: `FB-OCC f32/f16` pinned `vec` at **`98.9%–99.0%`**, corresponding to `dav-m200`'s hardware `VGATHER` throughput of `~2 elem/cycle`. Meanwhile, the chip's **7 standalone AIV (`dav-m200-vec` @ 1000 MHz) cores were 100% idle**, and `MTE2` was only at 16%–25%.

---

## 6. Wave 3 & 3.1: 15-Core Concurrency, Native FP16 MAC, and a Cacheline Race Fix

![Figure 3: Breaking the 8-AIC 99% VGATHER wall — Wave 2 pipeline saturation vs. Wave 3 15-core hardware overlap](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig3-15core-overlap-en-82c849.png)

### 6.1 Unleashing All 15 Vector Engines (8 AIC + 7 AIV)

- Built 4 specialized ELFs: `{fp32, fp16} × {dav-m200 AIC, dav-m200-vec AIV}`.
- Extended the 64B parameter struct with `taskBegin / taskCount`, splitting tasks by real compute-frequency ratio (`8 × 1080 = 8640` vs `7 × 1000 = 7000` → **`55.2%` AIC + `44.8%` AIV**).
- Dispatched AIC (`blockDim=8`) on Stream 0 and AIV (`blockDim=7`) on Stream 1 with lightweight `aclrtEvent` synchronization (tiny workloads with `totalTasks < 16` stay single-stream).

`msprof --task-time=on` timestamps confirmed near-perfect hardware overlap:

| Workload | 8 AIC (`us`) | 7 AIV (`us`) | End-to-End Wall (`us`) | Hardware Overlap |
|---|---:|---:|---:|---:|
| FB-OCC f32 | 6,248.5 | 6,248.5 | 6,258.0 | **99.8%** |
| FB-OCC f16 | 7,605.2 | 8,566.9 | 8,568.5 | **100.0%** |
| Voxel-RCNN 16k | 5,504.5 | 6,129.4 | 6,126.5 | **100.0%** |
| VoxelMorph 128³ | 2,122.5 | 2,092.8 | 2,131.5 | **99.5%** |
| VoxelMorph 160×192×224 | 10,788.3 | 10,892.4 | 10,974.0 | **100.0%** |

(Tuning the FP16 split to `58.0%` AIC in Wave 3.1 shaved another `6.29%` off `FB-OCC f16`, bringing it down to **`8,110.9 us` — `220.17×` vs. stock baseline**.)

### 6.2 Native FP16 MAC (Zero `VCONV`) + `C==1` Fast Path

- **Native FP16 trilinear MAC**: pre-convert the 8 weight arrays to `half` once before the channel loop (with strict `%512` 256B bank-group staggering between `wCompactH` and `vH_all`), then run `vmul.f16 + 3× vadd.f16` with **`CTRL = 0` and `VCONV = 0`**. All 6 FP16 workloads stayed at `max_abs <= 1.11e-3` (still beating stock `AI_CPU`'s `1.493e-3`). Notably, even with zero `VCONV`, single-kernel FP16 (`14.46 ms`) remained slightly slower than FP32 (`11.25 ms`), empirically proving `VGATHER.b16` has lower per-element hardware throughput than `VGATHER.b32` on `dav-m200`.
- **`C == 1` zero-spill fast path & unified unroll**: skipped channel double-buffering and `wCompact` copies for single-channel VoxelMorph workloads, cutting FP16 `ST[X30]` spills from `139` to `86` and `LD[X30]` from `333` to `175`.
- **Sub-Chunk 0 early exit to `Path 2A`**: if sub-chunk 0 already overflows UB, skip sub-chunks 1–3 and jump straight to `P2A`.

### 6.3 Wave 3.1 Concurrency Forensics: Scalar D-Cache vs. `MTE3` Cacheline Race

On edge case `id=104` (`dhwOut = 259, C = 3`, short tail `pLen = 3`), even after adding `dcci(..., ENTIRE_DATA_CACHE)` for the scalar tail writeback, 1–2 out of 5 runs still showed `0xCCCCCCCC` garbage.

Address mapping exposed a classic false-sharing race:
- `Block 1` wrote the last 3 floats of `c=0` (`y[256..258]`, `0x400..0x40B`) via scalar stores and flushed D-Cache;
- Simultaneously, `Block 0` wrote the first elements of `c=1` (`y[259]`, `0x40C`) via `MTE3` DMA bypassing D-Cache;
- **Both cores hit the exact same 64B/128B cacheline**, racing D-Cache eviction against `MTE3` writeback.

Adding batch-ownership serialization (`scalarTailShared`) strictly when `C > 1 && chunksPerBatch > 1 && 0 < (dhwOut % 256) < alignE` (zero overhead on all 29 real workloads) yielded 5/5 clean passes (`max_abs = 3.71e-7`) and 28/28 zero-error `mssanitizer` runs.

### 6.4 Final Scoreboard (Device 1, Real Production Workloads)

| ID | Workload | Stock (`us`) | Wave 1 (`us`) | Wave 2 (`us`) | **Wave 3.1 15-Core (`us`)** | **Speedup vs. Stock** |
|---:|---|---:|---:|---:|---:|---:|
| 0 | `ops-cv` UT f32 | 100,975 | 8,541 | 5,000 | **2,861** | **35.30×** |
| 1 | `ops-cv` UT f16 | 877,729 | 41,274 | 24,748 | **13,829** | **63.47×** |
| 3 | SurroundOcc f32 | 55,968 | 4,601 | 3,443 | **1,981** | **28.26×** |
| 4 | SurroundOcc f16 | 191,883 | 5,948 | 4,251 | **2,380** | **80.61×** |
| 5 | FB-OCC f32 | 612,878 | 14,430 | 11,243 | **6,342** | **96.64×** |
| 6 | FB-OCC f16 | 1,785,822 | 20,142 | 15,314 | **8,111** | **220.17×** |
| 7 | TPVFormer 200² | 234,279 | 29,833 | 13,402 | **7,491** | **31.28×** |
| 9 | UniAD border | 150,673 | 3,455 | 2,714 | **1,741** | **86.56×** |
| 11 | Voxel-RCNN 16k | 31,395 | 5,943 | 6,199 | **6,279** | **5.00×** |
| 12 | Voxel-RCNN C128 | 70,052 | 13,420 | 14,716 | **12,540** | **5.59×** |
| 13 | Occ3D near f32 | 11,120 | 608 | 427 | **354** | **31.41×** |
| 15 | VoxelMorph 128³ | 121,103 | 7,917 | 3,853 | **2,210** | **54.80×** |
| 21 | MONAI aniso CT | 474,916 | 16,797 | 12,190 | **6,822** | **69.61×** |
| 22 | VoxelMorph 160×192×224 | 478,358 | 273,952 | 20,698 | **11,004** | **43.47×** |
| 23 | MVSNet f32 | 152,575 | 3,724 | 2,811 | **1,651** | **92.39×** |
| 24 | MVSNet f16 | 429,992 | 5,329 | 4,005 | **2,251** | **190.99×** |

Aggregate across 28 non-tiny workloads (`id=2` `2×2×2` runs single-stream at `14.3 us` = `6.81×`):

| Milestone | Min | Geomean | Median | Max | Key Breakthrough |
|---|---:|---:|---:|---:|---|
| Wave 0 (Stock `AI_CPU`) | `1.00×` | `1.00×` | `1.00×` | `1.00×` | 100% `AI_CPU` fallback |
| Wave 1 (8-AIC 3-tier engine) | `1.75×` | `15.54×` | `14.44×` | `88.66×` | 3D UB tile `vgather` + cross-`C` Strided-DMA |
| Wave 2 (Zero `MOV CTRL` + sub-chunks) | `4.76×` | `24.00×` | `26.02×` | `116.61×` | -466 hot-loop `MOV CTRL` + `id=22` +13.24× |
| **Wave 3.1 (15-Core + native FP16)** | **`5.00×`** | **`39.25×`** | **`46.89×`** | **`220.17×`** | 8 AIC + 7 AIV 99.5–100% overlap + native FP16 + race fix |

---

## 7. Putting a Long-Running Tool to Work: Introducing `acu`

The biggest friction in Ascend C kernel tuning isn't writing C++ — it's the fragmented diagnosis loop. On NVIDIA, one `ncu` command gives you Speed-Of-Light bars, Roofline, source-to-SASS hotspots, and baseline A/B diffs. On Ascend, you constantly bounce between raw `msprof op` CSVs, tens of thousands of lines of `llvm-objdump` output, and C++ source.

Because of that pain point, I have spent a long time building my own pure-Rust Ascend profiler and BiSheng disassembly CT suite — **`acu` (Ascend Compute Utility)** — and this GridSample3D effort put it through a full real-world workout.

> Note: **`acu` is still in preparation and polish, and has not been released yet.** I am not posting the repository or binaries here — just sharing its design and how it worked in practice on GridSample3D.

![Figure 4: Architecture and dogfooding loop of acu (Ascend Compute Utility)](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig4-acu-workflow-en-c3dbfe.png)

### 7.1 Core Design

- **Zero external crates, `< 1 MB` single binary**: instant startup on both `x86_64` dev machines and `aarch64` Ascend servers, with `--ssh` remote collection/inspection built in.
- **Built-in SoC models**: `Ascend 310P3` (`dav-m200` 8 AIC + 7 AIV) and `Ascend 910B2 / 910B4` (`dav-c220`), automatically computing Roofline and firing auto-diagnostic rules (`R0`–`R8`).
- **Multiple outputs**: colored terminal CLI, zero-CDN self-contained 5-tab interactive HTML/SVG reports (`--html`), and structured `--json` for CI gates and agentic loops.

### 7.2 Real Output Slices from GridSample3D

**1) `acu inspect` — SOL, Roofline, and Auto-Diagnostic Rules**

Running `acu inspect` on Wave 2's `SurroundOcc_fp32` immediately flags the idle 7 AIV cores, remaining loop `MOV CTRL` writes, and scalar spill pressure:

```text
  acu NCU Inspect  SurroundOcc_fp32  [SoC: Ascend310P3 (dav-m200)]
  Op: grid_sample_3d_fp32 | Time: 3322.07 us | Bottleneck: VEC_BOUND
══════════════════════════════════════════════════════════════════════════════

[1/5] Speed Of Light Throughput (SOL)
  Compute (Vec/Cube) : [███████████████████████░]  96.2%
  Memory  (MTE/DDR)  : [██████░░░░░░░░░░░░░░░░░░]  25.3%
  Scalar Control     : [████░░░░░░░░░░░░░░░░░░░░]  15.2%
  Vec+MTE2 Overlap   : 1.21 (target >= 1.25)

  Auto-Diagnostic Rules:
  [OPT] R3_VEC_SATURATED_IDLE_AIV — Vector saturated while 7 AIV cores sit idle
       [vec=96.2% on 8 AIC only (7 AIV @ 1000 MHz unused) (est ~1.75x)]
       → Launch heterogeneous 15-Core (8 AIC + 7 AIV) dual-ELF / split-work dispatch.
  [CRIT] R4_LOOP_MOV_CTRL — MOV CTRL serializing CSR flush inside hot loop
       [5x CTRL write(s) detected in loop bodies (est 1.3x-2.0x)]
       → Lock mask mode once before loop using raw CCE set_mask_norm().
  [WRN] R5_SCALAR_OR_SPILL_BOUND — Scalar pipeline or stack-spill bottleneck
       [scalar=15.2% | ST[X30]=435 (est 1.15x-1.5x)]
       → Hoist invariant address math, split monolithic functions, replace arrays with scalars.
```

**2) `acu source` — C++ ↔ CCE SASS Line-Level Hotspots**

```text
Top-10 Hottest Source Lines:
RANK FILE:LINE                       INSNS  SCORE      V/M2/M3/S BADGES     C++ SOURCE
#1   ..._sample_3d_310p_w2.cpp:1278    239    551      0/0/0/238 ST30x39    for (int32_t c = 0; c < C; ++c) {
      0035b0: [S   ] LD.b64 X1, [X30], #-1584, #0
      0035b4: [S   ] MOV X21, #0
      0035bc: [S   ] CMP.GT.s64 X1, #0
      0035c0: [S   ] JUMPC #13768 <_Z16RunPath1BilinearIfEvP15GridSample3DCtx+0xdf4>
```

**3) `acu compare` — Multi-Shape A/B Speedup + Binary ELF Diff**

```text
SHAPE / CASE                BEFORE_US   AFTER_US  SPEEDUP   dTIME%     VEC% B->A    SCAL% B->A
FB-OCC_fp16                   18316.3    12643.7   1.449x   -31.0%      88%->99%      25%->16%
FB-OCC_fp32                   16171.1    11191.2   1.445x   -30.8%      90%->99%      24%->18%
SurroundOcc_fp32               4490.6     3336.3   1.346x   -25.7%      86%->96%      28%->21%
VoxelMorph_128_C1              7872.8     3759.6   2.094x   -52.2%      70%->80%      59%->52%
Geomean = 1.358x (matched=6)

ELF Diff: dTEXT=-324B dST30=+201 dLD30=+267 dCTRL_L=-466 dBARV_L=+0 dVGAT=+1 dVCONV=-5 dVEC=+40 dCALL=+7
```

### 7.3 Dogfooding Loop

Real kernels expose edge cases synthetic tests never catch. Tuning GridSample3D Waves 1–3 directly drove four fixes in `acu`: tracking actual destination registers `[Xd]` on `VCMAX`/`VCMIN` to eliminate false alignment warnings, adding `MOV Xn, #imm` constant propagation in `sync` to eliminate false asymmetric flag reports, adding a native `VCONV` column to `audit`/`diff`, and explicitly counting `ST + STP` together under `ST30`. Once the rule set and reports are polished, I plan to share `acu` publicly.

---

## 8. Three Takeaways

1. **Calibrate the hardware with micro-probes before drawing the architecture.** Real streaming DDR (`158.2 GB/s`), the `224 KB` UB hard ceiling, exact unaligned `DataCopy`, and `VGATHER.b16` vs. `b32` throughput decided half the design upfront.
2. **Disassembly sees what C++ hides.** 466 hot-loop `MOV CTRL` flushes behind high-level APIs, `CAST_RINT` silently dropping `VCONV`, and a cross-core scalar D-Cache vs. `MTE3` cacheline race only surface when you inspect the binary and hardware traces.
3. **Kernel tuning and tool building are the same loop.** Pushing `FB-OCC FP16` from `1.79 s` down to `8.11 ms` (`220.17×`) took unleashing all 15 heterogeneous cores after 8 AIC hit the `99%` wall — and encoding those lessons into `acu`'s diagnostic rules means the next operator won't have to rediscover them by hand.
