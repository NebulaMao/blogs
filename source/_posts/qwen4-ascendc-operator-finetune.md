---
title: "把 Qwen4-35B 训成 Ascend C 算子优化模型 —— 四张 910B、八轮迭代，和一个 164 遍复读的结局"
date: 2026-12-14 10:00:00
updated: 2026-12-14 10:00:00
tags:
  - Ascend C
  - 昇腾
  - 大模型微调
  - LoRA
  - FSDP2
  - DPO
  - 算子优化
categories:
  - AI工程
description: "在 4 张 Ascend 910B2 上把 Qwen4-35B-A3B（56B 总参、含 38.15 GiB PLE 词表）微调成 Ascend C 算子性能优化专用模型。记录三件事：怎么用 FSDP2 + 共享 CPU PLE 把四张卡的利用率从 0% 拉到 64–70%；八轮迭代踩中的三个数据陷阱（离线 DPO 胜率造假、跨模型 CoT 蒸馏、小样本分布坍缩）；以及最后让模型去真实打榜时，微调版治好了底座的「分析瘫痪」却自己复读 164 遍的完整结局。全部数据来自真机。"
---

> 🌐 English version: [Fine-tuning Qwen4-35B into an Ascend C Operator Optimizer](/en/qwen4-ascendc-operator-finetune/)

> 目标：让一个通用大模型具备**昇腾 910B 的硬件直觉**和 **Ascend C 算子极限性能优化**的思路，能对没见过的算子直接写出可编译、可上板的优化代码。
> 硬件：4 × Ascend 910B2（64 GB HBM/卡，1.5 TB 宿主内存），openEuler 24.03 aarch64，CANN 8.3.RC2。
> 基座：原版 BF16 `Qwen4-35B-A3B`——总参 56.0 B，含一张 **38.15 GiB 的 PLE 词表**、128 专家 MoE、30 层 GDN + 10 层 Attention，激活约 3 B。
> 时间：2026-12-09 ~ 2026-12-12，八轮迭代。

---

## 一、结论（TL;DR）

1. **最大的工程障碍不是 56 B 参数，是那张 38.15 GiB 的单张量词表。** 它让常规 4 卡 DDP 放不下、ZeRO-3 一 all-gather 就爆 64 GB HBM，只能退化成单进程按层切卡的串行 pipeline —— **同一时刻只有 1 张卡在算，另外 3 张 0% 空等**。
2. **解法是让 4 个进程 mmap 同一份 CPU 上的词表。** 把这张表冻结、排除出 FSDP2 分片、用 `torch.from_file(shared=True)` 共享，其余 ~70 GB 权重正常分片，每卡初始显存精确对称到 23.9 GiB。四张卡 AICore 从 `0%` 跳到 **64%–70%**，单步 30–40 s 降到 **8–18 s**，一轮 SFT 从小时级压到 **27 分 38 秒**。
3. **八轮迭代里真正有价值的是三次翻车**，而不是最后那张漂亮的对比表：
   - 离线 DPO 胜率 **91.67%** 的版本，真机生成和没训的底座**半斤八两**；
   - 拿另一个模型的 `<think>` 当监督信号，**把 Qwen4 自己的自检能力训没了**（丢了 `REFLECT` 分支）；
   - 百条量级语料高强度 SFT，离线指标全线最佳，**长解码时一句话复读 164 遍**。
4. **最终让模型接 Agent 去真实打榜，结果是个反差**：微调版治好了底座的「分析瘫痪」——同样 60 分钟，原版底座 304 次工具调用、**一次编译都没跑**，微调版写完全部 7 个文件、**100% 编通并跑上 910B 实机**；但两个版本**都没解出精度**，提交 0 次、得分 0 分。
5. **卡住精度的根因不在微调，在底座。** 同一份带 Bug 的 kernel 做盲测，无 LoRA 的原版底座 8 个真实 Bug 只找出 2.5 个，还出现跨分支代码幻觉 —— 对 Ascend C **原地覆写型 `LocalTensor`、32 B 对齐搬运、Queue/Pipe 同步**的逐行状态追踪是整个底座的原生盲区。

