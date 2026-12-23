---
title: "星云猫（段尚易）2024–2026 个人技术作品集：从异构芯片内核到现象级 AI 产品"
date: 2026-12-23 21:30:00
updated: 2026-12-23 21:30:00
cover: /images/portfolio/four-layer-architecture.jpg
tags:
  - 作品集
  - AI Infra
  - 昇腾
  - Agent
  - 开源
  - 超级个体
  - NebulaAGI
categories:
  - 随笔
description: "段尚易（星云猫 / Nebulamao）截至 2026 年 12 月的完整个人技术作品集与全网履历总览：汇总国产异构算力（昇腾 910C/910B/310P3、平头哥真武 PPU）、NVIDIA 内核 P2P 解锁、百台 ComfyUI 网关、昇腾 CANN 与开源鸿蒙贡献、Agent 与微信协议 SDK、81.68 万浏览魔搭创空间、商业交付与竞赛荣誉。附全部 11 篇博客深挖实录索引。"
---

> 🌐 English version: [Nebulamao (Duan Shangyi) 2024–2026 Technical Portfolio: From Heterogeneous Chip Kernels to Viral AI Products](/en/portfolio-2024-2026/)

你好，我是 **段尚易**，网名 **星云猫（Nebulamao）**，曾用及关联 ID 包括 `xmccln`、`m0_66826439` 与「小云」。目前是 **上海杉达学院信息科学与技术学院 2024 级软件工程专业本科生**，也是开源组织 **NebulaAGI（星云 AGI）** 的发起人。

这篇博客是我在 2024–2026 两年间所有技术折腾、开源贡献、竞赛战绩与产品交付的总览索引（数据截至 **2026 年 12 月 23 日**）。与其写一份干巴巴的简历清单，我更想把这些看似跨界极广的项目放进同一张地图里——因为它们共同构成了一套极具辨识度的**「双轨超级个体」**工程版图：

- **向下，抠透硬件指令与内存总线**：深扎华为昇腾 NPU（910C / 910B2 / 310P3 / 2201）、阿里平头哥真武 PPU-ZW810E 与 NVIDIA Linux 内核调优，获评 GitCode **CANN 核心贡献者**，带队拿下首届昇腾算子黑客松**全场唯一金奖**；
- **向上，独立走通产品闭环与商业交付**：以「一人战队」摘得开放原子 × 魔搭全国二等奖，在魔搭社区跑出 **81.68 万浏览量** 的现象级应用，开源被知名 AI 客户端 **Cherry Studio** 采纳的微信协议 SDK，同时完成端侧视觉交付、微信小程序、出海小游戏与在研社交产品 Bridge 的工程实践。

![段尚易（星云猫）四层全栈技术与产品能力图谱](/images/portfolio/four-layer-architecture.jpg)

---

## 概览：两年核心数字与证据口径

| 维度 | 核心指标 | 补充说明 / 口径 |
| --- | --- | --- |
| **开源活跃度** | GitCode 年贡献 **6,122 次** | 获 CANN 核心贡献者 / 贡献者 / 参与者三重认证徽章 |
| **GitHub 资产** | **45** 个公开仓库 / 热门前 6 累计 **41 Stars** | 主页 `Stars 53` 为本人收藏数；4 个原创主力仓获 33 Stars |
| **硬件赛事** | 首届昇腾算子黑客松 **唯一金奖**（378.70 / 500） | 发起组织 `NebulaAgi` 出战，全场最高分（待附证书佐证） |
| **应用赛事** | 开放原子 × 魔搭 **全国二等奖**（¥20,000） | 480 支参赛队中以「一人战队」凭 AetherWeave 突围 |
| **算子与推理** | TTFT **−64.8%** / GridSample3D 最高 **220.17×** | 昇腾 910C 107 轮实验实测；310P3 29 场景零内存错误 |
| **跨芯片调优** | PPU-ZW810E **3.09×** 提速 / CMP 170HX P2P **2.0 μs** | 单卡 27B 巨核追近 SGLang 8% 以内；14 对有向 P2P 全通 |
| **生产架构** | **100+** 台 ComfyUI 视频生成节点网关 | 两天内从 20 余台扩容至上百台，队列与探测全上收网关层 |
| **国产 OS 生态** | 开源鸿蒙 PC **107 项任务 / 161 分** | ohpcd 贡献榜第 **48 名**（1,180 分），主线合入 `mbpoll` 等库 |
| **社区影响力** | 魔搭应用浏览量 **816.8k** / 下载 **17,378 次** | `IndexTTS-2-Demo` 1.6k 赞，获「应用搭子 Lv3」勋章 |
| **技术沉淀** | 本站 **8 篇**已发布双语长文（另有 3 篇待发）+ CSDN/魔搭/昇腾专栏 | 覆盖 AI 工程全栈实测、内核排障与全部负向实验复盘 |

