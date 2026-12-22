---
title: "在昇腾 910C 上把 PEAR（Qwen3.8-27B）的 TTFT 砍掉 64.8% —— 三刀精准排障、两个上游补丁，以及两份同样重要的负向结论"
date: 2026-12-22 10:45:00
updated: 2026-12-22 10:45:00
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
description: "先讲清主角是什么：MIT 韩松团队最近的具身智能 demo 矩阵里，PEAR 用纯仿真 RL 让 27B 推理模型 Qwen3.8-27B 零示教学会操控真实双臂机械臂。本文记录在双卡 Ascend910_9362（TP=2，CANN 9.3.0.P257）上对 Qwen3.8-27B-PEAR-W8A16 + DFlash2（K=7）做推理优化的全过程：严格同口径 c6 下把 TTFT 从 184.8 ms 压到 65.1 ms（−64.8%），raw 吞吐从 495.05 提到 533.50 tok/s（+7.8%），同时完整记录 WQMM 布局微基准与自研 fused_gdn_spec_decode 两个负向实验为何决定不合入 live。"
crosspost:
  ascend:
    section: Ascend C
    tags: [Ascend C, 性能优化, 模型推理, CANN, 昇腾硬件]
    type: 原创
  modelscope:
    tags: [PEAR, Qwen3.8, 昇腾, vLLM-Ascend, 具身智能, 推理优化, TTFT]
---

> 🌐 English version: [Cutting PEAR (Qwen3.8-27B) TTFT by 64.8% on Ascend 910C — Three Surgical Fixes, Two Upstream Backports, and Two Honest Negative Results](/en/pear-qwen38-ascend-opt/)

> 硬件与软件栈：2 × Ascend910_9362（单卡 20 AIC / 40 AIV，168 MB L2，TP=2），CANN 9.3.0.P257，vLLM + vLLM-Ascend。
> 目标模型：`Qwen3.8-27B-PEAR-W8A16-Ascend`（64 层混合架构：48 层 GDN 线性注意力 + 16 层 Full Attention）。
> 草稿模型：`DFlash2-pear-exact-w8a16`（W8A16 投机解码，`K=7`）。
> 基准口径：严格同口径 **`c6`** —— 12 个 VLA low-seed 真实请求 × 2 次重复（共 24 条非 warmup 样本），`concurrency=6`，`tokens=256`，每轮强制通过 `GREEDY_HASH_PASS`。

---

## 一、先说清楚：`PEAR` 和它背后的 `Qwen3.8-27B` 是什么

在讲任何优化数字之前，先把主角交代清楚。

MIT 韩松团队最近放出一组机器人 demo，主线非常统一：**不卷“更花哨的动作”，而是把高效 AI 的算法-系统协同设计搬进具身智能，直接治真实部署里最要命的“慢”与“忘”。** 四个代表性工作正好拼出一张完整的效率拼图：

| Demo | 解决的核心问题 | 核心思路 | 关键指标 |
|---|---|---|---|
| **PEAR**（本文主角） | 怎么学（数据效率） | “Robot-Use Agent”范式：用**纯仿真 RL** 替代真人遥操作示教，让推理模型像“用电脑”一样直接“用机器人” | 27B 推理模型 `Qwen3.8-27B` 在 LIBERO 上从 **1.6% → 74.4%**，零样本迁移到真实双臂 YAM 完成积木对齐、白板线稿绘制 |
| **VLASH** | 怎么快（推理延迟） | 异步推理 + 未来状态预测，执行当前动作块的同时并行规划下一组动作，无需改 VLA 架构 | 最高 **2.03× 加速**、**17.4× 延迟降低**，精度无损 |
| **ForeAct** | 怎么看（决策泛化） | 即插即用视觉前瞻规划器：动作前先“想象”一张未来观测图，解耦高层语义推理与低层控制 | 单 H100 **0.33 秒**生成 640×480 未来图（CVPR 2026 Highlight） |
| **Long-WAM** | 怎么记（长时程记忆） | “视频预训练 → 动作微调”世界动作模型，在宇树 G1 / YAM 实时部署 | 视觉上下文延长 19s，成功率 **63.3% → 78.7%**；动态堆杯任务 **95%** |

本文优化的对象就是 **`PEAR`（Post-training Engine for Agentic Robotics）背后的 27B 推理底座 `Qwen3.8-27B`**。它在真实部署时要面对一个典型的具身推理负载：