---

## 二、为什么这事在 4 张卡上这么难

`Qwen4-35B-A3B` 在 4 × 64 GB 昇腾卡上同时撞了五堵墙：

| # | 难点 | 后果 |
|---|---|---|
| 1 | Layer 1 的 `ngram_embedding`（PLE）是**一张 38.15 GiB 的单张量** | 4 卡 DDP 放不下；DeepSpeed ZeRO-3 走到 Layer 1 做 all-gather 直接爆单卡 64 GB |
| 2 | 退而求其次用单进程 `device_map` 按层切卡 | 75% 的算力气泡：同一时刻只有 1 张卡在算 |
| 3 | 线性注意力 `chunk_gated_delta_rule` 没有 NPU 实现 | CUDA 版 `flash-linear-attention` 用不了，退回 PyTorch 循环，单样本 **152 秒** |
| 4 | 248 K 词表 × 8 K 上下文的 logits 转 FP32 | 单次 `[B, 8192, 248320]` 就吃掉 8–16 GB HBM |
| 5 | 106 GB 权重（33 分片 + 128 个 PLE shard + MTP） | 常规 LoRA merge 又慢又容易破坏 SGLang 的索引结构 |

第 1 条是所有问题的源头。它不是「参数多」，而是「**有一个张量本身就比半张卡还大，且无法切分**」。

---

## 三、把四张卡真正用起来

### 3.1 先确认瓶颈真的在 Host

训练慢的时候，第一反应往往是「卡不够快」。抓一次实时快照就清楚了：

```
AICore 利用率：  0% /  0% /  0% /  0%
功耗：         97W / 101W / 112W / 125W      （满载应在 350W+）
Host Python：  CPU 155%                      （GIL 吃满）
```

四张卡的功耗在 `NPU2 → NPU1 → NPU0` 之间轮流跳一下 —— 这是典型的 **Host-Bound + 串行 pipeline 气泡**：NPU 九成时间在干等 CPU 喂算子。叠加了四层：

1. **单进程按层切卡**，利用率天花板先掉到 25%；
2. **Eager 逐算子下发 + `bs=1`**：128 专家 MoE 路由 + GDN + 4 流 Hyper-Connection + 12 条 LoRA 旁路，单算子在 910B2 上只要几微秒，Python/Dispatcher/ACLNN 下发一次要几十微秒，AI Core 陷入「干 5 微秒、等 50 微秒」的饥饿；
3. **30 层 `causal_conv1d_fn` 无融合核**，退回 PyTorch 参考实现又拆出一堆小算子；
4. **NPU 0 显存顶到 63.5 / 65.5 GiB**，CachingAllocator 高频触发同步整理，整卡短暂停摆。

（把短序列阶段的 `bs` 从 1 提到 4，吞吐立刻涨 **4.7×** —— 这本身就是 Host-Bound 的铁证。）

### 3.2 Shared CPU PLE：四个进程 mmap 同一份词表

真正的解法是放弃单进程，改用 **Native PyTorch FSDP2 + Shared CPU PLE**（上游 LLaMA-Factory PR `#11064` 的路线）。核心只有两步：

**第一步，让 38.15 GiB 的词表只存在一份，且不跟着模型搬卡。**

Rank 0 用 `posix_fallocate` 在共享目录里开一个文件，`torch.from_file(..., shared=True)` 映射成张量，把 128 个 shard 直接 `torch.cat(..., out=weight)` 拼进去；`dist.broadcast_object_list` 把路径广播给其余 3 个 rank，各自 mmap 同一个文件；随后立刻 `unlink` —— 进程存活期间共享映射持续有效，退出或崩溃后内核自动回收，**38 GiB 零残留**。

然后用一个三行的子类把它钉死在 CPU 上：

```python
class SharedCPUEmbedding(nn.Embedding):
    """模型整体 .to(device) 时原地不动。"""
    def _apply(self, fn, recurse=True):
        return self
```

