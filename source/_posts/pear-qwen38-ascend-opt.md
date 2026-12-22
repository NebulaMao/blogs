---
title: "在昇腾 910C 上把 PEAR（Qwen3.8-27B）的 TTFT 砍掉 64.8% —— 107 轮实验、四波全系统优化、手写 Ascend C 采样核与全部负向结论实录"
date: 2026-12-22 10:45:00
updated: 2026-12-22 11:00:00
tags:
  - Ascend C
  - 昇腾
  - Qwen3.8
  - PEAR
  - vLLM-Ascend
  - 具身智能
  - 推理优化
  - TTFT
categories:
  - AI工程
description: "107 个实验 run、110 个有效 benchmark 文件、1,474 条非 warmup 样本、横跨五天的 PEAR（Qwen3.8-27B-W8A16 + DFlash2 K=7）双卡 Ascend 910C（TP=2，CANN 9.3.0.P257）全链路推理优化实录。开头先讲清 MIT 韩松团队四个机器人效率 demo 与主角 PEAR 是什么；再按时间线完整拆解：DFlash 同步消除把 bs=3 吞吐拉升 +22.8%（aclrtSynchronizeStream 998→10）、max4→max6 容量对齐 +49.4%、Prefill 图捕获与 Vision OOM 踩坑、细粒度 Prefix Cache 修复、手写 Ascend C exact top-p 核、三刀 TTFT 手术（CoW Triton、48 层 GDN uniform flatten、12 ms prefill coalescing）加两个上游 vllm-ascend 补丁把 c6 TTFT 从 184.8 ms 压到 65.1 ms（−64.8%）、raw 吞吐推到 533.50 tok/s；以及完整保留的 K-sweep/ReplaySSM/HCCL/FullGraph、18-shape WQMM 微基准与自研 fused_gdn_spec_decode 全部负向实验。"
crosspost:
  ascend:
    section: Ascend C
    tags: [Ascend C, 性能优化, 模型推理, CANN, 昇腾硬件]
    type: 原创
  modelscope:
    tags: [PEAR, Qwen3.8, 昇腾, vLLM-Ascend, 具身智能, 推理优化, TTFT]
---

> 🌐 English version: [Cutting PEAR (Qwen3.8-27B) TTFT by 64.8% on Ascend 910C — Full Chronicle of 107 Runs, Four Optimization Waves, Custom Ascend C Top-p, and Every Negative Result](/en/pear-qwen38-ascend-opt/)

> **硬件与软件栈**：2 × `Ascend910_9362`（单卡 20 AIC / 40 AIV，64 GB HBM，168 MB L2，TP=2），`CANN 9.3.0.P257`，PyTorch `2.10.0` / `torch_npu 2.10.0.post7`，`vLLM 0.34.0` + `vLLM-Ascend`。
> **目标模型**：`Qwen3.8-27B-PEAR-W8A16-Ascend`（64 层混合架构：**48 层 GDN 线性注意力 + 16 层 Full Attention**，hidden 5120，intermediate 17408，24 attn heads，GQA 4 KV，词表 `V = 248,320`）。
> **草稿模型**：`DFlash2-pear-exact-w8a16`（W8A16 投机解码，`K = 7`）。
> **实验规模**：**107 个 run 目录、110 个有效 benchmark 文件、1,474 条非 warmup 实测样本**，横跨 2026-12-17 ~ 2026-12-22。

---

## 一、先说清楚：`PEAR` 和它背后的 `Qwen3.8-27B` 是什么

在看任何优化数据之前，先把主角交代清楚。

MIT 韩松团队近期放出一组具身智能机器人 demo，核心逻辑非常统一：**不追求更花哨的动作，而是通过算法与系统的协同设计，解决当前 VLA 模型在真实部署中最棘手的“慢”与“忘”。** 四个代表性工作正好拼出一张完整的效率拼图：

| Demo | 解决的核心问题 | 核心手段 | 最亮眼的“效率”指标 |
|---|---|---|---|
| **PEAR**（本文优化对象） | 怎么学（数据效率） | “Robot-Use Agent”范式：用**纯仿真 RL** 替代真人遥操作示教，把机器人操作类比为“使用电脑”，让推理模型直接“用”机器人 | `Qwen3.8-27B` 在 LIBERO 上从 **1.6% → 74.4%**，零样本迁移至真实双臂 YAM（积木对齐、白板线稿绘《星空》）；消费级 5090 级别即可训练/部署 |
| **VLASH** | 怎么快（推理延迟） | 异步推理 + 未来状态预测：执行当前动作块的同时并行规划下一组动作，无需改 VLA 架构 | 最高 **2.03× 加速**、**17.4× 反应延迟降低**，精度无损 |
| **ForeAct** | 怎么看（决策泛化） | 即插即用的视觉前瞻规划器：执行前先生成一张高保真未来观测图，解耦高层语义推理与低层控制 | 单张 H100 **0.33 秒**生成 640×480 未来图（CVPR 2026 Highlight） |
| **Long-WAM** | 怎么记（长时程记忆） | “视频预训练 → 动作微调”世界动作模型，在宇树 G1 / YAM 实时部署 | 视觉上下文延长 19s，成功率 **63.3% → 78.7%**；动态堆杯任务 **95%**（对比 π0.5 与 Fast-WAM 20 次均未成功） |

![图 1：MIT 韩松团队四个机器人效率 demo 概览，以及本文优化的 PEAR（Qwen3.8-27B）昇腾 910C 部署目标](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig1-pear-context-zh-f7ad72.png)

本文优化的主角就是 **`PEAR`（Post-training Engine for Agentic Robotics）背后的 27B 推理底座 `Qwen3.8-27B`**。把它放到双卡昇腾 910C（TP=2）上跑真实 VLA 闭环评测时，负载特点非常鲜明：

1. **64 层混合注意力结构**：**48 层 GDN（Gated DeltaNet）线性注意力 + 16 层 Full Attention**，每轮既要维护 KV Cache，又要维护 recurrent state 与回放检查点；
2. **多轮多会话并发**：PEAR 默认评测同时开 **`SESSIONS = 6`** 路仿真，每轮带 2~4 张图像输入，模型响应时间占 `(模型 + MuJoCo 仿真)` 的 **76.7%**；
3. **W8A16 + 投机解码**：为了吃满带宽受限的 27B 解码，模型采用 ModelSlim 导出的 data-free MinMax 对称 per-channel **INT8 权重 + BF16 激活**（视觉、embedding、`lm_head` 与敏感 GDN 模块保持浮点），并挂 `DFlash2`（`K=7`）投机解码，平均接受长度稳定在 **4.32** 左右。

