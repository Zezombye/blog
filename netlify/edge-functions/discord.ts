import type { Config } from "@netlify/edge-functions";

// Debug route for Discord link previews: /discord/{"component": ...} or /discord/<meta .../>
// /discord itself is a page that makes these URLs.
// - If the embed is JSON, it is served as a component embed (https://docs.discord.com/developers/link-previews/component-embeds),
//   along with Open Graph fallback tags taken from its content, which Discord shows when it can't use the component embed.
// - If the embed is <meta .../> tags, they are served as is in the <head>.
// Every user agent gets the same page, and its body shows what was put in the <head>, so it can be debugged from a browser.
// In the URL, "#" must be written %23 (the browser doesn't send what follows it) and "\" must be written %5C (browsers turn it into "/").

const COMPONENT_EMBED_MAX_BYTES = 3000;
const MAX_COMPONENTS = 40;
const MAX_GALLERY_ITEMS = 10;
const MAX_URL_LENGTH = 2048;
const VIDEO_EXTENSION = /\.(mp4|webm|mov)$/i;

// Shows an error when the URL has a "#", since the embed was then cut there. The server never sees the fragment.
// Allowed by its hash in the Content-Security-Policy, so it must stay byte for byte what is put in the page.
const HASH_CHECK_SCRIPT = `
const hashIndex = location.href.indexOf("#");
if (hashIndex !== -1) {
    const error = document.getElementById("hash-error");
    error.textContent = "The URL contains \\"#\\": the browser didn't send what follows it (" + location.href.slice(hashIndex) + ") to the server, so the embed is cut there. Write # as %23.";
    error.hidden = false;
}
`;

// Makes the /discord/... URL from the textarea of the /discord page. Allowed by its hash too.
const URL_MAKER_SCRIPT = `
const input = document.getElementById("embed");
const result = document.getElementById("result");
const info = document.getElementById("info");
const link = document.getElementById("url");
const copy = document.getElementById("copy");
let url = "";

// Like encodeURIComponent, but keeps readable the characters that JSON and HTML are mostly made of, which work as is in a path
function encodeEmbed(text) {
    return encodeURIComponent(text).replace(/%(22|2C|3A|3C|3E|7B|7D)/g, escape => decodeURIComponent(escape));
}

function update() {
    let embed = input.value.trim();
    let kind = "Not JSON, sent as is";
    try {
        embed = JSON.stringify(JSON.parse(embed));
        kind = "JSON, minified";
    } catch (e) {
        if (!(e instanceof SyntaxError)) {
            throw e;
        }
    }
    result.hidden = embed === "";
    url = location.origin + "/discord/" + encodeEmbed(embed);
    link.href = url;
    link.textContent = url;
    copy.textContent = "Copy";
    const warnings = [];
    if (url.length > 2000) {
        warnings.push("over 2,000, the message length limit without Nitro");
    }
    if (url.length > ${MAX_URL_LENGTH}) {
        warnings.push("over ${MAX_URL_LENGTH}, past which Discord gives no preview");
    }
    info.textContent = kind + " · " + url.length + " characters" + (warnings.length > 0 ? " (" + warnings.join("; ") + ")" : "");
}

input.addEventListener("input", update);
copy.addEventListener("click", () => navigator.clipboard.writeText(url).then(() => { copy.textContent = "Copied"; }));
update();
`;

