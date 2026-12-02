import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import createDOMPurify from "dompurify";
import { parseDocument } from "yaml";
import { parseMarkdown, renderMath } from "./markdown.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "dist");
const vault = join(root, "blog");
const { window } = new JSDOM("");
const { document } = window;
const purify = createDOMPurify(window);
const collator = new Intl.Collator("zh-Hans-u-co-pinyin", { numeric: true });
const noteExtension = /\.(?:md|markdown)$/i;
const assetExtension = /\.(?:apng|avif|bmp|gif|ico|jpe?g|png|svg|webp|mp3|m4a|aac|flac|ogg|oga|opus|wav|webm|mp4|m4v|mov|pdf|canvas|zip|csv|txt|json|epub|docx?|xlsx?|pptx?)$/i;
const images = /\.(?:apng|avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i;
const videos = /\.(?:webm|mp4|m4v|mov)$/i;
const audio = /\.(?:mp3|m4a|aac|flac|ogg|oga|opus|wav)$/i;
const notes = new Map();
const assets = new Set();
const fileNames = new Map();
const sourceTag = /^#([\p{Letter}\p{Number}_-]+(?:\/[\p{Letter}\p{Number}_-]+)*)$/u;

function tag(name, attributes = {}, text)
{
    const element = document.createElement(name);
    for (const [attribute, value] of Object.entries(attributes))
    {
        element.setAttribute(attribute, value);
    }
    if (text !== undefined)
    {
        element.textContent = text;
    }
    return element;
}

function slug(text)
{
    return text.normalize("NFC").toLowerCase().trim()
        .replace(/[^\p{Letter}\p{Number}\p{Mark}_\s-]+/gu, "").replace(/\s+/g, "-");
}

function decode(text)
{
    try { return decodeURIComponent(text); }
    catch { return text; }
}

function appendIndex(name, path)
{
    const key = name.normalize("NFC").toLowerCase();
    const candidates = fileNames.get(key) ?? [];
    if (!candidates.includes(path))
    {
        candidates.push(path);
        fileNames.set(key, candidates);
    }
}

function sanitize(html)
{
    return purify.sanitize(html, {
        ADD_TAGS: ["iframe"],
        ADD_ATTR: ["align", "allowfullscreen", "controls", "style"],
        FORBID_TAGS: ["base", "form", "style", "script", "link", "textarea", "button", "select", "object", "embed"],
        FORBID_ATTR: ["autoplay", "srcdoc", "srcset", "ping"],
        ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|obsidian):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
    });
}

function fragment(html)
{
    const template = tag("template");
    template.innerHTML = html;
    return template.content;
}

function splitNote(source, path)
{
    const content = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const yaml = /^---[ \t]*\n([\s\S]*?)^---[ \t]*(?:\n|$)/m.exec(content);
    if (yaml?.index !== 0)
    {
        return { content, properties: {} };
    }
    const parsed = parseDocument(yaml[1], { prettyErrors: false });
    try
    {
        if (parsed.errors.length)
        {
            throw new Error(parsed.errors[0].message);
        }
        const properties = parsed.toJS();
        return { content: content.slice(yaml[0].length), properties: properties ?? {} };
    }
    catch (error)
    {
        console.warn(`${path}: ${error.message}`);
        return { content: content.slice(yaml[0].length), properties: {} };
    }
}

async function scan(directory = "")
{
    let children;
    try
    {
        children = await readdir(join(vault, directory), { withFileTypes: true });
    }
    catch (error)
    {
        if (!directory && error.code === "ENOENT")
        {
            return;
        }
        throw error;
    }
    for (const entry of children.sort((a, b) => collator.compare(a.name, b.name)))
    {
        if (entry.name.startsWith("."))
        {
            continue;
        }
        const path = posix.join(directory, entry.name);
        if (entry.isDirectory())
        {
            await scan(path);
        }
        else if (entry.isFile() && noteExtension.test(path))
        {
            const { content, properties } = splitNote(await readFile(join(vault, path), "utf8"), path);
            const body = fragment(sanitize(parseMarkdown(content)));
            const stem = posix.basename(path).replace(noteExtension, "");
            const title = [properties.title, body.querySelector("h1")?.textContent, stem]
                .find((value) => typeof value === "string" && value.trim()).trim();
            notes.set(path, { path, body, title, properties, headings: [], anchors: new Map() });
            appendIndex(stem, path);
            appendIndex(posix.basename(path), path);
            const aliases = properties.aliases ?? properties.alias ?? [];
            for (const alias of [aliases].flat().filter((value) => typeof value === "string"))
            {
                appendIndex(alias, path);
            }
        }
        else if (entry.isFile() && assetExtension.test(path))
        {
            assets.add(path);
            appendIndex(posix.basename(path), path);
        }
    }
}