---

## 二、总账与基准口径：四波优化到底拿到了什么

先把**口径纪律**立在这里——107 个 run 跨了几种不同的并发与输出长度协议，绝不能把不同口径的数字直接相除吹牛：

- **早期 `bs=3` 口径**：12 个真实 VLA low-seed 请求，`concurrency=3`，`tokens=256`，`repeats=2`（`output_tokens=768`）。
- **本轮最终 `c6` 口径**：12 个真实 VLA low-seed 请求 × 2 重复（24 条非 warmup 样本），`concurrency=6`，`tokens=256`（`output_tokens=1536`）。
- **长 prompt 冷启动口径**：6 个抓拍的原生多模态请求（3 条首轮 2 图 + 3 条次轮 4 图，共 `10,587` prompt tokens），每次迭代前 **reset prefix/mm/encoder cache**。
- **正确性硬门禁**：所有入选 `c6` 最终路径的版本必须通过 `GREEDY_HASH_PASS`（逐请求 `first_tok_diff=None`、`first_logprob_diff=None`、`max_lp_absdiff_float=0.0`）。

### 2.1 全程里程碑总表

| 阶段 | 口径 | raw tok/s | norm tok/s | TTFT (ms) | TPOT (ms) | mean acc | 核心改动 |
|---|---|---:|---:|---:|---:|---:|---|
| 历史起点 `upstream-default` | `bs=3`, 无草稿 | 130.42 | — | 263.3 | 21.94 | — | 上游默认基线（仅作里程参考，不作分母） |
| `DFlash2 K=7` base | `bs=3` | 236.15 | 54.02 | 209.6 | 11.39 | 4.3666 | 接入投机解码（`K=7`） |
| **Wave 1：`DFlash sync-elision v1`** | `bs=3` | **288.72** | **67.46** | 213.5 | **9.25** | 4.2813 | **`+22.78%`**（`aclrtSynchronizeStream` 998→10） |
| `prefill graph [512,1024,2048]` | `bs=3` | 290.65 | 67.60 | **182.8** | 9.23 | 4.2966 | `bs=3` 短 prefill TTFT `−24.0%` |
| `finecache2` (`PREFIX_MATCH_UNIT=4`) | `bs=3` | **298.79** | **70.63** | **109.8** | **9.12** | 4.2306 | 细粒度前缀缓存 + padding 修复 |
| Wave 2：`max4 @ c6` | `c6` (`max4`) | 285.62 | 66.58 | 1,215.3 | 9.91 | 4.2894 | 2 个 session 干等排队 |
| **Wave 2：`max6 @ c6`** | `c6` (`max6`) | **426.60** | **100.15** | **329.2** | 11.90 | 4.2584 | 容量对齐，**`+49.38%` / TTFT `−72.9%`** |
| Wave 3：`c6-fixed` (`max6 + finecache`) | `c6` | 464.07 | 109.30 | 186.1 | 12.01 | 4.2437 | 修复前缀尾块 placeholder draft 数值 Bug |
| Wave 3：`qdraft` (`DFlash2 W8A16`) | `c6` | 473.54 | 110.50 | 181.8 | 11.78 | 4.2854 | 草稿 W8A16 + 草稿专属量化 `lm_head` |
| **Wave 3：`fasttopp` 基线** | `c6` | **495.05** | **114.85** | **184.8** | **11.14** | 4.3088 | **手写 Ascend C exact top-p (`+4.5%`)** |
| Wave 4a：CoW Triton 拷贝 | `c6` | 501.98 | 117.62 | 125.7 | 11.20 | 4.2662 | CoW 设备拷贝 `~77 ms → 3.6 ms` |
| Wave 4b：GDN uniform flatten | `c6` | 507.79 | 117.58 | 116.6 | 11.14 | 4.3127 | 绕开 48 层 GDN AICPU 慢路径 |
| Wave 4c：去 `.contiguous()` | `c6` | 515.85 | 119.42 | 101.8 | 11.09 | 4.3174 | 保留 strided view，allreduce `33→1.95 ms` |
| Wave 4d：`PREFILL_COALESCE_MS=12` | `c6` | 529.86 | 122.67 | 70.3 | 11.04 | 4.3200 | 聚合 `7–11 ms` 并发到达抖动（干净版） |
| **Wave 4e：`Next-wave` 最终版** | **`c6`** | **533.50** | **123.51** | **65.1** | **10.98** | **4.3200** | **PR `#26379` + `#23401` backport** |

以 `c6-fasttopp-spec` 为严格同口径分母，**Wave 4 最终版实现了 TTFT `−64.8%`（`184.8 → 65.1 ms`）、raw `+7.8%`（`495.05 → 533.50 tok/s`）、acceptance-normalized `+7.5%`（`114.85 → 123.51 tok/s`）、TPOT `−1.4%`**；TTFT 深度优化阶段逐输入对比 **12/12 全部改善**（均值 `−61.59%`，中位数 `−62.21%`）。

---

## 三、Wave 1（`bs=3` 时代）：消灭 998 次阻塞同步，并用 Amdahl 看清天花板

刚接上 `DFlash2 (K=7)` 时，`bs=3` 吞吐虽然从无草稿的 `130.42 tok/s` 跳到了 `236.15 tok/s`，但一抓 `profile`（`7.542 s` 全窗）立刻看到满屏幕的红旗：

- 全窗设备 **free 高达 `25.0%`**，稳态 decode 的 free 也有 **`23.2–23.9%`**；
- **`aclrtSynchronizeStream` 被调用了整整 `998` 次，累计耗时 `4.064 s`！** 其中 **`127` 次是 `20–30 ms` 的大同步（占 `3.073 s`）**。

![图 2：前序 bs=3 时代吞吐跃迁与 250 ms 分桶后 pre-v1 vs v1 的 compute / comm / free 占比变化](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig5-bs3-era-zh-9cd5ee.png)

### 3.1 `DFlash sync-elision v1`：去掉 `seq_lens.tolist()` 关键路径阻塞

顺着 `with_stack` 堆栈一查，主谋是每一轮 spec decode 里反复出现的 `seq_lens.tolist()` 类 blocking D2H 同步，以及 `FULL` 图模式下依然在跑的死代码 `_build_uniform_attn_metadata`。