export default async (request: Request) => {
    const url = new URL(request.url);
    // Only on zez.dev itself, as its subdomains are other sites (overpy.zez.dev proxies the OverPy IDE, see netlify.toml)
    // and this route puts the embed from the URL in the page.
    if (url.hostname !== "zez.dev") {
        return;
    }

    const prefix = `${url.origin}/discord/`;
    if (!request.url.startsWith(prefix) || request.url.length === prefix.length) {
        return urlMakerResponse(await responseHeaders(URL_MAKER_SCRIPT));
    }
    const headers = await responseHeaders(HASH_CHECK_SCRIPT);
    // Everything after /discord/, including what looks like a query string, since the JSON or HTML can contain "?".
    const rawEmbed = request.url.slice(prefix.length);
    let embed: string;
    try {
        embed = decodePercentEscapes(rawEmbed);
    } catch (e) {
        if (!(e instanceof URIError)) {
            throw e;
        }
        return errorResponse(headers, `The path has percent-encoded bytes that aren't valid UTF-8.`, rawEmbed);
    }

    const warnings: string[] = [];
    if (request.url.length > MAX_URL_LENGTH) {
        warnings.push(`This page's URL is ${request.url.length} characters long. Discord's limits table says a URL over ${MAX_URL_LENGTH} characters gets no preview at all.`);
    }

    let payload: unknown;
    try {
        payload = JSON.parse(embed);
    } catch (e) {
        if (!(e instanceof SyntaxError)) {
            throw e;
        }
        const html = embed.trim();
        if (/^<meta\s/i.test(html) && html.endsWith("/>")) {
            return pageResponse(headers, "HTML tags", html, warnings, null);
        }
        return errorResponse(headers, `The embed is neither JSON nor HTML.\n\nJSON parse error: ${e.message}\n\nHTML must start with "<meta " and end with "/>".`, embed);
    }

    // Inside a <script> element, "</" can close it and "<!--" changes how the HTML parser reads it.
    // In valid JSON they can only be inside strings, where "\/" and "\u003c" are valid escapes.
    const json = JSON.stringify(payload).replaceAll("</", "<\\/").replaceAll("<!--", "\\u003c!--");
    const bytes = new TextEncoder().encode(json).length;
    if (bytes > COMPONENT_EMBED_MAX_BYTES) {
        warnings.push(`The payload is ${bytes} bytes, over the ${COMPONENT_EMBED_MAX_BYTES}-byte limit.`);
    }
    const container = isObject(payload) ? payload.component : undefined;
    if (!isObject(container) || container.type !== 17) {
        warnings.push(`The payload must be {"component": {"type": 17, ...}}: a single Container at the top level.`);
    }
    const scan = scanComponents(container);
    if (scan.componentCount > MAX_COMPONENTS) {
        warnings.push(`There are ${scan.componentCount} components, over the limit of ${MAX_COMPONENTS}.`);
    }
    if (scan.galleryItemCount > MAX_GALLERY_ITEMS) {
        warnings.push(`There are ${scan.galleryItemCount} Media Gallery items, over the limit of ${MAX_GALLERY_ITEMS} for the whole embed.`);
    }

    const tags = [
        `<script id="discord:component-embed" type="application/json">${json}</script>`,
        ...fallbackTags(scan, container),
    ].join("\n");
    return pageResponse(headers, "component embed", tags, warnings, JSON.stringify(payload, null, 4));
};

export const config: Config = {
    path: ["/discord", "/discord/*"],
};

// Browsers send a "%" that isn't followed by two hex digits as is, so only valid escapes are decoded.
// Throws a URIError if the decoded bytes aren't valid UTF-8.
function decodePercentEscapes(text: string): string {
    return text.replace(/(?:%[0-9A-Fa-f]{2})+/g, escapes => decodeURIComponent(escapes));
}

// The embed is reflected into the page: in a browser, nothing but the page's own script may run, and nothing may be loaded
// except images. Discord ignores this header.
async function responseHeaders(script: string): Promise<Record<string, string>> {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(script));
    const scriptHash = btoa(String.fromCharCode(...new Uint8Array(digest)));
    return {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": `default-src 'none'; script-src 'sha256-${scriptHash}'; img-src * data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
    };
}

type Scan = {
    texts: string[],
    mediaUrls: string[],
    componentCount: number,
    galleryItemCount: number,
};

function scanComponents(container: unknown): Scan {
    const scan: Scan = { texts: [], mediaUrls: [], componentCount: 0, galleryItemCount: 0 };
    const addMedia = (media: unknown) => {
        if (isObject(media) && typeof media.url === "string") {
            scan.mediaUrls.push(media.url);
        }
    };
    const visit = (component: unknown) => {
        if (!isObject(component)) {
            return;
        }
        scan.componentCount++;
        if (component.type === 10 && typeof component.content === "string") {
            scan.texts.push(component.content);
        }
        if (component.type === 11) {
            addMedia(component.media);
        }
        for (const child of asArray(component.components)) {
            visit(child);
        }
        if (component.accessory !== undefined) {
            visit(component.accessory);
        }
        for (const item of asArray(component.items)) {
            if (!isObject(item)) {
                continue;
            }
            // Media Gallery items
            if (component.type === 12) {
                scan.galleryItemCount++;
                addMedia(item.media);
            }
            // Collapsible items, which are not components themselves
            if (component.type === 24) {
                for (const child of asArray(item.components)) {
                    visit(child);
                }
            }
        }
    };
    visit(container);
    return scan;
}

