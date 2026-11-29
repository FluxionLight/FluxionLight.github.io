import mermaid from "mermaid";

let diagramNumber = 0;
let queue = Promise.resolve();
const svgNamespace = "http://www.w3.org/2000/svg";

function svgElement(name, attributes)
{
    const element = document.createElementNS(svgNamespace, name);
    for (const [key, value] of Object.entries(attributes))
    {
        element.setAttribute(key, value);
    }
    return element;
}

async function renderCanvas(element)
{
    const { canvas, canvasTitle } = element.dataset;
    const fallback = document.createElement("a");
    fallback.href = canvas;
    fallback.textContent = canvasTitle;
    element.append(fallback);
    try
    {
        const response = await fetch(canvas);
        if (!response.ok)
        {
            return;
        }
        const data = await response.json();
        const nodes = (data.nodes ?? []).filter((node) =>
            [node.x, node.y, node.width, node.height].every(Number.isFinite) && node.width > 0 && node.height > 0);
        if (!nodes.length)
        {
            return;
        }
        const byId = new Map(nodes.map((node) => [node.id, node]));
        const left = Math.min(...nodes.map((node) => node.x)) - 20;
        const top = Math.min(...nodes.map((node) => node.y)) - 20;
        const width = Math.max(...nodes.map((node) => node.x + node.width)) + 20 - left;
        const height = Math.max(...nodes.map((node) => node.y + node.height)) + 20 - top;
        const diagram = svgElement("svg", { viewBox: `${left} ${top} ${width} ${height}`, role: "img", "aria-label": canvasTitle });
        const colors = ["currentColor", "#d86b69", "#e09861", "#c4a454", "#6aae86", "#6c9fc2", "#a482bb"];
        for (const edge of data.edges ?? [])
        {
            const start = byId.get(edge.fromNode);
            const end = byId.get(edge.toNode);
            if (start && end)
            {
                diagram.append(svgElement("line", {
                    x1: start.x + start.width / 2, y1: start.y + start.height / 2,
                    x2: end.x + end.width / 2, y2: end.y + end.height / 2,
                    stroke: "currentColor", "vector-effect": "non-scaling-stroke", opacity: ".45",
                }));
            }
        }
        for (const node of nodes)
        {
            const fill = colors[Number(node.color)] ?? colors[0];
            diagram.append(svgElement("rect", {
                x: node.x, y: node.y, width: node.width, height: node.height, rx: "8",
                fill, "fill-opacity": node.type === "group" ? ".06" : ".2",
                stroke: fill, "vector-effect": "non-scaling-stroke",
            }));
        }
        element.prepend(diagram);
    }
    catch {}
}

function connectDiagramLinks(container, note, resolveLink)
{
    for (const node of container.querySelectorAll(".internal-link"))
    {
        const label = node.querySelector(".nodeLabel")?.textContent.trim() || node.textContent.trim();
        const url = resolveLink(label, note);
        if (url && node.namespaceURI === svgNamespace)
        {
            const link = svgElement("a", { href: url, "aria-label": label });
            node.replaceWith(link);
            link.append(node);
        }
    }
}

export function renderVisuals(content, resolveLink, errorText)
{
    for (const canvas of content.querySelectorAll("[data-canvas]"))
    {
        renderCanvas(canvas);
    }
    for (const block of content.querySelectorAll("[data-blog-fence='mermaid']"))
    {
        queue = queue.then(async () =>
        {
            if (!block.isConnected)
            {
                return;
            }
            try
            {
                mermaid.initialize({
                    startOnLoad: false,
                    securityLevel: "strict",
                    theme: "neutral",
                    flowchart: { htmlLabels: false },
                    secure: ["securityLevel", "startOnLoad", "maxTextSize", "maxEdges", "suppressErrorRendering"],
                    suppressErrorRendering: true,
                });
                const { svg } = await mermaid.render("blog-diagram-" + ++diagramNumber, block.textContent);
                const container = document.createElement("div");
                container.className = "mermaid-diagram";
                container.innerHTML = svg;
                connectDiagramLinks(container, block.dataset.note, resolveLink);
                block.replaceWith(container);
            }
            catch
            {
                const message = document.createElement("p");
                message.className = "embed-empty";
                message.dataset.blogCopy = "diagramError";
                message.textContent = errorText();
                block.before(message);
            }
        });
    }
}
