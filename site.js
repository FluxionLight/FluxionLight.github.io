const stage = document.querySelector(".stage");
const views = [...stage.querySelectorAll(".view")];
const viewLinks = [...document.querySelectorAll("[data-view-link]")];
const navLinks = [...document.querySelectorAll(".site-nav a")];
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");
const root = document.documentElement;
const languageToggle = document.getElementById("language-toggle");
const themeToggle = document.getElementById("theme-toggle");

const pageTitles = {
    "zh-CN": { home: "FluxionLight", about: "简介 | FluxionLight", projects: "项目 | FluxionLight", blog: "博客 | FluxionLight" },
    en: { home: "FluxionLight", about: "About | FluxionLight", projects: "Projects | FluxionLight", blog: "Blog | FluxionLight" },
};

const translatedText = [...document.querySelectorAll("[data-en]")].map((element) => ({
    element, chinese: element.textContent, english: element.dataset.en,
}));
const translatedAttributes = [];
for (const [attribute, key] of [["aria-label", "label"], ["alt", "alt"], ["title", "title"], ["content", "content"]])
{
    for (const element of document.querySelectorAll(`[data-en-${key}]`))
    {
        translatedAttributes.push({
            element,
            attribute,
            chinese: element.getAttribute(attribute),
            english: element.getAttribute(`data-en-${key}`),
        });
    }
}

let language = "zh-CN";
let themeChoice = root.dataset.theme;
let requestedView;
let activeTransition;
let blogImport;

function readPreference(key)
{
    try
    {
        return localStorage.getItem(key);
    }
    catch
    {
        return null;
    }
}

function savePreference(key, value)
{
    try
    {
        localStorage.setItem(key, value);
    }
    catch {}
}

function renderLanguage(nextLanguage)
{
    language = nextLanguage;
    root.lang = language;
    const wording = language === "en" ? "english" : "chinese";

    for (const entry of translatedText)
    {
        entry.element.textContent = entry[wording];
    }
    for (const entry of translatedAttributes)
    {
        entry.element.setAttribute(entry.attribute, entry[wording]);
    }

    const switchLabel = languageToggle.querySelector("span");
    switchLabel.lang = language === "en" ? "zh-CN" : "en";
    switchLabel.textContent = language === "en" ? "中文" : "EN";
    document.title = pageTitles[language][stage.dataset.current];
    document.dispatchEvent(new Event("site-language"));
}

function renderTheme()
{
    const theme = themeChoice ?? (prefersDark.matches ? "dark" : "light");
    root.dataset.theme = theme;
    themeToggle.setAttribute("aria-pressed", String(theme === "dark"));

    const background = getComputedStyle(document.body).backgroundColor;
    for (const meta of document.querySelectorAll('meta[name="theme-color"]'))
    {
        meta.content = background;
    }
}

function viewFromHash(hash)
{
    const id = hash.slice(1).split("/", 1)[0] || "home";
    return views.find((view) => view.id === id);
}

function renderView(view, focusHeading, animate)
{
    const leavingBlog = stage.dataset.current === "blog" && view.id !== "blog";
    stage.dataset.current = view.id;
    document.title = pageTitles[language][view.id];

    for (const section of views)
    {
        section.hidden = section !== view;
        section.toggleAttribute("data-animate", section === view && animate);
    }

    for (const link of navLinks)
    {
        if (link.hash === "#" + view.id)
        {
            link.setAttribute("aria-current", "page");
        }
        else
        {
            link.removeAttribute("aria-current");
        }
    }

    if (focusHeading)
    {
        const heading = document.getElementById(view.getAttribute("aria-labelledby"));
        heading.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: "instant" });
    }

    if (leavingBlog)
    {
        document.dispatchEvent(new Event("site-blog-leave"));
    }
}

function enterBlog(titleFinished)
{
    blogImport ??= import("./blog.js").catch(() =>
    {
        const status = document.querySelector("#blog-feedback .blog-status");
        if (status)
        {
            status.textContent = language === "en" ? "The blog could not be opened." : "暂时无法打开博客。";
        }
        blogImport = undefined;
    });
    Promise.all([blogImport, titleFinished]).then(([blog]) =>
    {
        if (requestedView?.id === "blog")
        {
            blog?.openRoute({ entrance: true });
        }
    });
}

function showView(view, { animate = true, focusHeading = true } = {})
{
    if (!view || view === requestedView)
    {
        return;
    }

    requestedView = view;
    activeTransition?.skipTransition();
    activeTransition = undefined;

    const useMotion = animate && !reducedMotion.matches;
    if (!useMotion || !document.startViewTransition)
    {
        renderView(view, focusHeading, useMotion);
        if (view.id === "blog")
        {
            const heading = view.querySelector(".blog-header");
            const motion = heading.getAnimations?.().find((animation) => animation.animationName === "reveal");
            enterBlog(motion?.finished.catch(() => {}));
        }
        return;
    }

    const transition = document.startViewTransition(() =>
    {
        if (requestedView === view)
        {
            renderView(view, focusHeading, false);
        }
    });

    activeTransition = transition;
    const clearTransition = () =>
    {
        if (activeTransition === transition)
        {
            activeTransition = undefined;
            if (view.id === "blog")
            {
                enterBlog();
            }
        }
    };
    transition.finished.then(clearTransition, clearTransition);
}

