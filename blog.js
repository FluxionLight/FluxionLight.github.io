const blogView = document.getElementById("blog");
const archive = blogView.querySelector(".blog-archive");
const scene = archive.querySelector(".archive-scene");
const scrollport = archive.querySelector(".archive-scroll");
const shelf = document.getElementById("blog-shelf");
const flight = archive.querySelector(".archive-flight");
const breadcrumbs = document.getElementById("blog-path");
const feedback = document.getElementById("blog-feedback");
const reader = blogView.querySelector(".blog-reader");
const panel = reader.querySelector(".reader-scroll");
const backLink = document.getElementById("blog-back");
const article = document.getElementById("blog-article");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const index = new Map();
const rootFolder = { path: "", kind: "folder", folders: [], files: [] };
const folders = new Map([["", rootFolder]]);

const copy = {
    "zh-CN": {
        loading: "正在读取文章…",
        contents: "博客目录",
        parentFolder: "返回上一级",
        folder: "文件夹",
        article: "文档",
        missingFolder: "找不到这个文件夹。",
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
        loading: "Loading articles…",
        contents: "Blog contents",
        parentFolder: "Back to parent folder",
        folder: "Folder",
        article: "Document",
        missingFolder: "This folder could not be found.",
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
let renderedPath;
let renderedData;
let diagramModule;
let request;
let currentHash;
let blogActive = false;
let sceneAnimations = [];
let shelfArrival;
let shelfFrame;
let openAnimation;

function translate(key)
{
    return copy[document.documentElement.lang === "en" ? "en" : "zh-CN"][key];
}

function element(name, className, text)
{
    const node = document.createElement(name);
    if (className)
    {
        node.className = className;
    }
    if (text !== undefined)
    {
        node.textContent = text;
    }
    return node;
}

function articleURL(path)
{
    return "#blog/" + encodeURIComponent(path);
}

function folderURL(path)
{
    return path ? "#blog/folder/" + encodeURIComponent(path) : "#blog";
}

function parentPath(path)
{
    return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

function buildDirectory(manifest)
{
    for (const entry of manifest)
    {
        const note = { ...entry, kind: "article" };
        index.set(note.path, note);
        let parent = rootFolder;
        for (const name of note.path.split("/").slice(0, -1))
        {
            const path = parent.path ? parent.path + "/" + name : name;
            if (!folders.has(path))
            {
                const folder = { path, title: name, kind: "folder", folders: [], files: [] };
                folders.set(path, folder);
                parent.folders.push(folder);
            }
            parent = folders.get(path);
        }
        parent.files.push(note);
    }

    function inReadingOrder(folder)
    {
        return [...folder.files, ...folder.folders.flatMap(inReadingOrder)];
    }
    return inReadingOrder(rootFolder);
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
        entries = buildDirectory(await response.json());
        return entries;
    }).finally(() =>
    {
        manifestRequest = undefined;
    });
    return manifestRequest;
}

function renderPath(folder)
{
    const back = element("a", "blog-folder-back", translate("parentFolder"));
    back.href = folderURL(parentPath(folder.path));
    back.dataset.blogCopy = "parentFolder";
    const root = element("a", "", translate("contents"));
    root.href = "#blog";
    root.dataset.blogCopy = "contents";
    const trail = [back, root];
    let path = "";
    for (const name of folder.path.split("/").filter(Boolean))
    {
        path += (path ? "/" : "") + name;
        const separator = element("span", "blog-path-separator", "/");
        separator.setAttribute("aria-hidden", "true");
        const item = element(path === folder.path ? "span" : "a", "", name);
        if (path === folder.path)
        {
            item.setAttribute("aria-current", "page");
        }
        else
        {
            item.href = folderURL(path);
        }
        trail.push(separator, item);
    }
    breadcrumbs.hidden = !folder.path;
    breadcrumbs.replaceChildren(...trail);
    breadcrumbs.scrollLeft = 0;
}

function noteFilename(path)
{
    return path.split("/").at(-1).replace(/\.m(?:d|arkdown)$/i, "");
}

function createTile(entry, current = false)
{
    const label = entry.kind === "article" ? noteFilename(entry.path) : entry.title;
    const item = element("li", "archive-item");
    const link = element("a", "archive-tile");
    link.href = entry.kind === "folder" ? folderURL(entry.path) : articleURL(entry.path);
    link.title = label;
    link.dataset.kind = entry.kind;
    link.setAttribute("aria-label", translate(entry.kind) + " · " + label);
    if (current)
    {
        link.setAttribute("aria-current", "page");
    }

    const object = element("span", "archive-object");
    object.setAttribute("aria-hidden", "true");
    const projection = element("span", "archive-projection");
    const solid = element("span", "archive-solid");
    const cover = element("span", "cube-face cube-cover");
    if (entry.kind === "article")
    {
        const coverCopy = element("span", "cube-cover-copy");
        coverCopy.append(element("span", "cube-cover-title", entry.title));
        cover.append(coverCopy);
    }
    const spine = element("span", "cube-face cube-spine");
    const spineTitle = element("span", "cube-spine-title", label);
    spineTitle.style.setProperty("--spine-characters", Array.from(label).length + 1);
    spine.append(spineTitle);
    solid.append(
        element("span", "cube-face cube-back"),
        element("span", "cube-face cube-left"),
        element("span", "cube-face cube-bottom"),
        cover,
        spine,
        element("span", "cube-face cube-front"),
    );
    projection.append(solid);
    object.append(projection);
    link.append(object);
    item.append(link);
    return item;
}

function sizeShelf()
{
    scene.style.setProperty("--archive-width", document.documentElement.clientWidth + "px");
    const tiles = [...shelf.children];
    const pivot = shelf.querySelector(".archive-tile[aria-current]")?.parentElement;
    const spacing = tiles.length ? parseFloat(getComputedStyle(tiles[0]).width) : 0;
    const middle = (tiles.length - 1) / 2;
    const offset = pivot && middle * 2 * spacing <= scrollport.clientWidth / 3
        ? (middle - tiles.indexOf(pivot)) * spacing
        : 0;
    shelf.style.setProperty("--shelf-offset", offset + "px");
}

function positionShelf()
{
    const width = scrollport.clientWidth;
    const first = shelf.firstElementChild;
    if (!width || scrollport.hidden || !first)
    {
        return { items: [] };
    }

    const spacing = parseFloat(getComputedStyle(first).width);
    const start = first.offsetLeft + spacing / 2 - scrollport.scrollLeft;
    const radius = Math.min(width, Math.max(spacing * 3, spacing * shelf.children.length)) / 2;
    const depth = Math.min(width * .068, 49);
    const heightAt = (x) =>
    {
        const distance = Math.abs(x - width / 2) / radius;
        // Continue at the edge's slope so incoming files follow the same horizon.
        return depth * (distance <= 1 ? distance ** 2 : 2 * distance - 1);
    };
    const items = [];
    for (const [order, item] of [...shelf.children].entries())
    {
        const x = start + spacing * order;
        const y = heightAt(x);
        item.style.setProperty("--shelf-y", y + "px");
        if (x > -spacing * 2 && x < width + spacing * 2)
        {
            items.push({ item, x, y });
        }
    }
    return { width, heightAt, items };
}

function scheduleShelfPosition()
{
    shelfFrame ??= requestAnimationFrame(() =>
    {
        shelfFrame = undefined;
        positionShelf();
    });
}

function playScene(node, frames, timing)
{
    const animation = node.animate(frames, timing);
    sceneAnimations.push(animation);
    return animation;
}

function clearMotion()
{
    for (const animation of sceneAnimations)
    {
        animation.cancel();
    }
    sceneAnimations = [];
    shelfArrival = undefined;
    delete shelf.dataset.arriving;
    flight.replaceChildren();
    shelf.inert = false;
    shelf.querySelector("[data-in-flight]")?.removeAttribute("data-in-flight");
}

function animateShelf(pivot)
{
    const { width, heightAt, items } = positionShelf();
    if (reducedMotion.matches || !items.length)
    {
        return;
    }
    const center = items.find(({ item }) => item === pivot);
    const animations = items.filter(({ item }) => item !== pivot).map(({ item, x }) =>
    {
        const distance = center ? center.x - x : width * 1.12;
        const frames = Array.from({ length: 13 }, (_, step) =>
        {
            const offset = step / 12;
            const shift = distance * (1 - offset);
            return {
                offset,
                opacity: center ? Math.min(1, offset * 5) : 1,
                transform: `translate(${shift}px, ${heightAt(x + shift)}px)`,
            };
        });
        return playScene(item, frames, {
            duration: center ? 610 : 930,
            fill: "backwards",
            easing: "cubic-bezier(.23,.72,.24,1)",
        });
    });
    shelf.dataset.arriving = "";
    const arrival = Promise.allSettled(animations.map((animation) => animation.finished));
    shelfArrival = arrival;
    arrival.then(() =>
    {
        if (shelfArrival === arrival)
        {
            delete shelf.dataset.arriving;
        }
    });
}

async function animateSelection(source)
{
    if (reducedMotion.matches || !source?.isConnected || archive.hidden || scrollport.hidden)
    {
        return;
    }
    const from = source.getBoundingClientRect();
    const frame = scene.getBoundingClientRect();
    const x = from.left - frame.left;
    const y = from.top - frame.top;
    const turning = source.dataset.kind === "article";
    const dx = (frame.width - from.width) / 2 - x;
    const dy = (scrollport.clientHeight - from.height) / 2 - y;
    const clone = source.cloneNode(true);
    const object = clone.querySelector(".archive-object");
    const startPose = getComputedStyle(source.querySelector(".archive-object")).transform;
    Object.assign(clone.style, { left: x + "px", top: y + "px", width: from.width + "px", height: from.height + "px" });
    flight.append(clone);

    const { items } = positionShelf();
    const animations = items.filter(({ item }) => !item.contains(source)).map(({ item, y }, order) => playScene(item, [
        { opacity: 1, transform: `translateY(${y}px)` },
        { opacity: 0, transform: `translateY(${y + 108}px) scale(.96)` },
    ], { duration: 345, delay: Math.min(order * 27, 95), fill: "both", easing: "cubic-bezier(.55,.04,.95,.5)" }));

    source.setAttribute("data-in-flight", "");
    shelf.inert = true;
    animations.push(playScene(clone, [
        { transform: "none" },
        { transform: `translate(${dx * .52}px, ${dy * .5 - 48}px) scale(1.06)`, offset: .56 },
        { transform: `translate(${dx}px, ${dy}px) scale(${turning ? 1.14 : 1})` },
    ], { duration: turning ? 610 : 455, fill: "both", easing: "cubic-bezier(.25,.62,.22,1)" }));

    const turnTiming = { duration: turning ? 720 : 455, fill: "both", easing: "cubic-bezier(.28,.65,.24,1)" };
    animations.push(playScene(object, [
        { transform: startPose },
        { transform: turning ? "translateY(-.85rem)" : "translateY(-.45rem)" },
    ], turnTiming));
    if (turning)
    {
        const spinTiming = { ...turnTiming, duration: 585 };
        const projection = object.querySelector(".archive-projection");
        const cabinetView = getComputedStyle(projection);
        animations.push(playScene(projection, [
            { transform: cabinetView.transform },
            { transform: cabinetView.transform, offset: .22 },
            { transform: cabinetView.getPropertyValue("--reading-projection") },
        ], spinTiming));
        // The stored spine is up. A single turn puts it on the left and faces the cover forward.
        animations.push(playScene(object.querySelector(".archive-solid"), [
            { transform: "rotate3d(1, 1, 1, 0deg)" },
            { transform: "rotate3d(1, 1, 1, -120deg)" },
        ], spinTiming));
        animations.push(playScene(object.querySelector(".cube-cover-title"), [
            { opacity: 0 }, { opacity: 0, offset: .55 }, { opacity: 1 },
        ], spinTiming));
    }

    await Promise.all(animations.map((animation) => animation.finished.catch(() => {})));
}

function showFolder(folder, { selection, focus, restore } = {})
{
    const children = [...folder.folders, ...folder.files];
    const items = children.map((entry) => createTile(entry));
    let pivot;
    if (folder.path)
    {
        pivot = createTile(folder, true);
        items.splice(Math.ceil(items.length / 2), 0, pivot);
    }

    renderPath(folder);
    archive.hidden = false;
    reader.hidden = true;
    scrollport.hidden = false;
    feedback.hidden = true;
    shelf.replaceChildren(...items);
    sizeShelf();
    scrollport.scrollLeft = pivot ? pivot.offsetLeft + pivot.offsetWidth / 2 - scrollport.clientWidth / 2 : 0;
    if (focus)
    {
        const previous = restore && [...shelf.querySelectorAll("a")].find((link) => link.hash === articleURL(restore));
        const target = previous ?? pivot?.firstElementChild ?? shelf.querySelector("a");
        target?.focus({ preventScroll: true });
        if (previous)
        {
            previous.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
    }
    animateShelf(selection ? pivot : undefined);
}

function showStatus(key, { retry = false, folder = rootFolder } = {})
{
    reader.hidden = true;
    archive.hidden = false;
    scrollport.hidden = true;
    renderPath(folder);
    feedback.hidden = false;
    const paragraph = element("p", "blog-status", translate(key));
    paragraph.dataset.blogCopy = key;
    feedback.replaceChildren(paragraph);
    if (retry)
    {
        const button = element("button", "action", translate("retry"));
        button.type = "button";
        button.dataset.blogCopy = "retry";
        button.addEventListener("click", () => openRoute({ retry: true }));
        feedback.append(button);
    }
    if (entries?.length && key !== "loading")
    {
        const navigation = element("a", "action", translate("contents"));
        navigation.href = folderURL(folder.path);
        navigation.dataset.blogCopy = "contents";
        feedback.append(navigation);
    }
}


function showArticle(entry, data, focus)
{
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
            link.append(caption, element("strong", "", noteFilename(neighbor.path)));
            pageLinks.append(link);
        }
    }
    article.replaceChildren(header, content, pageLinks);
    backLink.href = folderURL(parentPath(entry.path));
    reader.hidden = false;
    archive.hidden = true;
    panel.scrollTop = 0;
    if (focus)
    {
        heading.focus({ preventScroll: true });
    }

    openAnimation?.cancel();
    if (!reducedMotion.matches)
    {
        openAnimation = reader.animate([
            { opacity: 0, transform: "translateY(.85rem) scale(.95)", clipPath: "inset(0 20%)" },
            { opacity: 1, transform: "none", clipPath: "inset(0 0)" },
        ], { duration: 415, easing: "cubic-bezier(.2,.7,.2,1)" });
    }

    renderVisuals(content);
}