function indexNote(note)
{
    const headingStack = [];
    for (const heading of note.body.querySelectorAll("h1,h2,h3,h4,h5,h6"))
    {
        const level = Number(heading.tagName[1]);
        while (headingStack.at(-1)?.level >= level)
        {
            headingStack.pop();
        }
        const label = (heading.textContent || heading.querySelector("img")?.alt || "").trim();
        const item = { label, level, id: `heading-${note.headings.length + 1}` };
        headingStack.push(item);
        heading.id = item.id;
        note.headings.push({ ...item, chain: headingStack.map((part) => slug(part.label)) });
    }

    for (const element of note.body.querySelectorAll("p, li"))
    {
        const last = element.lastChild;
        if (last?.nodeType !== 3)
        {
            continue;
        }
        const block = /(?:^|\s)\^([\w-]+)\s*$/.exec(last.textContent);
        if (!block)
        {
            continue;
        }
        last.textContent = last.textContent.slice(0, block.index);
        let anchorTarget = element;
        if (element.tagName === "P" && !element.textContent.trim() && !element.children.length)
        {
            anchorTarget = element.previousElementSibling ?? element;
            if (anchorTarget !== element)
            {
                element.remove();
            }
        }
        else if (element.parentElement?.tagName === "LI" && element === element.parentElement.firstElementChild)
        {
            anchorTarget = element.parentElement;
        }
        const id = "block-" + block[1];
        if (!anchorTarget.id)
        {
            anchorTarget.id = id;
        }
        note.anchors.set("^" + block[1], anchorTarget.id);
    }
    for (const element of note.body.querySelectorAll("[id]"))
    {
        note.anchors.set(element.id, element.id);
    }
    note.searchText = note.body.textContent.normalize("NFC").toLowerCase();
}