function navigateTo(view)
{
    if (view === requestedView)
    {
        if (view.id === "blog" && location.hash !== "#blog")
        {
            history.pushState(null, "", "#blog");
            document.dispatchEvent(new Event("site-blog"));
        }
        return;
    }

    history.pushState(null, "", "#" + view.id);
    showView(view);
}

// Keep one column change per wheel gesture, including any trackpad momentum.
const wheelIdleTime = 200;
const wheelThreshold = 44;
let lastWheelTime = -Infinity;
let wheelDistance = 0;
let wheelMode = "idle";

function handleWheel(event)
{
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        event.target.closest?.("[data-local-scroll]") || Math.abs(event.deltaX) >= Math.abs(event.deltaY))
    {
        return;
    }

    if (event.timeStamp - lastWheelTime > wheelIdleTime)
    {
        wheelDistance = 0;
        wheelMode = "idle";
    }
    lastWheelTime = event.timeStamp;

    if (wheelMode === "changed")
    {
        event.preventDefault();
        return;
    }

    const direction = Math.sign(event.deltaY);
    const page = document.scrollingElement;
    const room = direction > 0 ? page.scrollHeight - page.clientHeight - page.scrollTop : page.scrollTop;
    const browsingArchive = requestedView?.id === "blog" && !requestedView.querySelector(".blog-archive").hidden;
    if (room > 2 && !browsingArchive)
    {
        wheelMode = "scrolling";
    }

    // A gesture that started by scrolling the page stays a scroll at its edge.
    if (wheelMode === "scrolling")
    {
        return;
    }

    const nextView = views[views.indexOf(requestedView) + direction];
    if (!nextView || !event.cancelable)
    {
        return;
    }

    event.preventDefault();
    if (activeTransition)
    {
        wheelMode = "changed";
        return;
    }

    if (Math.sign(wheelDistance) !== direction)
    {
        wheelDistance = 0;
    }
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? page.clientHeight : 1;
    wheelDistance += event.deltaY * unit;
    if (Math.abs(wheelDistance) >= wheelThreshold)
    {
        wheelMode = "changed";
        navigateTo(nextView);
    }
}

renderTheme();
renderLanguage(readPreference("fluxionlight-language") === "en" ? "en" : "zh-CN");
themeToggle.hidden = false;
languageToggle.hidden = false;

themeToggle.addEventListener("click", () =>
{
    themeChoice = root.dataset.theme === "dark" ? "light" : "dark";
    savePreference("fluxionlight-theme", themeChoice);
    renderTheme();
});

prefersDark.addEventListener("change", renderTheme);

languageToggle.addEventListener("click", () =>
{
    activeTransition?.skipTransition();
    renderLanguage(language === "en" ? "zh-CN" : "en");
    savePreference("fluxionlight-language", language);
});

stage.setAttribute("data-enhanced", "");
showView(viewFromHash(location.hash) ?? views[0], { animate: false, focusHeading: false });
window.addEventListener("wheel", handleWheel, { passive: false });

for (const link of viewLinks)
{
    link.addEventListener("click", (event) =>
    {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        {
            return;
        }

        event.preventDefault();
        navigateTo(viewFromHash(link.hash));
    });
}

window.addEventListener("popstate", () => showView(viewFromHash(location.hash)));
window.addEventListener("hashchange", () => showView(viewFromHash(location.hash)));

document.querySelector(".skip-link").addEventListener("click", (event) =>
{
    event.preventDefault();
    document.getElementById("main").focus();
});

const canvas = document.querySelector(".helix");
const context = canvas.getContext("2d");

function drawHelix({ x, y, length, slant, radius, turns, phase, opacity })
{
    function point(position, side)
    {
        const angle = position * Math.PI * 2 * turns + phase;
        return {
            x: x + slant * position + side * radius * Math.sin(angle),
            y: y + length * position + side * radius * .26 * Math.sin(angle),
            depth: Math.cos(angle),
        };
    }

    for (let step = 0; step <= 54; step++)
    {
        const left = point(step / 54, -1);
        const right = point(step / 54, 1);
        context.lineWidth = 1.4;
        context.strokeStyle = `rgba(149, 123, 69, ${opacity * (.17 + .18 * Math.abs(left.depth))})`;
        context.beginPath();
        context.moveTo(left.x, left.y);
        context.lineTo(right.x, right.y);
        context.stroke();
    }

    for (const side of [-1, 1])
    {
        let start = point(0, side);
        for (let step = 1; step <= 220; step++)
        {
            const end = point(step / 220, side);
            const front = (1 + side * end.depth) / 2;
            context.beginPath();
            context.moveTo(start.x, start.y);
            context.lineTo(end.x, end.y);
            context.lineWidth = 9 + front * 6;
            context.strokeStyle = `rgba(168, 143, 95, ${opacity * (.08 + front * .14)})`;
            context.stroke();
            context.lineWidth = 5.5 + front * 3;
            context.strokeStyle = `rgba(255, 252, 240, ${opacity * (.46 + front * .27)})`;
            context.stroke();
            start = end;
        }
    }
}

if (context)
{
    context.lineCap = "round";
    drawHelix({ x: 527, y: -65, length: 970, slant: 371, radius: 68, turns: 2.7, phase: 1.58, opacity: .43 });
    drawHelix({ x: 909, y: -65, length: 970, slant: -523, radius: 107, turns: 2.5, phase: .46, opacity: .88 });
}