**`v1` 的核心改造只动了两个文件**：
- `attention/utils.py`：引入 `_draft_attn_build_tls`，在 draft 构建时注入 CPU `seq_lens`，在 target DFlash 构建时复用已同步的 `seq_lens_cpu`（`target-mirror`）；
- `dflash/speculator.py`：在 `FULL` 图下跳过 dead `_build_uniform_attn_metadata`；改用 **side-stream 异步 D2H `seq_lens`** —— 先启动 draft graph，再等那 4 字节拷贝回来构建 metadata 并 `graph.update()`。

**实测对比（未开 profiler，12 个真实输入）**：

| 版本 | `bs=3` mean tok/s | mean acc len | raw 变化 | acc 归一化变化 |
|---|---:|---:|---:|---:|
| base | 236.15 | 4.3666 | — | — |
| `v2`（去掉 target mirror） | 248.22 | 4.2952 | `+5.45%` | `+7.06%` |
| **`v1`（完整同步消除）** | **288.72** | 4.2813 | **`+22.78%`（12/12 正）** | **`+24.99%`** |

`aclrtSynchronizeStream` 从 **`998 次 / 4.064 s` 直接砸到 `10 次 / 13.7 ms`（`≥10 ms` 的大同步归零，最长仅 `6.46 ms`）**。两次 greedy 输入的 `output_sha256` 完全一致。

### 3.2 `v1` 之后的深度 `profile` 总账（6.751 s 窗口，225,353 行 kernel）

这一份全系统分析帮我们避开了好几个经典的“误诊陷阱”：

1. **必须把 `startup/prefill` 和 `steady decode` 分桶看**（按 250 ms 分桶）：
   - `pre-v1` → `v1`：全窗 `free` 从 `25.0%` 降到 `15.6%`，但拆开看——**`steady decode` 的 `free` 从 `23.2–23.9%` 猛降到 `10.4–11.0%`（compute 升至 `81.8%`）**，而每轮固定 **`0.75 s`（占整轮 22% 墙钟）的 `startup/prefill` `free` 纹丝不动，依然卡在 `31.3–32.8%`！**
   - `DFlash` 只修了 decode 段，没碰 prefill。

2. **拆穿 `aclrtSynchronizeEvent` 的“假气泡”错觉**：
   `v1` 之后，profiler 里最吓人的 API 变成了 `aclrtSynchronizeEvent`——**`434` 次、总计 `3,342.6 ms`**（其中 `135` 次 `≥20 ms` 占 `3,258.8 ms`）。但只要把它和设备 busy/free 时间线求交集，真相就大白了：

   | 时长档 | 次数 | 总时长 | 落在设备 `free` | 落在设备 `busy` |
   |---|---:|---:|---:|---:|
   | `<0.1 ms` | 292 | 1.2 ms | 0.5 ms | 0.7 ms |
   | `0.1–1 ms` | 2 | 1.1 ms | 1.1 ms | 0.0 ms |
   | `10–20 ms` | 5 | 81.6 ms | 3.5 ms | 78.1 ms |
   | `≥20 ms` | 135 | 3,258.8 ms | 108.7 ms | 3,150.1 ms |
   | **合计** | **434** | **3,342.6 ms** | **113.7 ms** | **3,228.9 ms** |

   **`96.7%` 的 long event sync 都在等正在满载计算的设备，真正的设备空泡只有 `113.7 ms`！** 只看 sync 总时长的人会被带到沟里去。

3. **Amdahl 硬上限判死“继续调 sync”**：
   - 全窗 `free` `15.5%` 哪怕全部归零，吞吐上限也只有 $1/(1-0.155) = +18.3\%$；
   - `steady decode` `free` `11%` 全归零，上限只有 **`+12.4%`**；
   - **想再拿 `+20%`，继续调 sync / HCCL 已经不可能，必须动 compute（WQMM / GDN / sampling）或增大有效 batch `M`。**

4. **双引擎利用率严重错位 + core-time 分布**：
   - 全窗 `AIC` 平均 `47.4%`（9.47/20，活跃期 `88.9%`），`AIV` 平均 `40.2%`（16.08/40，活跃期 `54.6%`）；
   - **墙钟状态只有 `42.6%` 是 `AIC+AIV` 同时在忙，`31.1%` 是 `AIV-only`（含通信），`10.5%` 是 `AIC-only`，`15.8%` `idle`**；
   - `AIC` core-time：**`WQMM 78.5%`、`MatMul 19.3%`**、`FIA 1.4%`；
   - `AIV` core-time：**`WQMM 61.4%`、`GDN 14.0%`、`SwiGlu 4.0%`、`CausalConv 2.6%`、`Sort 2.5%`、`AddRmsNorm 2.0%`、`FIA 1.9%`、`ApplyTopKTopP 1.5%`、`hcom_allReduce 0.9%`、`TopKV2 0.6%`**。

5. **真实 VLA 端到端占比**（3 episodes × 2 turns，6 turns 合计）：
   `model request` **`99.2 s`（占 `model+sim` 的 `76.7%`）**，MuJoCo `simulator` **`30.132 s`（`23.3%`）**，tokenize `0.739 s`，observation `0.538 s`。所以 decode 提速不能直接等同端到端同比例提速——**prefill 和 simulator 也是大头**。

---

## 四、Wave 2：容量对齐、Prefill 图捕获、Vision OOM 与细粒度前缀缓存

顺着 Amdahl 指出的三条路（增大 batch `M`、砍 `startup/prefill`、啃 `sampling/GDN`），Wave 2 连打四枪。

### 4.1 容量对齐 `MAX_NUM_SEQS 4 → 6`（同并发 `c6` 吞吐 `+49.38%`）

查配置时发现一个低级但致命的错位：**PEAR 默认评测开 `SESSIONS = 6`，而服务端 `MAX_NUM_SEQS = 4`**——多出来的 2 个 session 根本没进 batch，就在队列里干等！

做完严格同并发 `c6` 的 A/B（`A: max4`, `B: max6`，capture `[8,16,24,32,40,48]`，12 输入，256 tokens，repeats=2）：