再把这个模块冻结（`requires_grad_(False)`）并放进 FSDP2 的 `ignored_modules`，`fully_shard` 就不会碰它。其余 ~70 GB 权重正常分片，**4 张卡初始显存精确对称到 23963 / 23962 / 23963 / 23964 MB**。

**第二步，把 LoRA 从分片状态里正确导出来。**

FSDP2 下直接 `save_model` 拿不到完整权重，改用：

```python
get_model_state_dict(
    self.model,
    options=StateDictOptions(full_state_dict=True, cpu_offload=True,
                             ignore_frozen_params=True),
)
```

导出的 83 MB `adapter_model.safetensors` 逐键核对，**640/640 个张量的键名、形状、dtype 与单进程模式 100% 一致**。

### 3.3 容器里的两个坑

- **`/dev/shm` 只有 64 MB。** 上游实现把共享目录硬编码成 `/dev/shm`，38 GiB 写进去瞬间 `ENOSPC`。改成读 `PLE_SHM_DIR` 环境变量，指向 2.6 TB 的本地盘（1.3 TB 空闲内存会把它整个留在 Page Cache 里，实测 1 秒内完成 1308 个分片 + 38.15 GiB 的映射）。
- **历史僵尸信号量。** 死掉的旧进程在 `/dev/shm` 里留了 961 个 `sem.loky-*`，把 61/64 MB 占满，4 进程同时编译算子时报 `SemLock: [Errno 28] No space left on disk`。清掉，并设 `TE_PARALLEL_COMPILER=4`。

### 3.4 实测收益

| 指标 | 单进程 4 卡 pipeline | **4 卡 Native FSDP2 + Shared CPU PLE** |
|---|---|---|
| AICore 利用率 | `0% / 0% / 0% / 0%` | **64% / 65% / 70% / 67%** |
| 功耗 | 97–125 W | **172–209 W** |
| 稳态单步（global batch=4） | 30–40 s/it | **8–18 s/it（均值 ~13.5）** |
| 一轮 SFT（3 epochs / 81 steps） | 小时级 | **27 分 38 秒** |
| 单轮 eval | ~3.5 分钟 | **30.1 秒（4.4×）** |

等价性也验证过：同批次 step 的 loss 与单进程精确吻合到小数点后三位（`0.1718 / 0.4773 / 0.5031` vs `0.1720 / 0.4790 / 0.5044`）。

另外两件顺手做掉的事：

- **Triton-Ascend 融合 GDN**：`chunk_gated_delta_rule` 在 `[1, 2048, 16/32, 128]` BF16 前向+反向下，PyTorch 参考 `597.0 ms` → Triton-Ascend **`12.3 ms`，48.4×**，前向均值误差 `1.41e-5`，梯度相对误差 `< 0.57%`。
- **零拷贝 LoRA 合并**：扫 `model.safetensors.index.json` 只对被 LoRA 命中的 **7 个**分片原地 BF16 合并，其余 **26 个**（含全部 128 个 PLE shard）直接 `os.link` 硬链接。106 GB 模型 **13~23 秒**合并完，且 100% 保留原始分片结构 —— 既能被 SGLang 秒起，也能直接当下一阶段的新基座继续叠训。

---

## 四、八轮迭代，和三个数据陷阱

工程通了之后，剩下的全是数据问题。整个过程遵循一个闭环：**实测驱动 → 暴露真问题 → 定位根因 → 靶向迭代**。每一轮都用真机长上下文生成来验，而不是只看离线 loss。

### 陷阱一：离线 DPO 胜率 91.67%，真机和没训一样

**v0** 用 57 对「规则负样本」（负样本是保守拒改的模板）跑 Off-policy DPO，3 epochs。离线 `eval_rewards/accuracies` 冲到 **91.67%**，看起来很美。

真机一跑，生成质量和原版底座**半斤八两**，`PadV3Grad` 照样漏掉 `REFLECT` 模式。

原因很简单：规则模板教会的是**态度**（「不要拒绝优化」），不是**能力**（怎么优化）。而且负样本普遍比正样本短，模型顺带学会了「长 = 好」的长度偏置。

