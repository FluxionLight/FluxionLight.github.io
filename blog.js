const catalog = document.getElementById("blog-tree");
const panel = document.querySelector(".reader-scroll");
const article = document.getElementById("blog-article");
const directoryToggle = document.getElementById("blog-catalog-toggle");
const narrow = matchMedia("(max-width: 47rem)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const index = new Map();
const rowByPath = new Map();
const copy = {
    "zh-CN": {
        loading: "正在读取文章…",
        empty: "无博文",
        missing: "找不到这篇文章。可以从目录选择其他文章。",
        error: "文章暂时无法加载。",
        retry: "重试",
        articleNavigation: "文章导航",
        previous: "上一篇",
        next: "下一篇",
        noMatches: "没有匹配的文章",
        diagramError: "无法绘制此图，下面显示原始 Mermaid 代码。",
    },
    en: {
        loading: "Loading article…",
        empty: "No posts",
        missing: "This article could not be found. Choose another from the contents.",
        error: "The article could not be loaded.",
        retry: "Retry",
        articleNavigation: "Article navigation",
        previous: "Previous",
        next: "Next",
        noMatches: "No matching articles",
        diagramError: "This diagram could not be drawn. The Mermaid source is shown below.",
    },
};

let entries;
let manifestRequest;
let activePath;
let renderedPath;
let currentStatus;
let request;
let openAnimation;
let diagramModule;

function translate(key)
{
    return copy[document.documentElement.lang === "en" ? "en" : "zh-CN"][key];
}

function element(name, className, text)
{
    const node = document.createElement(name);
    node.className = className;
    if (text !== undefined)
    {
        node.textContent = text;
    }
    return node;
}

function articleURL(path, anchor = "")
{
    return "#blog/" + encodeURIComponent(path) + (anchor ? "?anchor=" + encodeURIComponent(anchor) : "");
}

function buildTree(items)
{
    const root = { folders: new Map(), files: [] };
    for (const item of items)
    {
        const folders = item.path.split("/").slice(0, -1);
        let parent = root;
        for (const name of folders)
        {
            if (!parent.folders.has(name))
            {
                parent.folders.set(name, { folders: new Map(), files: [] });
            }
            parent = parent.folders.get(name);
        }
        parent.files.push(item);
    }
    return root;
}

function renderTree(folder)
{
    const tree = element("ul", "catalog-branch");
    for (const entry of folder.files)
    {
        const file = element("li", "catalog-file");
        const link = element("a", "catalog-row");
        link.href = articleURL(entry.path);
        link.append(element("span", "catalog-icon note-icon"), element("span", "catalog-label", entry.title));
        rowByPath.set(entry.path, link);
        file.append(link);
        tree.append(file);
    }
    for (const [name, children] of folder.folders)
    {
        const branch = element("li", "catalog-folder");
        const details = element("details", "catalog-details");
        const summary = element("summary", "catalog-row");
        summary.append(element("span", "catalog-icon folder-icon"), element("span", "catalog-label", name));
        details.append(summary, renderTree(children));
        branch.append(details);
        tree.append(branch);
    }
    return tree;
}

async function loadIndex()
{
    if (entries)
    {
        return entries;
    }
    manifestRequest ??= fetch("blog-index.json", { cache: "no-cache" }).then(async (response) =>
    {
        if (response.status === 404)
        {
            return [];
        }
        if (!response.ok)
        {
            throw new Error("Could not fetch blog index");
        }
        const manifest = await response.json();
        for (const entry of manifest)
        {
            index.set(entry.path, entry);
        }
        catalog.replaceChildren(renderTree(buildTree(manifest)));
        entries = [...rowByPath.keys()].map((path) => index.get(path));
        return entries;
    }).finally(() =>
    {
        manifestRequest = undefined;
    });
    return manifestRequest;
}

function setDirectory(open)
{
    directoryToggle.setAttribute("aria-expanded", String(!narrow.matches || open));
    catalog.classList.toggle("catalog-collapsed", narrow.matches && !open);
}

directoryToggle.addEventListener("click", () => setDirectory(catalog.classList.contains("catalog-collapsed")));
narrow.addEventListener("change", () => setDirectory(true));

function selectRow(path)
{
    catalog.querySelector("[aria-current]")?.removeAttribute("aria-current");
    const row = rowByPath.get(path);
    if (!row)
    {
        return;
    }
    let parent = row.closest("details");
    while (parent)
    {
        parent.open = true;
        parent = parent.parentElement.closest("details");
    }
    row.setAttribute("aria-current", "page");
    const position = row.getBoundingClientRect();
    const viewport = catalog.getBoundingClientRect();
    if (position.top < viewport.top || position.bottom > viewport.bottom)
    {
        catalog.scrollBy({
            top: (position.top + position.bottom - viewport.top - viewport.bottom) / 2,
            behavior: reducedMotion.matches ? "instant" : "smooth",
        });
    }
}

catalog.addEventListener("click", (event) =>
{
    if (narrow.matches && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey &&
        event.target.closest("a"))
    {
        setDirectory(false);
        directoryToggle.focus({ preventScroll: true });
    }
});

function showStatus(key, retry = false)
{
    currentStatus = key;
    renderedPath = undefined;
    const paragraph = element("p", "blog-status", translate(key));
    paragraph.dataset.blogCopy = key;
    article.replaceChildren(paragraph);
    article.removeAttribute("lang");
    if (retry)
    {
        const button = element("button", "action", translate("retry"));
        button.type = "button";
        button.dataset.blogCopy = "retry";
        button.addEventListener("click", () => openRoute());
        article.append(button);
    }
}

function showArticle(entry, data, direction, anchor)
{
    currentStatus = undefined;
    renderedPath = entry.path;
    if (data.lang)
    {
        article.lang = data.lang;
    }
    else
    {
        article.removeAttribute("lang");
    }
    const header = element("header", "article-heading");
    const directories = entry.path.split("/").slice(0, -1);
    if (directories.length)
    {
        header.append(element("p", "article-path", directories.join(" / ")));
    }
    const heading = element("h3", "article-title", entry.title);
    heading.tabIndex = -1;
    header.append(heading);
    if (data.date)
    {
        const date = element("time", "article-date", data.date);
        date.dateTime = data.date;
        header.append(date);
    }
    const content = element("div", "markdown-body");
    content.innerHTML = data.html;
    const first = content.querySelector(":scope > .note-tags + h1, :scope > h1");
    if (first?.textContent.trim() === entry.title)
    {
        heading.id = first.id;
        first.remove();
    }

    const pageLinks = element("nav", "article-pagination");
    pageLinks.setAttribute("aria-label", translate("articleNavigation"));
    const position = entries.indexOf(entry);
    for (const [offset, label] of [[-1, "previous"], [1, "next"]])
    {
        const neighbor = entries[position + offset];
        if (neighbor)
        {
            const link = element("a", "article-neighbor");
            link.href = articleURL(neighbor.path);
            const caption = element("span", "article-neighbor-label", translate(label));
            caption.dataset.blogCopy = label;
            link.append(caption, element("strong", "", neighbor.title));
            pageLinks.append(link);
        }
    }
    article.replaceChildren(header, content, pageLinks);
    panel.scrollTop = 0;
    if (narrow.matches && catalog.classList.contains("catalog-collapsed"))
    {
        heading.focus({ preventScroll: true });
    }
    if (narrow.matches && !anchor && panel.getBoundingClientRect().top < 0)
    {
        panel.scrollIntoView({ block: "start", behavior: "instant" });
    }
    openAnimation?.cancel();
    if (!reducedMotion.matches)
    {
        openAnimation = article.animate([
            { opacity: 0, transform: `translateY(${direction * 14}px)`, filter: "blur(4px)" },
            { opacity: 1, transform: "translateY(0)", filter: "blur(0)" },
        ], { duration: 380, easing: "cubic-bezier(.2,.7,.2,1)" });
    }

    renderVisuals(content);
}

function diagramLink(label, from)
{
    const [name, fragment] = label.replace(/^\[\[|\]\]$/g, "").split("#");
    const normalized = name?.trim().toLowerCase();
    const target = index.get(name) ?? entries.find((entry) =>
        [entry.title, ...entry.aliases, entry.path.split("/").at(-1).replace(/\.m(?:d|arkdown)$/i, "")]
            .some((candidate) => candidate.toLowerCase() === normalized));
    if (target)
    {
        return articleURL(target.path, fragment || "");
    }
    return !name && fragment ? articleURL(from, fragment) : "";
}

function renderVisuals(content)
{
    if (!content.querySelector("[data-blog-fence='mermaid'], [data-canvas]"))
    {
        return;
    }
    diagramModule ??= import("./blog-vendor/blog-diagrams.js").catch((error) =>
    {
        diagramModule = undefined;
        throw error;
    });
    diagramModule.then(({ renderVisuals }) =>
    {
        if (content.isConnected)
        {
            renderVisuals(content, diagramLink, () => translate("diagramError"));
        }
    }).catch(() =>
    {
        for (const block of content.querySelectorAll("[data-blog-fence='mermaid'], [data-canvas]"))
        {
            block.before(element("p", "embed-empty", translate("diagramError")));
        }
    });
}

function scrollToAnchor(anchor, data)
{
    if (!anchor)
    {
        return;
    }
    const id = data?.headings.find((heading) => heading.label === anchor)?.id ?? anchor;
    const destination = [...article.querySelectorAll("[id]")].find((element) => element.id === id);
    if (destination)
    {
        requestAnimationFrame(() => destination.scrollIntoView({ block: "start" }));
    }
}

let renderedData;
async function openRoute()
{
    const hash = location.hash;
    if (hash !== "#blog" && !hash.startsWith("#blog/"))
    {
        request?.abort();
        return;
    }
    const pathPart = hash.slice(6);
    const separator = pathPart.indexOf("?");
    const anchor = separator === -1 ? "" : new URLSearchParams(pathPart.slice(separator + 1)).get("anchor");
    const encodedPath = separator === -1 ? pathPart : pathPart.slice(0, separator);
    request?.abort();
    const controller = new AbortController();
    request = controller;
    try
    {
        const notes = await loadIndex();
        if (controller.signal.aborted)
        {
            return;
        }
        if (!notes.length)
        {
            showStatus("empty");
            return;
        }
        let requestedPath;
        try { requestedPath = decodeURIComponent(encodedPath); }
        catch { requestedPath = encodedPath; }
        const entry = requestedPath ? index.get(requestedPath) : notes[0];
        if (!entry)
        {
            selectRow("");
            showStatus("missing");
            return;
        }
        const direction = notes.indexOf(entry) < notes.indexOf(index.get(activePath)) ? -1 : 1;
        activePath = entry.path;
        selectRow(activePath);
        if (renderedPath === activePath && !currentStatus)
        {
            scrollToAnchor(anchor, renderedData);
            return;
        }
        article.setAttribute("aria-busy", "true");
        const response = await fetch(entry.src, { signal: controller.signal });
        if (!response.ok)
        {
            throw new Error("Could not fetch article");
        }
        const data = await response.json();
        if (controller.signal.aborted)
        {
            return;
        }
        renderedData = data;
        showArticle(entry, data, direction, anchor);
        scrollToAnchor(anchor, data);
    }
    catch (error)
    {
        if (!controller.signal.aborted)
        {
            showStatus("error", true);
        }
    }
    finally
    {
        if (request === controller)
        {
            article.removeAttribute("aria-busy");
        }
    }
}

document.addEventListener("site-language", () =>
{
    for (const node of article.querySelectorAll("[data-blog-copy]"))
    {
        node.textContent = translate(node.dataset.blogCopy);
    }
    article.querySelector(".article-pagination")?.setAttribute("aria-label", translate("articleNavigation"));
});
document.addEventListener("site-blog", openRoute);
window.addEventListener("hashchange", openRoute);
openRoute();