- **混合架构**：64 层里有 **48 层 GDN（Gated DeltaNet）线性注意力 + 16 层 Full Attention**，每次请求既要维护 KV Cache，又要维护 recurrent state 与检查点；
- **强并发与低延迟诉求**：同时跑多路仿真/真机 session 时，**TTFT（首字延迟）** 和多并发下的解码吞吐直接决定了机器人闭环反馈的节奏；
- **W8A16 + 投机解码**：为了在双卡 Ascend 910C（TP=2）上压出高吞吐，服务启用了 INT8 权重量化（W8A16）+ `DFlash2`（`K=7`）投机解码，平均接受长度稳定在 **4.32** 左右。

![图 1：MIT 韩松团队四个机器人效率 demo 概览，以及本文优化的 PEAR（Qwen3.8-27B）昇腾 910C 部署目标](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig1-pear-context-zh-f7ad72.png)

---

## 二、结论（TL;DR）

在严格同口径 **`c6`**（12 个 VLA low-seed 请求 × 2，并发 6，每请求 256 token）下：

| 指标 | 优化前基线（`fasttopp`） | TTFT 深度优化后 | **Next-wave 最终版** | 相对基线变化 |
|---|---:|---:|---:|---:|
| **TTFT (ms)** | 184.8 | 70.3 | **65.1** | **−64.8%** |
| **raw tok/s** | 495.05 | 529.86 | **533.50** | **+7.8%** |
| **acceptance-normalized tok/s** | 114.85 | 122.67 | **123.51** | **+7.5%** |
| **TPOT (ms)** | 11.14 | 11.04 | **10.98** | −1.4% |
| **mean acceptance length** | 4.3088 | 4.3200 | **4.3200** | 持平 |
| **greedy hash** | PASS | PASS | **`GREEDY_HASH_PASS`** | 通过 |

（注：作为历史里程参考，更早期无草稿 `bs=3 / output=768` 的上游默认基线是 raw `130.42 tok/s`、TTFT `263.3 ms`、TPOT `21.94 ms`；因协议与并发不同，不作为本轮 `c6` 的同口径分母。）

几个最核心的收获：

1. **三刀精准手术把 TTFT 从 `184.8 ms` 压到 `70.3 ms`**：Prefix Cache CoW 块拷贝 Triton 向量化（`−59.1 ms`）、48 层 GDN uniform flatten + 去 `.contiguous()`（`−23.9 ms`）、idle prefill coalescing 12 ms 窗口聚合（`−31.5 ms`）。TTFT 优化阶段逐输入对比 **12/12 全部改善**（均值 `−61.59%`，中位数 `−62.21%`）。
2. **两个上游 `vllm-ascend` 社区补丁 backport 再往下压一截**：合入 tiled Triton SwiGLU（PR `#26379`）和 `fused_gdn_prepare`（PR `#23401`）后，TTFT 从 `70.3 ms` 降到 **`65.1 ms`（`−7.4%`）**，raw 吞吐来到 **`533.50 tok/s`**。
3. **两份 equally valuable 的负向结论，省下了无效复杂度**：
   - **WQMM 18-shape 布局微基准**：当前 live 的 `FRACTAL_NZ + (N,1)` stride + `(1,N)` scale + zero-offset 省略已经是最优；切 ND 或其他 NZ 布局反而慢 **`+10.1% ~ +56.2%`** → **不改 live**。
   - **自研 `fused_gdn_spec_decode` 融合核**：正确性全过（CPU `12/12`、CANN `5/5`），但目标 verify `6×8` 为 **`144.8 µs`**，仍慢于 live 完整路径 **`138.0 µs`** → **`NO-GO as-is`**，未合入 live。
4. **快速功能门禁无回归**：在 5 条 `libero_goal` 已知可解任务的同输入同 trial 抽样 A/B 中，`B_optimized` **1/5** vs `A_baseline` **1/5**（所有优化项均为 opt-in 预设，默认配置不动）。

![图 2：严格同口径 c6 下 TTFT 与 raw / acceptance-normalized 吞吐演进曲线](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig2-ttft-progression-zh-63aaf5.png)

---

## 三、前序铺垫：从 `qdraft` 到专用 Ascend C exact top-p

在进入本轮 TTFT 深度手术前，先快速交代一下同口径 `c6` 基线之前已经落地的几块砖：