> **教训**：离线偏好胜率是最容易自我欺骗的指标。它只说明「在你给的这两个候选里挑对了」，不说明「自己写得出来」。

### 陷阱二：跨模型 CoT 蒸馏，把底座的自检能力训没了

**v1** 改用 78 条竞赛级 Ascend C 优化代码金标做 SFT，这批金标是 Gemini 产出的，带完整 `<think>`。

结果喜忧参半：`#2 PadV3Grad` 第一次完整闭合输出了 7012 字符代码；但 `#0 PadV3Grad` **丢了 `REFLECT` 模式**，把算子简化成了单纯的带 offset 拷贝 —— 这是训练之前底座能正确区分的。

统计了一下两边的思考分布，原因立刻清楚了：

| | Gemini 金标 `<think>` | Qwen4 原生 `<think>` |
|---|---|---|
| 长度 p50 | **2,027 字符（约 550 token）** | 复杂算子题原生需要 **6 K–10 K token** |
| 人称与形态 | 第三人称「事后摘要体」 | 第一人称长链自我纠错 |
| 思考占比 | 中位 **32.2%** | 底座 4/4 条都在 6144 token 处还没想完 |

Gemini API 返回的 `thinking` 是服务端**压缩改写过的 Thought Summary**，不是真实的试错过程。拿它当监督信号去拟合，等于在惩罚 Qwen4 的长链自我校验 —— 思考变短了，边界条件也跟着漏了。

> **教训**：推理模型之间不能直接蒸馏 `<think>`。不同模型的思考形态是异构的，强行对齐会削掉接收方自己的智力来源。

**修法**：`MASK_THINK_LOSS=1` —— 把每条样本第一个 `</think>`（Qwen4 tokenizer 里是 token `248069`）及之前的所有 label 全部置成 `-100`，**只对 `</think>` 之后真正写出的代码算梯度**。

效果立竿见影：Answer-Only 的 holdout `eval_loss` 从 v1 拟合 Gemini 摘要体时的 `0.9043` 直接掉到 **`0.2037`** —— 说明之前绝大部分训练信号都浪费在强行拟合异构思考上了。`#0` 的 `REFLECT` 也回来了。

（这个开关已经产品化提给了上游，PR `#11107`。）

### 把知识和风格解耦：Phase 1 / Phase 2

v2 又暴露了新问题：补进去的 74 条硬件 KB 只占有效监督字符的 **10.6%**，信号被 78 条长代码彻底淹没，12 道硬件题**答对 0/8**（连 L1 容量、UB 对齐粒度这种基本参数都还是预训练时的错误记忆）。而且 `<think>` 被全屏蔽后，模型在思考阶段根本无法召回新知识。

于是拆成两阶段，用**不同的开关**训**不同的东西**：

| | **Phase 1：灌硬件铁律** | **Phase 2：对齐代码风格** |
|---|---|---|
| 语料 | 129 条（74 条 KB 思维链 + 17 条直答 + **38 条官方优化方法论**） | 108 条（78 条去噪竞赛金标 + **30 条防遗忘回放**） |
| `MASK_THINK_LOSS` | **0**（要让知识进入思考过程） | **1**（只对最终代码算梯度） |
| LoRA | `r=32, alpha=64, lr=6e-5, 4 epochs, bs=4` | `r=16, alpha=32, lr=2e-5, 3 epochs` |
| 序列长度 | `cutoff_len=1536`（短序列大 batch） | `cutoff_len=8192` |
| 耗时 | 16 分 08 秒 | 27 分 38 秒（FSDP2） |

Phase 1 的 129 条覆盖的是真正的硬件红线：UB 192 KB 安全预算与双缓冲、48-Bank 冲突与 256 B Padding 错位、512 B DMA 效率阈值、4 步分层流水与 Bound 诊断树、Scalar Bound 编码九原则、小 Shape 核数裁剪、双轨尾块 `GatherMask`、Broadcast 选型树。

