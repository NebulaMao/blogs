---
title: "Nebulamao (Duan Shangyi) 2024–2026 Technical Portfolio: From Heterogeneous Chip Kernels to Viral AI Products"
date: 2026-12-23 21:30:00
updated: 2026-12-23 21:30:00
lang: en
permalink: en/portfolio-2024-2026/
cover: /images/portfolio/four-layer-architecture.jpg
tags:
  - Portfolio
  - AI Infra
  - Ascend NPU
  - Agent
  - Open Source
  - Super Individual
  - NebulaAGI
categories:
  - Essays
description: "A unified 2024–2026 technical portfolio and cross-platform track record for Duan Shangyi (Nebulamao): domestic AI chips (Ascend 910C/910B2/310P3/2201, T-Head PPU-ZW810E), NVIDIA kernel P2P unlocking, a 100+ node ComfyUI gateway, Ascend CANN & OpenHarmony contributions, AI agents, a WeChat SDK adopted by Cherry Studio, an 816.8k-view ModelScope Space, commercial deliveries, and competition awards — indexing all 11 bilingual engineering deep dives on this blog."
---

> 🌐 中文版：[星云猫（段尚易）2024–2026 个人技术作品集：从异构芯片内核到现象级 AI 产品](/2026/12/23/portfolio-2024-2026/)

Hi, I'm **Duan Shangyi** — online **Nebulamao (星云猫)**, with earlier and linked handles including `xmccln`, `m0_66826439`, and *Xiaoyun*. I'm a **2024-cohort Software Engineering undergraduate** at Shanghai Sanda University (School of Information Science and Technology) and the founder of the open-source organization **NebulaAGI**.

This post is a single-page index of my engineering work, open-source contributions, competitions, and product deliveries from 2024 through **December 23, 2026**. Rather than a flat résumé, I wanted to place every seemingly disparate project onto one map — because together they form what I think of as a **"dual-track super individual"** profile:

- **Down into silicon and kernel space**: hands-on optimization across Huawei Ascend NPUs (910C / 910B2 / 310P3 / 2201), Alibaba T-Head's domestic PPU-ZW810E, and NVIDIA Linux kernel drivers — recognized as a GitCode **CANN Core Contributor** and leading `NebulaAgi` to the **sole Gold Award** at the inaugural Ascend Operator Hackathon;
- **Up into end-to-end products and shipping**: winning a **National Second Prize** solo in an OpenAtom × ModelScope team challenge, building an **816.8k-view** viral ModelScope Space, open-sourcing a WeChat protocol SDK adopted by **Cherry Studio**, and shipping edge vision deliveries, WeChat Mini Programs, an overseas zombie clicker game, and the in-progress social app *Bridge*.

![Duan Shangyi (Nebulamao) Four-Layer Full-Stack Technical & Product Map](/images/portfolio/four-layer-architecture.jpg)

---

## At a Glance: Key Numbers & Evidence Boundaries

