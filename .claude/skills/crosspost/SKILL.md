---
name: crosspost
description: 把本博客（Hexo，source/_posts）的文章同步到外部技术社区——昇腾社区博客（hiascend.com）和 ModelScope 研习社（modelscope.cn/learn）——默认存草稿。用户说"同步/转发/发布到昇腾社区、魔搭、ModelScope、研习社、其他社区"，或在发布新文章后要求一并分发时使用。通过用户已登录的 Chrome 直接调用站点 API（agent-browser eval + fetch），不点 UI。
---

# crosspost — 博客文章同步到昇腾社区 / ModelScope 研习社

整条链路都是**直接请求站点 API**。生成好的 JS 由 `agent-browser eval --stdin` 注入用户已登录的 Chrome 标签页执行，复用真实 Cookie 和 CSRF，**不做逐个点按钮的 UI 自动化**。一篇文章每个平台跑一次 eval，就能完成：图片上传 → 正文转换 → 存草稿（或发布）。

脚本：`.claude/skills/crosspost/scripts/crosspost.mjs`（下面简写为 `cp`，在仓库根目录执行 `node .claude/skills/crosspost/scripts/crosspost.mjs ...`）。

## 前置条件

- Chrome 已开启远程调试（`chrome://inspect/#remote-debugging`，打开一次即可，重启后仍然有效）。agent-browser 默认连接用户自己的 Chrome。
- 用户已在这个 Chrome 里登录 `www.hiascend.com` 和 `modelscope.cn`。没登录时脚本返回 `not logged in ...`，请用户自己去登录，不要代填账号。
- 只同步**中文版**（`source/_posts/<slug>.md`）。英文版不发往这两个社区。

## 发布规则（必须遵守）

1. **默认只存草稿。** `--publish` 会让文章**公开发布**，只能在用户本轮明确说"发布/直接发出去"之后加。用户只说"同步一下"的，一律存草稿，然后把草稿链接交给用户审阅。
2. 选平台：
   - **昇腾社区**只收与昇腾相关的内容（Ascend C、CANN、MindSpore、昇腾硬件/部署等）。与昇腾无关的文章（如 CMP 170HX、ComfyUI）不要发到昇腾，有疑问就先问用户。
   - **ModelScope** 适合 AI/模型/推理/部署类文章。
3. 用户会同时在用 Chrome，新开的标签页会抢走 agent-browser 的"当前标签"。**每条 agent-browser 命令前都要先 `agent-browser tab <tId>`**。只操作自己开的标签，用完就关。
4. 每次成功后执行 `cp record`，写入 `published.json`。发布前先跑 `cp list`，避免重复投递。已有草稿就带 `--draft-id` / `--id` 更新原草稿，不要新建一份。

## 流程

```bash
B=.claude/skills/crosspost/scripts/crosspost.mjs
node $B list                                  # 每篇文章在各平台的状态
node $B prepare <slug> [--cover <img>]        # 可选：预先生成 .crosspost-out/<slug>/ 检查产物
```

`prepare` 会做这些事（`ascend` / `modelscope` 命令在没有产物时也会自动执行）：

- 去掉 `🌐` 语言切换行和 `<!-- more -->`，把站内相对链接改成绝对链接，文末追加"本文首发于星云猫的博客 + 原文链接"。
- 下载正文里的全部图片：`/images/...` 直接读 `source/`，其余从网络拉取。
- 选封面，优先级为：`--cover` > front-matter 的 `cover` > 正文里第一张大于 400×220 的图 > `make_cover.py` 生成的 1200×630 标题卡。

**昇腾社区：**

```bash
node $B ascend <slug> --section "Ascend C" --tags "Ascend C,算子,性能优化,CANN" > .crosspost-out/<slug>/ascend.js
agent-browser tab new https://www.hiascend.com/developer/blog   # 记下 tId
agent-browser tab <tId> && agent-browser eval --stdin < .crosspost-out/<slug>/ascend.js
node $B record <slug> ascend draft "<返回的 editUrl>" "草稿 id <draftId>"
agent-browser tab close <tId>
```

- 返回 `{ok:true, draftId, editUrl, drafts:[…]}`。`editUrl` 就是站内 Markdown 编辑器里的这篇草稿，用户可以打开审阅，再自己点发布。
- 更新已有草稿时加 `--draft-id tmp-…`。版块名或标签不在列表里时，返回 `{error, options:[…]}` 并附上可选值。
- **改一篇已经发布的帖子**：用 `--update`（见「更新已经发出去的文章」一节）。想手填 id 就用 `--topic-id <已发布帖子 id>`，别用 `--draft-id`，也不用再加 `--publish`。
- 其他参数：`--type 原创|转载|翻译`（默认原创），`--no-notify`（关闭回帖通知）。
- 正式发布（`--publish`）成功后返回 `url`（`/developer/blog/details/<topicId>`），草稿会被消费掉。
- **昇腾对外链很严格，且只在发布时校验**（存草稿不校验）：含 `@` 的地址会报 `hrefList[N].href wrong fomat`，非白名单域名会报 `url is not in white list`。脚本已自动把所有非 `hiascend.com` / `huawei.com` 的链接拆成「文字（地址）」纯文本，地址仍然可读可复制，只是不可点击——包括文末那条原文链接。

