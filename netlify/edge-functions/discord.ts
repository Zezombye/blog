import type { Config } from "@netlify/edge-functions";

// Debug route for Discord link previews: http://zez.dev/d/ followed by the embed, which is either
// - JSON, starting with "{": served as a component embed (https://docs.discord.com/developers/link-previews/component-embeds),
//   along with Open Graph fallback tags taken from its content, which Discord shows when it can't use the component embed.
// - HTML, starting with "<": <meta .../> tags, served as is in the <head>.
// - Anything else: the JSON or HTML, compressed (see DICTIONARY) and encoded in base64url.
// If the embed is invalid, the page has Open Graph tags describing the error, so that Discord shows it too.
// https://zez.dev/discord is a page that makes these URLs, compressed when the readable URL would be too long.
// Every user agent gets the same page, and its body shows what was put in the <head>, so it can be debugged from a browser.
// In the URL, "#" must be written %23 (the browser doesn't send what follows it) and "\" must be written %5C (browsers turn it into "/").

const COMPONENT_EMBED_MAX_BYTES = 3000;
const MAX_COMPONENTS = 40;
const MAX_GALLERY_ITEMS = 10;
// Longest URL that Discord previews, once everything in it is percent-encoded: it gives no preview at all from 2,048 characters (verified)
const MAX_URL_LENGTH = 2047;
// Message length limit without Nitro, which counts the characters of the pasted URL
const MAX_MESSAGE_LENGTH = 2000;
const VIDEO_EXTENSION = /\.(mp4|webm|mov)$/i;

// Compressed embeds: in the embed text, each dictionary entry is replaced by one byte, then the bytes are compressed with deflate
// (raw, without zlib or gzip header) and encoded in base64url without padding. The dictionary helps most with what deflate can't
// shorten: the first occurrence of each string.
// Printable ASCII stays as is, and the 160 other bytes but 0x00 (0x01-0x1F, 0x7F and 0x80-0xFF) stand for the entries. UTF-8 uses
// 0x80-0xFF for every character that isn't ASCII, so these characters, and the control characters, are written as the 0x00 escape
// byte followed by their UTF-8 bytes. The escape byte costs little once deflated, and leaves room for 54 more entries than using
// only the bytes that can't start a UTF-8 character, which compresses 1.5% worse overall (it only wins on CJK text, by 7%).
// The entries are about no website in particular. They were picked on a corpus of embeds of tweets and other sites, the component
// showcases, meta tags and prose: every key name, then, one at a time, the candidate that made the deflated corpus the smallest.
// Deflated, the corpus is 19% smaller than without dictionary.
// Changing them breaks the compressed URLs made before.
const ESCAPE_BYTE = 0x00;
const TOKEN_BYTES = [...Array.from({ length: 0x1F }, (_, index) => 0x01 + index), 0x7F, ...Array.from({ length: 0x80 }, (_, index) => 0x80 + index)];
const DICTIONARY = [
    // Keys
    '"component":', '"type":', '"id":', '"components":', '"content":', '"accent_color":', '"spoiler":', '"accessory":', '"media":', '"url":',
    '"description":', '"items":', '"divider":', '"spacing":', '"size":', '"style":', '"label":', '"emoji":', '"name":', '"animated":', '"disabled":',
    '"groups":', '"expanded":',
    // JSON structure
    '{"component":{"type":17,"components":[', '{"component":{"type":17,"accent_color":',
    '{"type":10,"content":"', '"},{"type":10,"content":"', '"components":[{"type":10,"content":"', '"components":[{"type":',
    '{"type":9,"components":[{"type":10,"content":"', '"}],"accessory":{"type":11,"media":{"url":"https://', '"accessory":{"type":2,"style":5,',
    '{"type":12,"items":[{"media":{"url":"https://', '{"media":{"url":"https://', '"}},{"media":{"url":"https://', '"},"description":"',
    '{"type":14},', '{"type":14,"divider":true,"spacing":1}', '{"type":14,"divider":false,"spacing":2}',
    '{"type":1,"components":[{"type":2,"style":5,', '{"type":2,"style":5,', '"style":5,"url":"', '","url":"https://', '"label":"', '"emoji":{"name":"',
    '{"type":24,"items":[{"label":"', '{"type":25,"groups":[{', '"spoiler":true', 'true', 'false',
    '"}]}]}}', '}]}]}}', '"}]}}', '}]}}', '"}]}', '"}}]},', '"}],', '"}},', '"},', '"}',
    // URLs
    'https://', 'https://www.', 'https://static.', '.com', '.com/', '.org', '.org/', '.net/', '.dev', '/posts/', '/blog/', '/img/', '/files/', '?ref=',
    '.jpg', '.png', '.webp', '.mp4', '.pdf', '%2F', '%3F', '%3D', 'https%3A%2F%2F',
    // HTML
    '<meta property="og:', '"/>\n<meta property="og:', '"/>\n<meta name="', '" content="', '"/>', 'title', 'description', 'image', 'video', 'site_name',
    'article', ':width" content="', ':height" content="', 'theme-color',
    // Markdown, and escapes in JSON strings
    '\\n', '\\n\\n', '\\n\\n-# ', '\\n\\n#', '\\n> ', '\\"', '\\\\', '### ', '## ', '-# ', '> ', '>>> ', '**', '**[', ')**', '](https://', '~~', '||', '```',
    '<t:', ':R>', ':f>',
    // Text
    ' · ', ' the ', ' to ', ' and ', ' in ', ' is ', ' it ', ' my ', ' one ', ' you ', ' your ', ' this ', ' that ', ' with ', ' from ', ' which ', ' our ',
    ' all ', ' about ', ' will ', ' when ', 'the ', 'The ', "I'm ", "n't ", "'s ", 'ing', 'tion', 'ment', 'ever', 'ould ', 'able', 'ight', 'ther', 'ally',
    'ough', '. The ', '. ', ', ', '.\\n\\n', '00',
];
if (DICTIONARY.length !== TOKEN_BYTES.length || new Set(DICTIONARY).size !== DICTIONARY.length) {
    throw new Error(`The dictionary must have ${TOKEN_BYTES.length} distinct entries, not ${DICTIONARY.length} (${new Set(DICTIONARY).size} distinct).`);
}
const ENCODED_ENTRIES = new Map(TOKEN_BYTES.map((byte, index) => [byte, new TextEncoder().encode(DICTIONARY[index])]));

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