| Area | Headline Metric | Context / Notes |
| --- | --- | --- |
| **Open-Source Activity** | **6,122** GitCode contributions / year | CANN Core Contributor / Contributor / Participant badges |
| **GitHub Footprint** | **45** public repos / **41 Stars** across top 6 | Profile nav `Stars 53` = starred repos; top 4 original repos hold 33 Stars |
| **Hardware Hackathon** | **Sole Gold Award** (378.70 / 500) | Inaugural Ascend Operator Hackathon (`NebulaAgi`, #1 overall; cert pending upload) |
| **App Competition** | **National Second Prize** (¥20,000) | OpenAtom × ModelScope AI+Interactive Game Challenge (solo among 480 teams) |
| **Kernels & Inference** | TTFT **−64.8%** / GridSample3D up to **220.17×** | 107 runs on Ascend 910C; 29 prod scenarios on 310P3, zero sanitizer errors |
| **Cross-Chip Tuning** | PPU-ZW810E **3.09×** / CMP 170HX P2P **2.0 μs** | Single-card 27B megakernel within 8% of SGLang; 14/14 directed P2P pairs |
| **Production Infra** | **100+** self-hosted ComfyUI gateway nodes | Scaled from 20+ to 100+ boxes in two days under live traffic |
| **Domestic OS** | OpenHarmony PC: **107 tasks / 161 pts** | Ranked **#48** on ohpcd leaderboard (1,180 pts); `mbpoll` merged to `main` |
| **Community Reach** | **816.8k** Space views / **17,378** downloads | `IndexTTS-2-Demo` (1.6k likes); ModelScope *App Buddy Lv3* badge |
| **Writing** | **8** published bilingual deep dives (3 more drafted) | Full profiling traces, root-cause debugs, and honest negative results |

> **On evidence boundaries**: This portfolio distinguishes between publicly verifiable repositories/leaderboards/press reports, personal platform disclosures, and non-public commercial or in-progress projects. Private items (such as the Raspberry Pi delivery, WeChat Mini Programs, overseas game, *Bridge*, and login-gated `hiascend.com` forum history) are marked explicitly rather than padded with invented metrics.

---

## 1. Cross-Platform Identity & Asset Matrix

Due to account evolution and platform conventions (AtomGit / GitCode accounts originally linked to CSDN preserve the underlying ID `m0_66826439`, which redirects alongside `@Nebulamao`), my public footprint spans several connected handles:

| Platform | Handle / Entry | Scope & Metrics (as of Dec 2026) | Representative Outputs |
| --- | --- | --- | --- |
| **GitCode / AtomGit** | `@Nebulamao` (linked ID `m0_66826439`) | **6,122** annual contributions; triple CANN badges | `ops-rec` migration, CANN PRs, Seed-X / SciCore-Mol NPU ports, `vLLM-Omni`, ModelEngine agent, OpenHarmony PC pipeline |
| **GitHub** | [`@NebulaMao`](https://github.com/nebulamao) (earlier `xmccln`) | 45 public repos, 14 followers, 41 Stars on top 6 | `nanoiflow`, `NebulaAgent`, `wechat-iLink-sdk-typescript`, `AutoNewsVideo`; vLLM / TileLang / llama.cpp upstream work |
| **Personal Blog** | [`blogs.xmccln.top`](https://blogs.xmccln.top) | **9** published bilingual posts (incl. this one; 3 more drafted), 59+ tags | Ascend 910C/910B/310P3, T-Head PPU MPK, CMP 170HX P2P unlock, ComfyUI gateway |
| **ModelScope** | `xmccln` (星云猫 Nebulamao) | 17,378 downloads, 73 followers, 27 public items; App Buddy Lv3 | `IndexTTS-2-Demo` (816.8k views), `VibeVoice`, `TRELLIS.2`, `DeepSeek-OCR-demo`, `GameobjGenerate`, articles ([441055](https://modelscope.cn/learn/441055) / [440983](https://modelscope.cn/learn/440983) / [440357](https://modelscope.cn/posts/440357)) |
| **CSDN** | `m0_66826439` (Shanghai · 5 yrs) | Domestic OS engineering column linked to AtomGit | `mbpoll 1.5.4` OpenHarmony PC port write-up, OpenHarmony TPC & Flutter `shared_preferences` guides |
| **iFlow Community** | `10011333069` (Xiaoyun) | Open-source sharing & Q&A | Launch guides for `nanoiflow` and `wechat-iLink-sdk-typescript`, Docker deployment help |
| **Bonjour!** | `bonjour.bio/k6fbc6` | Shanghai · Full-stack · Indie dev · Python/CANN/Node.js | Dify/n8n/Coze workflows, OPC mindset, Modelers contest trophies & records |
| **Other Communities** | Bilibili / npm / StackOverflow / Linux.do | Cross-platform exchange (`xmccln` / `@NebulaMao`) | Agent stress-test videos, npm `koishi-plugin-autowithdraw`, Linux/tmux Q&A |
| **Ascend Forum** | `hiascend.com` profile | **3** published original long-form posts | [PEAR 910C](https://www.hiascend.com/developer/blog/details/02241233292221297014), [GridSample3D + acu](https://www.hiascend.com/developer/blog/details/02233233206894270519), [Qwen4 SFT](https://www.hiascend.com/developer/blog/details/02234232593980356309) |

### Leading NebulaAGI

Alongside solo shipping, **NebulaAGI** serves as a lightweight open-source collective for collaborating with student developers in industry competitions:

- In the 2026 OpenHarmony PC Points Competition, AtomGit's live board lists `m0_66826439 / NebulaAgi / Shanghai Sanda University`;
- In November 2026, `NebulaAgi` won the highest overall score (**378.70 / 500**) at the inaugural Ascend Operator Hackathon;
- That same month, teammate `@A1mAssist` submitted the NebulaAGI MiniCPM Challenge archive PR to `Ascend/pytorch-ecosystem` (Innovative Application Track).

---

## 2. Systems Depth: AI Infra, Domestic Accelerators & Kernel Tuning

During the second half of 2026, most of my deep-dive engineering spanned three distinct accelerator stacks (**Huawei Ascend NPUs**, **Alibaba T-Head PPU**, and **NVIDIA GA100 / CMP 170HX**) plus a live video-generation gateway. All ten technical write-ups below are published bilingually on this blog — keeping every profiling trace, root-cause fix, and honest negative result intact.

### Huawei Ascend NPU Full-Stack Optimization

- **PEAR (Qwen3.8-27B) on Dual Ascend 910C** ([read post](/en/pear-qwen38-ascend-opt/)): 107 experiment runs, 110 valid benchmark files, and 1,474 non-warmup samples on `Qwen3.8-27B-PEAR-W8A16-Ascend` (48 GDN + 16 Full Attention layers) with `DFlash2` (`K = 7`) speculative decoding (`TP=2`, `CANN 9.3.0.P257`, `vLLM 0.34.0`). Eliminated DFlash sync bottlenecks, added a custom **Ascend C exact top-p kernel**, shipped three surgical TTFT fixes and two upstream patches — cutting c6 TTFT from 184.8 ms to **65.1 ms (−64.8%)**, pushing raw throughput to **533.50 tok/s**, and documenting every failed hypothesis.
- **GridSample3D on Ascend 310P3 up to 220× + `acu`** ([read post](/en/ascend-310p-gridsample3d-and-acu/)): Rebuilt from CANN 9.2.2's AI_CPU fallback (0.04–2.01 GB/s) using 5 hardware micro-probes, 3D UB tile `vgather` + strided DMA, disassembly removal of **466 `MOV CTRL` flushes**, **15-core heterogeneous concurrency** (8 AIC + 7 AIV), and cacheline-contention fixes. Achieved **46.89× median / 220.17× peak speedup** across 29 real 3D production scenes + 6 edge cases with zero `mssanitizer` errors — while field-testing **`acu`**, my in-progress `ncu`-style profiler for Ascend.
- **AscendC Mix-Kernel Cube-Vector Pipeline** (*draft pending publication*): Dissected why bit-correct Ascend 2201 mix kernels stall in serial ping-pong. Replaced with a **4-slot GM ring buffer + dual cross-core flag credit-ticket pipeline**, gaining **7.7%–18%** bit-exact speedup over 1 slot, explaining why 8 slots regress wall time, and cataloging 9 silent pitfalls.
- **Fine-Tuning Qwen4-35B-A3B into an Ascend C Optimizer** ([read post](/en/qwen4-ascendc-operator-finetune/)): Eight rounds across 4×Ascend 910B2 (`CANN 8.3.RC2`). Honest failure write-up ending in a sentence repeated 164 times — while isolating the structural multi-card sharding bottleneck of a **38.15 GiB single-tensor PLE embedding table**.

### T-Head PPU-ZW810E: The MPK Megakernel Trilogy

1. **Porting CUDA Megakernel (MPK) to Domestic Silicon** ([read post](/en/porting-cuda-megakernel-mpk-to-thead-ppu-zw810e/)): Resolved the ≥24-worker 100% deadlock on Qwen3-8B using `ppu-gdb`, `racecheck` (0 hazards), and a 13-minute `synccheck` (0 barrier errors). Setting `split_worker_scheduler = false` eliminated the deadlock, hitting **35.5 ms/token** at 16 workers (**1.11×** faster than stock PyTorch + PPU stack); transparently noted the 32-worker livelock ceiling.
2. **Occupancy Root-Cause Analysis** ([read post](/en/mpk-single-card-occupancy-rootcause/)): Investigated why even an optimized 30.8 ms/token stayed **3.4× slower than SGLang**, pinning the bottleneck to `wmma` + oversized shared memory capping occupancy at **20/64**.
3. **Qwen3.8-27B Single-Card Deployment & 3.09× Fix** (*draft pending publication*): Fitted bf16 27B (~54 GB) onto one 96 GB ZW810E, fixed three 27B-specific traps, and shrank launch smem from 160 KB to **≤64 KB** — accelerating decode **3.09×** (104.7 → **33.9 ms/token**, 29.5 tok/s), within 8% of SGLang (31.2 ms).

### NVIDIA CMP 170HX: Kernel P2P Unlock & ABBA Deadlock Fix

- **Nine-Link GPU-to-GPU P2P Unlock** ([read post](/en/cmp170hx-unlock-gpu-p2p/)): On a Supermicro SYS-4028GR-TR (dual Xeon E5 v4 + 6×CMP 170HX, `nvidia-open 610.43.02`), expanded BAR1 from 64 MB to 64 GB via BIOS, kernel, and driver patches (recovering one bricked warm reboot along the way), unlocking **14/14 directed intra-socket P2P pairs** and dropping latency from 15–37 μs to **2.0 μs**.
- **Fixing an Unreachable ABBA Deadlock** (*draft pending publication*): Unlocking BAR1 P2P exposed a latent lock cycle between the RM global lock and `session->devicesLock` unreachable on stock drivers (sending all 6 GPUs into D-state). Traced the exact chain, shipped a **5-line fix**, and verified at the binary level.

### Production ComfyUI Video-Generation Gateway

- **Scaling to 100+ Nodes in Two Days** ([read post](/en/comfyui-gateway-queue-and-node-health/)): Built a Go gateway in front of a self-hosted ComfyUI fleet scaling from 20+ to **100+ boxes** in 48 hours. Moved queuing off workers into the gateway with idleness-based dispatch, fixing double refunds, busy-node false-offline flags, colliding probes, and rate-limit misdiagnoses.

| Project | Hardware / Stack | Key Action | Result & Boundary |
| --- | --- | --- | --- |
| [PEAR Optimization](/en/pear-qwen38-ascend-opt/) | 2×Ascend 910C, CANN 9.3, vLLM 0.34 | 107 runs, custom Ascend C Top-p, 2 patches | TTFT **−64.8%** (184.8→65.1 ms), 533.50 tok/s |
| [GridSample3D + acu](/en/ascend-310p-gridsample3d-and-acu/) | Ascend 310P3 (8+7), CANN 9.2.2 | 15-core parallel, −466 MOV CTRL, `acu` | 29 scenes clean, 46.89× med / **220.17×** peak |
| Mix-Kernel Pipeline (*draft*) | Ascend 2201, Ascend C | 4-slot GM ring + cross-core ticket sync | **+7.7%–18%** bit-exact vs 1 slot; 8 slots regress |
| [Qwen4 Operator SFT](/en/qwen4-ascendc-operator-finetune/) | 4×Ascend 910B2, CANN 8.3.RC2 | 8 rounds teaching Ascend C intuition | Found 38.15 GiB PLE bottleneck; 164× repeat postmortem |
| [MPK on T-Head PPU](/en/porting-cuda-megakernel-mpk-to-thead-ppu-zw810e/) | PPU-ZW810E (64 SM, 96 GB) | `ppu-gdb`/synccheck, single-kernel mode | Qwen3-8B 16w **35.5 ms/tok** (1.11× vs native) |
| [MPK Root-Cause](/en/mpk-single-card-occupancy-rootcause/) | PPU-ZW810E vs SGLang | Dissected occupancy wall | `wmma` + smem pinned occupancy at **20/64** |
| Qwen3.8-27B MPK (*draft*) | 1×PPU-ZW810E (bf16) | Launch smem 160 KB → ≤64 KB | **3.09×** speedup (33.9 ms), <8% from SGLang |
| [CMP 170HX P2P](/en/cmp170hx-unlock-gpu-p2p/) | 6×CMP 170HX, nvidia-open 610.43 | 9-link BIOS/kernel/driver BAR1 unlock | **14/14** directed P2P pairs at **2.0 μs** |
| BAR1 ABBA Deadlock (*draft*) | 6×CMP 170HX, UVM/RM driver | Traced RM vs `devicesLock` cycle | **5-line fix** + binary-level verification |
| [ComfyUI Gateway](/en/comfyui-gateway-queue-and-node-health/) | Go, 100+ ComfyUI workers | Centralized queue, idleness dispatch | **20+ → 100+** boxes in 2 days under live load |

---

## 3. Open-Source Ecosystems: CANN, OpenHarmony & Upstream AI

### Huawei Ascend CANN & NPU Model Enablement

- **Operator & Ecosystem PRs**: In `Ascend/ops-rec`, migrated and tuned `fast_moe`'s `triton_mul_merge_k_add` via clean split branches (`part1-kernel`, `part2-atk`, `part3-tests-docs`, `split2/impl`, `split2/pytest-docs`); implemented `LessEqual` in Ascend C (`cann-outreach!6994`) for CANN Code Detective #15 plus additional PRs (`pull/7271`, `pull/7264`, `pull/7242`); maintained `vc1122` (577 commits on `vLLM-Omni`, branch `feat/index-tts2-v0.14.0`) and forks across `MindStudio-ModelSlim`, `MindIE-SD`, `Ascend/pytorch`, and `AscendNPU-IR`.
- **`Seed-X-Instruct-7B` on Ascend 910**: Evaluated under `vLLM-Ascend 0.18.0rc1` (`CANN 25.5.2`, `PyTorch 2.9.0 / torch_npu 2.9.0.post1`, `bfloat16`) — ~2 s load, ~22 s compile, ~45 ms TTFT, ~85 tok/s (~22 GB HBM). Across four benchmarks (continuation, QA, math, Chinese chat), CPU-vs-NPU cosine similarity hit **0.9996–1.0000**, token match rate **98.8% (256/259)**, and average relative logits error **0.048%**.
- **`SciCore-Mol` & Quantization**: Zero-code-change deployment of `SciCore-Mol` (`Qwen3ForCausalLM`) on `vLLM-Ascend 0.18.0rc1`, plus **Qwen3.5 W4A4 quantization** with `msModelSlim V1` on Ascend (Jan 2026 Modelers quantization challenge).

### OpenHarmony PC & Flutter Porting

Under linked handle `m0_66826439`, I completed **107 tasks / 161 points** in the 2026 OpenHarmony University Innovation Contest (PC Points Track, 313 teams nationwide) via the Conan-based `build_in_harmonyos` pipeline, ranking **#48** on `ohpcd.atomgit.com` (**1,180 pts**). Published detailed CSDN write-ups covering the mainline merge of **`mbpoll 1.5.4`** (`build_in_harmonyos!2310`, merged July 24, 2026) as well as two HarmonyOS NEXT Flutter tutorials (`OpenHarmony TPC` and `shared_preferences`).

### Upstream Contributions on GitHub

| Upstream Project | Form & Reference | Concrete Technical Contribution |
| --- | --- | --- |
| `vllm-project/vllm` | Fix branch & analysis (`#31379`, `#70283`) | Submitted `NebulaMao-patch-1` for `#31379`; traced `encoder_cudagraph.py` vs `vllm-ascend` `EncoderAclGraphManager` inheritance |
| `tile-ai/tilelang` | Compiler bug reports (`#3976`, `#3989`, `#3992`, `#3995`) | Filed 4 CCE compiler rejection bugs generated under CANN 9.2 |
| `ggml-org/llama.cpp` | Root-cause report (`#21178`) | Pinpointed missing `GGML_OP_SET` handler in the CANN backend |
| `Ksuriuri/index-tts-vllm` | Merged PR (`#103`) | Fixed `transformers` dependency conflict; listed in `0.10.2` Release contributors |
| `deepseek-ai/DeepSeek-OCR` | Ecosystem demo (Issue `#64` / Fork 6 Stars) | Built an early Gradio demo and mirrored it on ModelScope |
| `exneverbur/ShowMeJM` | Merged PR (`#21`) | Merged via `xmccln/master`; listed as contributor |
| `danvei233/xiaoheiFS` | Design credit | Credited in official README for light-mode UI inspiration |
| OpenHands / Dify / GLM / New-API / NanoClaw / Koishi | Field debugging | Tracked sandbox `extra_hosts`, reasoning loops, compatibility, and QQ Bot support |

---

## 4. AI Agents, Protocol SDKs & Viral Apps

### Protocol Infrastructure & Autonomous Agents

- **`wechat-iLink-sdk-typescript`** (TypeScript, 6 Stars / 2 Forks, Mar 2026): Full WeChat iLink protocol SDK covering long-polling, `context_token` replies, QR/token login, multimodal sends (text/image/video/file/voice), CDN upload, inbound media decryption, and an Echo Bot — **adopted by Cherry Studio** (`CherryHQ/cherry-studio#16236`).
- **`nanoiflow`** (TypeScript, 13 Stars / 2 Forks, Feb 2026 — **highest-starred original GitHub repo**): Replaced `nanoclaw`'s Claude Code dependency with domestic iFlow SDK/CLI, supporting self-editing code, autonomous skill installation, scheduling, non-root Docker + DinD sandboxing, and DingTalk/QQ Bot channels. Several built-in skills (`update`, `add-gmail`, `add-slack`, `add-discord`, `speckit-plan`, `speckit-analyze`) were picked up by third-party skill registries.
- **`NebulaAgent`** (Python 99.8% + Shell + ADB, MIT, 10 Stars / 2 Forks): Cross-platform knowledge-base-driven Android automation agent using OpenAI-compatible action models, paired with a Bilibili stress-test demo.
- **Earlier roots**: Published `koishi-plugin-autowithdraw` (v0.0.5, MIT) on npm in 2024, alongside Dify, n8n, and Coze workflow builds.

### Vertical Multi-Agent Systems

- **AetherWeave (`GameobjGenerate`)**: Full-stack AI game-creation orchestrator combining multi-agent collaboration + RAG across architecture, 3D/art generation, and engine code — winning **National Second Prize** at OpenAtom × ModelScope ([full story](/en/hello-im-nebulamao/)).
- **`portfolio-risk-agent`**: Leading Topic 16 of *ModelEngine Developer Incentive Round 1* (lead `@m0_66826439`), building a Nexent-based financial portfolio risk & sentiment agent planned for PR submission to `ModelEngine/AgentsHub`.
- **`Nebulamao/1312`**: TypeScript + LangGraph multimodal industrial incident postmortem agent correlating alarm logs, inspection photos, and SOPs.
- **`AutoNewsVideo`** (Python + uv, MIT, 4 Stars) plus two ModelScope short-film multi-agent essays.

### ModelScope Community Spaces & Models

| Asset (`xmccln/`) | Type | Highlight | Traction |
| --- | --- | --- | --- |
| `IndexTTS-2-Demo` | Space | Public IndexTTS-2 TTS interactive web app | **816.8k views / 1.6k likes**, sustained hot-list presence |
| `VibeVoice` | Space | 10-second voice cloning & multi-speaker podcast studio | **28 likes**, featured in ModelScope's 73 Innovative Apps |
| `TRELLIS.2` | Space | 4B O-Voxel high-fidelity image-to-3D generation demo | **44 likes**, cited across 3D AIGC community write-ups |
| `DeepSeek-OCR-demo` | Space | Document OCR Gradio demo (paired with GitHub Issue `#64`) | Early zero-setup public playground |
| `GameobjGenerate` | Space | Live AetherWeave AI game-creation demo | Official National Second Prize demo carrier |
| `ai-script-to-video` | Space (private) | AI script-to-video generation pipeline | **17.5k views / 7 likes** |
| `SignClear` | Space | Online Space | **5.3k views / 6 likes** |
| `index-tts-vllm` | Space (private) | Fork adding batched GPT inference acceleration | Flagship GPU-accelerated Space |
| `IndexTTS-2-Japanese` / `GLM-5.1-eagle3` / `video` | Models & Dataset | TTS & Safetensors models plus open video dataset | Upstream community assets |

---

## 5. Edge Vision, Commercial Deliveries & Consumer Products

Four non-public or in-progress projects sit at the top of the four-layer pyramid. They have no public source repository due to client ownership, commercial distribution, or active development, yet they complete the story of why my work spans from chips to real users:

| Project (Private / Commercial / In-Progress) | Status | Key Stack & Scope | Role in Overall Profile |
| --- | --- | --- | --- |
| **Raspberry Pi YOLOv5 Helmet Detection** | Client delivery (done) | YOLOv5 training, **model pruning**, Raspberry Pi edge deployment | Early edge-hardware root leading to Ascend quantization & kernel tuning |
| **2 WeChat Mini Programs (incl. toolbox)** | Shipped light apps | Mini Program dev, utility aggregation, C-end UX | Forms "app layer + protocol layer" depth with `wechat-iLink-sdk-typescript` |
| **Zombie Clicker Mini-Game (overseas)** | Commercial indie launch | Full solo design, packaging & overseas direct sales | End-to-end 0→1→revenue OPC loop backing AetherWeave insights |
| **Bridge (dating / social app)** | Team product (active) | Ongoing social product feature & engineering work | Continuous-iteration real-world product engineering |

> Note: Unrelated apps sharing the name *Bridge* (such as *Bridge: Social Matchmaking* on the App Store) have no affiliation with this project.

---

## 6. Honors & Recognition (2025–2026)

| Date | Event / Organizer | Role / Track | Award / Outcome | Verification |
| --- | --- | --- | --- | --- |
| **2026-11** | Inaugural Ascend Operator Hackathon (Huawei × Shanghai Ascend Innovation Center) | `NebulaAgi` founder (26 teams, 80 devs) | **Sole Gold Award, 378.70 / 500 (#1 overall)** | IT Home / CSDN report (team name only; cert pending) |
| **2026-11–12** | ModelEngine Developer Incentive R1 | Topic 16 Portfolio Risk Agent (`@m0_66826439`) | Active (M0–M5, targeting `AgentsHub` PR) | GitCode public repo |
| **2026-11** | MiniCPM Challenge (Ascend PyTorch Ecosystem) | Innovative App Track (`NebulaAGI`) | Official archive PR to `Ascend/pytorch-ecosystem` | GitCode official PR |
| **2026-07–11** | 2026 OpenHarmony University Contest · PC Points Track | `m0_66826439 / NebulaAgi / Shanghai Sanda` | **107 tasks / 161 pts**; ohpcd **#48 (1,180 pts)** | AtomGit live board & CSDN write-up |
| **2026-04** | 2026 Developer Pioneer Conference "Global Hackathon OPC" | Solo / OPC | Interviewed & featured by **CCTV-13** | Listed on [About](/en/about/) |
| **2026-04** | Modelers "Shrimp King Showdown" | Solo across two tracks | **Best Application (¥5,000)** + **3rd Prize (¥3,000)** | Bonjour! record & trophy photo |
| **2026-03** | Modelers New Year Writing Contest | Model Deployment & Fine-tuning | **Double-track winner** (MatePad 11.5 + Huawei phone) | Listed on [About](/en/about/) |
| **2026-02** | LET'S VISION 2026 (Apple + AI) | Invited attendee (iFlow ticket) | Conference participation | Listed on [About](/en/about/) |
| **2026-01** | Modelers "AI LeGou" Quantization Challenge | Ascend `msModelSlim V1` | **3rd Prize (¥2,000)**; Qwen3.5 W4A4 (self-reported only completion) | Saikr rules public; rank self-disclosed |
| **2026-01** | iFlow CLI New Year Creation Camp | *Spring Festival Argument Battle* | **Top 10 Popularity** | Listed on [About](/en/about/) |
| **2026-01** | ModelScope Community Badge | Space creator | **App Buddy Lv3** (≥100k views / ≥200 likes) | Public ModelScope profile |
| **2025-12** | OpenAtom × ModelScope × Datawhale AI+Interactive Game | Track 2: AI Game Creation Tools (solo) | **National Second Prize (¥20,000 + cert)** | Official OpenAtom winners list |
| **2025-12** | AMD × Datawhale × ModelScope Launch Workshop | Live demo | **Outstanding Project** | Listed on [About](/en/about/) |

---

## 7. Looking Back & What's Next

Looking across these 24 months, the thing I'm proudest of isn't any single badge — it's the **slope**:

- **2024 — Building & connecting**: npm Koishi plugins, workflow automation, Mini Programs — learning to turn ideas into usable tools quickly.
- **2025 — Breaking out**: viral ModelScope Spaces like `IndexTTS-2-Demo` and winning a team competition solo with AetherWeave.
- **2026 — Going deep**: Ascend 910C/910B2/310P3/2201, T-Head PPU megakernels, NVIDIA kernel P2P & deadlock fixes, a 100+ node ComfyUI gateway, OpenHarmony mainline ports, and my own Ascend profiler `acu`.

### Portfolio Roadmap

- [x] Cross-link blog About page and list the 3 live `hiascend.com` / ModelScope cross-posted engineering write-ups;
- [ ] Update GitHub Profile README & GitCode bio and pin flagship repos (`ops-rec`, `seed-x-instruct-7b`, `portfolio-risk-agent`, OpenHarmony ports);
- [ ] Add anonymized evidence packs for the four private/in-progress projects (YOLOv5 pruning benchmarks, Mini Program / game visuals, *Bridge* architecture, and `SignClear` summary);
- [ ] Archive competition certificates and `hiascend.com` certification details into a dedicated page;
- [ ] Ship `portfolio-risk-agent` and continue polishing `acu` toward an open release.

---

## Connect

If you're working on **AI Infra, domestic accelerators, inference engines, agent engineering, or indie products**, feel free to reach out:

- **GitHub**: [github.com/nebulamao](https://github.com/nebulamao)
- **GitCode / AtomGit**: `@Nebulamao` (linked ID `m0_66826439`)
- **ModelScope**: `xmccln`
- **CSDN**: `m0_66826439`
- **About page**: [blogs.xmccln.top/en/about/](/en/about/)

Building things end-to-end — and writing down every bottleneck, dead end, and win along the way.

— Nebulamao
