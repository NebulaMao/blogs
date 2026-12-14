# 接口细节（逆向自站点前端，2026-12 验证可用）

这些接口都在用户已登录的标签页里用 `fetch(..., {credentials:'include'})` 调用。接口失效时，在该站点的发帖页手动操作一次，用 `agent-browser network requests` 和 `agent-browser --json network request <id>` 抓下请求，对照下文找出差异，再改 `crosspost.mjs` 里对应的 `*ApiScript` 函数。

## 昇腾社区（www.hiascend.com）

- 接口前缀：`/ascendgateway/ascendservice`。请求头带 `locale: zh-cn`，写请求再加 `content-type: application/json`。
- **CSRF**：每个响应头里的 `next-token` 是下一次写请求要带的 `x-csrf-token`。任意 GET 都会返回一个，所以先 GET 再 POST 即可。
- 判断成功：`code===200`。存草稿成功时会带 `data.error_code: "HD.65100000"`，这是正常值。

| 用途 | 请求 |
|---|---|
| 登录态 | `GET /user/getUserInfo?lang=zh` → `data.userName` |
| 版块 | `GET /devCenter/bbs/servlet/get-section-list` → `data.result`，递归展开 `childforums`，筛出 `zidName==='博客' && name!=='全部'`，取其中的 `fid` |
| 标签 | `GET /devCenter/bbs/user/get-tag-list` → `data.result[{id, tagName}]`，是站点固定的列表 |
| 图片授权 | `GET /devCenter/bbs/user/get-file-server-auth-code?filePostfix=png&scene=1` → `data.result`（authCode） |
| 图片上传 | `POST https://fileserver.developer.huaweicloud.com/FileServer/uploadFile`，FormData 字段 `fileCount=1, file, authCode` → `result.resultCode==='0'`，`result.UploadFileRsp.fileInfoList[0].fileDestUlr`（字段名本身就拼错成 Ulr） |
| 存草稿 | `POST /devCenter/bbs/user/topic/save-topic-draft` → `data.topicId`（形如 `tmp-…`） |
| 发布 | `POST /devCenter/bbs/user/topic/submit-topic`（请求体与存草稿相同，只是 `isSubmitTopic:'1'`）→ `data.topicId` 是正式帖子 id |
| 改已发布的帖子 | `POST /devCenter/bbs/user/topic/edit-post`，请求体同上再加 `topicId` **和 `postId`** |
| 取 `postId` | `GET /devCenter/bbs/user/topic/get-topic-detail-v2?topicId=<id>` → `data.result.postId` |
| 草稿列表 / 删除 | `GET /devCenter/bbs/user/topic/get-topic-draft-list-v2`；`POST /devCenter/bbs/user/delete-topic-draft` |

请求体（Markdown 编辑器，`editorType: 2`）：

```js
{ topicId /* 更新草稿时才带 */, topicClassIds: [], topicTags: [tagId…], title: b64(title),
  topicAdditionalOption: { acceptPostNotice: 1, anonymous: 0, postDisplayDesc: 0 }, anonymous: 0,
  content: b64(html), mdContent: b64(md),            // b64 = base64(UTF-8)
  pictureList: [{ fileName:'pic_0', filePath: encodeURI(url), fileType:0, filePathType:0 }],
  hrefList: [{ title:'', href: encodeURI(url), name:'link_0' }], videoList: [],
  isSubmitTopic: '0'|'1', editorType: 2, submitFrom: '1', sectionId: fid,
  articleType: 'original'|'repost'|'translation', isDisclaimerChecked: false }
```

- 这与前端 `q()` 的转换一致：html 和 md 里的图片 URL 替换成 `cid:pic_N`，链接替换成 `cid:link_N`。非 http 链接去掉 `<a>` 只保留文字，非 http 图片直接删除。
- **外链图片会导致保存失败**（`5008 转储下载失败`），必须先上传到 fileserver，再用返回的地址替换。
- **发布期才会做的两条链接校验**（`save-topic-draft` 全部放行，`submit-topic` 才拦）：
  - href 含 `@` → `HD.65111001` `hrefList[N].href wrong fomat of HrefInfo.href`（防 userinfo 伪装）；
  - 域名不在白名单 → `HD.65120041` `url is not in white list`，实测个人博客和 modelscope.cn 都不在内。
  脚本的处理是把这类 `<a>` 拆成 `文字（地址）` 纯文本，同时同步改 md，这样正文里地址仍然可读。