function findFile(target, source, wiki)
{
    if (!target)
    {
        return source;
    }
    const clean = target.replace(/^\//, "");
    const relative = posix.normalize(posix.join(posix.dirname(source), clean));
    const absolute = posix.normalize(clean);
    const candidates = target.startsWith("/") || (wiki && clean.includes("/") && !clean.startsWith("."))
        ? [absolute, relative] : [relative, absolute];
    for (const path of candidates)
    {
        for (const name of [path, path + ".md", path + ".markdown"])
        {
            if (notes.has(name) || assets.has(name))
            {
                return name;
            }
        }
    }
    if (!wiki && clean.startsWith("."))
    {
        return undefined;
    }
    const matches = fileNames.get(clean.normalize("NFC").toLowerCase());
    return matches?.find((path) => posix.dirname(path) === posix.dirname(source)) ?? matches?.[0];
}

function findAnchor(note, target)
{
    if (!target)
    {
        return "";
    }
    if (note.anchors.has(target))
    {
        return note.anchors.get(target);
    }
    const trail = target.split("#").filter(Boolean).map(slug);
    if (!trail.length || !trail.at(-1))
    {
        return "";
    }
    return note.headings.find(({ chain }) => trail.every((part, index) => part === chain.at(index - trail.length)))?.id ?? "";
}

function resolve(target, source, wiki = false)
{
    const [filename, ...anchors] = target.trim().split("#").map(decode);
    const anchor = anchors.join("#");
    if (wiki && !filename && /^[#^]/.test(anchor))
    {
        for (const note of notes.values())
        {
            const id = findAnchor(note, anchor.replace(/^#+/, ""));
            if (id)
            {
                return { path: note.path, id, note };
            }
        }
    }
    const path = findFile(filename, source, wiki);
    if (!path)
    {
        return null;
    }
    const note = notes.get(path);
    return { path, note, fragment: anchor, id: note ? findAnchor(note, anchor) : "" };
}

function noteLink(path, anchor = "")
{
    return "#blog/" + encodeURIComponent(path) + (anchor ? "?anchor=" + encodeURIComponent(anchor) : "");
}

function assetLink(path, anchor = "")
{
    return "blog-assets/" + path.split("/").map(encodeURIComponent).join("/") +
        (anchor ? "#" + encodeURI(anchor) : "");
}

function makeLink(element, reference, target, host, scope)
{
    if (reference?.note)
    {
        if (reference.path === host && scope && reference.id && element.closest(".footnotes, .footnote-ref"))
        {
            element.setAttribute("href", "#" + scope + reference.id);
            return;
        }
        element.setAttribute("href", noteLink(reference.path, reference.id));
    }
    else if (reference)
    {
        element.setAttribute("href", assetLink(reference.path, reference.fragment));
    }
    else
    {
        element.removeAttribute("href");
        element.setAttribute("class", "missing-note");
        element.setAttribute("title", target);
    }
}

function addSize(image, size)
{
    const dimensions = /^(\d+)(?:x(\d+))?$/i.exec(size);
    if (dimensions)
    {
        image.setAttribute("width", dimensions[1]);
        if (dimensions[2])
        {
            image.setAttribute("height", dimensions[2]);
        }
    }
}

function formatCallouts(content)
{
    for (const quote of [...content.querySelectorAll("blockquote")].reverse())
    {
        const first = quote.firstElementChild;
        if (first?.tagName !== "P")
        {
            continue;
        }
        const [line, ...rest] = first.innerHTML.split("\n");
        const match = /^\[!([\w-]+)\]([+-]?)[ \t]*(.*)$/i.exec(line.replace(/<br>$/, ""));
        if (!match)
        {
            continue;
        }
        const [, type, folding, title] = match;
        const callout = tag(folding ? "details" : "aside", { class: "callout", "data-callout": type.toLowerCase() });
        const header = tag(folding ? "summary" : "p", { class: "callout-title" });
        header.innerHTML = title || type[0].toUpperCase() + type.slice(1);
        callout.append(header);
        if (folding === "+")
        {
            callout.open = true;
        }
        first.innerHTML = rest.join("\n");
        if (!first.innerHTML.trim())
        {
            first.remove();
        }
        if (quote.id)
        {
            callout.id = quote.id;
        }
        callout.append(...quote.childNodes);
        quote.replaceWith(callout);
    }
}

function formatTasksAndHighlights(content)
{
    for (const item of content.querySelectorAll("li"))
    {
        const start = item.firstElementChild?.tagName === "P" ? item.firstElementChild : item;
        const firstText = start.firstChild;
        const match = firstText?.nodeType === 3 && /^\[([^\]\n])\]\s+/.exec(firstText.textContent);
        if (match)
        {
            const input = tag("input", { type: "checkbox", disabled: "" });
            input.checked = match[1] !== " ";
            input.toggleAttribute("checked", input.checked);
            firstText.textContent = firstText.textContent.slice(match[0].length);
            start.prepend(input, " ");
            item.classList.add("task-item");
        }
    }
    const colors = new Map([["🔴", "red"], ["🟠", "orange"], ["🟡", "yellow"], ["🟢", "green"], ["🔵", "blue"], ["🟣", "purple"]]);
    for (const mark of content.querySelectorAll("mark"))
    {
        const first = mark.firstChild;
        const symbol = first?.nodeType === 3 && [...first.textContent][0];
        if (colors.has(symbol))
        {
            first.textContent = first.textContent.slice(symbol.length);
            mark.dataset.color = colors.get(symbol);
        }
    }
}

const supportedPlayers = new Set(["www.youtube.com", "www.youtube-nocookie.com", "platform.twitter.com"]);

function mediaPlayer(src)
{
    if (!/^https?:\/\//i.test(src))
    {
        return null;
    }
    const url = URL.parse(src);
    if (!url)
    {
        return null;
    }
    const host = url.hostname.replace(/^(www|m)\./, "");
    const sections = url.pathname.split("/").filter(Boolean);
    if (host === "youtube.com" || host === "youtu.be" || host === "youtube-nocookie.com")
    {
        const videoId = url.searchParams.get("v") ??
            (host === "youtu.be" ? sections[0] : ["shorts", "embed", "live"].includes(sections[0]) ? sections[1] : "");
        if (/^[\w-]{11}$/.test(videoId))
        {
            return { url: "https://www.youtube-nocookie.com/embed/" + videoId, title: "YouTube", style: "video" };
        }
    }
    if (host === "twitter.com" || host === "x.com")
    {
        const post = sections[sections.indexOf("status") + 1];
        if (sections.includes("status") && /^\d+$/.test(post))
        {
            return {
                url: "https://platform.twitter.com/embed/Tweet.html?id=" + post,
                title: "X / Twitter",
                style: "post",
            };
        }
    }
    return null;
}

function formatFrames(content, source)
{
    for (const frame of content.querySelectorAll("iframe"))
    {
        const url = frame.getAttribute("src")?.trim();
        const parsed = url && /^https?:\/\//i.test(url) ? URL.parse(url) : null;
        if (!parsed)
        {
            frame.remove();
            continue;
        }
        const permissions = supportedPlayers.has(parsed.hostname)
            ? "allow-scripts allow-presentation allow-same-origin" : "allow-scripts allow-presentation";
        frame.setAttribute("sandbox", permissions);
        frame.setAttribute("loading", "lazy");
        frame.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
        frame.removeAttribute("allow");
        frame.title ||= "Embedded webpage";
    }
    for (const element of content.querySelectorAll("img, audio[src], video[src], source[src]"))
    {
        const original = element.getAttribute("src") ?? "";
        const [path, size] = original.split(/(?:\||%7C)/i);
        const player = element.tagName === "IMG" && mediaPlayer(path);
        if (player)
        {
            const figure = tag("figure", { class: "web-embed web-embed-" + player.style });
            figure.append(tag("iframe", {
                src: player.url,
                title: element.alt || player.title,
                loading: "lazy",
                sandbox: "allow-scripts allow-presentation allow-same-origin",
                referrerpolicy: "strict-origin-when-cross-origin",
                allowfullscreen: "",
            }), tag("a", { href: path }, player.title));
            attachBlock(element, figure);
            continue;
        }
        if (!/^(?:https?:)?\/\//i.test(path))
        {
            const reference = resolve(path, source);
            if (reference && !reference.note)
            {
                element.setAttribute("src", assetLink(reference.path, reference.fragment));
            }
            else
            {
                element.removeAttribute("src");
            }
        }
        else if (size)
        {
            element.setAttribute("src", path);
        }
        if (element.tagName === "IMG")
        {
            const [alt, altSize] = element.alt.split("|");
            const legacySize = /^\d+(?:x\d+)?$/i.test(alt) && !altSize ? alt : "";
            element.alt = legacySize ? "" : alt;
            element.setAttribute("loading", "lazy");
            addSize(element, size || altSize || legacySize);
        }
    }
}

function formatSearch(block)
{
    const query = block.textContent.trim();
    const terms = query.toLowerCase().match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
    const matches = terms.length ? [...notes.values()].filter((note) => terms.every((word) =>
    {
        const token = word.replace(/"/g, "");
        const negative = token.startsWith("-");
        const [term, ...parts] = (negative ? token.slice(1) : token).split(":");
        const value = parts.join(":");
        const expectedTag = value.startsWith("#") ? value : "#" + value;
        const exists = term === "path" ? note.path.toLowerCase().includes(value)
            : term === "file" ? posix.basename(note.path).toLowerCase().includes(value)
            : term === "tag" && sourceTag.test(expectedTag)
                ? [note.properties.tags ?? []].flat().some((entry) => "#" + String(entry).replace(/^#/, "").toLowerCase() === expectedTag)
                    || note.searchText.includes(expectedTag)
                : `${note.title.toLowerCase()} ${note.searchText}`.includes(negative ? token.slice(1) : token);
        return negative ? !exists : exists;
    })) : [];
    const list = tag("ul", { class: "embedded-search" });
    for (const note of matches)
    {
        const item = tag("li");
        item.append(tag("a", { href: noteLink(note.path) }, note.title));
        list.append(item);
    }
    block.replaceWith(matches.length ? list : tag("p", { class: "embed-empty", "data-blog-copy": "noMatches" }, "没有匹配的文章"));
}

function formatTags(content, note)
{
    const properties = [note.properties.tags ?? []].flat().filter((value) => typeof value === "string");
    if (!properties.length)
    {
        return;
    }
    const tags = tag("ul", { class: "note-tags", "aria-label": "Tags" });
    for (const name of properties)
    {
        tags.append(tag("li", {}, "#" + name.replace(/^#/, "")));
    }
    content.prepend(tags);
}

function selectedNodes(content, id)
{
    if (!id)
    {
        return [...content.childNodes];
    }
    const target = [...content.querySelectorAll("[id]")].find((element) => element.id === id);
    if (!target)
    {
        return [];
    }
    if (!/^H[1-6]$/.test(target.tagName))
    {
        return [target];
    }
    const nodes = [target];
    const level = Number(target.tagName[1]);
    for (let next = target.nextSibling; next; next = next.nextSibling)
    {
        if (/^H[1-6]$/.test(next.nodeName) && Number(next.nodeName[1]) <= level)
        {
            break;
        }
        nodes.push(next);
    }
    return nodes;
}

function attachBlock(placeholder, element)
{
    const paragraph = placeholder.parentElement;
    if (paragraph?.tagName === "P")
    {
        if (paragraph.children.length === 1 && !paragraph.textContent.trim())
        {
            if (paragraph.id && !element.id)
            {
                element.id = paragraph.id;
            }
            paragraph.replaceWith(element);
        }
        else
        {
            paragraph.after(element);
            placeholder.remove();
        }
    }
    else
    {
        placeholder.replaceWith(element);
    }
}

let embedNumber = 0;
function insertEmbed(placeholder, source, ancestors)
{
    const target = placeholder.dataset.blogEmbed;
    const label = placeholder.dataset.blogLabel;
    const reference = resolve(target, source, true);
    if (!reference || (reference.note && (ancestors.includes(reference.path) || ancestors.length >= 12 ||
        (reference.fragment && !reference.id))))
    {
        const fallback = tag(reference ? "a" : "span", { class: "missing-note", title: target }, label || target);
        if (reference)
        {
            fallback.href = noteLink(reference.path, reference.id);
        }
        placeholder.replaceWith(fallback);
        return;
    }
    if (reference.note)
    {
        const scope = "embed-" + ++embedNumber + "-";
        const wrapper = tag("aside", { class: "note-embed" });
        wrapper.append(tag("a", { class: "embed-title", href: noteLink(reference.path, reference.id) }, label || reference.note.title));
        const portion = document.createDocumentFragment();
        const nodes = selectedNodes(reference.note.body, reference.id);
        portion.append(...nodes.map((node) => node.cloneNode(true)));
        formatContent(portion, reference.note, [...ancestors, reference.path], scope);
        wrapper.append(portion);
        attachBlock(placeholder, wrapper);
        return;
    }
    const { path, fragment: hash } = reference;
    const url = assetLink(path, hash);
    const name = posix.basename(path);
    if (images.test(path))
    {
        const image = tag("img", { src: url, loading: "lazy", alt: /^\d+(?:x\d+)?$/.test(label) ? name : label || name });
        addSize(image, label);
        placeholder.replaceWith(image);
    }
    else if (videos.test(path) || audio.test(path))
    {
        const media = tag(videos.test(path) ? "video" : "audio", { src: url, controls: "", preload: "metadata" });
        attachBlock(placeholder, media);
    }
    else if (/\.pdf$/i.test(path))
    {
        const wrapper = tag("div", { class: "pdf-embed" });
        const params = new URLSearchParams(hash);
        const frame = tag("iframe", { src: url, title: name, loading: "lazy" });
        frame.height = /^\d+$/.test(params.get("height")) ? params.get("height") : "500";
        wrapper.append(frame, tag("a", { href: url }, label || name));
        attachBlock(placeholder, wrapper);
    }
    else if (/\.canvas$/i.test(path))
    {
        attachBlock(placeholder, tag("div", { class: "canvas-embed", "data-canvas": url, "data-canvas-title": label || name }));
    }
    else
    {
        placeholder.replaceWith(tag("a", { href: url }, label || name));
    }
}

function formatContent(content, note, ancestors, scope = "")
{
    formatCallouts(content);
    formatTasksAndHighlights(content);
    formatFrames(content, note.path);

    for (const link of content.querySelectorAll("a"))
    {
        const target = link.dataset.blogWiki ?? link.getAttribute("href") ?? "";
        if (target && !/^(?:https?:|mailto:|tel:|obsidian:|\/\/)/i.test(target))
        {
            makeLink(link, resolve(target, note.path, link.dataset.blogWiki !== undefined), target, note.path, scope);
        }
    }
    if (scope)
    {
        for (const element of content.querySelectorAll("[id]"))
        {
            element.id = scope + element.id;
        }
    }
    for (const block of content.querySelectorAll("[data-blog-fence]"))
    {
        if (block.dataset.blogFence === "query")
        {
            formatSearch(block);
        }
        else
        {
            block.dataset.note = note.path;
        }
    }
    for (const math of content.querySelectorAll("code[data-blog-math]"))
    {
        const wrapper = tag("span", { class: "math-typeset", role: "math", "aria-label": math.textContent });
        wrapper.innerHTML = renderMath(math.textContent, math.dataset.blogMath === "block");
        math.replaceWith(wrapper);
    }
    for (const placeholder of [...content.querySelectorAll("[data-blog-embed]")])
    {
        insertEmbed(placeholder, note.path, ancestors);
    }
}

async function copyAsset(path)
{
    const source = join(vault, path);
    const target = join(output, "blog-assets", path);
    await mkdir(dirname(target), { recursive: true });
    if (/\.svg$/i.test(path))
    {
        const svg = await readFile(source, "utf8");
        await writeFile(target, purify.sanitize(svg, {
            USE_PROFILES: { svg: true, svgFilters: true },
            FORBID_TAGS: ["style", "a", "foreignObject"],
            FORBID_ATTR: ["href", "xlink:href", "style"],
        }));
        return;
    }
    await cp(source, target);
}

const shellFiles = ["styles.css", "blog.css", "site.js"];

async function buildSiteShell()
{
    const { metafile } = await build({
        absWorkingDir: root,
        entryPoints: shellFiles,
        outdir: output,
        entryNames: "[name]-[hash]",
        bundle: true,
        format: "iife",
        external: ["./blog-vendor/blog-diagrams.js"],
        metafile: true,
        target: ["es2022"],
    });
    let html = await readFile(join(root, "index.html"), "utf8");
    for (const [path, { entryPoint }] of Object.entries(metafile.outputs))
    {
        if (entryPoint)
        {
            html = html.replace(`"${entryPoint}"`, `"${basename(path)}"`);
        }
    }
    await writeFile(join(output, "index.html"), html);
}

await scan();
for (const note of notes.values())
{
    indexNote(note);
}
await rm(output, { recursive: true, force: true });
await mkdir(join(output, "blog-data"), { recursive: true });
await Promise.all([
    buildSiteShell(),
    // Stable URLs keep working for pages cached before these assets were fingerprinted.
    ...[...shellFiles, "blog.js", "favicon.svg", "profile.jpg", "CNAME"]
        .map((file) => cp(join(root, file), join(output, file))),
    ...[...assets].map(copyAsset),
    build({
        absWorkingDir: root,
        entryPoints: { "blog-diagrams": "scripts/diagrams.js" },
        outdir: join(output, "blog-vendor"),
        bundle: true,
        splitting: true,
        format: "esm",
        minify: true,
        target: ["es2022"],
    }),
]);

const manifest = [];
for (const note of notes.values())
{
    const rendered = note.body.cloneNode(true);
    formatContent(rendered, note, [note.path]);
    formatTags(rendered, note);
    const wrapper = tag("div");
    wrapper.append(rendered);
    const { title, path, headings, properties } = note;
    const lang = typeof properties.lang === "string" ? properties.lang : undefined;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(properties.date) ? properties.date : undefined;
    const data = JSON.stringify({ html: wrapper.innerHTML, lang, date, headings });
    const key = createHash("sha256").update(path).update("\0").update(data).digest("hex").slice(0, 20);
    const filename = `blog-data/${key}.json`;
    await writeFile(join(output, filename), data);
    manifest.push({ path, title, src: filename, date, aliases: [properties.aliases ?? properties.alias ?? []].flat().filter((value) => typeof value === "string") });
}
await writeFile(join(output, "blog-index.json"), JSON.stringify(manifest));
await writeFile(join(output, ".nojekyll"), "");
console.log(`Built ${notes.size} article(s) and ${assets.size} attachment(s) in dist.`);