**Phase 1 中间还翻过一次很有意思的车**：第一版用 `" / "` 拼接术语写思维链（如「UB 192KB / 双缓冲 / 256B 错位」），训完在贪心解码下触发了 **3 例斜杠复读死循环**。改成自然句式、并把 `lr` 从 `1e-4` 回调到 `6e-5`、epoch 从 8 降到 4 之后，`delta L2` 从 119.89 降到 44.42，**12/12 零循环**。

> **教训**：`<think>` 模板里**禁止**用机械分隔符拼接。贪心解码会沿着这种高频模式滑进吸收态。

### 陷阱三：小样本高强度 SFT 的分布坍缩

Phase 2 跑完，离线指标全线最佳（后面第六节的表），于是顺势做了 **Phase 3 Code-Only On-policy DPO**：用 Phase 2 自己在 74 条 prompt 上采样（留存 53/74 = **71.6%**，比 v1 时期高近 3 倍），正样本用竞赛金标代码，`chosen`/`rejected` 全部屏蔽 `<think>`，并开 `DPO_AVG_LOGP=1` 做 per-token 长度归一化（相应把 `pref_beta` 从 sum-logp 的 `0.1` 定标到 **`2.0`**，配 `pref_ftx=0.05` 防 chosen 概率塌陷）。

离线结果很漂亮：未见算子纯代码胜率 **58.3% → 75.0% → 83.3%**，`chosen` 稳定正增长不崩塌。

但真机贪心长解码下，`#0 PadV3Grad` 在 `<think>` 里触发了罕见的**变量名倍增递推死循环**，烧爆 8192 token，闭合率从 4/4 回落到 3/4。

这还不是最糟的。后面做盲测时才发现，**Phase 2 本身就已经坍缩了** —— 详见第七节。

> **教训**：百条量级的高强度 SFT/DPO 可以把离线指标刷到很好看，但会让策略分布变脆。离线 reward accuracy 83.3% 和贪心长解码下的稳定性是两件事。

---

## 五、怎么评测才算数

整个项目最大的方法论收获是**评测标准**。最终用的是三层：

1. **未见 Holdout 算子的完整代码生成**：选 `PadV3Grad` 和 `LayerNormV3` 两个算子共 4 个 case，**严格零泄漏**（训练集中这两个算子名一次都没出现过）。在 4-NPU SGLang ACLGraph 上，`temperature=0.0` 贪心、`max_tokens=8192`，看的是三个硬指标：
   - **闭合率**：有没有在预算内写完 `</think>` 并输出完整代码；
   - **`stop` 率**：是自然收尾还是撞 `length` 截断；
   - **零循环**：有没有复读。
2. **12 题硬核防遗忘验收**：8 题硬件红线 + 4 题优化思路实战。额外统计一个 `doubt` 指标 —— 思考里 `Wait`/`Hmm` 这类自我怀疑标记的出现次数，直接量化「模型对硬件参数有没有确信度」。
3. **真实 Agent 打榜**：把模型挂进 Agent，给它文档检索 MCP 和一台真实 910B，限时 60 分钟，看它能不能把算子写到编译通过、上板、精度正确。

第 3 层是前两层都替代不了的 —— 后面会看到，它测出了前两层完全看不见的东西。

另外有个必须记的工程细节：**SGLang 默认 `skip_special_tokens=True` 会把 `</think>` 悄悄吃掉**。所有采样和评测请求必须显式传 `"skip_special_tokens": false`，否则你连「模型到底闭没闭合思考」都判断不了。

---

## 六、五代模型横向对比

全部基于 4-NPU SGLang ACLGraph，`temperature=0.0`，`skip_special_tokens=false`：