// Makes the URL from the textarea of the /discord page, or says why the server would reject the embed. Allowed by its hash too.
// "<" is escaped in the dictionary, so that no entry can end the <script> element.
const URL_MAKER_SCRIPT = `
const DICTIONARY = ${JSON.stringify(DICTIONARY).replaceAll("<", "\\u003c")};
const TOKEN_BYTES = ${JSON.stringify(TOKEN_BYTES)};
const ESCAPE_BYTE = ${ESCAPE_BYTE};
const input = document.getElementById("embed");
const error = document.getElementById("error");
const result = document.getElementById("result");
const info = document.getElementById("info");
const link = document.getElementById("url");
const copy = document.getElementById("copy");
// http rather than https, one character shorter
const urlPrefix = "http://" + location.host + "/d/";
let url = "";
let latestUpdate = 0;

// Dictionary entries by first character, longest first, for the longest match
const tokensByFirstChar = new Map();
for (const token of DICTIONARY.map((entry, index) => ({ entry, byte: TOKEN_BYTES[index] })).sort((a, b) => b.entry.length - a.entry.length)) {
    tokensByFirstChar.set(token.entry[0], [...(tokensByFirstChar.get(token.entry[0]) ?? []), token]);
}

// Replaces dictionary entries by their byte, and escapes every other character that isn't printable ASCII
function tokenize(text) {
    const encoder = new TextEncoder();
    const bytes = [];
    for (let i = 0; i < text.length;) {
        const token = (tokensByFirstChar.get(text[i]) ?? []).find(({ entry }) => text.startsWith(entry, i));
        if (token !== undefined) {
            bytes.push(token.byte);
            i += token.entry.length;
            continue;
        }
        const char = String.fromCodePoint(text.codePointAt(i));
        const code = char.codePointAt(0);
        if (code >= 0x20 && code < 0x7F) {
            bytes.push(code);
        } else {
            bytes.push(ESCAPE_BYTE, ...encoder.encode(char));
        }
        i += char.length;
    }
    return new Uint8Array(bytes);
}

async function compress(text) {
    const stream = new Blob([tokenize(text)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join("")).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

// Like encodeURIComponent, but keeps as is what works as is in a path: the characters that JSON is mostly made of, "+=", and
// the characters that aren't ASCII, except spaces, controls and invisible characters, which could end the link in Discord
function encodeEmbed(text) {
    let encoded = "";
    for (const char of text) {
        const keep = /^[\\w.!~*'()",:{}[\\]+=-]$/.test(char) || (char.codePointAt(0) > 0x7F && !/[\\s\\p{C}]/u.test(char));
        encoded += keep ? char : encodeURIComponent(char);
    }
    return encoded;
}

// Length of the URL that Discord requests, if everything is percent-encoded except letters, digits, "_-+=" and the escapes already there.
// Discord escapes some characters of a pasted URL, by rules of its own.
function requestedLength(url) {
    let length = urlPrefix.length;
    for (const [part] of url.slice(urlPrefix.length).matchAll(/%[0-9A-Fa-f]{2}|[^]/gu)) {
        if (part.startsWith("%") && part.length === 3) {
            length += 3;
        } else {
            length += /^[\\w+=-]$/.test(part) ? 1 : 3 * new TextEncoder().encode(part).length;
        }
    }
    return length;
}

// Size of the JSON as the server puts it in the script element, where it escapes what could end the element.
// Written with \\x3C for "<", so that this script can't end its own element either.
function scriptBytes(json) {
    return new TextEncoder().encode(json.replaceAll("\\x3C/", "\\x3C\\\\/").replaceAll("\\x3C!--", "\\\\u003c!--")).length;
}

function describeLengths(url, requested) {
    return url.length + " characters to copy (" + ${MAX_MESSAGE_LENGTH} + " max without Nitro), " + requested + " once percent-encoded (" + ${MAX_URL_LENGTH} + " max)";
}

// Returns null for an empty textarea, { error } for an embed that the server would reject, and { url, details } otherwise
async function makeUrl(text) {
    if (text === "") {
        return null;
    }
    let embed = text;
    let kind = "HTML";
    if (text.startsWith("<")) {
        if (!/^<meta\\s/i.test(text) || !text.endsWith("/>")) {
            return { error: "HTML must start with \\"<meta \\" and end with \\"/>\\"." };
        }
    } else {
        try {
            embed = JSON.stringify(JSON.parse(text));
        } catch (e) {
            if (!(e instanceof SyntaxError)) {
                throw e;
            }
            return { error: "Neither JSON nor HTML (which starts with \\"<\\").\\n\\nJSON parse error: " + e.message };
        }
        if (!embed.startsWith("{")) {
            return { error: "The JSON must be an object: {...}." };
        }
        const bytes = scriptBytes(embed);
        if (bytes > ${COMPONENT_EMBED_MAX_BYTES}) {
            return { error: "The JSON is " + bytes + " bytes once minified, over the ${COMPONENT_EMBED_MAX_BYTES}-byte limit of component embeds." };
        }
        kind = "JSON, minified";
    }
    let url = urlPrefix + encodeEmbed(embed);
    let requested = requestedLength(url);
    if (requested > ${MAX_URL_LENGTH} || url.length > ${MAX_MESSAGE_LENGTH}) {
        const readable = describeLengths(url, requested);
        url = urlPrefix + await compress(embed);
        requested = requestedLength(url);
        if (requested > ${MAX_URL_LENGTH}) {
            return { error: "Too long, even compressed: the URL would be " + readable + ", or " + describeLengths(url, requested) + " compressed." };
        }
        kind += ", compressed, as the readable URL would be " + readable;
    }
    const warning = url.length > ${MAX_MESSAGE_LENGTH} ? " Too long to send without Nitro." : "";
    return { url, details: kind + " · " + describeLengths(url, requested) + "." + warning };
}

async function update() {
    const thisUpdate = ++latestUpdate;
    const made = await makeUrl(input.value.trim());
    // Compression is asynchronous: a newer update may have started meanwhile
    if (thisUpdate !== latestUpdate) {
        return;
    }
    url = "";
    error.hidden = true;
    result.hidden = true;
    if (made === null) {
        return;
    }
    if (made.error !== undefined) {
        error.textContent = made.error;
        error.hidden = false;
        return;
    }
    url = made.url;
    link.href = url;
    link.textContent = url;
    info.textContent = made.details;
    copy.textContent = "Copy";
    result.hidden = false;
}

input.addEventListener("input", update);
copy.addEventListener("click", () => navigator.clipboard.writeText(url).then(() => { copy.textContent = "Copied"; }));
update();
`;