> **关于证据边界的说明**：本文整合了全网可交叉验证的公开仓库/榜单/赛事报道、平台个人动态披露，以及我本人亲历的商业与在研项目。其中：GitHub 贡献与博客实测数据均附原文链接；个别尚受登录权限限制（如昇腾论坛主页）、或涉及商业闭源与在研保密的项目（如树莓派端侧交付、微信小程序、出海游戏、Bridge），均在对应小节如实标明边界，不做任何数据注水。

---

## 一、全网账号资产矩阵（跨身份一键溯源）

由于不同时期的注册习惯与平台底层机制（例如 AtomGit / GitCode 早期绑定 CSDN 账号会保留底层 ID `m0_66826439`，改名后与 `@Nebulamao` 共指同一主体），我的公开技术足迹分布在以下几个互相关联的身份标识下：

| 平台 | 账号 / 入口 | 定位与核心数据（截至 2026-12） | 代表性产出 |
| --- | --- | --- | --- |
| **GitCode / AtomGit** | `@Nebulamao`（同源 ID `m0_66826439`） | 年贡献 **6,122 次**；CANN 核心贡献者三重徽章 | `ops-rec` 算子迁移、CANN PR、Seed-X / SciCore-Mol NPU 适配、`vLLM-Omni` 分支、魔擎金融 Agent、鸿蒙 PC 编译管线 |
| **GitHub** | [`@NebulaMao`](https://github.com/nebulamao)（早期 `xmccln`） | 45 个公开仓库，14 Followers，热门前 6 共 41 Stars | `nanoiflow`、`NebulaAgent`、`wechat-iLink-sdk-typescript`、`AutoNewsVideo`；vLLM / TileLang / llama.cpp 等上游贡献 |
| **个人技术博客** | [`blogs.xmccln.top`](https://blogs.xmccln.top) | 线上已发 **9 篇**中英双语长文（含本文，另有 3 篇整理中），59+ 标签 | 昇腾 910C/910B/310P3、平头哥 PPU 巨核、CMP 170HX P2P 解锁、百台 ComfyUI 网关复盘 |
| **ModelScope 魔搭** | `xmccln`（星云猫 Nebulamao） | 17,378 次下载，73 Followers，27 项公开内容；App Buddy Lv3 | `IndexTTS-2-Demo`（816.8k 浏览）、`VibeVoice`、`TRELLIS.2`、`DeepSeek-OCR-demo`、`GameobjGenerate`、研习社专栏（[441055](https://modelscope.cn/learn/441055) / [440983](https://modelscope.cn/learn/440983) / [440357](https://modelscope.cn/posts/440357)） |
| **CSDN 博客** | `m0_66826439`（上海 · 码龄 5 年） | 与 AtomGit 同源的国产操作系统工程专栏 | `mbpoll 1.5.4` 鸿蒙移植复盘、OpenHarmony TPC 接入指南、Flutter `shared_preferences` 鸿蒙化实战 |
| **心流 AI 社区** | `10011333069`（小云） | 开源布道与社区高频答疑 | 首发 `nanoiflow` 与 `wechat-iLink-sdk-typescript` 解读、Docker/通道部署答疑、自动回复 Agent 实验 |
| **Bonjour! 个人页** | `bonjour.bio/k6fbc6` | 上海黄浦 · 全栈 · 独立开发者 · Python/CANN/Node.js | Dify/n8n/扣子工作流经验、「OPC 超级个体」定位、魔乐赛事获奖与奖杯记录 |
| **其他社区** | Bilibili / npm / StackOverflow / Linux.do | 跨平台交流与早期足迹（`xmccln` / `@NebulaMao`） | B 站 Agent 实测视频、npm `koishi-plugin-autowithdraw`、Linux/tmux 排障、AI 漫剧团队 Key 管理讨论 |
| **昇腾开发者论坛** | `hiascend.com` 个人主页 | 已公开发布 **3 篇** Ascend C / 推理 / 微调原创长文 | [PEAR 910C 实录](https://www.hiascend.com/developer/blog/details/02241233292221297014)、[GridSample3D + acu](https://www.hiascend.com/developer/blog/details/02233233206894270519)、[Qwen4 算子微调](https://www.hiascend.com/developer/blog/details/02234232593980356309) |

### NebulaAGI 组织与带队协作

除了「超级个体」单兵交付，我也正在用开源组织 **NebulaAGI** 串联高校开发者协同打比赛：

- 在 2026 年开源鸿蒙 PC 专项积分赛中，AtomGit 实时看板直接以 `m0_66826439 / NebulaAgi / 上海杉达学院` 注册参赛；
- 2026 年 11 月，`NebulaAgi` 团队出战首届昇腾算子黑客松大赛，拿下全场最高分 **378.70 / 500**；
- 同月，组织成员 `@A1mAssist` 在昇腾官方 `Ascend/pytorch-ecosystem` 仓库提交了 MiniCPM 挑战赛创新应用赛道的 NebulaAGI 作品归档 PR。

---

## 二、硬核壁垒：AI 基础设施、国产算力与底层系统调优

2026 年下半年，我把大量时间投进了三个异构硬件平台（**华为昇腾 NPU**、**阿里平头哥真武 PPU**、**NVIDIA GA100 / CMP 170HX**）和真实生产流量下的推理网关。下面 10 篇已在本站发布的中英双语实录，构成了我目前最具代表性的系统工程样本——它们几乎都遵循同一个习惯：**完整公开硬件环境、Profiling 证据、排障路径，以及不粉饰的负向实验结论**。

### 1. 华为昇腾 NPU 全栈优化（推理 / 视觉算子 / 混核流水 / 微调）

- **PEAR（Qwen3.8-27B）双卡 910C 推理优化**（[原文实录](/2026/12/22/pear-qwen38-ascend-opt/)）
  面向 64 层混合架构模型 `Qwen3.8-27B-PEAR-W8A16-Ascend`（48 层 GDN 线性注意力 + 16 层 Full Attention）与 `DFlash2`（K=7）投机解码，在双卡 `Ascend910_9362`（TP=2，CANN 9.3.0.P257，vLLM 0.34.0 + vLLM-Ascend）上跑完 **107 个实验 run、1,474 条非 warmup 样本**。经历 DFlash 同步消除（`aclrtSynchronizeStream` 998→10）、Prefill 图捕获、手写 **Ascend C exact top-p 采样核**、三刀 TTFT 手术与两个上游补丁后，将 c6 TTFT 从 184.8 ms 压至 **65.1 ms（−64.8%）**、raw 吞吐推至 **533.50 tok/s**，并完整保留了 K-sweep / ReplaySSM / HCCL / `fused_gdn_spec_decode` 等全部负向结论。
- **Ascend 310P3 GridSample3D 220× 加速与自研 `acu`**（[原文实录](/2026/12/21/ascend-310p-gridsample3d-and-acu/)）
  从官方 CANN 9.2.2 全量回退 AI_CPU（0.04–2.01 GB/s）起步，通过 5 项硬件微探针定标、3D UB 瓦片 `vgather` + 跨 C Strided-DMA、BiSheng 反汇编抓出热循环 **466 条 `MOV CTRL` 冲刷**、8 AIC + 7 AIV **15 核异构并发**及跨核 Cacheline 竞争根治，在自动驾驶 BEV/Occupancy、3D 医学影像与重建等 **29 个真实生产场景 + 6 类边界用例**中跑出中位 **46.89×**、最高 **220.17×** 加速，且 `mssanitizer` 零内存安全错误。同时借助这次实战验证了我打磨已久的昇腾版 `ncu` 性能剖析工具 **`acu`**（仍在打磨中，计划后续开源）。
- **Ascend 2201 Cube-Vector 混核算子流水线拆解**（*整理待发布*）
  拆解 AscendC 混核算子「数值全对却不快」的根因：把串行 ping-pong 改为 **4 槽 GM 环形缓冲 + 双跨核 flag 信用票流水**，实测单槽改 4 槽提速 **7.7%–18%** 且输出逐位一致，解释了加到 8 槽墙钟反亏的物理原因，并总结了 9 个不报错的隐藏陷阱。
- **4×Ascend 910B2 微调 Qwen4-35B-A3B 算子优化模型**（[原文实录](/2026/12/14/qwen4-ascendc-operator-finetune/)）
  尝试用 BF16 `Qwen4-35B-A3B`（总参数 56.0B、128 MoE 专家）注入 910B 硬件直觉与 Ascend C 优化能力。历经 8 轮迭代最终遭遇「164 遍复读」退化，但精准定位出 **38.15 GiB 单张量 PLE 词表**带来的多卡显存切分结构性瓶颈——一次非常值得留档的失败复盘。

### 2. 平头哥真武 PPU-ZW810E：MPK 巨核移植、根因分析与 27B 落地

这是一个完整的三部曲，记录了把为 NVIDIA Hopper/Blackwell 手写的 Mirage Persistent Kernel（MPK）搬上国产真武 PPU-ZW810E（64 SM、96 GB HBM2e、`ppu-clang` 自报 `__CUDA_ARCH__ == 800`）的全过程：

1. **移植与死锁排查**（[原文实录](/2026/06/27/porting-cuda-megakernel-mpk-to-thead-ppu-zw810e/)）：Qwen3-8B 单卡 decode 在 ≥24 Worker 时 100% 占用死锁。通过 `ppu-gdb` 检查设备 Warp 栈帧、跑 `racecheck`（0 hazards）与耗时 13 分钟的 `synccheck`（0 barrier errors），锁定是 `split_worker_scheduler = true` 双流双内核在保守调度器下导致 Scheduler 无法上卡；切回单核常驻后消除死锁，16 Worker 跑出 **35.5 ms/token**（较原厂 PyTorch + PPU 优化栈 39.444 ms 快 **1.11×**），并诚实记录 32 Worker 活锁边界。
2. **性能根因定位**（[原文实录](/2026/07/01/mpk-single-card-occupancy-rootcause/)）：继续优化到 30.8 ms/token 后，直面「仍比原生 SGLang 慢 3.4×」的差距，最终把根因锁在 `wmma` + 大 shared memory 将 occupancy 卡死在 **20/64**。
3. **Qwen3.8-27B 单卡落地与 3.09× 提速**（*整理待发布*）：将模型升级到 27B bf16（约 54 GB 权重单卡放得下），解决 40 头 attention 缓冲撑爆 smem、`MAX_TOKENS` 页表爆显存等 3 个新坑，将启动 smem 从 160 KB 压至 **≤64 KB** 后，decode 从 104.7 ms 提速 **3.09×** 至 **33.9 ms/token（29.5 tok/s）**，追进 SGLang 基线（31.2 ms）8% 以内。

### 3. NVIDIA CMP 170HX：内核级 P2P 解锁与 ABBA 死锁修复

- **九个环节解锁 GPU-to-GPU P2P**（[原文实录](/2026/09/05/cmp170hx-unlock-gpu-p2p/)）：在 Supermicro SYS-4028GR-TR（双路 Xeon E5 v4 + 6×CMP 170HX，`nvidia-open 610.43.02`）上突破固件与 PCIe/BAR1 限制（BAR1 从 64 MB 撑到 64 GB，期间热重启整机失联并断电恢复），打通同 Socket **14/14 有向 P2P 全通**，延迟由 15–37 μs 压至 **2.0 μs**。
- **修复原厂驱动里够不着的 ABBA 死锁**（*整理待发布*）：解锁 BAR1 P2P 后量化任务与推理服务一起触发六卡全进 D 状态。排查确认并非补丁写错，而是解锁打开了一条原厂驱动平时够不着的代码路径，暴露出 **RM 全局锁与 `session->devicesLock` 的 ABBA 死锁环**；给出完整因果链、五行修复与二进制级前后验证。

### 4. 百台级 ComfyUI 视频生成生产网关

- **队列上收与健康探测实战**（[原文实录](/2026/08/30/comfyui-gateway-queue-and-node-health/)）：为自托管 ComfyUI 视频生成集群搭建 Go 网关，上线两天内面对真实流量从 20 余台扩容至 **100+ 台**。将任务队列全面上收至网关层、按空闲状态派发，逐一踩平退款退两次、忙碌节点被误判离线、单线程上游被双探测互相拖慢与限流误判等生产事故。

| 工程项目 | 硬件与软件栈 | 关键动作 | 核心结果与边界 |
| --- | --- | --- | --- |
| [PEAR 推理优化](/2026/12/22/pear-qwen38-ascend-opt/) | 2×Ascend 910C, CANN 9.3, vLLM 0.34 | 107 轮实验、手写 Ascend C Top-p、两补丁 | TTFT **−64.8%**（184.8→65.1 ms），吞吐 533.50 tok/s |
| [GridSample3D + acu](/2026/12/21/ascend-310p-gridsample3d-and-acu/) | Ascend 310P3 (8+7 核), CANN 9.2.2 | 15 核并发、消 466 条 MOV CTRL、自研 `acu` | 29 场景零错，中位 46.89× / 最高 **220.17×** |
| 混核算子流水线（待发布） | Ascend 2201, Ascend C | 4 槽 GM 环形缓冲 + 信用票跨核同步 | 单槽→4 槽快 **7.7%–18%**（逐位一致），8 槽反亏 |
| [Qwen4 算子微调](/2026/12/14/qwen4-ascendc-operator-finetune/) | 4×Ascend 910B2, CANN 8.3.RC2 | 8 轮微调注入 Ascend C 直觉 | 定位 38.15 GiB PLE 瓶颈，复盘 164 遍复读失败 |
| [MPK 移植平头哥 PPU](/2026/06/27/porting-cuda-megakernel-mpk-to-thead-ppu-zw810e/) | PPU-ZW810E (64 SM, 96 GB) | `ppu-gdb`/synccheck 排障、单核常驻 | Qwen3-8B 16w **35.5 ms/tok**（快原厂 1.11×） |
| [MPK 根因分析](/2026/07/01/mpk-single-card-occupancy-rootcause/) | PPU-ZW810E vs SGLang | 拆解 occupancy 锁死根因 | 定位 wmma + 大 smem 卡在 **20/64** |
| Qwen3.8-27B MPK（待发布） | 单卡 PPU-ZW810E (bf16) | 启动 smem 160 KB→≤64 KB | 提速 **3.09×**（33.9 ms），距 SGLang 8% 内 |
| [CMP 170HX P2P 解锁](/2026/09/05/cmp170hx-unlock-gpu-p2p/) | 6×CMP 170HX, nvidia-open 610.43 | BIOS/内核/驱动九环节解锁 BAR1 | 同 Socket **14/14** 有向 P2P，延迟 **2.0 μs** |
| BAR1 ABBA 死锁修复（待发布） | 6×CMP 170HX, UVM/RM 驱动 | 追踪 RM 与 `devicesLock` 锁环 | **5 行修复** + 二进制级前后验证 |
| [百台 ComfyUI 网关](/2026/08/30/comfyui-gateway-queue-and-node-health/) | Go, 100+ 自托管 ComfyUI 节点 | 队列上收、空闲派发、探测收敛 | 扛住真实流量，两天 **20+ → 100+** 节点 |

---

## 三、开源生态深耕：昇腾 CANN、开源鸿蒙与全球上游协作

如果说技术博客记录的是我单兵攻坚的深度，那么在 GitCode（AtomGit）与 GitHub 留下的 PR、模型适配和缺陷定位，验证的是融入大型工业级开源协作的能力。

### 1. 华为昇腾 CANN 与大模型 NPU 适配

- **核心算子与生态仓贡献**：在 `Ascend/ops-rec` 中围绕 `fast_moe` 的 `triton_mul_merge_k_add` 算子向昇腾迁移与访存优化，在个人 fork `Nebulamao/ops-rec` 按 `part1-kernel` / `part2-atk` / `part3-tests-docs` 与 `split2/impl` / `split2/pytest-docs` 规范拆分提交 PR 与评审意见；在 CANN「代码侦探第 15 期」用 Ascend C 实现 `LessEqual` 比较算子的 `op_host` Tiling 与 `op_kernel`（`cann-outreach!6994`），并在社区讨论 `#382` 对应活动中连续提交 `pull/7271`、`pull/7264`、`pull/7242` 等 PR；同时维护 `vc1122`（基于 `vLLM-Omni`，577 commits）开辟 `feat/index-tts2-v0.14.0` 分支推进语音全模态适配，以及多个昇腾上游生态跟踪仓（`MindStudio-ModelSlim`、`MindIE-SD`、`Ascend/pytorch`、`AscendNPU-IR` 等）。
- **ByteDance `Seed-X-Instruct-7B` 昇腾 910 适配评估**：基于 `vLLM-Ascend 0.18.0rc1`（CANN 25.5.2、PyTorch 2.9.0 / `torch_npu 2.9.0.post1`）完成 `bfloat16` 全链路测评——权重加载约 **2 s**、图编译约 **22 s**、TTFT 约 **45 ms**、单请求吞吐约 **85 tok/s**（总 HBM ~22 GB）。在文本续写、事实问答、数学推理、中文对话四类精度对标中，CPU/NPU 余弦相似度均达 **0.9996–1.0000**，平均 Token 匹配率 **98.8%（256/259）**，Logits 平均相对误差仅 **0.048%**。
- **`SciCore-Mol` 与极限量化**：在 `vLLM-Ascend 0.18.0rc1` 完成分子科学大模型 `SciCore-Mol`（`Qwen3ForCausalLM`）零代码改动高并发部署；在 2026 年 1 月魔乐【AI 乐构】模型量化挑战赛中基于 `msModelSlim V1` 与昇腾算力完成 **Qwen3.5 W4A4 量化**（据个人参赛记录为全场唯一完成者）。

### 2. 开源鸿蒙（OpenHarmony PC & Flutter）底层移植

通过同源底层账号 `m0_66826439`，我在国产操作系统生态也积累了扎实的编译构建与主线合入产出：

- 在「2026 开源鸿蒙大学生创新大赛 · 开源鸿蒙 PC 专项积分赛」（全国 313 支队伍、500+ 高校开发者）中，依托 `build_in_harmonyos`（Conan + 错误匹配引擎）完成 **107 项任务、161 分**；在 OpenHarmony PC 开发者平台（`ohpcd.atomgit.com`）贡献榜位列 **第 48 名（1,180 分）**；
- 在 CSDN 撰写长篇移植复盘《开源鸿蒙 PC 三方库适配复盘：mbpoll 1.5.4，从“依赖根本没发布”到合入主线》（`build_in_harmonyos!2310`，2026-07-15 提交、07-24 合入 `main` 并发布制品库）；
- 面向 HarmonyOS NEXT 输出两篇 Flutter 鸿蒙化实战教程：《OpenHarmony TPC 三方库接入与适配指南》与《`shared_preferences` 从接入到适配全流程》。

### 3. GitHub 顶级开源框架上游协作

| 上游开源项目 | 参与形式与索引 | 具体技术贡献与问题定位 |
| --- | --- | --- |
| `vllm-project/vllm` | 修复补丁与深度分析（`#31379`, `#70283`） | 针对 `#31379` 提交 `NebulaMao-patch-1` 修复分支；深入分析 `encoder_cudagraph.py` 与 `vllm-ascend` `EncoderAclGraphManager` 继承链路 |
| `tile-ai/tilelang` | NPU 编译器缺陷报告（`#3976`, `#3989`, `#3992`, `#3995`） | 在 CANN 9.2 下密集验证生成 Kernel，连续提交 4 条触发 CCE 编译器拒编的代码生成缺陷 |
| `ggml-org/llama.cpp` | CANN 后端根因定位（`#21178`） | 精准指出 CANN 后端缺失 `GGML_OP_SET` 算子处理器（与 Metal/CUDA 行为不一致） |
| `Ksuriuri/index-tts-vllm` | 正式代码贡献者（PR `#103`） | 修复 `transformers` 依赖版本冲突，列入 `0.10.2` 官方 Release 贡献者名单 |
| `deepseek-ai/DeepSeek-OCR` | 演示生态共建（Issue `#64` / Fork 6 Stars） | 抢先制作 Gradio 交互演示并同步部署魔搭创空间 |
| `exneverbur/ShowMeJM` | PR 合入（PR `#21`） | 经 `xmccln/master` 合入主分支，列入贡献者列表 |
| `danvei233/xiaoheiFS` | 协作与设计灵感致谢 | 获官方 README 致谢「App 亮色模式设计灵感」 |
| OpenHands / Dify / GLM / New-API / NanoClaw / Koishi | 一线排障与协议追踪 | 跟踪沙箱 `extra_hosts`、思考死循环、版本兼容与 QQ Bot 适配等议题 |

---

## 四、AI Agent、协议基建与现象级应用产品

把底层算力研究和面向用户的产品手感结合起来，是我始终坚持的另一条主线——「把想法端到端做成产品」。

### 1. 通讯协议基建与自主 Agent 框架

- **`wechat-iLink-sdk-typescript`**（TypeScript，6 Stars / 2 Forks，2026-03）
  完整封装微信 iLink 协议长轮询收消息、`context_token` 回复上下文、Token/二维码登录、文本与图片/视频/文件/语音多模态发送、媒体 CDN 上传及入站媒体下载解密全链路，并提供开箱即跑的 Echo Bot。该项目已被知名开源 AI 客户端 **Cherry Studio** 采纳作为底层微信通信 SDK（参见 `CherryHQ/cherry-studio#16236`）。
- **`nanoiflow`**（TypeScript，13 Stars / 2 Forks，2026-02，**GitHub 原创最高星**）
  针对 `nanoclaw` 强依赖海外 Claude Code 带来的网络、成本与隐私门槛，将引擎全面迁移至国产 iFlow（心流）SDK/CLI，保持特性齐平并支持动态自改写代码、自主检索安装 Skill、定时任务与深度中文本土化；默认非 Root Docker 容器运行、兼容 DinD，接入钉钉与 QQ 机器人（Markdown），衍生出 `update`、`add-gmail`、`add-slack`、`add-discord`、`speckit-plan`、`speckit-analyze` 等多个被社区复用的 Skill。
- **`NebulaAgent`**（Python 99.8% + Shell + ADB，MIT，10 Stars / 2 Forks）
  跨 Windows/macOS/Linux 的 Android 自动化智能体，通过 OpenAI 兼容接口接入动作模型，配合知识库执行真机操作，并在 B 站发布了《【硬核实测】基于知识库 AI Agent 到底能多聪明？》。
- **早期积淀**：2024 年在 npm 发布 MIT 协议的 `koishi-plugin-autowithdraw`（v0.0.5，指令撤回联动自动撤回 Bot 回复）；长期沉淀大量 Dify、n8n 与扣子（Coze）自动化工作流实践。

### 2. 垂直行业多智能体与创作平台

- **AetherWeave（以太绘界 / `GameobjGenerate`）**：全栈式 AI 游戏开发编排平台，用 Agent 协作 + RAG 贯通「架构规划 → 3D/美术资产生成 → 引擎代码接入」，拿下开放原子 × 魔搭「AI+互动游戏挑战赛」赛道二**全国二等奖**（[故事详见博客开篇](/2026/06/20/hello-im-nebulamao/)）。
- **`portfolio-risk-agent`（投资组合风控助手）**：2026 年 11 月牵头承担「魔擎开发者激励 1 期 · 课题 16」（lead `@m0_66826439`），基于 Nexent 构建融合虚构持仓、公开行情回放与舆情评测的金融风控智能体，按 M0–M5 里程碑推进并拟 PR 至 `ModelEngine/AgentsHub`。
- **`Nebulamao/1312`**：TypeScript + LangGraph 多模态工业故障复盘 Agent，联合解析报警日志、巡检照片与 SOP 文档，兼容多种国产模型完成诊断复盘闭环。
- **`AutoNewsVideo`**（Python + uv，MIT，4 Stars）：自动化新闻短视频管线，并在魔搭社区撰写《一句话到一部短片：一条多 agent 流水线的实践手记》与《创作手记｜〈你觉得呢？〉》。

### 3. ModelScope 魔搭社区爆款创空间矩阵

截至 2026 年 12 月，我在魔搭社区累计获得 **17,378 次下载、73 Followers**，于 2026 年 1 月解锁 **「应用搭子 Lv3」** 勋章（浏览量 ≥ 100k 且喜欢 ≥ 200）：

| 创空间 / 资产（`xmccln/`） | 类型 | 核心功能与技术特征 | 公开热度与社区反响 |
| --- | --- | --- | --- |
| `IndexTTS-2-Demo` | 创空间 | IndexTTS-2 高自然度语音合成在线体验 | **816.8k 浏览 / 1.6k 赞**，长期位列热门榜单 |
| `VibeVoice` | 创空间 | AI 语音克隆与多说话人播客/配音工作室（10 秒音频克隆） | **28 赞**，入选魔搭官方 73 款创新应用精选 |
| `TRELLIS.2` | 创空间 | 封装 40 亿参数 O-Voxel 图像转 3D 生成模型 | **44 赞**，被多位 3D AIGC 开发者引为在线评测入口 |
| `DeepSeek-OCR-demo` | 创空间 | 文档理解级 OCR Gradio 在线演示（联动 GitHub Issue `#64`） | 补齐模型开源初期的零门槛体验入口 |
| `GameobjGenerate` | 创空间 | AetherWeave 全链路 AI 游戏开发编排平台演示载体 | 开放原子全国二等奖官方演示创空间 |
| `ai-script-to-video` | 创空间（非公开） | AI 脚本到视频生成应用 | **17.5k 浏览 / 7 赞** |
| `SignClear` | 创空间 | 在线创空间应用 | **5.3k 浏览 / 6 赞** |
| `index-tts-vllm` | 创空间（非公开） | Fork 二开添加批量 GPT 推理加速 | 代表性 GPU 加速创空间之一 |
| `IndexTTS-2-Japanese` / `GLM-5.1-eagle3` / `video` | 模型与数据集 | 语音/推理加速模型（Safetensors）与开源视频数据集 | 沉淀上游模型与数据资产 |

---

## 五、端侧视觉、商业交付与消费级产品实践

如果把视野拉回到开头的四层能力图谱，最顶层的四段经历虽然因**外部委托、商业闭源或仍在研发期**暂无公开仓库，但它们恰好解释了我的工程能力为什么不只停留在「跑通 Demo」：

| 项目（商业 / 非公开 / 在研） | 性质与状态 | 核心技术与动作 | 在能力图谱中的位置 |
| --- | --- | --- | --- |
| **树莓派 YOLOv5 安全帽检测** | 外部委托交付（已完成） | YOLOv5 训练、**模型剪枝**轻量化压缩、树莓派嵌入式推理部署 | 连接 ARM 边缘低功耗端侧与昇腾量化/算子优化的能力源头 |
| **2 个微信小程序（含工具箱）** | 轻应用产品实践 | 小程序全栈开发、实用工具模块化聚合与 C 端交互封装 | 与 `wechat-iLink-sdk-typescript` 形成微信「应用 + 协议」双纵深 |
| **点击打僵尸小游戏（海外售卖）** | 独立游戏出海 | 核心玩法设计、打包优化与海外渠道直接售卖 | 亲身跑通「0 → 1 → 变现」OPC 闭环，反哺 AetherWeave 产品直觉 |
| **Bridge（相亲交友软件）** | 消费级社交产品（在研） | 团队协同开发真实持续迭代型社交业务软件 | 将全栈工程能力落地至高留存、多状态真实业务场景 |

> 注：海外 App Store 及其他平台存在名为 *Bridge: Social Matchmaking* 等同名应用，均与我参与的在研项目无关，这里特别说明以免混淆。

---

## 六、竞赛荣誉与高光时刻（2025–2026）

下表汇总了截至 2026 年 12 月的主要竞赛、官方激励与社区认可记录，并如实标注核验来源：

| 时间 | 赛事 / 活动（主办方） | 参赛身份 / 赛道 | 成绩与亮点 | 核验来源 |
| --- | --- | --- | --- | --- |
| **2026-11** | 首届昇腾算子黑客松大赛（华为 × 上海昇腾生态创新中心） | `NebulaAgi` 发起人出战（26 支队伍、80 名开发者） | **唯一金奖，378.70 / 500（全场最高分）** | IT 之家 / CSDN 赛报（未列队员名，待附证书） |
| **2026-11 ~ 12** | 魔擎开发者激励 1 期 | 课题 16「投资组合风控助手」（lead `@m0_66826439`） | 在研推进（M0–M5，拟 PR 至 AgentsHub） | GitCode 公开仓库佐证 |
| **2026-11** | MiniCPM 挑战赛（昇腾 PyTorch 生态活动） | 创新应用赛道（NebulaAGI 团队） | 完成作品向官方 `Ascend/pytorch-ecosystem` 归档 | GitCode 官方仓 PR 佐证 |
| **2026-07 ~ 11** | 2026 开源鸿蒙大学生创新大赛 · PC 专项积分赛 | `m0_66826439 / NebulaAgi / 上海杉达学院` | **107 任务 / 161 分**；ohpcd 榜 **第 48 名（1,180 分）** | AtomGit 实时看板与 CSDN 复盘 |
| **2026-04** | 2026 开发者先锋大会「环球黑客松 OPC 极限挑战赛」 | 个人 / OPC 参赛 | 受 **CCTV-13** 采访报道 | 见本站 [关于页](/about/) 记录 |
| **2026-04** | 魔乐社区「虾王争霸赛」 | 一人征战双赛道 | 企业挑战赛**最佳应用奖（¥5,000）** + 个人创意赛**三等奖（¥3,000）** | 个人动态及实体奖杯记录 |
| **2026-03** | 魔乐社区新年征文比赛 | 模型部署 + 模型微调双赛道 | **双赛道获奖**（奖品：MatePad 11.5 + 华为手机） | 见本站 [关于页](/about/) 记录 |
| **2026-02** | LET'S VISION 2026（Apple 生态 + AI） | 心流社区专属门票 | 受邀参会交流 | 见本站 [关于页](/about/) 记录 |
| **2026-01** | 魔乐社区【AI 乐构】模型量化挑战赛 | 昇腾算力模型量化（`msModelSlim V1`） | **三等奖（¥2,000）**，自述全场唯一完成 Qwen3.5 W4A4 量化 | 赛氪规则可查，名次为个人动态披露 |
| **2026-01** | iFlow CLI 新春创造营 | 《春节杠精大作战》 | **作品热度 Top 10** | 见本站 [关于页](/about/) 记录 |
| **2026-01** | ModelScope 魔搭社区勋章 | 应用创作者 | **应用搭子 Lv3**（≥100k 浏览 / ≥200 赞），多作首页推荐 | 魔搭社区公开主页佐证 |
| **2025-12** | AI+互动游戏挑战赛（开放原子 × 魔搭 × Datawhale） | 赛道二：AI 游戏创作工具（一人战队） | **全国二等奖（¥20,000 + 证书）** | 开放原子大赛官网名单直接核实 |
| **2025-12** | AMD × Datawhale × 魔搭发布会 Workshop | 现场 Demo 分享 | 荣获**优秀项目** | 见本站 [关于页](/about/) 记录 |

---

## 七、两年演进复盘与接下来要做的事

回头看 2024 到 2026 这 24 个月，最让我自己有成就感的不是某一个单独的头衔，而是**斜率**：

- **2024｜启蒙与连接**：刚入学时在 npm 写 Koishi 插件、折腾工作流与小程序，学会把想法快速变成能给别人用的东西；
- **2025｜破局与验证**：凭 `IndexTTS-2-Demo` 等创空间跑出大众级流量，年末以「一人战队」凭 AetherWeave 拿下全国二等奖，确认了「超级个体」在应用层的爆发力；
- **2026｜向深水区突围**：一年内同时打穿昇腾 910C/910B2/310P3/2201、平头哥真武 PPU、NVIDIA 内核 P2P/死锁、百台 ComfyUI 网关、开源鸿蒙三方库主线合入，并开始打磨自己的性能剖析工具 `acu` 与金融/工业级多智能体。

### 作品集待补完清单

为了方便外部评审、技术合作方和未来的自己查阅，这份作品集接下来还会持续补齐四件事：

- [x] **博客关于页与昇腾/魔搭博文互链**：已在 [关于页](/about/) 补充全网账号互链，并补录 3 篇已公开发布的 `hiascend.com` 昇腾社区与魔搭研习社长文链接；
- [ ] **GitHub / GitCode 主页置顶与简介**：同步在 GitHub Profile README、GitCode 简介挂载互链并置顶 `ops-rec`、`seed-x-instruct-7b`、`portfolio-risk-agent` 与鸿蒙移植成果；
- [ ] **补齐非公开项目脱敏证据包**：后续补充树莓派 YOLOv5 剪枝量化数据、小程序与出海小游戏截图/动图、Bridge 负责模块与脱敏架构图，以及 `SignClear` 简介；
- [ ] **归档竞赛证书与论坛认证**：整理昇腾算子黑客松金奖证书、开放原子二等奖证书、魔乐奖杯及 `hiascend.com` 认证信息为独立附件页；
- [ ] **持续推进开源与工具化**：完成 `portfolio-risk-agent` 交付，继续打磨并择机开源昇腾版 `ncu` 剖析工具 `acu`。

---

## 联系与交流

如果你对 **AI Infra / 国产异构算力优化 / 推理引擎 / Agent 工程 / 独立产品合作** 感兴趣，或者正在做类似方向的折腾，欢迎通过以下渠道找到我：

- **GitHub**：[github.com/nebulamao](https://github.com/nebulamao)
- **GitCode / AtomGit**：`@Nebulamao`（同源 ID `m0_66826439`）
- **ModelScope 魔搭**：`xmccln`
- **CSDN**：`m0_66826439`
- **关于页面**：[blogs.xmccln.top/about/](/about/)

用代码连接创意与现实——也把每一次踩坑、每条负向实验和每个能真正跑起来的作品，继续留在这里。

—— 星云猫（Nebulamao）