| 指标 | `A: max4 @ c6` | `B: max6 @ c6` | 变化 |
|---|---:|---:|---:|
| mean wall tok/s | 285.62 | **426.60** | **`+49.38%`（12/12 正，min `+44.79%`，max `+59.67%`）** |
| acceptance-normalized | 66.58 | **100.15** | **`+50.48%`** |
| mean TTFT | 1,215.3 ms | **329.2 ms** | **`−72.9%`（1051–1332 → 243–392 ms）** |
| mean acc len | 4.2894 | 4.2584 | `−0.72%` |
| KV cache / 260k 最大并发 | 37.19 GiB / 3.41× | 37.19 GiB / 3.41× | 不变 |
| 一次性 startup | 231 s | 237 s | `+6 s` |

注意 `max4 @ c6` 的 `285.62 tok/s` 和 `bs=3 v1` 的 `288.72 tok/s` 几乎一模一样——这就是“2 个 session 纯排队”的铁证。

### 4.2 Startup 解剖与 Prefill 图捕获（短批 `−24%`，长批却 `+7%`！）

用 `2-token + with_stack` 拆那每轮 `0.75 s` 的 startup，发现：

- 在 MM cache 命中的场景里 **没有任何 vision/encoder 函数进入 top**；
- 真正吃时间的是 **piecewise compiled prefill**：`qwen3_5.forward → piecewise_backend → npugraph_ex`，每轮 130–145 次 piecewise 调用，`npu_fx_compiler inference` 占了 `424.6 ms` / 两轮；
- 根因很荒诞：`FULL_AND_PIECEWISE` 推导出来的 legacy prefill capture sizes **只有 `[8,16,24,32]`**，实际 `~387` token 的 prefill batch 根本落不进网格，只能走未捕获的 compiled piecewise 路径！

加上 `PREFILL_CUDAGRAPH_CAPTURE_SIZES=512,1024,2048` 后（graph 内存 `0.53 → 1.04 GiB`，capture `6 s`，KV 37.19 GiB 不变）：
- **`bs=3` 12 输入 A/B**：TTFT **`240.6 → 182.8 ms`（`−24.0%`）**，raw `280.99 → 290.65`（**`+3.54%`**，norm `+3.48%`），fresh server greedy 全过；
- **反转剧情 —— `max6` 长 prompt 6 请求冷启动（`10,587` prompt tokens）**：同一组 `[512,1024,2048]` 网格却让 measured TTFT **`1,423.4 → 1,523.7 ms`（退化 `+7.0%`）**！而且把 `MAX_NUM_BATCHED_TOKENS` 从 `8192` 提到 `16384` 也**无收益**（TTFT `1,423.4 → 1,432.2 ms`，归一化吞吐 `−2.0%`）。
- **结论**：默认 `a3-w8a16-tp2.json` 启用 `[512,1024,2048]`；**`s6` 预设显式覆盖为 `PREFILL_CUDAGRAPH_CAPTURE_SIZES: null`，并保持 `MAX_NUM_BATCHED_TOKENS = 8192`**。

### 4.3 Vision Encoder Graph 实测：显存账本直接 OOM

我们尝试开启 `CUDAGRAPH_MM_ENCODER=true` 来加速冷启动 18 张图（3×2 + 3×4）的视觉编码，结果**两次都在启动 capture 阶段直接 NPU OOM**：
- 带 prefill graph：`qwen3_vl.py prepare_encoder_metadata`，`59.79 GiB / 61.27 GiB` 已占满，`tried 18 MiB / 76 MiB free`；
- **即使去掉 prefill graph**：依然在 `mm_encoder_attention.py:289 _forward_capture_fia` 处 OOM（`tried 194 MiB / 83.6 MiB free`）。

说明在 `0.92` memory util + `37.19 GiB` KV cache 下，encoder graph 压根没留 headroom，保持关闭。

### 4.4 细粒度 Prefix Cache（`PREFIX_MATCH_UNIT=4`）+ 一个隐蔽的调度数值 Bug

为了让多轮 VLA 共享更细粒度的前缀，我们在 `SlidingWindowManager` 上实现了 `supports_fine_grained_hash_lookup = True`（当 `max_length <= sliding_window` 时允许按 `alignment_tokens=4` 做尾部局部命中）。在 `bs=3` 上，`finecache-ab` 将 raw 从 `285.64` 提到 `293.39`（`+2.7%`），`finecache2` 进一步把 **`bs=3` TTFT 压到了 `109.8 ms`（raw `298.79 tok/s`）**。

更关键的是顺手修掉 `vllm/v1/core/sched/scheduler.py` 里的一个数值坑：

```python
# A prefix-cached prompt tail still prefills (computed < prompt_len):
# placeholder drafts change its target forward numerics.
if (
    (self.num_spec_tokens > 0 and self.dynamic_sd_lookup is None)
    and self.num_sampled_tokens_per_step > 0
    and num_new_tokens == 1
    and not prefill_scheduled
    and num_computed_tokens >= request.num_prompt_tokens  # ← 补上这道门！
    and (scheduled_running_reqs or num_computed_tokens > 0)
):
    padded_num_tokens = 1 + self.num_spec_tokens
```

当 prefix cache 命中后只剩 1 个 prompt 尾 token 待 prefill 时，旧逻辑会误把它当 decode 请求补成 `1 + num_spec_tokens` 的 placeholder draft，悄悄改变 target forward 的数值！补上 `num_computed_tokens >= request.num_prompt_tokens` 后彻底消除。

---

## 五、Wave 3：`qdraft` 草稿量化 + 手写 Ascend C exact top-p 采样核

切到 `c6-fixed`（`max6 + finecache`）后，`raw` 来到 `464.07 tok/s`，TTFT `186.1 ms`。接下来两刀直接砍向草稿模型与采样热路径。

### 5.1 `DFlash2` 草稿量化（`qdraft` 预设）

用 `scripts/quantize_draft_w8a16.py` 将 `DFlash2` 草稿的 `MLP`、`o_proj`、`fc` 量化为 W8A16（`QKV` 保持 BF16），配合 W8A16 zero-offset 省略 + `(1,N)` scale、GDN empty 输出以及草稿专属 W8A16 `lm_head`（`PEAR_ASCEND_DRAFT_QUANT_LMHEAD=1`）。`c6-quantdraft` 稳定跑到 **`473.54 tok/s` / norm `110.50` / TTFT `181.8 ms` / TPOT `11.78 ms`**。

### 5.2 手写 Ascend C 精确 `top-p`（`fast_topp_kernel.cpp`）