// An embed that the route can't serve. Its message is shown in the page and in its Open Graph tags.
class EmbedError extends Error {}

export default async (request: Request) => {
    const url = new URL(request.url);
    // Only on zez.dev itself, as its subdomains are other sites (overpy.zez.dev proxies the OverPy IDE, see netlify.toml)
    // and this route puts the embed from the URL in the page.
    if (url.hostname !== "zez.dev") {
        return;
    }
    if (!url.pathname.startsWith("/d/")) {
        return urlMakerResponse(await responseHeaders(URL_MAKER_SCRIPT));
    }

    const headers = await responseHeaders(HASH_CHECK_SCRIPT);
    // Everything after /d/, including what looks like a query string, since the JSON or HTML can contain "?".
    const rawEmbed = request.url.slice(`${url.origin}/d/`.length);
    let received = rawEmbed;
    try {
        if (rawEmbed === "") {
            throw new EmbedError("There is no embed after /d/ in the URL.");
        }
        let embed = decodePercentEscapes(rawEmbed);
        received = embed;
        let source = "";
        if (!embed.startsWith("{") && !embed.startsWith("<")) {
            embed = await decompress(embed);
            received = embed;
            source = ", from a compressed URL";
            if (!embed.startsWith("{") && !embed.startsWith("<")) {
                throw new EmbedError(`The decompressed embed starts with neither "{" (JSON) nor "<" (HTML).`);
            }
        }

        const warnings: string[] = [];
        // Discord requests the http:// URL that was pasted, which Netlify redirects to https://
        const requestedLength = request.url.replace(/^https:/, "http:").length;
        if (requestedLength > MAX_URL_LENGTH) {
            warnings.push(`This page's http:// URL is ${requestedLength} characters long, and Discord previews no URL over ${MAX_URL_LENGTH} characters.`);
        }

        if (embed.startsWith("<")) {
            if (!/^<meta\s/i.test(embed) || !embed.endsWith("/>")) {
                throw new EmbedError(`HTML must start with "<meta " and end with "/>".`);
            }
            return pageResponse(headers, "HTML tags" + source, embed, warnings, null);
        }

        let payload: unknown;
        try {
            payload = JSON.parse(embed);
        } catch (e) {
            if (!(e instanceof SyntaxError)) {
                throw e;
            }
            throw new EmbedError(`Invalid JSON: ${e.message}`);
        }
        // Inside a <script> element, "</" can close it and "<!--" changes how the HTML parser reads it.
        // In valid JSON they can only be inside strings, where "\/" and "\u003c" are valid escapes.
        const json = JSON.stringify(payload).replaceAll("</", "<\\/").replaceAll("<!--", "\\u003c!--");
        const bytes = new TextEncoder().encode(json).length;
        if (bytes > COMPONENT_EMBED_MAX_BYTES) {
            throw new EmbedError(`The JSON is ${bytes} bytes once minified, over the ${COMPONENT_EMBED_MAX_BYTES}-byte limit of component embeds.`);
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
        return pageResponse(headers, "component embed" + source, tags, warnings, JSON.stringify(payload, null, 4));
    } catch (e) {
        if (!(e instanceof EmbedError)) {
            throw e;
        }
        return errorResponse(headers, e.message, received);
    }
};

export const config: Config = {
    path: ["/discord", "/d/*"],
};

// Browsers send a "%" that isn't followed by two hex digits as is, so only valid escapes are decoded.
function decodePercentEscapes(text: string): string {
    try {
        return text.replace(/(?:%[0-9A-Fa-f]{2})+/g, escapes => decodeURIComponent(escapes));
    } catch (e) {
        if (!(e instanceof URIError)) {
            throw e;
        }
        throw new EmbedError("The path has percent-encoded bytes that aren't valid UTF-8.");
    }
}

// Reverses the compression of the /discord page: base64url, then deflate, then the dictionary
async function decompress(data: string): Promise<string> {
    // atob would also take "+", "/" and "=", and throws on a length 1 more than a multiple of 4
    if (!/^[A-Za-z0-9_-]+$/.test(data) || data.length % 4 === 1) {
        throw new EmbedError(`The embed starts with neither "{" (JSON) nor "<" (HTML), and isn't valid base64url either.`);
    }
    const compressed = Uint8Array.from(atob(data.replaceAll("-", "+").replaceAll("_", "/")), char => char.charCodeAt(0));
    let tokens: Uint8Array;
    try {
        tokens = new Uint8Array(await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    } catch (e) {
        if (!(e instanceof TypeError)) {
            throw e;
        }
        throw new EmbedError(`The embed starts with neither "{" (JSON) nor "<" (HTML), and isn't valid compressed data either: ${e.message}.`);
    }
    const bytes: number[] = [];
    for (let i = 0; i < tokens.length;) {
        if (tokens[i] === ESCAPE_BYTE) {
            // The escaped character's UTF-8 bytes, whose count the first byte gives
            const first = tokens[i + 1];
            const length = first === undefined ? 0 : first < 0x80 ? 1 : first >= 0xF0 ? 4 : first >= 0xE0 ? 3 : 2;
            if (length === 0 || i + 1 + length > tokens.length) {
                throw new EmbedError("The decompressed embed ends in the middle of an escaped character.");
            }
            bytes.push(...tokens.subarray(i + 1, i + 1 + length));
            i += 1 + length;
        } else {
            bytes.push(...(ENCODED_ENTRIES.get(tokens[i]) ?? [tokens[i]]));
            i++;
        }
    }
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
    } catch (e) {
        if (!(e instanceof TypeError)) {
            throw e;
        }
        throw new EmbedError("The decompressed embed isn't valid UTF-8.");
    }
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

// Status 200 rather than 400: link preview crawlers commonly ignore the tags of an error page, and Discord is meant to show the error.
function errorResponse(headers: Record<string, string>, message: string, received: string): Response {
    const headTags = [
        metaTag("og:site_name", "Discord embed tester"),
        metaTag("og:title", "Invalid embed"),
        metaTag("og:description", message),
        metaTag("theme-color", "#ed4245"),
    ].join("\n");
    const body = [
        `<h1>Invalid embed</h1>`,
        `<pre class="error">${escapeHtml(message)}</pre>`,
        `<h2>Received</h2>\n<pre>${escapeHtml(received)}</pre>`,
        `<h2>Tags in &lt;head&gt;</h2>\n<pre>${escapeHtml(headTags)}</pre>`,
    ].join("\n");
    return new Response(htmlDocument(headTags, embedPageBody(body), HASH_CHECK_SCRIPT), { status: 200, headers });
}

function embedPageBody(body: string): string {
    return `<p id="hash-error" class="error" hidden></p>
${body}
<p>In the URL, write # as %23 and \\ as %5C: browsers don't send what follows a #, and turn \\ into /. <a href="https://zez.dev/discord">Make a URL</a></p>`;
}

function urlMakerResponse(headers: Record<string, string>): Response {
    const body = `<h1>Discord embed tester</h1>
<p>Paste a <a href="https://docs.discord.com/developers/link-previews/component-embeds">component embed</a> JSON, or &lt;meta .../&gt; tags.
If the URL would be too long for Discord, it is compressed.</p>
<textarea id="embed" rows="16" spellcheck="false" autofocus></textarea>
<pre id="error" class="error" hidden></pre>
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