- **并发容量与细粒度 Prefix Cache**：把并发上限从 4 提到 6（`max4_c6 → max6_c6`，raw `285.62 → 426.60 tok/s`，TTFT `1215.3 → 329.2 ms`），修复细粒度 prefix cache padding 并启用 `PREFIX_MATCH_UNIT=4`；
- **草稿量化 `qdraft` 预设**：给 `DFlash2` 草稿上 W8A16、W8A16 zero-offset 省略 + `(1,N)` scale、草稿专属 W8A16 `lm_head`（`PEAR_ASCEND_DRAFT_QUANT_LMHEAD=1`），`c6-quantdraft` 跑到 raw `473.54 tok/s` / norm `110.50` / TTFT `181.8 ms` / TPOT `11.78 ms`；
- **专用 Ascend C exact top-p（`PEAR_ASCEND_FAST_TOPP=1`）**：把采样热路径换成手写 Ascend C `fast_topp_kernel.cpp`，`c6-quantdraft → c6-fasttopp-spec`：
  - raw `473.54 → 495.05 tok/s`（**`+4.5%`**）
  - normalized `110.50 → 114.85 tok/s`（**`+3.9%`**）
  - TPOT `11.78 → 11.14 ms`（**`−5.4%`**）
  - TTFT `181.8 → 184.8 ms`（波动噪声内）

到这里，解码已经很稳，但 **`184.8 ms` 的 TTFT** 明显太扎眼了。接下来全程靠 profile 时间线和调度日志说话。

---

## 四、三刀精准手术：把 TTFT 从 `184.8 ms` 压到 `70.3 ms`

![图 3：profile 定位的三个 TTFT 主要瓶颈及优化前后对比](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig3-ttft-bottlenecks-zh-be8870.png)

### 4.1 第一刀：Prefix Cache CoW 块拷贝 Triton 向量化（`184.8 → 125.7 ms`）

一拉 profile 时间线就抓到一个离谱的大头：新 batch prefill 开始前，光 **`copy_kv_cache_blocks_inplace` 就吃掉了约 `77 ms` 的设备时间**。

翻开 `vllm_ascend/worker/utils.py`，旧实现是先 `torch.stack` 选出 page，再用 Python 循环逐 block `.copy_()`——一次批处理直接炸出 **1,620 个 `ViewCopy / Slice` 小算子**和一大坨 host 启动开销。

**改法**：在 `worker/utils.py` 里新增 Triton `_copy_cache_pages_kernel`，按 page/chunk 一次性向量化拷贝所有 CoW block；同时对非连续 page-strided MLA 视图保留原路径 fallback，不破坏合法但非连续的 KV 布局。

**实测**：设备侧 CoW 拷贝从 **`~77 ms` 直接砍到 `3.6 ms`**，TTFT `184.8 → 125.7 ms`（**`−32.0%`**），raw `+1.4%`，normalized `+2.4%`，greedy PASS。

### 4.2 第二刀：48 层 GDN uniform flatten 快路径 + 去 `.contiguous()`（`125.7 → 101.8 ms`）

砍完 CoW 之后，prefill 窗口里露出第二块硬骨头：单 token stateful prefill 走进了 GDN 的 spec-decode 布局，而**模型有整整 48 层 GDN**。每一层都老老实实走 `_flatten_recurrent_state_indices` 的通用慢路径——`cumsum`、`searchsorted`、`arange`、`clamp`、索引一整套小算子 + AICPU 预处理。更糟的是，这在 TP rank 之间制造了明显的启动错位，导致 rank0 傻等 allreduce（prefill 窗口 allreduce 高达 `~33 ms`）。

**改法**：
1. 在 `gdn_attn_builder.py` 里，只要 host 侧已经确认所有 spec query 长度一致，就直接标记 `GDNAttentionMetadata.uniform_spec_sequence_length=1`；
2. 在 `gdn.py` 的 `_flatten_recurrent_state_indices` 里命中这个标记时直接返回 `state_indices[:, 0]` 的 **strided view**，彻底绕开 48 层 AICPU 预处理；
3. 随后再把快路径上多余的 `.contiguous()` 去掉，让 strided view 直接喂给下游 recurrent kernel，省掉整块拷贝。

**实测**：
- 加 uniform flatten：`c6-flatten`，TTFT `125.7 → 116.6 ms`，raw `507.79 tok/s`；
- 去掉 `.contiguous()`：`c6-scheddbg`，TTFT `116.6 → 101.8 ms`，raw `515.85 tok/s`；
- prefill 窗口 allreduce（`AivKernel`）从 **`~33 ms` 降到 `1.95 ms` / 130 calls**。