| 未见算子用例 | Base（原版） | v2（直接 SFT） | Phase 1 v2（KB+思路） | **Phase 2（FSDP2 AO-SFT）** | Phase 3（DPO） |
|---|---|---|---|---|---|
| **#0 `PadV3Grad`** | 6144 tok 截断（0 字符，`doubt=6`） | 8192 tok 截断（0 字符，`doubt=45`） | 2206 tok `stop`（4067 字符） | **1930 tok `stop`**（三级 Fast Path + Multi-Block Tiling） | 8192 tok 截断（变量名递推死循环） |
| **#2 `PadV3Grad`** | 6144 tok 截断（`doubt=10`） | 3096 tok `stop`（3136 字符） | 533 tok `stop`（511 字符） | **642 tok `stop`**（直锁 `192KB=196608B`） | **345 tok `stop`** |
| **#7 `LayerNormV3`** | 6144 tok 截断（`doubt=16`） | 8192 tok 截断（0 字符） | 6144 tok 截断但闭合（5263 字符） | **1822 tok `stop`**（**4476 字符完整代码**，省 70% token） | 2694 tok `stop`（3583 字符） |
| **#9 `LayerNormV3`** | 6144 tok 截断（`doubt=29`） | 8192 tok 截断（复读） | 6144 tok 截断（`doubt=104`） | **3361 tok `stop`**（**首次攻克**，精准算出 `255*8=2040`） | 2250 tok `stop`（1452 字符） |
| **闭合 / `stop` / 零循环** | 0/4 · 0/4 · 4/4 | 1/4 · 1/4 · 3/4 | 3/4 · 2/4 · 4/4 | **4/4 · 4/4 · 4/4** | 3/4 · 3/4 · 3/4 |
| **12 题硬件验收** | — | KB `0/8` | `11/12` | **`11/12` 闭合、`12/12` 零循环**（8/8 硬件题 `doubt=0`） | `10/12` |

几个值得单独说的：

- **`doubt` 从 104 掉到 6**：`#9 LayerNormV3` 在 Phase 1 阶段是「知道该用 `repStride` 但不确定它是不是 `uint8_t`」，于是在思考里反复自我怀疑 104 次直到烧完预算。Phase 2 之后直接写出 `uint8_t repStride ≤ 255`，所以 `pad32 ≤ 2040`。**这就是「硬件确信度」的价值** —— 省下的不是精度，是 token。
- **`#7` 省 70% token 的同时输出变长**：Phase 1 用 6144 token 吐出 5263 字符，Phase 2 用 1822 token 吐出 4476 字符。思考短了，代码没短 —— 这正是 Answer-Only 想要的。
- **Phase 3 的取舍**：离线胜率最高，真机闭合率反而退一格。最终**交付选的是 Phase 2**，不是指标最新的那个。

---

## 七、真机打榜：一个意外的反差

最后一步，把 Phase 2 挂进 Agent（接文档检索 MCP + 一台真实 910B），限时 60 分钟写 `LayerNormV3`，然后用**完全相同的 prompt、相同的 MCP、相同的时限**让原版底座跑一遍对照。

结果和所有离线指标预测的都不一样：

| 维度 | **原版 Base** | **Phase 2 微调版** |
|---|---|---|
| 60 分钟内工具调用 | **304 次** | 70 次 |
| 思考块 / 日志体量 | 214 块 / **192 万字符** | 33 块 / 11.5 万字符 |
| 白名单代码实际落盘 | **仅 3 个骨架文件（102 行）**，核心 kernel **0 行** | **全部 7 个文件** |
| 编译次数 | **0 次** | 9 次（`op_host` 全通），全程 100% 编通产出 `.run` |
| 910B 实机跑测 | **0 次** | **11 次** |
| 最终提交 / 得分 | 0 / 0 | 0 / 0 |

**原版底座陷入了典型的「分析瘫痪」。** 它的检索和推理功底其实很强——自己扒出了 `TBuf::GetWithOffset`、`TPipe::FetchEventID`、`event_t` 这些细节——但每到该动笔写第一版时就反复自我推翻：纠结 gamma 广播方式、纠结大 H 要不要分块、纠结 `bfloat16_t` 是不是编译器内建类型……直到第 60 分钟超时，定格在「明知编译器会解析、却仍第 182 次去 grep `GM_ADDR` 的 typedef」。prompt 里明确写了三条铁律要求「先写 120–180 行最简基线立刻编译」，它也克服不了。