function diagramLink(label, from)
{
    const [name, fragment] = label.replace(/^\[\[|\]\]$/g, "").split("#");
    const normalized = name?.trim().toLowerCase();
    const target = index.get(name) ?? entries.find((entry) =>
        [entry.title, ...entry.aliases, noteFilename(entry.path)]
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

function parseRoute(hash)
{
    const [target, query] = hash.slice(6).split("?", 2);
    const folder = !target || target.startsWith("folder/");
    const encoded = folder && target ? target.slice(7) : target;
    let path;
    try { path = decodeURIComponent(encoded); }
    catch { path = encoded; }
    return { folder, path, anchor: new URLSearchParams(query).get("anchor") };
}

export async function openRoute({ entrance = false, selection, retry = false } = {})
{
    if (entrance)
    {
        blogActive = true;
    }
    const hash = location.hash;
    if (!blogActive || blogView.hidden || (hash !== "#blog" && !hash.startsWith("#blog/")) ||
        (hash === currentHash && !entrance && !retry))
    {
        return;
    }

    currentHash = hash;
    request?.abort();
    clearMotion();
    const controller = new AbortController();
    request = controller;
    const route = parseRoute(hash);
    const focus = Boolean(selection) || (!entrance && blogView.contains(document.activeElement));
    const restore = !reader.hidden ? renderedPath : undefined;
    blogView.setAttribute("aria-busy", "true");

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
        if (route.folder)
        {
            const folder = folders.get(route.path);
            if (!folder)
            {
                showStatus("missingFolder", { folder: folders.get(parentPath(route.path)) });
                return;
            }
            await animateSelection(selection);
            if (!controller.signal.aborted)
            {
                clearMotion();
                showFolder(folder, { selection, focus, restore });
            }
            return;
        }

        const entry = index.get(route.path);
        if (!entry)
        {
            showStatus("missing", { folder: folders.get(parentPath(route.path)) });
            return;
        }
        if (renderedPath === entry.path && !reader.hidden)
        {
            scrollToAnchor(route.anchor, renderedData);
            return;
        }
        const [data] = await Promise.all([
            fetch(entry.src, { signal: controller.signal }).then((response) =>
            {
                if (!response.ok)
                {
                    throw new Error("Could not fetch article");
                }
                return response.json();
            }),
            animateSelection(selection),
        ]);
        if (!controller.signal.aborted)
        {
            clearMotion();
            renderedData = data;
            showArticle(entry, data, focus);
            scrollToAnchor(route.anchor, data);
        }
    }
    catch (error)
    {
        if (!controller.signal.aborted)
        {
            clearMotion();
            showStatus("error", { retry: true, folder: folders.get(parentPath(route.path)) });
        }
    }
    finally
    {
        if (request === controller)
        {
            blogView.removeAttribute("aria-busy");
        }
    }
}

shelf.addEventListener("click", (event) =>
{
    const selection = event.target.closest("a[href]");
    if (!selection || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    {
        return;
    }
    event.preventDefault();
    if (selection.hash !== currentHash)
    {
        history.pushState(null, "", selection.hash);
        openRoute({ selection });
    }
});

document.addEventListener("wheel", (event) =>
{
    if (!blogActive || archive.hidden || scrollport.hidden || event.defaultPrevented || !event.cancelable ||
        event.ctrlKey || event.shiftKey || event.altKey || event.metaKey)
    {
        return;
    }

    // Wheel events can keep their first target across a gesture. Hit-test the current cursor.
    const face = document.elementFromPoint(event.clientX, event.clientY)?.closest(".cube-face");
    if (!face || !scrollport.contains(face))
    {
        return;
    }

    event.preventDefault();
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scrollport.clientWidth : 1;
    scrollport.scrollLeft += delta * unit;
}, { passive: false });

scrollport.addEventListener("scroll", scheduleShelfPosition, { passive: true });
new ResizeObserver(() =>
{
    if (scene.style.getPropertyValue("--archive-width") !== document.documentElement.clientWidth + "px")
    {
        sizeShelf();
        scheduleShelfPosition();
    }
}).observe(document.documentElement);

document.addEventListener("site-language", () =>
{
    for (const node of blogView.querySelectorAll("[data-blog-copy]"))
    {
        node.textContent = translate(node.dataset.blogCopy);
    }
    for (const link of shelf.querySelectorAll(".archive-tile"))
    {
        link.setAttribute("aria-label", translate(link.dataset.kind) + " · " + link.title);
    }
    article.querySelector(".article-pagination")?.setAttribute("aria-label", translate("articleNavigation"));
});

document.addEventListener("site-blog", () => openRoute());
document.addEventListener("site-blog-leave", () =>
{
    blogActive = false;
    currentHash = undefined;
    request?.abort();
    clearMotion();
    openAnimation?.cancel();
    showStatus("loading");
    breadcrumbs.hidden = true;
});
window.addEventListener("hashchange", () => openRoute());
