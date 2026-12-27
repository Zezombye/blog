import type { Config } from "@netlify/edge-functions";

// Debug route for Discord link previews: http://zez.dev/d/ followed by the embed, which is either
// - JSON, starting with "{": served as a component embed (https://docs.discord.com/developers/link-previews/component-embeds),
//   along with Open Graph fallback tags taken from its content, which Discord shows when it can't use the component embed.
// - HTML, starting with "<": <meta .../> tags, served as is in the <head>.
// - "$" followed by a Mastodon status, compressed and encoded in base62: served as a Mastodon embed (see MASTODON_DOCUMENTATION).
//   The page's activity+json link is /users/a/statuses/{base62}, from which Discord fetches /api/v1/statuses/{base62}.
// - Anything else: the JSON or HTML, compressed (see DICTIONARY) and encoded in base64url.
// If the embed is invalid, the page has Open Graph tags describing the error, so that Discord shows it too. The page of a Mastodon
// embed has such tags too, which Discord shows if it didn't fetch the status. If the id in the API URL isn't a valid status, the API
// returns a status describing the error, with the id and query string that it received.
// https://zez.dev/discord is a page that makes these URLs, compressed when the readable URL would be too long.
// https://zez.dev/discord-mastodon/{anything} tests which activity links Discord accepts: their API URL shows what Discord requested.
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
// Mastodon embeds: Discord takes the activity link's host and last path segment, without the query string, and fetches the status from the API
const ACTIVITY_PREFIX = "/users/a/statuses/";
const API_PREFIX = "/api/v1/statuses/";
const MASTODON_MARKER = "$";
const MASTODON_TEST_PREFIX = "/discord-mastodon/";
// Discord ignores an activity link whose id has any ASCII character but letters and digits (verified), so the compressed status is
// written in base62: the bytes, after a 0x01 byte that keeps their leading zeros, as one big number. It is 0.8% longer than base64url.
const BASE62_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

// Compressed embeds: in the embed text, each dictionary entry is replaced by one byte, then the bytes are compressed with deflate
// (raw, without zlib or gzip header) and encoded in base64url without padding (base62 for Mastodon statuses). The dictionary helps most with what deflate can't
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
const BASE62_ALPHABET = "${BASE62_ALPHABET}";
const input = document.getElementById("embed");
const mastodon = document.getElementById("mastodon");
const error = document.getElementById("error");
const result = document.getElementById("result");
const info = document.getElementById("info");
const link = document.getElementById("url");
const copy = document.getElementById("copy");
// http rather than https, one character shorter
const urlPrefix = "http://" + location.host + "/d/";
// What the server puts before the compressed status in the activity link of a Mastodon embed
const activityPrefix = "https://" + location.host + "${ACTIVITY_PREFIX}";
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
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

function base64url(bytes) {
    return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join("")).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

