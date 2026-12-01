# 用 Issue 写文章

站点还是现在这个。新文章从 GitHub Issue 来，不换成别的模板，也不改用 GitHub Pages。

## 写一篇

1. 打开 [新 Issue](https://github.com/xiaolonggee/blog/issues/new)。要用仓库所有者 **xiaolonggee** 的账号。
2. 标题就是文章标题，正文用 Markdown。
3. 加上至少一个写作标签：`一些记录`、`一些思考`、`技术文章`。
4. 想放在目录里标成置顶时，再加 `Top`。只加 `Top`、不加写作标签，不会发布。
5. 提交。关闭 Issue 不会撤下文章。删掉全部写作标签，或删掉这篇 Issue，下一次同步会去掉生成的那一篇。

别人开的 Issue、没有写作标签的 Issue，以及 Pull Request，都不会进博客。

## 接下来会发生什么

`.github/workflows/issues-to-posts.yml` 在所有者打开、编辑、关闭、重新打开或改标签时运行，也会在所有者给自己的 Issue 写评论时运行。

它把 Issue 写成 `src/content/posts/issue-<编号>.md`。frontmatter 里的 `issue` 是这个编号，`link` 是 `issue-<编号>`，所以文章地址是 `/issue-<编号>/`。再编辑同一篇 Issue 会改这一个文件，不会另起一篇。

正文原样放进文章。所有者自己的评论附在末尾，单独放在「补充」一节，按时间分开。别人的评论不写入。

提交只发生在当前检出的分支上：

- 合并进 `deploy-cn` 之后，workflow 写到 `deploy-cn`。文章文件有变化时，它再用 `workflow_dispatch` 唤起已有的 [Deploy CN](deploy.md)（`.github/workflows/deploy-cn.yml`），发布到 Cloudflare Worker `joey-blog`，也就是 https://blog.xiaolongge.online。这里不另做一条发布路径。`GITHUB_TOKEN` 推上去的提交不会自己触发别的 workflow，所以要主动唤起这一次。
- 这篇改动还在评审时，如果在 PR 分支上手动运行，生成的文件留在那个分支，不会推到 `deploy-cn`，也不会部署。
- `main` 直接拒绝。workflow 不会在 `main` 上运行，也不会把文章提交到 `main`。不要把 `main` 合并进 `deploy-cn`。`main` 里仍是 Hyoban 的记录。

GitHub 只从默认分支读取由 Issue 触发的 workflow。下面两步在仓库 Settings 里做一次。`GITHUB_TOKEN` 改不了它们，workflow 也不会因为改不了而失败：

1. Settings → General → Features，打开 Issues。
2. Settings → General，把默认分支改成 `deploy-cn`。之后写 Issue 才会跑到这条 workflow，而不会从 `main` 读。不要把 `main` 合并进来。

Issues 打开之后，这条 workflow 用 `GITHUB_TOKEN` 补上 `一些记录`、`一些思考`、`技术文章` 和 `Top`。除了 `GITHUB_TOKEN`，不用别的密钥。Workflow permissions 需要允许读写，否则无法把文章提交回去。

## 标签

| 标签       | 作用                                               |
| ---------- | -------------------------------------------------- |
| `一些记录` | 发布。生活与日常。                                 |
| `一些思考` | 发布。想法与随记。                                 |
| `技术文章` | 发布。技术笔记。                                   |
| `Top`      | 可选。置顶一篇已经会发布的文章。单独使用不会发布。 |

## 已经写在仓库里的文章

`src/content/posts/` 里不是 `issue-<编号>.md` 的 Markdown 会留下来，首页按年计数时算进去。不要删「上下文将满：Agent 设计、抱抱与带娃规划」。

首页每个年份旁边是这一年的篇数。README 里 `<!-- posts:start -->` 和 `<!-- posts:end -->` 之间的目录由同一次同步生成，按年计数，包含这些手写文章。不要整段删掉标记，也不要改掉文末的 hyoban 致谢。

手写文章不要用 `issue-<编号>.md` 这个文件名，同步会把它当成某篇 Issue 的生成结果。

## 不会发生的事

- 不发布没有写作标签的 Issue，也不发布别人的 Issue 或 Pull Request。
- 不从 `main` 部署，也不把日历、旅程或简历的数据写进这次提交。
- 不使用 `GITHUB_TOKEN` 以外的密钥。