Profiler 抓到采样套件在 `(48, 248320)` FP32 logits 上吃掉了 **`2,764.0 µs`（占非重复总 kernel 时间的 `5.51%`！）**：
- `Sort`：`1,711 µs`（完整 $O(V \log V)$ 排序，24 blocks `MIX_AIV`，`vec = 0.79`）；
- `ApplyTopKTopPWithSorted`：`1,053 µs`（排序后 cumsum + scatter，40 blocks，`mte2 = 0.49`）。

**核心硬件洞察**：`48 × 248,320 × 4B = 47.68 MiB` —— **整张 logits 张量 100% 装得进 `Ascend910_9362` 的 `168 MB` L2 缓存！** 根本不需要做完整 $O(V \log V)$ 排序！

我们先后设计了 Triton 版与针对 `Qwen3.8-27B` 固定几何（`V=248,320`, `S=5`, `SLICE_LEN=49,664`, `40 AIV`, `R=12`）特化的 **纯 Ascend C 精确 W-Space 二分核**（编译为 `libfast_topp_ascendc.so`，经 `PEAR_ASCEND_FAST_TOPP=1` opt-in 启用，其余 shape 自动回退原生 `npu_top_k_top_p`）：

- **零 CPU-NPU 同步**（严禁 `.item()`），预分配可复用 workspace；
- **多阶段 L2 驻留流水（`TILE = 8192` 双缓冲 ping-pong）**：
  - Kernel 1（Pure Max）：预热 L2 并求全局最大值 `M`（核内注释基线 `~33 µs`）；
  - 归约与 log-spaced pivot Round 0：对尖峰行（`prob(M) >= p`）一轮直接收敛；
  - Kernel 6（`F=1` Binary W-Space Refine）：在 `[lo_w, hi_w)` 权重空间二分收缩（`~25 µs/round`），内联实现零依赖 `ScalarExpf` / `ScalarLogf` 多项式近似，精确处理 `tie` 边界；
  - Kernel 5（X-Only Mask）：原地把 `x < tau_x` 置为 `-inf`（`~20 µs`）。
- **设计红线**：UB 严格控制在 `<= 66,560 B`（仅占 `184,320 B` 的 36%），并与 `npu_top_k_top_p` 对齐全部尖峰 / 均匀 / 重尾（34k+ tokens）/ tie 边界。

**端到端 `c6` 实测（`c6-quantdraft → c6-fasttopp-spec`）**：
- `raw`：**`473.54 → 495.05 tok/s`（`+4.5%`）**
- `acceptance-normalized`：**`110.50 → 114.85 tok/s`（`+3.9%`）**
- `TPOT`：**`11.78 → 11.14 ms`（`−5.4%`）**
- `TTFT`：`181.8 → 184.8 ms`（波动噪声内），`GREEDY_HASH_PASS`！

---

## 六、Wave 4：三刀 TTFT 深度手术（`184.8 → 70.3 ms`）+ Next-wave 社区补丁（`→ 65.1 ms`）

到这里，解码已经跑得飞快，但 **`184.8 ms` 的 TTFT** 成了最扎眼的短板。接下来每一刀都直接从 profile 时间线和调度日志里长出来。

![图 3：严格同口径 c6 下 TTFT 与 raw / acceptance-normalized 吞吐演进曲线](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig2-ttft-progression-zh-63aaf5.png)

![图 4：profile 定位的三个 TTFT 主要瓶颈及优化前后对比](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig3-ttft-bottlenecks-zh-be8870.png)

### 6.1 第一刀：Prefix Cache CoW 块拷贝 Triton 向量化（`184.8 → 125.7 ms`）

Profile 显示新 batch prefill 还没开算，光是 **`copy_kv_cache_blocks_inplace` 就烧掉了 `~77 ms` 的设备时间**。原因是 `worker/utils.py` 里旧代码先 `torch.stack` 选页，再用 Python 循环逐 block `.copy_()`，炸出 **`1,620` 个 `ViewCopy / Slice` 小算子**。

我们在 `vllm_ascend/worker/utils.py` 新增三维网格 Triton kernel `_copy_cache_pages_kernel`，一次按 `(copy_idx, chunk_idx, block_idx)` 并行搬完所有 CoW 页面，同时对非连续 page-strided MLA 视图保留原路径 fallback：

```python
@triton.jit
def _copy_cache_pages_kernel(
    raw_ptr, src_ids_ptr, dst_ids_ptr,
    chunk_numel, chunk_stride, page_stride,
    BLOCK: tl.constexpr,
):
    copy_idx = tl.program_id(0)
    chunk_idx = tl.program_id(1)
    block_idx = tl.program_id(2)
    src_id = tl.load(src_ids_ptr + copy_idx).to(tl.int64)
    dst_id = tl.load(dst_ids_ptr + copy_idx).to(tl.int64)
    src_base = src_id * page_stride + chunk_idx * chunk_stride
    dst_base = dst_id * page_stride + chunk_idx * chunk_stride
    idx = block_idx * BLOCK + tl.arange(0, BLOCK)
    mask = idx < chunk_numel
    val = tl.load(raw_ptr + src_base + idx, mask=mask)
    tl.store(raw_ptr + dst_base + idx, val, mask=mask)
```

**实测**：设备侧 CoW 拷贝 **`~77 ms → 3.6 ms`**，TTFT **`184.8 → 125.7 ms`（`−32.0%`）**，raw `+1.4%`、norm `+2.4%`、greedy PASS。

### 6.2 第二刀：48 层 GDN uniform flatten + 去 `.contiguous()`（`125.7 → 101.8 ms`）

单 token stateful prefill 走进了 GDN 的 spec-decode 布局，模型 **48 层 GDN** 每层都老老实实走 `_flatten_recurrent_state_indices` 通用慢路径（`cumsum` / `searchsorted` / `arange` / `clamp` / 索引），触发大量 AICPU 预处理并在 TP rank 间引入启动错位——rank 0 白白在 allreduce 上等了 **`~33 ms`**！

**两步切干净**：
1. 在 `gdn_attn_builder.py` 里，只要 host 侧确认所有 spec query 长度一致，就直接设置 `GDNAttentionMetadata.uniform_spec_sequence_length = 1`；
2. 在 `gdn.py` 的 `_flatten_recurrent_state_indices` 里直接返回 `state_indices[:, 0]` 的 **strided view**，并**去掉多余的 `.contiguous()`**，让 strided view 直接进下游 recurrent kernel。