// The bytes, after a 0x01 byte that keeps their leading zeros, as one big number
function base62(bytes) {
    let number = BigInt("0x01" + Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join(""));
    const digits = [];
    while (number > 0n) {
        digits.push(BASE62_ALPHABET[Number(number % 62n)]);
        number /= 62n;
    }
    return digits.reverse().join("");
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

// A Mastodon status is always compressed, in base62: Discord takes nothing but letters and digits in the id of the activity link
async function makeMastodonUrl(text) {
    let status;
    try {
        status = JSON.stringify(JSON.parse(text));
    } catch (e) {
        if (!(e instanceof SyntaxError)) {
            throw e;
        }
        return { error: "A Mastodon status must be JSON.\\n\\nJSON parse error: " + e.message };
    }
    if (!status.startsWith("{")) {
        return { error: "The Mastodon status must be a JSON object: {...}." };
    }
    const data = base62(await compress(status));
    const url = urlPrefix + "${MASTODON_MARKER}" + data;
    const requested = requestedLength(url);
    const activityLength = activityPrefix.length + data.length;
    const lengths = describeLengths(url, requested) + ", activity link " + activityLength + " characters (" + ${MAX_URL_LENGTH} + " max)";
    if (requested > ${MAX_URL_LENGTH} || activityLength > ${MAX_URL_LENGTH}) {
        return { error: "Too long, even compressed: " + lengths + "." };
    }
    const warning = url.length > ${MAX_MESSAGE_LENGTH} ? " Too long to send without Nitro." : "";
    return { url, details: "Mastodon status, minified and compressed · " + lengths + "." + warning };
}

// Returns null for an empty textarea, { error } for an embed that the server would reject, and { url, details } otherwise
async function makeUrl(text) {
    if (text === "") {
        return null;
    }
    if (mastodon.checked) {
        return makeMastodonUrl(text);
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
        url = urlPrefix + base64url(await compress(embed));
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
mastodon.addEventListener("change", update);
copy.addEventListener("click", () => navigator.clipboard.writeText(url).then(() => { copy.textContent = "Copied"; }));
for (const name of ["mastodon-example", "mastodon-fields-example"]) {
    document.getElementById("use-" + name).addEventListener("click", () => {
        input.value = document.getElementById(name).textContent;
        mastodon.checked = true;
        update();
    });
}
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
    if (url.pathname.startsWith(ACTIVITY_PREFIX) || url.pathname.startsWith(API_PREFIX)) {
        return mastodonResponse(request, url);
    }
    if (url.pathname.startsWith(MASTODON_TEST_PREFIX)) {
        return mastodonTestPageResponse(request, url);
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

        const warnings: string[] = [];
        // Discord requests the http:// URL that was pasted, which Netlify redirects to https://
        const requestedLength = request.url.replace(/^https:/, "http:").length;
        if (requestedLength > MAX_URL_LENGTH) {
            warnings.push(`This page's http:// URL is ${requestedLength} characters long, and Discord previews no URL over ${MAX_URL_LENGTH} characters.`);
        }

        if (embed.startsWith(MASTODON_MARKER)) {
            const data = embed.slice(MASTODON_MARKER.length);
            const status = parseMastodonStatus(await decompressNamed(data, decodeBase62, `The Mastodon status after "${MASTODON_MARKER}"`));
            received = JSON.stringify(status);
            const activityUrl = `https://${url.host}${ACTIVITY_PREFIX}${data}`;
            if (activityUrl.length > MAX_URL_LENGTH) {
                warnings.push(`The activity link is ${activityUrl.length} characters long, over ${MAX_URL_LENGTH}, the longest that worked in testing.`);
            }
            const intro = [
                `<h1>Discord embed: Mastodon status</h1>`,
                `<p>Discord should fetch the status from <a href="${escapeHtml(`${API_PREFIX}${data}`)}">${escapeHtml(API_PREFIX)}…</a>, the API URL of the activity link.</p>`,
                warningsHtml(warnings),
            ].join("\n");
            return mastodonPageResponse(headers, "Discord embed tester", activityUrl, intro, `<h2>Mastodon status</h2>\n<pre>${escapeHtml(JSON.stringify(status, null, 4))}</pre>`);
        }

        let source = "";
        if (!embed.startsWith("{") && !embed.startsWith("<")) {
            try {
                embed = await decompress(decodeBase64url(embed));
            } catch (e) {
                if (!(e instanceof EmbedError)) {
                    throw e;
                }
                throw new EmbedError(`The embed starts with neither "{" (JSON), "<" (HTML) nor "${MASTODON_MARKER}" (Mastodon status), so it must be compressed, but ${e.message}`);
            }
            received = embed;
            source = ", from a compressed URL";
            if (!embed.startsWith("{") && !embed.startsWith("<")) {
                throw new EmbedError(`The decompressed embed starts with neither "{" (JSON) nor "<" (HTML).`);
            }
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
    path: ["/discord", "/d/*", "/discord-mastodon/*", "/users/a/statuses/*", "/api/v1/statuses/*"],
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

function decodeBase64url(data: string): Uint8Array<ArrayBuffer> {
    // atob would also take "+", "/" and "=", and throws on a length 1 more than a multiple of 4
    if (!/^[A-Za-z0-9_-]+$/.test(data) || data.length % 4 === 1) {
        throw new EmbedError("the compressed data isn't valid base64url.");
    }
    return Uint8Array.from(atob(data.replaceAll("-", "+").replaceAll("_", "/")), char => char.charCodeAt(0));
}

// See BASE62_ALPHABET. Decoding 2,000 characters takes 3 ms.
function decodeBase62(data: string): Uint8Array<ArrayBuffer> {
    if (!/^[0-9A-Za-z]+$/.test(data)) {
        throw new EmbedError("the compressed data isn't valid base62: it has characters other than letters and digits.");
    }
    let number = 0n;
    for (const char of data) {
        number = number * 62n + BigInt(BASE62_ALPHABET.indexOf(char));
    }
    const hex = number.toString(16);
    if (hex.length % 2 !== 1 || hex[0] !== "1") {
        throw new EmbedError("the compressed data isn't valid base62: its bytes don't start with 0x01.");
    }
    return Uint8Array.from(hex.slice(1).match(/../g) ?? [], pair => parseInt(pair, 16));
}

// Reverses the compression of the /discord page, once decoded from base64url or base62: deflate, then the dictionary
async function decompress(compressed: Uint8Array<ArrayBuffer>): Promise<string> {
    let tokens: Uint8Array;
    try {
        tokens = new Uint8Array(await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    } catch (e) {
        if (!(e instanceof TypeError)) {
            throw e;
        }
        throw new EmbedError(`the compressed data isn't valid deflate data: ${e.message}.`);
    }
    const bytes: number[] = [];
    for (let i = 0; i < tokens.length;) {
        if (tokens[i] === ESCAPE_BYTE) {
            // The escaped character's UTF-8 bytes, whose count the first byte gives
            const first = tokens[i + 1];
            const length = first === undefined ? 0 : first < 0x80 ? 1 : first >= 0xF0 ? 4 : first >= 0xE0 ? 3 : 2;
            if (length === 0 || i + 1 + length > tokens.length) {
                throw new EmbedError("the decompressed data ends in the middle of an escaped character.");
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
        throw new EmbedError("the decompressed data isn't valid UTF-8.");
    }
}

// Decompresses, saying what was being decompressed if it fails
async function decompressNamed(data: string, decode: (data: string) => Uint8Array<ArrayBuffer>, what: string): Promise<string> {
    try {
        return await decompress(decode(data));
    } catch (e) {
        if (!(e instanceof EmbedError)) {
            throw e;
        }
        throw new EmbedError(`${what} can't be decompressed: ${e.message}`);
    }
}

function parseMastodonStatus(text: string): Record<string, unknown> {
    let status: unknown;
    try {
        status = JSON.parse(text);
    } catch (e) {
        if (!(e instanceof SyntaxError)) {
            throw e;
        }
        throw new EmbedError(`The Mastodon status is invalid JSON: ${e.message}`);
    }
    if (!isObject(status)) {
        throw new EmbedError("The Mastodon status must be a JSON object: {...}.");
    }
    return status;
}

// The activity link and the API URL of Mastodon embeds. Every request is logged, which shows in the Netlify logs what Discord
// requested even when it shows no Mastodon embed.
async function mastodonResponse(request: Request, url: URL): Promise<Response> {
    console.log(`Mastodon embed: ${request.method} ${request.url} (${request.headers.get("user-agent")})`);
    if (url.pathname.startsWith(ACTIVITY_PREFIX)) {
        // In case Discord fetches the activity link itself
        return Response.redirect(`${url.origin}${API_PREFIX}${request.url.slice(url.origin.length + ACTIVITY_PREFIX.length)}`, 302);
    }
    const headers = { "cache-control": "no-store" };
    const id = url.pathname.slice(API_PREFIX.length);
    const named = NAMED_STATUSES.get(id);
    if (named !== undefined) {
        return Response.json(named, { headers });
    }
    try {
        return Response.json(parseMastodonStatus(await decompressNamed(id, decodeBase62, "The id")), { headers });
    } catch (e) {
        if (!(e instanceof EmbedError)) {
            throw e;
        }
        return Response.json(mastodonErrorStatus(e.message, url), { headers });
    }
}

// A status that Discord shows as a Mastodon embed, with what fixupx.com sends: the first video of https://x.com/aj_dev_smith/status/2136537000954175521
// and the text of the post that it quotes. The video goes through api.fxtwitter.com's redirect to video.twimg.com, as with fixupx.com.
// fixupx.com puts U+FE00 after line breaks, to keep empty lines.
const MASTODON_EXAMPLE = {
    id: "2136537000954175521",
    url: "https://x.com/aj_dev_smith/status/2136537000954175521",
    uri: "https://x.com/aj_dev_smith/status/2136537000954175521",
    created_at: "2026-12-25T18:58:10.000Z",
    edited_at: null,
    reblog: null,
    in_reply_to_id: null,
    in_reply_to_account_id: null,
    language: "en",
    content: "oh cool I'm going to use this to learn all star<br><br>"
        + `<blockquote><b><a href="https://x.com/colooooors/status/2135285539339121084">Quoting</a> david (<a href="https://x.com/colooooors">@colooooors</a>)</b><br>\uFE00<br>`
        + "I made a photorealistic pianist that plays any MIDI file in your browser.<br>\uFE00\uFE00<br>\uFE00\uFE00"
        + `Pick from 300+ pieces or drop in your own: <a href="https://piano.colooooors.pages.dev/">https://piano.colooooors.pages.dev/</a></blockquote>`,
    spoiler_text: "",
    visibility: "public",
    application: { website: null },
    media_attachments: [{
        id: "2136536234587774976",
        type: "video",
        url: "https://api.fxtwitter.com/2/go?url=https%3A%2F%2Fvideo.twimg.com%2Famplify_video%2F2136536234587774976%2Fvid%2Favc1%2F2076x1804%2FGv1rT-waNs0JmMOM.mp4%3Ftag%3D29",
        preview_url: "https://pbs.twimg.com/amplify_video_thumb/2136536234587774976/img/sJTry4hQi5F4l6g8.jpg",
        remote_url: null,
        preview_remote_url: null,
        text_url: null,
        description: null,
        meta: { original: { width: 1038, height: 902, size: "1038x902", aspect: 1038 / 902 } },
    }],
    account: {
        id: "1107412723183349761",
        display_name: "A.J.",
        username: "aj_dev_smith",
        acct: "aj_dev_smith",
        url: "https://x.com/aj_dev_smith",
        uri: "https://x.com/aj_dev_smith",
        created_at: "2019-03-17T22:45:42.000Z",
        locked: false,
        bot: false,
        discoverable: true,
        indexable: false,
        group: false,
        avatar: "https://pbs.twimg.com/profile_images/1657484206518280192/fpHqBs1a_200x200.jpg",
        avatar_static: "https://pbs.twimg.com/profile_images/1657484206518280192/fpHqBs1a_200x200.jpg",
        header: "",
        header_static: "",
        followers_count: 2063,
        following_count: 388,
        statuses_count: 744,
        hide_collections: false,
        noindex: false,
        emojis: [],
        roles: [],
        fields: [],
    },
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
};

// Every field of a Mastodon status, each with its own value, to see which ones Discord uses: each text is the name of its field followed
// by a Discord custom emoji (one of FxEmbed's, with a one-letter name), and each image is a different picture of zez.dev. The account's
// avatars are the favicon turned by 180° and 270°, and the page's icon and apple-touch-icon are the favicon turned by 0° and 90° (see
// mastodonPageResponse). The text also has Mastodon custom emoji: :s: from the status's emojis and :m: from the account's.
// The links point to this tester, with the name of their field after "#". reblog stays null: Mastodon apps would show the reblogged status instead.
const DISCORD_EMOJI = "<:d:1554338262116737044>";
const PUBLIC_FILES = "https://zez.dev";
const MASTODON_FIELDS_EXAMPLE = {
    id: "100000000000000001",
    url: "https://zez.dev/discord#url",
    uri: "https://zez.dev/discord#uri",
    created_at: "2026-01-01T01:01:01.000Z",
    edited_at: "2026-02-02T02:02:02.000Z",
    reblog: null,
    in_reply_to_id: "100000000000000002",
    in_reply_to_account_id: "100000000000000003",
    language: "fr",
    content: `<p>content, escaped ${escapeHtml(DISCORD_EMOJI)} raw ${DISCORD_EMOJI} Mastodon :s: :m: `
        + `<a href="https://zez.dev/discord#content-mention" class="u-url mention">@<span>mention</span></a> `
        + `<a href="https://zez.dev/discord#content-tag" class="mention hashtag" rel="tag">#<span>tag</span></a></p><p>content, paragraph 2</p>`,
    text: `text ${DISCORD_EMOJI}`,
    spoiler_text: `spoiler_text ${DISCORD_EMOJI}`,
    sensitive: true,
    visibility: "public",
    replies_count: 11,
    reblogs_count: 22,
    favourites_count: 33,
    quotes_count: 44,
    application: { name: `application.name ${DISCORD_EMOJI}`, website: "https://zez.dev/discord#application.website" },
    media_attachments: [{
        id: "100000000000000004",
        type: "image",
        url: `${PUBLIC_FILES}/bestmove-hero.png`,
        preview_url: `${PUBLIC_FILES}/workshopshenanigans-hero.png`,
        remote_url: `${PUBLIC_FILES}/overpy-hero.jpg`,
        preview_remote_url: `${PUBLIC_FILES}/wallpaper.jpg`,
        text_url: "https://zez.dev/discord#media_attachments.0.text_url",
        description: `media_attachments.0.description ${DISCORD_EMOJI}`,
        blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
        meta: {
            original: { width: 848, height: 477, size: "848x477", aspect: 848 / 477 },
            small: { width: 400, height: 225, size: "400x225", aspect: 400 / 225 },
            focus: { x: -0.5, y: 0.5 },
        },
    }, {
        id: "100000000000000005",
        type: "video",
        url: "https://api.fxtwitter.com/2/go?url=https%3A%2F%2Fvideo.twimg.com%2Famplify_video%2F2136536234587774976%2Fvid%2Favc1%2F2076x1804%2FGv1rT-waNs0JmMOM.mp4%3Ftag%3D29",
        preview_url: `${PUBLIC_FILES}/purpose-hero.jpeg`,
        remote_url: "https://video.twimg.com/amplify_video/2136536234587774976/vid/avc1/2076x1804/Gv1rT-waNs0JmMOM.mp4?tag=29",
        preview_remote_url: `${PUBLIC_FILES}/favicon_135.png`,
        text_url: "https://zez.dev/discord#media_attachments.1.text_url",
        description: `media_attachments.1.description ${DISCORD_EMOJI}`,
        blurhash: "L6PZfSi_.AyE_3t7t7R**0o#DgR4",
        meta: {
            original: { width: 1038, height: 902, size: "1038x902", aspect: 1038 / 902, frame_rate: "30/1", duration: 12.5, bitrate: 2000000 },
            small: { width: 400, height: 348, size: "400x348", aspect: 400 / 348 },
        },
    }],
    account: {
        id: "100000000000000006",
        username: `account.username ${DISCORD_EMOJI}`,
        acct: `account.acct ${DISCORD_EMOJI}`,
        display_name: `account.display_name ${DISCORD_EMOJI} :m:`,
        note: `<p>account.note ${escapeHtml(DISCORD_EMOJI)}</p>`,
        url: "https://zez.dev/discord#account.url",
        uri: "https://zez.dev/discord#account.uri",
        created_at: "2026-03-03T03:03:03.000Z",
        last_status_at: "2026-04-04",
        locked: true,
        bot: true,
        discoverable: true,
        indexable: true,
        group: false,
        avatar: `${PUBLIC_FILES}/favicon_180.png`,
        avatar_static: `${PUBLIC_FILES}/favicon_270.png`,
        header: `${PUBLIC_FILES}/relationships-hero.jpg`,
        header_static: `${PUBLIC_FILES}/chessboard_blue.jpg`,
        followers_count: 1001,
        following_count: 1002,
        statuses_count: 1003,
        hide_collections: false,
        noindex: false,
        emojis: [{ shortcode: "m", url: `${PUBLIC_FILES}/youtube.png`, static_url: `${PUBLIC_FILES}/pfp_64x64.png`, visible_in_picker: true }],
        roles: [{ id: "1", name: `account.roles.0.name ${DISCORD_EMOJI}`, color: "#ff0000" }],
        fields: [{ name: `account.fields.0.name ${DISCORD_EMOJI}`, value: `account.fields.0.value ${DISCORD_EMOJI}`, verified_at: "2026-05-05T05:05:05.000Z" }],
    },
    mentions: [{ id: "100000000000000007", username: `mentions.0.username ${DISCORD_EMOJI}`, acct: `mentions.0.acct ${DISCORD_EMOJI}`, url: "https://zez.dev/discord#mentions.0.url" }],
    tags: [{ name: `tags.0.name ${DISCORD_EMOJI}`, url: "https://zez.dev/discord#tags.0.url" }],
    emojis: [{ shortcode: "s", url: `${PUBLIC_FILES}/exit-2.png`, static_url: `${PUBLIC_FILES}/favicon_45.png`, visible_in_picker: true }],
    card: {
        url: "https://zez.dev/discord#card.url",
        title: `card.title ${DISCORD_EMOJI}`,
        description: `card.description ${DISCORD_EMOJI}`,
        type: "link",
        author_name: `card.author_name ${DISCORD_EMOJI}`,
        author_url: "https://zez.dev/discord#card.author_url",
        provider_name: `card.provider_name ${DISCORD_EMOJI}`,
        provider_url: "https://zez.dev/discord#card.provider_url",
        html: "",
        width: 200,
        height: 200,
        image: `${PUBLIC_FILES}/pfp_200x200.png`,
        embed_url: "",
        blurhash: null,
    },
    poll: {
        id: "100000000000000008",
        expires_at: "2027-06-06T06:06:06.000Z",
        expired: false,
        multiple: true,
        votes_count: 55,
        voters_count: 66,
        options: [{ title: `poll.options.0.title ${DISCORD_EMOJI}`, votes_count: 7 }, { title: `poll.options.1.title ${DISCORD_EMOJI}`, votes_count: 8 }],
        emojis: [],
        voted: false,
        own_votes: [],
    },
    // Quote posts, since Mastodon 4.4
    quote: {
        state: "accepted",
        quoted_status: {
            id: "100000000000000009",
            url: "https://zez.dev/discord#quote.quoted_status.url",
            uri: "https://zez.dev/discord#quote.quoted_status.uri",
            created_at: "2026-07-07T07:07:07.000Z",
            content: `<p>quote.quoted_status.content ${escapeHtml(DISCORD_EMOJI)}</p>`,
            spoiler_text: `quote.quoted_status.spoiler_text ${DISCORD_EMOJI}`,
            sensitive: false,
            visibility: "public",
            language: "en",
            media_attachments: [{
                id: "100000000000000010",
                type: "image",
                url: `${PUBLIC_FILES}/exe-2.png`,
                preview_url: `${PUBLIC_FILES}/favicon_22.5.png`,
                description: `quote.quoted_status.media_attachments.0.description ${DISCORD_EMOJI}`,
                meta: { original: { width: 1000, height: 1000, size: "1000x1000", aspect: 1 } },
            }],
            account: {
                id: "100000000000000011",
                username: `quote.quoted_status.account.username ${DISCORD_EMOJI}`,
                acct: `quote.quoted_status.account.acct ${DISCORD_EMOJI}`,
                display_name: `quote.quoted_status.account.display_name ${DISCORD_EMOJI}`,
                url: "https://zez.dev/discord#quote.quoted_status.account.url",
                avatar: `${PUBLIC_FILES}/favicon_225.png`,
                avatar_static: `${PUBLIC_FILES}/favicon_315.png`,
            },
            mentions: [],
            tags: [],
            emojis: [],
            card: null,
            poll: null,
        },
    },
};

// Statuses that the API also serves by name, without the length limit of URLs: https://zez.dev/discord-mastodon/{name} shows them
const NAMED_STATUSES = new Map<string, Record<string, unknown>>([["example", MASTODON_EXAMPLE], ["fields", MASTODON_FIELDS_EXAMPLE]]);

// A status from this tester, with the same fields as the example, which Discord is known to accept
function testerStatus(acct: string, content: string) {
    const testerUrl = "https://zez.dev/discord";
    const avatar = "https://zez.dev/favicon.png";
    return {
        ...MASTODON_EXAMPLE,
        id: "1",
        url: testerUrl,
        uri: testerUrl,
        created_at: new Date().toISOString(),
        content,
        media_attachments: [],
        account: { ...MASTODON_EXAMPLE.account, id: "1", display_name: "Discord embed tester", username: acct, acct, url: testerUrl, uri: testerUrl, avatar, avatar_static: avatar },
    };
}

// Followed by what Discord requested, which shows what it passed on from the activity link of a /discord-mastodon/ test: percent-encoded
// as the URL parser of the edge function gives it, cut in the middle when long
function mastodonErrorStatus(message: string, url: URL) {
    const shown = (text: string) => escapeHtml(text.length > 300 ? `${text.slice(0, 150)}…${text.slice(-150)}` : text);
    const id = url.pathname.slice(API_PREFIX.length);
    const query = url.search.slice(1);
    return testerStatus("error", [
        `<b>Invalid Mastodon status</b>`,
        "",
        escapeHtml(message),
        "",
        `Id after ${escapeHtml(API_PREFIX)}: ${id.length} characters: <code>${shown(id)}</code>`,
        query === "" ? "No query string" : `Query string: ${query.length} characters: <code>${shown(query)}</code>`,
    ].join("<br>"));
}

const MASTODON_DOCUMENTATION = `<h2 id="mastodon-embeds">Mastodon embeds</h2>
<p>When a page has <code>&lt;link rel="alternate" type="application/activity+json" href="https://{host}/users/{user}/statuses/{id}"&gt;</code>,
Discord fetches the status from the Mastodon API of that host, <code>https://{host}${API_PREFIX}{id}</code>, and makes the embed from its JSON
instead of the page's Open Graph tags. This is how fixupx.com makes its embeds.</p>
<ul>
<li>Discord only checks the shape of the link: <code>{id}</code> can only have letters and digits. With any other ASCII character, Discord shows the Open Graph tags.</li>
<li>Discord drops the query string: from <code>${ACTIVITY_PREFIX}1?abc</code>, it fetches <code>${API_PREFIX}1</code>.</li>
<li>Links of 2,000 characters work (tested with a 2,000-digit id).</li>
<li>With the Mastodon box checked, this page makes <code>/d/${MASTODON_MARKER}{compressed status}</code> URLs, whose activity link is <code>${ACTIVITY_PREFIX}{compressed status}</code>.
The status is compressed like other embeds, then written in base62 (letters and digits): the bytes, after a 0x01 byte that keeps their leading zeros, as one big number.
This is 0.8% longer than base64url: 1,265 characters instead of 1,255 for the example.</li>
</ul>
<h3>Testing activity links</h3>
<p><code>https://zez.dev${MASTODON_TEST_PREFIX}{anything}</code> is a page whose activity link is <code>https://zez.dev${ACTIVITY_PREFIX}{anything}</code>,
with everything after <code>${MASTODON_TEST_PREFIX}</code> as the browser sent it, percent-encoded or not, query string included.
When the id isn't a compressed status, the API answers with a status that says why, followed by what Discord requested: the id after
<code>${API_PREFIX}</code> and the query string, with their lengths. The ids <code>example</code> and <code>fields</code> serve the examples below. The footer shows the page's <code>og:site_name</code>, "Mastodon test: id of N characters",
the length of what the page put after <code>${ACTIVITY_PREFIX}</code>. If Discord shows "Mastodon status not fetched", it didn't accept the activity link.</p>
<h3>What Discord shows</h3>
<ul>
<li>Author: <code>account.avatar</code>, round, and <code>account.display_name</code> and <code>account.acct</code>, as "Name (@acct)", not the page's <code>og:title</code>.
Discord showed the error status of this tester, whose acct is "error", as "Discord embed tester (@error@zez.dev)".</li>
<li>Text: <code>content</code>, as HTML: <code>br</code>, <code>b</code>, <code>i</code>, <code>a</code>, <code>blockquote</code>, <code>code</code> and <code>pre</code> work. fixupx.com puts U+FE00 after line breaks, to keep empty lines.</li>
<li>Media: <code>media_attachments</code>. Over 20 images show, but only the first video.</li>
<li>Footer: the page's <code>og:site_name</code> (or the <code>provider_name</code> of its oEmbed, which fixupx.com has), and <code>created_at</code> as the time.</li>
<li>Color bar: the page's <code>theme-color</code>.</li>
<li>Ignored: <code>poll</code>, <code>card</code> and <code>spoiler_text</code>.</li>
</ul>
<h3>Not verified yet</h3>
<ul>
<li>Which fields are required: the example has every field that fixupx.com sends.</li>
<li>Where the footer icon comes from: the pages of this tester have the favicon as their icon and, turned by 90°, as their <code>apple-touch-icon</code>
(the first test had the avatar as <code>apple-touch-icon</code> and a footer icon, and the error status of this tester showed none when the page had neither).</li>
<li>The color bar without <code>theme-color</code>, which the pages of this tester don't have.</li>
</ul>
<p>If Discord shows "Mastodon status not fetched", it used the page's Open Graph tags: it didn't fetch the status, or couldn't use it.
If the id in the API URL isn't a valid status, the API returns a status that describes the error.
Every request to the activity link and the API is logged in the Netlify function logs, which shows whether Discord fetched the activity link itself.</p>
<h3>Example</h3>
<p><button id="use-mastodon-example" type="button">Use this example</button></p>
<pre id="mastodon-example">${escapeHtml(JSON.stringify(MASTODON_EXAMPLE, null, 4))}</pre>
<h3 id="mastodon-fields">Every field</h3>
<p>Every field of a Mastodon status, each with its own value, to see which ones Discord uses. Each text is the name of its field, followed by a Discord custom emoji.
Each image is a different picture: the account's <code>avatar</code> and <code>avatar_static</code> are the favicon turned by 180° and 270°,
and the page has the favicon as its icon and, turned by 90°, as its <code>apple-touch-icon</code>. The links point to this page, with the name of their field after "#".</p>
<p>It is too long for a URL, even compressed: to see it in Discord, send <a href="https://zez.dev${MASTODON_TEST_PREFIX}fields">https://zez.dev${MASTODON_TEST_PREFIX}fields</a>,
whose API URL serves it by name (as <a href="https://zez.dev${MASTODON_TEST_PREFIX}example">${MASTODON_TEST_PREFIX}example</a> serves the example above).
To make a URL of it, remove fields until it fits.</p>
<p><button id="use-mastodon-fields-example" type="button">Use this example</button></p>
<pre id="mastodon-fields-example">${escapeHtml(JSON.stringify(MASTODON_FIELDS_EXAMPLE, null, 4))}</pre>`;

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
        warningsHtml(warnings),
        `<h2>Tags in &lt;head&gt;</h2>\n<pre>${escapeHtml(headTags)}</pre>`,
        prettyJson === null ? "" : `<h2>Component embed JSON</h2>\n<pre>${escapeHtml(prettyJson)}</pre>`,
    ].join("\n");
    return new Response(htmlDocument(headTags, embedPageBody(body), HASH_CHECK_SCRIPT), { status: 200, headers });
}

// Its Open Graph tags describe an error, which Discord shows instead of the Mastodon embed if it didn't fetch the status, or couldn't
// use it. The Mastodon embed shows og:site_name in its footer, here with a Discord custom emoji to see if it shows there too. The icon
// and the apple-touch-icon are the favicon turned by 0° and 90°, to see which one is the footer's icon.
function mastodonPageResponse(headers: Record<string, string>, siteName: string, activityUrl: string, intro: string, after: string): Response {
    const headTags = [
        `<link rel="icon" href="${PUBLIC_FILES}/favicon.png">`,
        `<link rel="apple-touch-icon" href="${PUBLIC_FILES}/favicon_90.png">`,
        metaTag("og:site_name", `${siteName} ${DISCORD_EMOJI}`),
        metaTag("og:title", "Mastodon status not fetched"),
        metaTag("og:description", "Discord shows this page's own tags instead of the Mastodon embed: it didn't fetch the status from the activity link, or couldn't use it."),
        `<link rel="alternate" type="application/activity+json" href="${escapeHtml(activityUrl)}">`,
    ].join("\n");
    const body = [intro, `<h2>Tags in &lt;head&gt;</h2>\n<pre>${escapeHtml(headTags)}</pre>`, after].join("\n");
    return new Response(htmlDocument(headTags, embedPageBody(body), HASH_CHECK_SCRIPT), { status: 200, headers });
}

// Everything after /discord-mastodon/ as the browser sent it, query string included, goes in the activity link as is, to test what
// Discord passes on to the API URL
async function mastodonTestPageResponse(request: Request, url: URL): Promise<Response> {
    const id = request.url.slice(url.origin.length + MASTODON_TEST_PREFIX.length);
    const activityUrl = `https://${url.host}${ACTIVITY_PREFIX}${id}`;
    const answer = NAMED_STATUSES.has(id)
        ? `The API answers with the status named ${escapeHtml(id)}`
        : "The API answers with a status that shows what Discord requested from it";
    const intro = [
        `<h1>Mastodon embed test</h1>`,
        `<p>The activity link ends with an id of ${id.length} characters. ${answer} (see <a href="https://zez.dev/discord#mastodon-embeds">Mastodon embeds</a>).</p>`,
    ].join("\n");
    return mastodonPageResponse(await responseHeaders(HASH_CHECK_SCRIPT), `Mastodon test: id of ${id.length} characters`, activityUrl, intro, "");
}

function warningsHtml(warnings: string[]): string {
    return warnings.length === 0 ? "<p>No warnings.</p>" : `<h2>Warnings</h2>\n<ul>\n${warnings.map(warning => `<li>${escapeHtml(warning)}</li>`).join("\n")}\n</ul>`;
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
<p>Paste a <a href="https://docs.discord.com/developers/link-previews/component-embeds">component embed</a> JSON, &lt;meta .../&gt; tags,
or a <a href="#mastodon-embeds">Mastodon status</a>. If the URL would be too long for Discord, it is compressed.</p>
<textarea id="embed" rows="16" spellcheck="false" autofocus></textarea>
<p><label><input type="checkbox" id="mastodon"> Mastodon status: the JSON of <code>${API_PREFIX}{id}</code>, shown as a Mastodon embed</label></p>
<pre id="error" class="error" hidden></pre>
<div id="result" hidden>
<p id="info"></p>
<p><button id="copy" type="button">Copy</button></p>
<pre><a id="url"></a></pre>
</div>
${MASTODON_DOCUMENTATION}`;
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