**ModelScope 研习社：**

```bash
node $B modelscope <slug> [--tags "t1,t2"] [--desc "简介≤200字"] > .crosspost-out/<slug>/modelscope.js
agent-browser tab new https://modelscope.cn/my/overview
agent-browser tab <tId> && agent-browser eval --stdin < .crosspost-out/<slug>/modelscope.js
node $B record <slug> modelscope draft "<返回的 editUrl>" "article id <id>"
agent-browser tab close <tId>
```

- 返回 `{ok:true, id, editUrl, cover}`。草稿里已经填好标题、正文、简介、标签、封面和所有者，在研习社「我的文章」里能看到。
- 标签默认取文章 front-matter 的 `tags`，可以自由填写。简介默认取 `description`，超过 200 字会截断。
- 更新已有文章时加 `--id <id>`；已经发布过的用 `--update` 更省事（见下一节）。

## 每篇文章的默认参数（可选）

可以写在中文文章的 front-matter 里，这样命令行就不用再带参数：

```yaml
crosspost:
  ascend:
    section: Ascend C
    tags: [Ascend C, 算子, 性能优化, CANN]
    type: 原创
  modelscope:
    tags: [AscendC, 昇腾, 混核算子]
    desc: 一句话简介
# 或者 crosspost: false  /  crosspost: { ascend: false } 表示不发
```

命令行参数优先于 front-matter。

## 更新已经发出去的文章

正文改了、补了插图、删了章节之后，**不要重新投一份**，原地改：

```bash
B=.claude/skills/crosspost/scripts/crosspost.mjs
node $B prepare <slug>                 # 重新生成产物，插图会重新抓取并内联

# 昇腾：--update 自己从 published.json 取 topicId，再查 postId 走 edit-post
node $B ascend <slug> --section "Ascend C" --tags "..." --update > .crosspost-out/<slug>/ascend.js
agent-browser tab new https://www.hiascend.com/developer/blog     # 记下 tId
agent-browser tab <tId> && agent-browser eval --stdin < .crosspost-out/<slug>/ascend.js
# → {mode:'edit', ok:true, postId, url}

# ModelScope：--update 自己取 articleId，改完会再 publish 一次
node $B modelscope <slug> --update > .crosspost-out/<slug>/modelscope.js
agent-browser tab <tId> && agent-browser eval --stdin < .crosspost-out/<slug>/modelscope.js
```

- `--update` 要求 `published.json` 里这篇在该平台已经是 `published`。只有草稿的会明确报错，提示改用 `--draft-id` / `--id`。
- **昇腾的 `details` 正文页有缓存**：接口返回 SUCCESS 之后旧内容还会挂一会儿。核对要用带随机参数的地址重新打开，别直接刷新。
- 两边都是原地更新，链接不变，不用再 `record`（除非备注要改）。

## 昇腾社区参考值

**博客版块**（`--section`，用名字指定）：昇腾主版块 · Deepseek专区 · Ascend C · CANN · MindIE · MindSpore · MindStudio · ModelZoo · 应用使能 · 昇腾硬件 · Atlas 200I DK A2 · Atlas 200I A2 · Atlas 200I Pro · 香橙派

**标签**（`--tags`，最多 5 个，**只能用站点固定列表里的**，写错时脚本会返回完整列表）。常用的有：Ascend C · CANN · 算子 · 性能优化 · 模型推理 · 模型训练 · 环境部署 · 昇腾硬件 · MindSpore · MindStudio · PyTorch · 第三方适配 · AI · AI CPU · MindX SDK · Samples · TensorFlow · 问题咨询

## 出错时

- 页面脚本都会返回 `{ok:false, error|step, resp}`，`resp` 是站点的原始响应。先读 `resp` 里的 code 和 msg。
- 存草稿成功、发布却失败，基本都是昇腾的发布期校验（外链白名单、实名认证）。草稿还在，修好后带 `--draft-id` 重发即可。
- 站点改版导致接口或格式失效时，排查方法和全部接口细节见 [references/api.md](references/api.md)。原则是**抓一次站点自己发出的请求，照着它的格式发 fetch**，不要退回到 UI 点击。