// Standard preview shown when the component embed can't be: the first line of text as title, the rest as description,
// and the first image. The site name makes it obvious in Discord that the fallback is shown.
function fallbackTags(scan: Scan, container: unknown): string[] {
    const tags = [
        metaTag("og:site_name", "Component embed fallback"),
        // Renders the description as Discord markdown, like the Text Displays it comes from
        metaTag("og:type", "rich"),
    ];
    const lines = scan.texts.join("\n").split("\n").filter(line => line.trim() !== "");
    if (lines.length > 0) {
        tags.push(metaTag("og:title", stripMarkdown(lines[0])));
    }
    if (lines.length > 1) {
        tags.push(metaTag("og:description", lines.slice(1).join("\n")));
    }
    const image = scan.mediaUrls.find(mediaUrl => !VIDEO_EXTENSION.test(mediaUrl.split(/[?#]/)[0]));
    if (image !== undefined) {
        tags.push(metaTag("og:image", image));
    }
    if (isObject(container)) {
        const color = container.accent_color;
        if (typeof color === "number" && Number.isInteger(color) && color >= 0 && color <= 0xFFFFFF) {
            tags.push(metaTag("theme-color", "#" + color.toString(16).padStart(6, "0")));
        }
    }
    return tags;
}

function stripMarkdown(line: string): string {
    return line
        .replace(/^\s*(#{1,3}|-#|>>>|>)\s+/, "")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\*\*|__|~~|\*|`/g, "")
        .trim();
}

function metaTag(key: string, value: string): string {
    const attribute = key.startsWith("og:") ? "property" : "name";
    return `<meta ${attribute}="${escapeHtml(key)}" content="${escapeHtml(value)}">`;
}

function pageResponse(headers: Record<string, string>, mode: string, headTags: string, warnings: string[], prettyJson: string | null): Response {
    const body = [
        `<h1>Discord embed: ${escapeHtml(mode)}</h1>`,
        warnings.length === 0 ? "<p>No warnings.</p>" : `<h2>Warnings</h2>\n<ul>\n${warnings.map(warning => `<li>${escapeHtml(warning)}</li>`).join("\n")}\n</ul>`,
        `<h2>Tags in &lt;head&gt;</h2>\n<pre>${escapeHtml(headTags)}</pre>`,
        prettyJson === null ? "" : `<h2>Component embed JSON</h2>\n<pre>${escapeHtml(prettyJson)}</pre>`,
    ].join("\n");
    return new Response(htmlDocument(headTags, embedPageBody(body), HASH_CHECK_SCRIPT), { status: 200, headers });
}

function errorResponse(headers: Record<string, string>, message: string, received: string): Response {
    const body = [
        `<h1>Invalid embed</h1>`,
        `<pre>${escapeHtml(message)}</pre>`,
        `<h2>Received</h2>\n<pre>${escapeHtml(received)}</pre>`,
    ].join("\n");
    return new Response(htmlDocument("", embedPageBody(body), HASH_CHECK_SCRIPT), { status: 400, headers });
}

function embedPageBody(body: string): string {
    return `<p id="hash-error" class="error" hidden></p>
${body}
<p>In the URL, write # as %23 and \\ as %5C: browsers don't send what follows a #, and turn \\ into /. <a href="/discord">Make a URL</a></p>`;
}

function urlMakerResponse(headers: Record<string, string>): Response {
    const body = `<h1>Discord embed tester</h1>
<p>Paste a <a href="https://docs.discord.com/developers/link-previews/component-embeds">component embed</a> JSON, or &lt;meta .../&gt; tags.</p>
<textarea id="embed" rows="16" spellcheck="false" autofocus></textarea>
<div id="result" hidden>
<p id="info"></p>
<p><button id="copy" type="button">Copy</button></p>
<pre><a id="url"></a></pre>
</div>`;
    return new Response(htmlDocument("<title>Discord embed tester</title>", body, URL_MAKER_SCRIPT), { status: 200, headers });
}

function htmlDocument(headTags: string, body: string, script: string): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
${headTags}
<style>
body { font-family: sans-serif; max-width: 60rem; margin: 2rem auto; padding: 0 1rem; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; background: #eee; padding: 1rem; }
.error { color: #b00; font-weight: bold; }
textarea { width: 100%; box-sizing: border-box; font-family: monospace; }
</style>
</head>
<body>
${body}
<script>${script}</script>
</body>
</html>
`;
}

function escapeHtml(text: string): string {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}