**实测**：
- 加 uniform flatten：`c6-flatten`，TTFT `125.7 → 116.6 ms`，raw `507.79 tok/s`；
- 去掉 `.contiguous()`：`c6-scheddbg`，TTFT `116.6 → 101.8 ms`，raw `515.85 tok/s`；
- prefill 窗口 allreduce（`AivKernel`）从 **`~33 ms` 骤降到 `1.95 ms` / 130 calls**。

### 6.3 第三刀：Idle prefill coalescing —— 别被 `7–11 ms` 到达抖动拆散批次（`101.8 → 70.3 ms`）

TTFT 降到 `101.8 ms` 后仍然有 `100–276 ms` 的尖峰。调度日志一打出来真相哭笑不得：**6 个并发请求到达 engine 只差 `7–11 ms`，但第一个一进门 scheduler 就急着开算，把同一波逻辑 batch 硬生生拆成了 `1+5`、`4+2` 多步串行 prefill！**

在 `vllm/v1/engine/core.py` 的主循环里插一个极简的 `_coalesce_idle_prefills()`（opt-in，受 `PEAR_PREFILL_COALESCE_MS` 控制，默认 `0` 关闭）：

```python
def _coalesce_idle_prefills(self) -> None:
    raw = os.getenv("PEAR_PREFILL_COALESCE_MS", "0")
    if raw in ("", "0"):
        return
    max_wait_ms = float(raw)
    if max_wait_ms <= 0 or self.scheduler.running or not self.scheduler.waiting:
        return
    deadline = time.monotonic() + max_wait_ms / 1000.0
    target = self.scheduler.max_num_running_reqs
    while len(self.scheduler.waiting) < target and self.is_running():
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        try:
            req = self.input_queue.get(timeout=remaining)
        except queue.Empty:
            break
        self._handle_client_request(*req)
```

设 `PREFILL_COALESCE_MS = 12` 后，所有 `c6` burst 合并成单次 `total=6 new=6` prefill step：带调度日志版 **`69.1 ms`**，清理日志后的干净版本 **`c6-finalttft`** 为 **TTFT `70.3 ms`、raw `529.86 tok/s`、norm `122.67 tok/s`、TPOT `11.04 ms`、acc `4.3200`、greedy PASS**。

### 6.4 Next-wave：两个上游 `vllm-ascend` 社区补丁 backport（`70.3 → 65.1 ms`）

最后把两个上游验证过的优化 backport 到 live 补丁里：
- **PR `#26379`**：`tiled Triton SwiGLU`（`vllm_ascend/ops/triton/activation/swiglu.py`，NPU + BF16/FP16 + 2D 连续输入时走 `swiglu_triton`，否则回退 `npu_swiglu`）；
- **PR `#23401`**：`fused_gdn_prepare`（`vllm_ascend/ops/triton/fla/fused_gdn_prepare.py`，`num_tokens > 1` 时一次性拆分整理 `mixed_qkvz + ba`，替代 `split + reshape + contiguous` 小算子）。

`c6-nextwave` 最终成绩：TTFT **`65.1 ms`（`65.06 ms`，相对 `c6-finalttft` 再降 `−7.4%`）**、raw **`533.50 tok/s`（`+0.69%`）**、norm **`123.51 tok/s`（`+0.68%`）**、TPOT **`10.98 ms`（`−0.5%`）**、`mean acc = 4.3200`、`GREEDY_HASH_PASS`。

### 6.5 VLA 5 条已知可解任务抽样 A/B

在 `libero_goal` 的 5 条已知可解 episode 上做了同输入同 trial A/B（并发 `VLA_SESSIONS=5`, `VLA_SIMULATORS=5`）：

| Arm | 完成 | 总成功率 | `task_1` (2 ep) | `task_4` (2 ep) | `task_7` (1 ep) | 均轮次 | 均完成 token | 总耗时 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `B_optimized`（三项全开） | 5/5 | **1/5** | 0/2 | 1/2 | 0/1 | 23.2 | 21,301 | 875.6 s |
| `A_baseline`（三项关闭） | 5/5 | **1/5** | 0/2 | 1/2 | 0/1 | 19.6 | 16,027 | 605.2 s |

逐任务结果完全一致，未观察到回归；同时如实说明：**5 条仅作快速门禁，不能替代完整 200 条评估**（此前全量 B 跑到 35/200 后停止），因此所有新增项目前仍保持 opt-in 预设，不动默认配置。

---

## 七、完整负向实验档案：试过但被我们亲手毙掉的方案

107 个 run 里，一半以上的工作是在证伪。把“什么没用、为什么没用”全摆出来，比只贴最终数字值钱得多。

### 7.1 `bs=3` 与 `c6` 历史扫描汇总（全部来自 `run_summary.csv`）