### 4.3 第三刀：Idle prefill coalescing —— 别被 `7–11 ms` 到达抖动拆散批次（`101.8 → 70.3 ms`）

降到 `101.8 ms` 后，TTFT 分布里依然时不时冒出 `100–276 ms` 的离散尖峰。加上临时调度日志一看，问题不在算子，而在**调度时机**：

> 6 个并发请求到达 engine 的时间其实**只相差 `7–11 ms`**，但第一个请求一进来，scheduler 就迫不及待立刻开跑，结果把同一波 burst 硬生生拆成了 `1+5`、`4+2` 好几轮串行 prefill！

**改法**：在 `vllm/v1/engine/core.py` 新增 `_coalesce_idle_prefills()`（通过 `PREFILL_COALESCE_MS` opt-in 控制，`0` 即恢复默认行为）：当 `EngineCore` 空闲且 `scheduler.waiting` 非空时，最多等 `12 ms`，凑齐 `max_num_reqs` 或超时后一起发射。

**实测**：调度日志确认所有 `c6` burst 全部合并为单次 `total=6 new=6` prefill step；清理掉临时日志后的干净版本 `c6-finalttft`：
- **TTFT：`70.3 ms`**（带调度日志版 `69.1 ms`）
- **raw tok/s：`529.86`** / **normalized tok/s：`122.67`**
- **TPOT：`11.04 ms`** / **mean acceptance length：`4.3200`** / **greedy PASS**

### 4.4 Next-wave：再合入两个上游 `vllm-ascend` 补丁（`70.3 → 65.1 ms`）

紧接着把两个上游已经验证过的优化 backport 进 live（均为干净补丁）：

- **`vllm-ascend` PR `#26379`**：tiled Triton SwiGLU kernel（在 NPU + BF16/FP16 + 2D 连续输入下走 `swiglu_triton`，其余回退 `npu_swiglu`）；
- **`vllm-ascend` PR `#23401`**：`fused_gdn_prepare`（在 `num_tokens > 1` 时一次性拆分整理 `mixed_qkvz + ba`，替代 `split + reshape + contiguous` 小算子）。

最终干净版本 `c6-nextwave` 成绩定格在：

- **TTFT：`65.1 ms`**（相对 `c6-finalttft` 再降 **`−7.4%`**，相对 `fasttopp` 基线累计 **`−64.8%`**）
- **raw tok/s：`533.50`**（`+0.69%` / 累计 **`+7.8%`**）
- **normalized tok/s：`123.51`**（`+0.68%` / 累计 **`+7.5%`**）
- **TPOT：`10.98 ms`**（`−0.5%` / 累计 **`−1.4%`**）
- **greedy：`GREEDY_HASH_PASS`**

### 4.5 严格同口径 `c6` 全程演进表

| 阶段 | raw tok/s | normalized tok/s | TTFT (ms) | TPOT (ms) | mean acc len | Greedy |
|---|---:|---:|---:|---:|---:|---|
| `qdraft` 起点（`c6-quantdraft`） | 473.54 | 110.50 | 181.8 | 11.78 | 4.2854 | PASS |
| **`fasttopp` 基线（`c6-fasttopp-spec`）** | **495.05** | **114.85** | **184.8** | **11.14** | **4.3088** | **PASS** |
| CoW 拷贝 Triton 向量化 | 501.98 | 117.62 | 125.7 | 11.20 | 4.2662 | PASS |
| GDN uniform flatten 快路径 | 507.79 | 117.58 | 116.6 | 11.14 | 4.3127 | PASS |
| 去 `.contiguous()`（保留 strided） | 515.85 | 119.42 | 101.8 | 11.09 | 4.3174 | PASS |
| Idle prefill coalescing（12 ms，干净版） | 529.86 | 122.67 | 70.3 | 11.04 | 4.3200 | PASS |
| **Next-wave 最终版** | **533.50** | **123.51** | **65.1** | **10.98** | **4.3200** | **PASS** |

---

## 五、同样重要的负向结论：哪些优化试了，但决定不合入

工程优化最怕两件事：报喜不报忧，以及靠拍脑袋硬上“看起来高级”的改动。这次我们把两条重头探索线和几个失败实验全部测透、落数据、该砍就砍。

