import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
import mark from "markdown-it-mark";
import { tex } from "@mdit/plugin-tex";
import hljs from "highlight.js";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import { AllPackages } from "mathjax-full/js/input/tex/AllPackages.js";

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const mathDocument = mathjax.document("", {
    InputJax: new TeX({ packages: AllPackages.filter((name) => !["html", "require", "autoload"].includes(name)) }),
    OutputJax: new SVG({ fontCache: "local" }),
});

export function renderMath(tex, display)
{
    mathDocument.reset();
    return adaptor.outerHTML(mathDocument.convert(tex, { display }));
}

const markdown = new MarkdownIt({
    html: true,
    linkify: true,
    breaks: true,
    highlight(code, language)
    {
        return language && hljs.getLanguage(language)
            ? hljs.highlight(code, { language, ignoreIllegals: true }).value
            : "";
    },
}).use(footnote).use(mark);

const escape = markdown.utils.escapeHtml;
markdown.use(tex, {
    delimiters: "all",
    mathFence: true,
    allowInlineWithSpace: true,
    render: (formula, displayMode) =>
        `<code data-blog-math="${displayMode ? "block" : "inline"}">${escape(formula)}</code>`,
});

markdown.inline.ruler.before("link", "obsidian_wiki", (state, silent) =>
{
    const match = /^(!?)\[\[([^\]\n]+)\]\]/u.exec(state.src.slice(state.pos, state.posMax));
    if (!match)
    {
        return false;
    }
    if (!silent)
    {
        const token = state.push("obsidian_wiki", "", 0);
        const split = match[2].search(/\\?\|/);
        token.meta = {
            embed: Boolean(match[1]),
            target: split < 0 ? match[2] : match[2].slice(0, split),
            label: split < 0 ? "" : match[2].slice(split).replace(/^\\?\|/, ""),
        };
    }
    state.pos += match[0].length;
    return true;
});

markdown.renderer.rules.obsidian_wiki = (tokens, index) =>
{
    const { embed, target, label } = tokens[index].meta;
    if (embed)
    {
        return `<span data-blog-embed="${escape(target)}" data-blog-label="${escape(label)}"></span>`;
    }
    const fallback = target.replace(/\/$/, "").split("/").at(-1).replace(/\.md(?=#|$)/i, "").replace(/^\^|^#+\^?/, "");
    return `<a data-blog-wiki="${escape(target)}">${escape(label || fallback)}</a>`;
};

markdown.inline.ruler.before("text", "obsidian_comment", (state) =>
{
    if (!state.src.startsWith("%%", state.pos))
    {
        return false;
    }
    const end = state.src.indexOf("%%", state.pos + 2);
    const lineEnd = state.src.indexOf("\n", state.pos + 2);
    if (end === -1 || end >= state.posMax || (lineEnd !== -1 && lineEnd < end))
    {
        return false;
    }
    state.pos = end + 2;
    return true;
});

markdown.block.ruler.after("fence", "obsidian_comment_block", (state, start, end, silent) =>
{
    const begins = (line) => state.bMarks[line] + state.tShift[line];
    if (!state.src.startsWith("%%", begins(start)) || state.sCount[start] - state.blkIndent >= 4)
    {
        return false;
    }
    if (silent)
    {
        return true;
    }
    for (let line = start; line < end; line++)
    {
        const position = state.src.indexOf("%%", begins(line) + (line === start ? 2 : 0));
        if (position >= 0 && position < state.eMarks[line])
        {
            const tail = position + 2;
            state.line = line + 1;
            if (state.src.slice(tail, state.eMarks[line]).trim())
            {
                const token = state.push("inline", "", 0);
                token.content = state.src.slice(tail, state.eMarks[line]).trimStart();
                token.children = [];
            }
            return true;
        }
    }
    state.line = end;
    return true;
}, { alt: ["paragraph", "reference", "blockquote", "list"] });

// The table rule checks blockquote terminators before accepting each body row.
markdown.block.ruler.before("table", "plain_text_after_table", (state, line, _end, silent) =>
{
    if (!silent || state.parentType !== "table")
    {
        return false;
    }
    const text = state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
    return !/(?<!\\)\|/.test(text);
}, { alt: ["blockquote"] });

const defaultFence = markdown.renderer.rules.fence;
markdown.renderer.rules.fence = (tokens, index, ...args) =>
{
    const token = tokens[index];
    const language = token.info.trim();
    if (language === "mermaid" || language === "query")
    {
        return `<pre data-blog-fence="${language}"><code>${escape(token.content)}</code></pre>\n`;
    }
    return defaultFence(tokens, index, ...args);
};

export function parseMarkdown(source)
{
    return markdown.render(source);
}