**微调版果断落笔**，以编译器真实报错为锚点小步迭代，编通、上板、跑测。这是 Phase 2 实打实的收益，而且是 4/4 闭合率那张表完全体现不出来的。

但它也**没解出精度** —— 11 次上板全是 `Wrong Answer`，卡在 6 处核函数 Bug 上。

### 到底是微调训坏了，还是底座本来就不会？

把那份有 Bug 的 kernel、tiling 和实测输出（`y = 1.5365e16`、`mean = 0`）原封不动打包成同一条无引导的排障 prompt，`T=0.0` 同时发给原版底座和 Phase 2。结果把两个问题彻底切开了：

| 真实 Bug | **原版 Base** | **Phase 2** |
|---|---|---|
| 推理稳定性 | 完整思考 **25,264 字符，0 次复读** | 思考 **1,914 字符**后，同一句**复读 164 遍**直到耗尽预算 |
| 1. FP32 分支从未写入 `yLocal` | ❌ 漏检（还把另一分支的 `Cast` 幻觉到了这个分支） | ❌ 复读卡死 |
| 2. `Mul(xRow, xRow, xRow)` 原地覆写 | ❌ 漏检 | ❌ 复读卡死 |
| 3. `rstd` 公式连错 | ❌ 漏检（逐行评语写的是 `OK. OK. OK.`） | ✅ **开篇第一句就识破** |
| 4. `DataCopy(..., 1)` 仅 4 B 违背 32 B 对齐 | ⚠️ 半命中 | ❌ 复读卡死 |
| 5. `gammaLen` 算成 8 而非 48 | ❌ 漏检 | ❌ 复读卡死 |
| 6. `gammaOff` 多核越界错位 | ✅ 命中 | ❌ 复读卡死 |
| 7. `ubRowStride` 与紧凑拷贝不匹配 | ✅ 命中 | ❌ 复读卡死 |
| 8. `gammaBuf` 队列/同步缺失 | ❌ 漏检 | ❌ 复读卡死 |

两个结论同时成立：

1. **Phase 2 确实坍缩了。** 在 8.4 K 短上下文、`T=0.0` 下，一进入多步自我纠错就掉进概率吸收态，一句话复读 164 遍；而原版底座在完全相同的输入下 25 K 字符零复读。根因就是百条量级语料的高强度 SFT 把策略分布训脆了。
2. **但精度卡死的主因不是它。** 原版底座 8 个 Bug 只找出 2.5 个，还出现了跨分支代码幻觉（把 `if (!float)` 分支里的 `Cast` 脑补到 `else` 分支上）。**换没微调的底座来打榜，同样会被这几个 Bug 卡死。** 而 Phase 2 反倒比底座更敏感地一眼看出了公式错 —— 只是它没能把这个正确的起点走完。

**底座的原生盲区非常具体**：Ascend C 里大量**无返回值、原地覆写 `LocalTensor`** 的向量 API，要求读代码时在脑子里维护每个 tensor 的当前值；再叠加 32 B 对齐粒度、`DataCopy` vs `DataCopyPad` 的语义差别、Queue/Pipe 同步状态、多维 Tiling 轴偏移 —— 这套**逐行数据流状态追踪**，通用预训练里几乎没有对应的信号。

---

## 八、下一轮要补什么

两轮对照实验把方向钉死了，是两件独立的事：

1. **防坍缩**：不再用百条语料高 epoch 强刷。要么保留完整长思考 + 混入通用代码/排障回放数据 + 低 LR 少 epoch，要么直接上带 KL 惩罚的 RL。
2. **补盲区**：专门构造「**编译通过但 `Wrong Answer` → 逐行追踪 `LocalTensor` 状态 → 定位覆写/对齐/同步 Bug → 最小精准修复至 `PASSED`**」的多轮真实排障轨迹。靠堆「怎么写新算子」的语料补不了这块。