![图 4：WQMM 布局微基准（加权耗时变化）与自研 fused_gdn_spec_decode 的真实 NPU A/B 结果](https://www.modelscope.cn/datasets/xmccln/img/resolve/master/2026/12/fig4-negative-results-zh-932325.png)

### 5.1 探索一：WQMM 权重布局与参数微基准（结论：维持现状，收益 ≈ 0%）

`profile` 显示 WQMM（`aclnnWeightQuantBatchMatmulV2`）占 rank0 / rank1 总 kernel 时间的 **49.34% / 50.64%**（37,264 次调用，13 个唯一 shape），是毫无疑问的头号时间大户。

在动手写自定义 kernel 前，先对全部 13 个真实 profile shape + 5 个 `M=16` 代表 shape（共 18 个 shape）测了 8–10 种布局/标志位组合，严格区分 L2 warm 与超 L2 容量（503–954 MB > 168 MB L2）的 cold streaming 条件：

| 候选配置 | 按 profile 加权 WQMM 变化 | 对总 kernel 时间估算影响 | 结论 |
|---|---:|---:|---|
| **`nz_live`（`FRACTAL_NZ`、stride `(N,1)`、scale `(1,N)`、zero-offset 省略）** | **0.00%** | — | **当前最优** |
| `nz_scale1d` | +0.25% | +0.13% | 噪声，同 kernel 路径 |
| `nz_ip1`（`inner_precise=1`） | +0.74% | +0.37% | 输出 bitwise identical，无稳定收益 |
| `nd_trans`（理想 `weight_nz_mode=0`） | +10.14% | +5.01% | 回退 |
| `nz_from_view` / `nz_nk_transpose`（stride `(1,K)`） | +21.75% / +22.08% | +10.73% / +10.90% | 仅罕见 `(48,25600,5120)` 变快，主流 shape 暴慢 |
| `nd_contig`（当前代码直接切 `mode=0`） | **+56.19%** | **+27.73%** | 严重回退 |

另外踩实两个环境限制：
- `npu_weight_quant_preprocess` 在 `Ascend910_9362` 上直接报 `Unsupported NPU architecture: 255`，不可用；
- 独立 `msopprof`（`(48, 5120, 17408)`）测得 `aic_mte2_ratio = 0.7446`（live 满载 profile 下 `M=48` 更是达到 **`0.81–0.91`**），`aic_mac_ratio` 只有 `0.21–0.23`（独立测 `0.3873`）——**彻底是权重带宽受限（MTE2-bound），不是算力受限**。

结论很干脆：**调用层已经没油水了，不改 live 代码**。后续若真想啃这块，得走自研 Ascend C W8A16 kernel 或 `WQMM + SwiGLU` epilogue 融合。

### 5.2 探索二：自研 `fused_gdn_spec_decode` 融合核（结论：`NO-GO as-is`）

既然 48 层 GDN 在 prefill/verify 里也很显眼，我们也真刀真枪把之前的 spike kernel 补齐了 C++ host wrapper + Python ctypes 接口，并修掉了一个隐蔽的 `STATE_FP32` 并发同步 Bug（手动 `SetFlag/WaitFlag` 与 `TQue` 自动同步冲突导致 `vTiles=2` 时 vTile-1 状态损坏，改走统一 `stateInQueue_` 后全绿）。

正确性非常漂亮：
- CPU 参考测试集：**`12/12 PASS`**；
- 对齐 CANN `npu_recurrent_gated_delta_rule`：**`5/5 PASS`**（out diff `≤ 6.10e-5`，state diff `≤ 9.77e-4`，正好 1 个 bf16 ULP）。

但一上真机做同口径设备 event A/B，数据毫不留情：

| 路径 | `verify` (`6×8 = 48 tok`) | `decode` (`6×1 = 6 tok`) |
|---|---:|---:|
| CANN `npu_recurrent_gated_delta_rule` 本体 | `122.0 µs` | `27.1 µs` |
| live 完整路径（gating + l2norm + CANN op） | **`138.0 µs`** | `42.0 µs` |
| 自研 `fused_gdn_spec_decode`（40 blocks 最优） | `144.8 µs` | **`30.5 µs`** |

虽然小 T `decode` 靠省掉 gating+l2norm 的启动快了 `~27%`（`30.5 vs 42.0 µs`），但在真正决定投机解码吞吐的 **`verify 6×8`** 上，我们的融合核 **`144.8 µs` 反倒比 live 慢了 ~5%**！

拆解瓶颈非常清楚：
1. **状态检查点写回流量太大**：`verify` 48 token × 24 Hv × 128 × 128，每次调用仅 checkpoint 写回就是 **`36 MiB`（BF16）/ `72 MiB`（FP32）**，光写回下限就顶到 **`≥ 260–525 GB/s`**；
2. **`vTiles=2` 重复做 q/k 归一化与加载**，叠加较高的标量 spill / `BAR.V` 开销。

所以结论非常冷静：**`NO-GO as-is`**，不接入 live。要翻盘，必须把 q/k norm 提到 `vTile` 循环外复用，并重新审视 checkpoint/replay 写回策略。

> 顺带记录在 `CANN 9.3.0.P257` 上踩到的两个原生 `npu_recurrent_gated_delta_rule` 现象（与我们的算子无关）：① `actual_seq_lengths` 需传 `[0] + lengths`（长度 `B+1`），否则会静默跳过 request 0；② 同配置连续两次调用会触发 `MTE accesses an invalid GM address (0x800000)`，因此本次对比采用单进程单次调用采样。

### 5.3 其他已回退 / 未采用实验一览

| 实验 | raw | normalized | TTFT (ms) | Greedy | 处理 |
|---|---:|---:|---:|---|---|
| `cudagraph_mode=FULL` | 493.82 | 115.48 | 201.7 | PASS | TTFT 反而更差，回退 |
| 目标模型 `q=1 FULL graph` | 486.98 | 115.36 | 94.0 | **FAIL** | TTFT 虽降但破坏 greedy 一致性，直接回退删除 |
| FlashComm1 | 493.32 | 110.65 | 173.2 | PASS | normalized 低于基线，拒绝 |
| `K=9` 草稿步长 | 433.90 | 93.82 | 196.8 | PASS | 吞吐和 TTFT 双恶化，拒绝 |

*(注：上述 WQMM kernel 排查与 GDN 静态审计中继续使用了我打磨已久的自研分析工具 `acu`，目前仍在准备阶段，暂不对外放出。实战中也顺手记下了 `acu` 对多 TilingKey 合并 `.text`、宏折叠空核和 TQue 自动同步降级的几处误报/口径改进点。)*

---

## 六、剩余瓶颈与下一步

最新 `profile`（`c6-finalttft` 窗口）告诉我们剩下的钱藏在哪：

- **设备侧 prefill 主角**：`aclnnWeightQuantBatchMatmulV2` `14.64 ms` / 256 calls（权重带宽受限）、`RecurrentGatedDeltaRuleV2` `1.50 ms` / 48、`CausalConv1d` `0.76 ms`、`FusedInferAttentionScoreV3` `0.60 ms`、`AddRmsNorm` `0.50 ms`、`SwiGlu` `0.49 ms`；
- **host 侧 prefill 主角**：`qwen_gdn_attention_core` 48 层合计约 `28.0 ms` host（约 `0.58 ms/层`，含 `npu_causal_conv1d_update` `5.0 ms`、`npu_recurrent_gated_delta_rule` `4.1 ms`、`aten::copy_` `3.65 ms`）。

接下来真正值得投入的方向只剩三个：**GDN `conv + recurrent` 融合与减重 checkpoint**、**自定义 W8A16 WQMM / `WQMM + SwiGLU` epilogue 融合**，以及**继续压扁 GDN prefill 的 host wrapper 开销**。

---

## 七、如果只记三句话

1. **TTFT 的大头常常不在主算子上，而在“边角料”和调度时机。** CoW 块拷贝的 1,620 个小算子、48 层 GDN 的 AICPU 索引预处理、`7–11 ms` 到达抖动触发的串行 prefill——三刀下去就干掉了 **`114.5 ms`**。
2. **改什么之前，先用严格口径测透“不改什么”。** WQMM 布局微基准和自研 GDN 融合核虽然都是负向结论，但它们省下了大量盲目重构的弯路，还顺手摸清了 36–72 MiB/层 checkpoint 写回这一真正的硬件墙。
3. **默认配置保持克制，所有实验性优化走 opt-in + greedy 门禁。** `q=1 FULL graph` 虽然把 TTFT 砍半但 greedy 直接 FAIL——没有确定性门禁，再漂亮的延迟数字也不能上线。
