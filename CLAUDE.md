# 星云猫的博客 — 项目说明

Hexo + Butterfly 主题搭建的个人博客，**中英双语站**。部署由 GitHub Actions（`.github/workflows/deploy.yml`）在推送到 `main` 时自动完成，无需手动 `hexo deploy`。

## ⚠️ 发布规则：每篇文章发布前必须先翻译好

本站是**双语站**。中文为默认语言（`zh-CN`），英文在 `/en/` 下。
**写完一篇中文文章后、发布之前，必须同步写好对应的英文版**，两边一起提交。不允许只发中文、不发英文。

### 发布一篇新文章的完整步骤

1. **中文版**：放到 `source/_posts/<slug>.md`
   - front-matter 用中文 `categories`/`tags`（如 `随笔`、`AI工程`）。
   - 正文开头加一行指向英文版的链接：
     ```
     > 🌐 English version: [<英文标题>](/en/<slug>/)
     ```

2. **英文版**：放到 `source/_posts/en/<slug>.md`，front-matter 必须包含：
   ```yaml
   lang: en
   permalink: en/<slug>/
   categories:
     - <英文分类，如 Essays / AI Engineering>
   tags:
     - <英文标签>
   ```
   - 正文开头加一行指向中文版的链接：
     ```
     > 🌐 中文版：[<中文标题>](/<year>/<month>/<day>/<slug>/)
     ```
   - **中英文用不同的分类/标签名**（如「随笔」vs `Essays`），这样分类页/标签页天然按语言分开。

3. **更新英文落地页** `source/en/index.md`：在 `### Posts` 列表里加上新英文文章的链接 `/en/<slug>/`。

4. **本地预览验证**：`npx hexo clean && npx hexo server`，确认
   - 首页（`/`）只出现中文文章；
   - `/en/` 列表、英文文章页、`🌐` 互跳链接都正常。

5. 提交并推送到 `main`，GitHub Actions 自动部署。

6. **同步到外部社区（存草稿）**：部署完成后用 `crosspost` skill（`.claude/skills/crosspost/`）把中文版发到 ModelScope 研习社；如果是昇腾相关的文章，再发一份到昇腾社区。默认只存草稿，把草稿链接交给用户审阅，**用户明确说"发布"之后才加 `--publish`**。这一步要用用户本机已登录的 Chrome，所以不能放进 GitHub Actions。

### 独立页面（about 等）也是双语

- 中文：`source/<page>/index.md`
- 英文：`source/en/<page>/index.md`，front-matter 加 `lang: en`，开头加 `🌐` 互跳链接。

## 双语机制说明（已配置好，勿误删）

- `_config.yml`：`language: [zh-CN, en]`（第一个为默认），`i18n_dir: :lang`。
- `_config.butterfly.yml`：`menu:` 里有 `EN: /en/` 入口。
- `scripts/fix-html-lang.js`：按页面路径把 `<html lang>` 修正为 `en` / `zh-CN`（Butterfly 对列表型 language 会把整个数组塞进去，此脚本修复之）。
- `scripts/filter-lang-listings.js`：覆盖 `index`/`archive` 生成器，让**首页和归档只列默认语言（中文）文章**；英文文章页仍由核心 `post` 生成器正常生成。
- 这两个 `scripts/` 脚本是双语关键，重装主题不会被覆盖——**改动前务必理解其作用**。

## 已知限制

- 导航菜单标签（首页/归档等）是 `menu:` 写死的中文，英文页也显示中文。
- 侧边栏小部件（最近文章 / 分类 / 标签 / 文章计数）读全局 `site.posts`，会中英混显。
- 以上两点源于 Butterfly 以 npm 包安装、不便按语言覆盖模板；主内容区（首页流/归档/分类页/标签页）已正确按语言分流。