- 发布还要求账号完成实名认证，存草稿不要求。
- **已发布的帖子不能用 `submit-topic` 覆盖**（报 `HD.65120012 invalid update request`），要走 `edit-post`。
  它要的 `postId` 是帖子一楼的 id，和 `topicId` 不是一个值（本例 `topicId=0223…6309` / `postId=0323…6713`），
  只传 `topicId` 会报 `postId 不能为空`，把 `topicId` 当 `postId` 传会报 `post … not exist`。
- `details` 正文页有缓存：`edit-post` 返回 SUCCESS 后旧内容还会挂一会儿，核对要带 cache-buster 参数重新打开。
- 页面地址：草稿编辑 `/developer/blog/post-topic?sectionId=<fid>&topicId=<tmp-…>`；正式帖子 `/developer/blog/details/<topicId>`。

## ModelScope 研习社（modelscope.cn）

- 接口前缀：`/api/v1`。写请求要带 `X-CSRF-TOKEN: decodeURIComponent(cookie csrf_token)`。判断成功：`Code===200`。
- 登录态 / 所有者：`GET /v1/users/login/info` → `Data.Name`（所有者字段 `Path` 填这个值）。

图片（封面也一样）分三步上传到 `resources.modelscope.cn`：

1. `POST /v1/rm/uploadUrl`，请求体 `{FileName, Type:'RACE_IMAGE'}` → `Data.UploadUrl`（OSS 预签名地址）。
2. `PUT <UploadUrl>`，请求头 `Content-Type: application/octet-stream`、`x-oss-meta-author: aliy`，请求体是文件内容。
3. `POST /v1/rm/downloadUrl`，请求体 `{FileUrl: UploadUrl 去掉 ? 之后的部分, Type:'RACE_IMAGE'}` → `Data.DownloadUrl`，去掉 query 后就是最终地址。

文章（全部用 multipart/form-data）：

| 用途 | 请求 |
|---|---|
| 新建（第 1 步「保存草稿」） | `POST /v1/articles`，字段 `Type=2, IsCourse=0, GmtUpdated=<unix秒>, Title, ContentDraft, Domains='[]', Subjects='[]'` → `Data.Id` |
| 补全信息（第 2 步） | `PUT /v1/articles`，字段 `Id`、上面那些，再加 `Description`(必填，≤200)、`ImageUrl`(封面，必填，>400×220)、`Path`(所有者，必填)、`Domains`(标签，JSON 数组字符串)、`Subjects`(专题)、`RelatedModel/Dataset/Paper/Studio`(JSON 数组字符串) |
| 发布 | `PUT /v1/articles/{id}/publish` |
| 删除 | `DELETE /v1/articles/{id}` |
| 页面 | 编辑正文 `/learn/edit/{id}`，编辑信息 `/learn/editor/{id}`，发布后的详情页 `/learn/{id}` |

**正文格式**：`ContentDraft` 是钉钉"仓颉"编辑器的 JsonML 字符串（`["root",{},["h1",{},…],["p",{},…]]`）。

- 详情页能把纯 Markdown 字符串渲染出来，但编辑页不能，进去编辑会显示成一堆源码。所以必须存成 JsonML。
- 转换用的是站点自己的序列器 `createSerializer(cfg).markdownToValue(md)` → `valueToJsonML(value)`。它在 umi.js 的一个 webpack 模块里，里面有 `var ht=function(){…return (0,i.createSerializer)(…)}`，目前模块号是 606488，找不到时脚本会遍历 `req.m` 按特征搜索。
- 页面 CSP 禁止 `eval`，所以这里的取法是：`webpackChunk.push` 拿到 `__webpack_require__`，带上代理过的 require 重新执行该模块的 factory，在 `createSerializer` 被调用时截获它收到的配置，然后用这份配置自己建一个序列器。
- 图片节点 `["img",{src,alt,width,height}]`：序列器生成的 `width`/`height` 是 `null`，脚本按原图比例补上，宽度最多 820。