| 实验 / 开关 | 口径 | raw tok/s | norm tok/s | TTFT (ms) | TPOT (ms) | acc | 结论 / 处理 |
|---|---|---:|---:|---:|---:|---:|---|
| `ab-nz1` vs `ab-nz2` | `bs=3`, n=6 | 238.49 → 241.81 | 54.60 → 55.36 | 175.5 → 172.9 | 11.48 → 11.31 | 4.368 | `nz2` 小幅胜出（`+1.4%`），保留 |
| `ab-gdn_strided` | `bs=3`, n=6 | 239.19 | 54.76 | 180.3 | 11.41 | 4.368 | 相对 base `239.99` 无增益，默认关 |
| `gdn-varlen` | `bs=3`, n=6 | 239.86 | 54.92 | 174.6 | 11.40 | 4.368 | 无增益，未采用 |
| `replayssm` | `bs=3`, n=6 | **209.13** | 45.73 | **328.0** | 12.69 | 4.569 | 吞吐和 TTFT 双崩，拒绝 |
| `async-sched`（`--async-scheduling`） | `bs=3`, n=24 | 237.08 vs 234.01 | 54.11 vs 53.45 | 214.8 vs 207.2 | 11.39 vs 11.44 | 4.378 | 波动内无稳定收益，未开 |
| `hccl-b1024-confirm` | `bs=3`, n=24 | 234.45 vs 236.70 | 53.64 vs 54.05 | 209.6 vs 209.3 | 11.44 vs 11.41 | 4.364 | 确认无效，不改 HCCL buffer |
| `fusion27b-confirm` | `bs=3`, n=24 | 236.29 vs 232.85 | 53.99 vs 53.30 | 215.5 vs 220.9 | 11.44 vs 11.47 | 4.371 | 收益微弱（噪声边界） |
| `w8a16-nooffset` | `bs=3`, n=24 | 234.96 vs 236.57 | 53.71 vs 54.01 | 206.4 vs 209.1 | 11.50 vs 11.40 | 4.373 | 单独无显著差异，随 `qdraft` 精简保留 |
| `k-concurrency` (`K=5 / 6 / 7`) | `bs=3`, n=6 | 223.56 / 215.95 / **241.65** | 57.66 / 53.49 / 55.32 | 172.8 / 243.8 / **172.6** | 12.26 / 12.33 / **11.32** | 3.88 / 4.05 / 4.37 | `K=7` 综合最优 |
| `ksweep` (`K=5 / K=9`) | `bs=3`, n=24 | 274.41 / 289.73 | 69.25 / 61.52 | 192.3 / 175.3 | 9.77 / 9.21 | 3.97 / 4.71 | `K=9` 归一化骤降，维持 `K=7` |
| `cudagraph_mode=FULL` | `c6`, n=24 | 493.82 | 115.48 | **201.7** | 11.21 | 4.2751 | TTFT 比基线 184.8 更差，回退 |
| 目标模型 `q=1 FULL graph` | `c6`, n=24 | 486.98 | 115.36 | 94.0 | 11.28 | 4.2170 | **greedy `FAIL`!** 直接回退并删代码 |
| `FlashComm1` | `c6`, n=24 | 493.32 | 110.65 | 173.2 | 11.37 | 4.4601 | normalized 低于 114.85，拒绝 |
| `K=9`（`c6-qdraft-k9`） | `c6`, n=24 | 433.90 | **93.82** | 196.8 | 12.19 | 4.6242 | 吞吐和 TTFT 全恶化，拒绝 |

*(此外 `bs=3` 对比 `bs=4` 历史 `bs34` run 也实证了 `M` 放大的价值：`raw 235.72 → 297.54 tok/s`，`norm 53.85 → 66.22`；前序负向算子尝试还包括 `PEAR Triton GDN verify`、`strided Triton GDN norm`、`npu_top_k_top_p_sample`、`selector_top_k32`、`npu_prefetch` 与 `adaptive verification`。)*

![图 5：WQMM 布局微基准（加权耗时变化）与自研 fused_gdn_spec_decode 的真实 NPU A/B 结果](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig4-negative-results-zh-932325.png)

### 7.2 深挖一：WQMM 18-shape 布局微基准（占比 50%，但调用层已到底）

`aclnnWeightQuantBatchMatmulV2` 占 rank0 / rank1 总 kernel 时间的 **`49.34% / 50.64%`**（37,264 次调用，13 个唯一 shape）。先看 live profile 里最烫的几个真实 shape：

| `M` | `K` | `N` | 权重 MB | rank0 调用数 | rank0 总 µs | 中位 µs | `aic_mte2` | `aic_mac` | Cube 利用率 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 48 | 5120 | 17408 | 89.13 | 9,256 | 1,349,270 | 162.02 | **0.912** | 0.231 | 92.8% |
| 48 | 8704 | 5120 | 44.56 | 9,256 | 724,824 | 85.30 | **0.829** | 0.210 | 95.4% |
| 48 | 5120 | 8192 | 41.94 | 6,432 | 496,962 | 83.74 | **0.814** | 0.212 | 91.8% |
| 48 | 3072 | 5120 | 15.73 | 8,576 | 373,380 | 43.52 | 0.629 | 0.157 | 89.3% |
| 48 | 5120 | 7168 | 36.70 | 2,144 | 159,744 | 74.78 | **0.838** | 0.220 | 87.7% |
| 42 | 5120 | 62080 | 317.85 | 272 | 90,830 | 333.70 | **0.840** | 0.366 | 99.1% |
| 48 | 25600 | 5120 | 131.07 | 136 | 34,904 | 257.96 | **0.910** | 0.200 | 97.1% |

彻底的 **AIC MTE2（权重流）受限**！在 13 个真实 shape + 5 个 `M=16` 代表 shape（共 18 个 shape）上，用超 L2 容量（`503–954 MB > 168 MB L2`）的多副本轮转严格模拟 cold streaming：

| 候选配置 | 加权 WQMM 变化 | 估算总 kernel 影响 | 备注 |
|---|---:|---:|---|
| **`nz_live`（`FRACTAL_NZ`、`(N,1)`、scale `(1,N)`、zero-offset 省略）** | **0.00%** | — | **当前最优** |
| `nz_scale1d` | +0.25% | +0.13% | 同 kernel 路径，噪声 |
| `nz_ip1`（`inner_precise=1`） | +0.74% | +0.37% | 18/18 输出 bitwise identical |
| `nd_trans`（理想 `weight_nz_mode=0`） | +10.14% | +5.01% | 回退 |
| `nd_trans_ip1` | +10.53% | +5.20% | 回退 |
| `nz_from_view` / `nz_nk_transpose`（`(1,K)`） | +21.75% / +22.08% | +10.73% / +10.90% | 仅罕见 `(48,25600,5120)` 省 `18%`（仅占总 WQMM `1.06%`，折算端到端 `<0.1%`），不值得特判 |
| `nd_contig`（当前代码切 `mode=0`） | **+56.19%** | **+27.73%** | 严重回退 |

另外确认：`npu_weight_quant_preprocess` 在 `Ascend910_9362` 上报 `Unsupported NPU architecture: 255` 无法使用；独立 `msopprof`（`(48,5120,17408)`）`Task Duration 90.74/91.34 µs`，`aic_mte2_ratio=0.7446`、`aic_cube_ratio=0.3873`、`aic_mte1_ratio=0.4163`、`aic_scalar_ratio=0.3960`、`aiv_vec_ratio=0.1056`。结论：**调用层无油水，维持 live 不改**。

### 7.3 深挖二：自研 `fused_gdn_spec_decode` 融合核（`NO-GO as-is`）

![图 6：自研 fused_gdn_spec_decode 的 AIV block sweep（48 核波次悬崖）与全系统 AIC/AIV 引擎状态拆分](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig6-gdn-engine-zh-8185da.png)