再往后，等语料到数百~千条量级，正确路线应该是**以 Phase 2 权重为策略初始化，接 `verl-ascend` 的 GRPO**，用真实 CANN 编译通过 + 精度比对 + `msprof` 实测微秒加速比做 Reward。**静态小样本偏好微调的天花板已经摸到了** —— 离线胜率再高，也换不来一次真机 `PASSED`。

---

## 九、踩坑速查

挑一些可能帮到别人的（都是实测）：

| 现象 | 根因 | 解法 |
|---|---|---|
| 容器里 Shared CPU PLE 报 `No space left on device` | `/dev/shm` 只有 64 MB | 共享目录参数化，指向大容量本地盘 |
| 杀掉主进程后 `npu-smi` 仍占 63 GB，新进程 OOM | 残留 `forkserver` / `resource_tracker` 孤儿进程攥着 `/dev/davinci*` fd | 启动前按解释器路径清孤儿进程 |
| 4 进程同时编译报 `SemLock: [Errno 28]` | `/dev/shm` 被 961 个僵尸 `sem.loky-*` 占满 | 清空 + `TE_PARALLEL_COMPILER=4` |
| `transformers 5.27` 报 `unexpected keyword argument 'every_n_layers'` | `_gradient_checkpointing_enable` 缺 `**kwargs` | 补齐并按签名透传（已提 PR `#11105`） |
| FSDP2 报 `Unused keys: ['group_by_length']` / `save_only_model` 不兼容 | `transformers 5.27` 移除了前者，`SHARDED_STATE_DICT` 禁用后者 | YAML 里删掉；用 `PYTORCH_NPU_ALLOC_CONF=expandable_segments:True` 控 8K 动态长度的显存碎片 |
| 4 卡 FSDP2 DPO 报 `Image features and image tokens do not match (20 vs 64)` | 纯文本多进程下 collator 插了假图，被 DPO 分半前向拆错位 | 纯文本 + 冻结 ViT 时跳过假图 |
| 采样输出里 `</think>` 凭空消失 | 它是 special token，SGLang 默认 `skip_special_tokens=True` | **所有采样/评测显式传 `false`** |
| SGLang 并发提到 8 吞吐归零死等 | 触发昇腾 SGLang Qwen4 Mamba 并发上限 | 并发严格 `≤ 4` |

---

## 十、产物与开源

- **模型**：[`xmccln/qwen-op`](https://www.modelscope.cn/models/xmccln/qwen-op) —— 完整合并权重（105.84 GiB，保留全部 128 个 PLE 分片），以及一份 **247 MB 的单 LoRA**（把两阶段适配器数学等价合并成 `r=48, alpha=96`，与两阶段累加权重最大绝对误差 `4.07e-10`），可直接挂原版 `Qwen/Qwen4-35B-A3B`。
- **训练看板**：[SwanLab `qwen4-ascendc-opt`](https://swanlab.cn/@Nebulamao/qwen4-ascendc-opt) —— 八轮实验的完整曲线。
- **提给上游 LLaMA-Factory 的三个 PR**：
  - `#11105` `[model] Forward extra kwargs in _gradient_checkpointing_enable for transformers v5 compatibility`
  - `#11106` `[npu] Add Triton-Ascend GDN acceleration for Qwen4-MoE on Ascend NPU`
  - `#11107` `[data] Add mask_thinking_loss option to train only on final answers of reasoning models`

---

## 十一、如果只记三句话

1. **先确认瓶颈在哪一侧。** NPU 利用率 0% 而 Host CPU 155%，再怎么调学习率也没用 —— 那是个工程问题，不是训练问题。
2. **离线指标会骗人，而且骗得很彻底。** 91.67% 的 DPO 胜率、83.3% 的 reward accuracy、单调下降的 eval_loss，都可以和「真机一跑就复读 164 遍」同时成立。唯一算数的是在真实硬件上跑完整长解码。
3. **微调能修的是行为，修不了知识盲区。** Phase 2 治好了底座的分析瘫痪（这是行为），但没能补上 Ascend C 逐行数据流追踪的缺失（这是知识）。想清楚自己要修哪一个，再去设计语料。
