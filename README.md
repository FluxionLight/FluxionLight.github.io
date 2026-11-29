# FluxionLight.github.io

FluxionLight 的个人网站，由 GitHub Pages 托管。

## 写博客

在 Obsidian 中选择「打开本地仓库」，打开本项目的 `blog/`。在其中新建 Markdown 文件，或者用多级文件夹组织文章。图片、音频、视频和 PDF 等附件也放在 `blog/` 内，保持笔记中的引用路径。

文章标题优先采用 YAML 属性中的 `title`，其次取正文的第一个一级标题，最后使用文件名。可选的 `date`（`YYYY-MM-DD`）、`lang`、`aliases` 和 `tags` 分别用于显示日期、标记文章语言、解析别名链接和显示标签。仓库内的 Markdown 及附件随仓库公开，`.obsidian/` 和 `.trash/` 已忽略。

支持基础 Markdown、折叠与嵌套标注、普通和彩色高亮、行内与多行脚注、双链、标题与块引用、笔记转嵌、附件、MathJax、Mermaid、代码高亮和经过过滤的 HTML。Canvas 嵌入显示静态节点轮廓。搜索代码块支持关键词、引号、排除项和 `path:`、`file:`、`tag:`；Obsidian 的社区插件、Bases、应用内搜索的完整查询语法及应用内交互不在静态页面中运行。

## 本地预览

```sh
npm ci
npm run build
python -m http.server 8000 --directory dist
```

打开 [http://127.0.0.1:8000/#blog](http://127.0.0.1:8000/#blog)。修改 Markdown 后重新运行 `npm run build`，再刷新页面。

## 发布

首次使用本仓库的构建流程时，在 GitHub 仓库的 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。将此版本 push 到 `main` 后，工作流会生成并部署静态文件。如果早于切换设置 push，可在 Actions 中手动运行一次 **Deploy GitHub Pages**。此后提交文章和附件并正常 push 即可更新博客，无需维护目录索引或提交 `dist/`。