我们在独立目录补齐了 C++ C ABI host wrapper（`libgdn_spec_wrapper.so`，144B tiling struct）和 Python ctypes 封装，并在上板测试时**抓出一个真机同步 Bug**：`STATE_FP32` 路径里 `LoadStateTile` 的手动 `SetFlag/WaitFlag<HardEvent::V_MTE2|MTE2_V>` 和同一核里的 `TQue` 自动同步打架，导致 `vTiles=2` 时 vTile-1 的 state 损坏（`max state diff = 0.24`）；统一改走 `stateInQueue_` 后全绿。

**精度全部通关**：
- CPU 参考测试集：**`12/12 PASS`**（涵盖 BF16/FP16/FP32 状态组合、Qwen3.8 `6×8 / H=8 / Hv=24 / K=V=128`、partial slots、empty request、invalid slots、1D indices 与两步 checkpoint 连续性）；
- 对齐 CANN `npu_recurrent_gated_delta_rule`：**`5/5 PASS`**（`max out diff ≤ 6.10e-5`，`max state diff ≤ 9.77e-4` = 恰好 1 个 BF16 ULP）。

**真实 NPU 设备 event A/B 与 block sweep（`verify = 6×8`, `decode = 6×1`）**：

| 路径 | `verify` µs | `decode` µs | 备注 |
|---|---:|---:|---|
| CANN `npu_recurrent_gated_delta_rule` 本体 | 122.0 | 27.1 | 独立 op |
| live 完整路径（gating + l2norm + CANN op） | **138.0** | 42.0 | 线上基线 |
| 自研 `fused_gdn_spec_decode`（BF16 state，40 blocks） | 144.8 | **30.5** | `FP16=142.6`, `FP32=143.8` |

Block sweep 同样抓出一条漂亮的硬件波次悬崖（单卡 `40 AIV`）：`20 → 271.9 µs`、`24 → 208.7`、`32 → 175.1`、`36 → 145.1`、**`40 → 143.7 µs`（最优）**、**`48 → 212.7 µs`（掉进第二波！）**、`72 → 148.8 µs`。

为什么 **`verify` 还是输了 live `6.8 µs`（~5%）**？
1. **Checkpoint 写回带宽墙**：`48 × 24 × 128 × 128` 每次调用光写回全量状态检查点就是 **`36 MiB`（BF16）/ `72 MiB`（FP32）**，在 `144 µs` 下光是 store 带宽下限就已经顶到 **`≥ 260–525 GB/s`**！
2. **`vTiles=2` 重复做 q/k 归一化和加载**，加上标量/barrier 开销偏重（用我打磨已久的自研分析工具 `acu` 静态体检 `.text=61,256 B`, `ST[X30]=769`, `LD[X30]=899`, `CTRL=188`, `BAR.V=424`, 4 个主循环各 `~2,200 insns`）。

结论冷静干脆：**`NO-GO as-is`**，不接入 live。若重启，必须先 hoist/cache q/k norm 跨 `vTile` 并改变 checkpoint/replay 策略。

> 顺带记下在 `CANN 9.3.0.P257` 上验证原生 `npu_recurrent_gated_delta_rule` 时踩到的两个坑（与我们算子无关）：① `actual_seq_lengths` 必须传 `[0] + lengths`（长度 `B+1`），否则 silently 跳过 request 0；② 同一配置连续两次调用会触发 `MTE accesses an invalid GM address (0x800000)`，所以对比测试均采用单进程单次调用采样。

---

## 八、剩余瓶颈、`acu` 狗粮反馈与下一步

最新 `profile`（`c6-finalttft`）把下一阶段的目标画得清清楚楚：

- **prefill 设备侧大头**：`aclnnWeightQuantBatchMatmulV2` `14.64 ms / 256 calls`、`RecurrentGatedDeltaRuleV2` `1.50 ms / 48`、`CausalConv1d` `0.76 ms`、`MatmulWeightNz` `0.67 ms`、`FusedInferAttentionScoreV3` `0.60 ms`、`AddRmsNorm` `0.50 ms`、`SwiGlu` `0.49 ms`、`Slice` `0.45 ms`；
- **prefill host 侧大头**：`qwen_gdn_attention_core` `28.0 ms / 48 层`（`0.58 ms/层`，含 `npu_causal_conv1d_update` `5.0 ms`、`npu_recurrent_gated_delta_rule` `4.1 ms`、`aten::copy_` `3.65 ms`）。

同时，这次 WQMM（`acu inspect` / `acu gate`）和 GDN（`acu keys / audit / loops / sync`）的实战也继续帮我打磨做了很久的自研工具 `acu`（目前仍在准备中，暂不对外放出），抓出 4 个值得修的检测口径：宏折叠空核误判 PASS、多 `TilingKey` 合并 `.text` 触发 `OVER_16KB_L1I` 过度统计、`loops --show-asm` 重叠条目，以及 `TQue` 自动降级配对 event 被 `sync` 报 `asymmetric`。

---

## 九、最终工程落盘与三条体会

所有优化均保持默认配置不动，打包为 opt-in 预设 `configs/a3-w8a16-tp2-s6-finecache-qdraft.json`（`PEAR_ASCEND_FAST_TOPP=1`、`PEAR_ASCEND_DRAFT_QUANT_LMHEAD=1`、`PREFILL_COALESCE_MS=12`、`PREFIX_MATCH_UNIT=4`），配套 `vllm.patch`、`vllm_ascend.patch` 与预编译 `libfast_topp_ascendc.so`。

如果只记三句话：

1. **先分桶算账，再动手写核。** `aclrtSynchronizeEvent` 看着 3.34 秒吓人，其实 `96.7%` 在等忙设备；真正白丢的 `114.5 ms` TTFT 全藏在 CoW 1,620 个小拷贝、48 层 GDN 索引预处理和 `7–11 ms` 到达抖动里。
2. **用同样严格的口径证伪“看起来高级”的优化。** WQMM 18-shape 微基准省下了无效改布局，自研 `fused_gdn_spec_decode` 虽精度全绿却摸出了 `36–72 MiB/层` checkpoint 写回这堵硬墙——能果断标 `NO-GO` 也是系统工程能力。
3. **没有确定性门禁，再快的数字也不能上线。** `q=1 FULL graph` 把 TTFT 砍到 `94 ms` 却直接打破 greedy hash；`prefill [512,1024,2048]` 在 `bs=3` 省 `24%` 却在 `max6` 长批倒亏 `7%`。所有开关按 workload 精准配置、默认克制、opt-in 放量。
