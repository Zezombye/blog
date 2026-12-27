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
const ACCOUNTS_PREFIX = "/api/v1/accounts/";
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
document.getElementById("use-mastodon-example").addEventListener("click", () => {
    input.value = document.getElementById("mastodon-example").textContent;
    mastodon.checked = true;
    update();
});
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
    if (url.pathname.startsWith("/users/") || url.pathname.startsWith("/api/")) {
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
            const parsed = parseMastodonStatus(await decompressNamed(data, decodeBase62, `The Mastodon status after "${MASTODON_MARKER}"`));
            received = JSON.stringify(parsed);
            const { input, page } = splitPageOptions(parsed);
            const status = expandStatus(input);
            warnings.push(...mastodonWarnings(status));
            const activityUrl = `https://${url.host}${ACTIVITY_PREFIX}${data}`;
            if (activityUrl.length > MAX_URL_LENGTH) {
                warnings.push(`The activity link is ${activityUrl.length} characters long, over ${MAX_URL_LENGTH}, the longest that worked in testing.`);
            }
            const intro = [
                `<h1>Discord embed: Mastodon status</h1>`,
                `<p>Discord should fetch the status from <a href="${escapeHtml(`${API_PREFIX}${data}`)}">${escapeHtml(API_PREFIX)}…</a>, the API URL of the activity link.</p>`,
                warningsHtml(warnings),
            ].join("\n");
            let statusHtml = `<h2>Mastodon status, as the API serves it</h2>\n<p>With the fields that the URL doesn't carry filled in.</p>\n<pre>${escapeHtml(JSON.stringify(status, null, 4))}</pre>`;
            if (typeof status.in_reply_to_account_id === "string" && isObject(input.in_reply_to_account)) {
                const account = expandAccount({ ...decodeAccountId(status.in_reply_to_account_id), id: status.in_reply_to_account_id });
                statusHtml += `\n<h2>Account of in_reply_to_account_id, as the API serves it</h2>\n<pre>${escapeHtml(JSON.stringify(account, null, 4))}</pre>`;
            }
            return mastodonPageResponse(headers, page, activityUrl, intro, statusHtml);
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
    // All of /users/ and /api/, to log what else Discord requests for Mastodon embeds
    path: ["/discord", "/d/*", "/discord-mastodon/*", "/users/*", "/api/*"],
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
function decodeBase62(data: string, what = "the compressed data"): Uint8Array<ArrayBuffer> {
    if (!/^[0-9A-Za-z]+$/.test(data)) {
        throw new EmbedError(`${what} isn't valid base62: it has characters other than letters and digits.`);
    }
    let number = 0n;
    for (const char of data) {
        number = number * 62n + BigInt(BASE62_ALPHABET.indexOf(char));
    }
    const hex = number.toString(16);
    if (hex.length % 2 !== 1 || hex[0] !== "1") {
        throw new EmbedError(`${what} isn't valid base62: its bytes don't start with 0x01.`);
    }
    return Uint8Array.from(hex.slice(1).match(/../g) ?? [], pair => parseInt(pair, 16));
}

// Like base62() in the script of the /discord page
function encodeBase62(bytes: Uint8Array): string {
    let number = BigInt("0x01" + Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join(""));
    let text = "";
    while (number > 0n) {
        text = BASE62_ALPHABET[Number(number % 62n)] + text;
        number /= 62n;
    }
    return text;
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

// The activity link and the API URLs of Mastodon embeds, and every other path under /users/ and /api/. Every request is logged, which
// shows in the Netlify logs what Discord requested, even when it shows no Mastodon embed.
async function mastodonResponse(request: Request, url: URL): Promise<Response> {
    console.log(`Mastodon embed: ${request.method} ${request.url} (${request.headers.get("user-agent")})`);
    if (url.pathname.startsWith(ACTIVITY_PREFIX)) {
        // In case Discord fetches the activity link itself
        return Response.redirect(`${url.origin}${API_PREFIX}${request.url.slice(url.origin.length + ACTIVITY_PREFIX.length)}`, 302);
    }
    const headers = { "cache-control": "no-store" };
    // The account of in_reply_to_account_id, which Discord shows as "↩ {display_name}"
    if (/^\/api\/v1\/accounts\/[^/]+$/.test(url.pathname)) {
        const id = url.pathname.slice(ACCOUNTS_PREFIX.length);
        let account: Record<string, unknown>;
        try {
            account = decodeAccountId(id);
        } catch (e) {
            if (!(e instanceof EmbedError)) {
                throw e;
            }
            account = { display_name: `Invalid account id: ${e.message}`, username: "error", avatar: "https://zez.dev/favicon_270.png" };
        }
        return Response.json(expandAccount({ ...account, id }), { headers });
    }
    if (!url.pathname.startsWith(API_PREFIX)) {
        return Response.json({ error: "Record not found" }, { status: 404, headers });
    }
    const id = url.pathname.slice(API_PREFIX.length);
    try {
        const named = NAMED_STATUSES.get(id);
        const input = named ?? splitPageOptions(parseMastodonStatus(await decompressNamed(id, decodeBase62, "The id"))).input;
        return Response.json(expandStatus(input), { headers });
    } catch (e) {
        if (!(e instanceof EmbedError)) {
            throw e;
        }
        return Response.json(mastodonErrorStatus(e.message, url), { headers });
    }
}

// Discord shows no Mastodon embed for a status that lacks fields (a status with only content and account fails), but it shows few of
// them: the server fills in the others, so that the URL only has to carry what Discord shows. The fields and their values are those of
// statuses that Discord showed. The fields of the input are kept as they are.
const STATUS_DEFAULTS = {
    id: "1",
    url: "https://zez.dev/discord",
    uri: "https://zez.dev/discord",
    edited_at: null,
    reblog: null,
    // Not needed for the "↩" line of in_reply_to_account_id
    in_reply_to_id: null,
    // Discord then fetches /api/v1/accounts/{in_reply_to_account_id}, and shows no embed if it can't. See in_reply_to_account.
    in_reply_to_account_id: null,
    language: "en",
    content: "",
    spoiler_text: "",
    visibility: "public",
    application: { website: null },
    mentions: [],
    tags: [],
    emojis: [],
    card: null,
    poll: null,
};
const ACCOUNT_DEFAULTS = {
    id: "1",
    display_name: "",
    username: "",
    url: "https://zez.dev/discord",
    created_at: "2026-01-01T00:00:00.000Z",
    locked: false,
    bot: false,
    discoverable: true,
    indexable: false,
    group: false,
    // Discord shows no embed when it isn't a URL, and a broken image when it doesn't load
    avatar: "https://zez.dev/favicon.png",
    header: "",
    header_static: "",
    followers_count: 0,
    following_count: 0,
    statuses_count: 0,
    hide_collections: false,
    noindex: false,
    emojis: [],
    roles: [],
    fields: [],
};

// The status with every field, from what the URL carries (see STATUS_DEFAULTS). created_at defaults to the time of the request.
// in_reply_to_account isn't part of a Mastodon status: it becomes in_reply_to_account_id.
function expandStatus(parsed: Record<string, unknown>, what = "The Mastodon status"): Record<string, unknown> {
    const { in_reply_to_account: replied, ...input } = parsed;
    if (replied !== undefined) {
        if (input.in_reply_to_account_id !== undefined) {
            throw new EmbedError(`${what} can't have both in_reply_to_account and in_reply_to_account_id.`);
        }
        input.in_reply_to_account_id = accountId(expectObject(replied, `${what}'s in_reply_to_account`));
    }
    const media = input.media_attachments ?? [];
    if (!Array.isArray(media)) {
        throw new EmbedError(`${what}'s media_attachments must be an array.`);
    }
    const status: Record<string, unknown> = {
        ...STATUS_DEFAULTS,
        created_at: new Date().toISOString(),
        ...input,
        account: expandAccount(expectObject(input.account ?? {}, `${what}'s account`)),
        media_attachments: media.map((item, index) => expandMedia(expectObject(item, `${what}'s media_attachments[${index}]`), index, what)),
    };
    if (input.poll !== undefined && input.poll !== null) {
        const poll = expectObject(input.poll, `${what}'s poll`);
        if (!Array.isArray(poll.options)) {
            throw new EmbedError(`${what}'s poll must have an options array.`);
        }
        status.poll = {
            id: "1", expires_at: null, expired: false, multiple: false, votes_count: 0, voters_count: null, emojis: [], voted: false, own_votes: [],
            ...poll,
            options: poll.options.map((option, index) => ({ votes_count: null, ...expectObject(option, `${what}'s poll option ${index}`) })),
        };
    }
    // Quote posts, since Mastodon 4.4
    if (input.quote !== undefined && input.quote !== null) {
        const quote = expectObject(input.quote, `${what}'s quote`);
        status.quote = {
            state: "accepted",
            ...quote,
            quoted_status: expandStatus(expectObject(quote.quoted_status ?? {}, `${what}'s quote.quoted_status`), `${what}'s quoted status`),
        };
    }
    return status;
}

// The id of an account that the accounts API serves: the base62 of its JSON, not compressed, which would make expandStatus asynchronous
function accountId(account: Record<string, unknown>): string {
    return encodeBase62(new TextEncoder().encode(JSON.stringify(account)));
}

function decodeAccountId(id: string): Record<string, unknown> {
    const bytes = decodeBase62(id, "the account id");
    let account: unknown;
    try {
        account = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch (e) {
        if (!(e instanceof TypeError || e instanceof SyntaxError)) {
            throw e;
        }
        throw new EmbedError(`the account id isn't the base62 of JSON: ${e.message}`);
    }
    return expectObject(account, "The account of the id");
}

function expandAccount(account: Record<string, unknown>): Record<string, unknown> {
    return {
        ...ACCOUNT_DEFAULTS,
        acct: account.username ?? ACCOUNT_DEFAULTS.username,
        uri: account.url ?? ACCOUNT_DEFAULTS.url,
        avatar_static: account.avatar ?? ACCOUNT_DEFAULTS.avatar,
        ...account,
    };
}

// type defaults to video for a URL that ends in a video extension, image otherwise. meta.original gets its size and aspect from its
// width and height.
function expandMedia(media: Record<string, unknown>, index: number, what: string): Record<string, unknown> {
    if (typeof media.url !== "string") {
        throw new EmbedError(`${what}'s media_attachments[${index}] must have a url.`);
    }
    const type = media.type ?? (VIDEO_EXTENSION.test(media.url.split(/[?#]/)[0]) ? "video" : "image");
    const original = isObject(media.meta) && isObject(media.meta.original) ? media.meta.original : undefined;
    const { width, height } = original ?? {};
    const meta = original !== undefined && typeof width === "number" && typeof height === "number"
        ? { ...(media.meta as Record<string, unknown>), original: { size: `${width}x${height}`, aspect: width / height, ...original } }
        : media.meta ?? {};
    return {
        id: String(index + 1),
        type,
        preview_url: type === "image" ? media.url : null,
        remote_url: null,
        preview_remote_url: null,
        text_url: null,
        description: null,
        ...media,
        meta,
    };
}

type PageOptions = { site_name: string, icon: string, theme_color: string | null };
const PAGE_DEFAULTS: PageOptions = { site_name: "Discord embed tester", icon: "https://zez.dev/favicon.png", theme_color: null };

// "page" isn't part of the status: it sets the tags of the /d/$ page, which Discord reads before fetching the status
function splitPageOptions(parsed: Record<string, unknown>): { input: Record<string, unknown>, page: PageOptions } {
    const { page: options, ...input } = parsed;
    const page = { ...PAGE_DEFAULTS };
    for (const [key, value] of Object.entries(expectObject(options ?? {}, "The page options"))) {
        if (!Object.hasOwn(PAGE_DEFAULTS, key)) {
            throw new EmbedError(`The page options can only have ${Object.keys(PAGE_DEFAULTS).join(", ")}, not ${key}.`);
        }
        if (typeof value !== "string") {
            throw new EmbedError(`The page option ${key} must be a string.`);
        }
        page[key as keyof PageOptions] = value;
    }
    return { input, page };
}

// What made Discord show no embed in testing
function mastodonWarnings(status: Record<string, unknown>): string[] {
    const warnings: string[] = [];
    if (!isHttpUrl((status.account as Record<string, unknown>).avatar)) {
        warnings.push("The account's avatar isn't an http(s) URL: Discord then shows no embed.");
    }
    for (const [index, media] of (status.media_attachments as Record<string, unknown>[]).entries()) {
        if (media.type === "video" && (!isHttpUrl(media.preview_url) || media.preview_url === media.url)) {
            const preview = media.preview_url === media.url ? "the video's own URL" : "not an http(s) URL";
            warnings.push(`media_attachments[${index}] is a video whose preview_url is ${preview}: Discord then shows no embed. It must be an image that loads.`);
        }
    }
    return warnings;
}

function isHttpUrl(value: unknown): boolean {
    return typeof value === "string" && URL.canParse(value) && /^https?:$/.test(new URL(value).protocol);
}

function expectObject(value: unknown, what: string): Record<string, unknown> {
    if (!isObject(value)) {
        throw new EmbedError(`${what} must be a JSON object: {...}.`);
    }
    return value;
}

// A status that Discord shows as a Mastodon embed, like fixupx.com's for https://x.com/aj_dev_smith/status/2136537000954175521: its first
// video, and the text of the post that it quotes. The video goes through api.fxtwitter.com's redirect to video.twimg.com, as with fixupx.com.
// fixupx.com puts U+FE00 after line breaks, to keep empty lines.
const MASTODON_EXAMPLE = {
    created_at: "2026-12-25T18:58:10.000Z",
    content: "oh cool I'm going to use this to learn all star<br><br>"
        + `<blockquote><b><a href="https://x.com/colooooors/status/2135285539339121084">Quoting</a> david (<a href="https://x.com/colooooors">@colooooors</a>)</b><br>\uFE00<br>`
        + "I made a photorealistic pianist that plays any MIDI file in your browser.<br>\uFE00\uFE00<br>\uFE00\uFE00"
        + `Pick from 300+ pieces or drop in your own: <a href="https://piano.colooooors.pages.dev/">https://piano.colooooors.pages.dev/</a></blockquote>`,
    media_attachments: [{
        type: "video",
        url: "https://api.fxtwitter.com/2/go?url=https%3A%2F%2Fvideo.twimg.com%2Famplify_video%2F2136536234587774976%2Fvid%2Favc1%2F2076x1804%2FGv1rT-waNs0JmMOM.mp4%3Ftag%3D29",
        preview_url: "https://pbs.twimg.com/amplify_video_thumb/2136536234587774976/img/sJTry4hQi5F4l6g8.jpg",
        meta: { original: { width: 1038, height: 902 } },
    }],
    account: {
        display_name: "A.J.",
        username: "aj_dev_smith",
        url: "https://x.com/aj_dev_smith",
        avatar: "https://pbs.twimg.com/profile_images/1657484206518280192/fpHqBs1a_200x200.jpg",
    },
};

// Statuses that the API also serves by name, without the length limit of URLs: https://zez.dev/discord-mastodon/{name} shows them
const NAMED_STATUSES = new Map<string, Record<string, unknown>>([["example", MASTODON_EXAMPLE]]);

function testerStatus(username: string, content: string) {
    return expandStatus({ content, account: { display_name: "Discord embed tester", username, avatar: "https://zez.dev/favicon.png" } });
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
This is 0.8% longer than base64url.</li>
</ul>
<h3>Testing activity links</h3>
<p><code>https://zez.dev${MASTODON_TEST_PREFIX}{anything}</code> is a page whose activity link is <code>https://zez.dev${ACTIVITY_PREFIX}{anything}</code>,
with everything after <code>${MASTODON_TEST_PREFIX}</code> as the browser sent it, percent-encoded or not, query string included.
When the id isn't a compressed status, the API answers with a status that says why, followed by what Discord requested: the id after
<code>${API_PREFIX}</code> and the query string, with their lengths. The id <code>example</code> serves the example below. The footer shows the page's <code>og:site_name</code>, "Mastodon test: id of N characters",
the length of what the page put after <code>${ACTIVITY_PREFIX}</code>. If Discord shows "Mastodon status not fetched", it didn't accept the activity link.</p>
<h3>What Discord shows</h3>
<p>Tested with a status for each field, with the field's name as its value.</p>
<ul>
<li>Author: <code>account.display_name</code> and "(@<code>account.username</code>@{host})", cut at about 70 characters, linking to <code>account.url</code>,
with <code>account.avatar</code> as a round icon (not <code>avatar_static</code>). With an empty <code>display_name</code>, only "@{username}@{host}";
with an empty <code>username</code>, "(@@{host})".</li>
<li>Reply: with <code>in_reply_to_account_id</code>, Discord fetches <code>${ACCOUNTS_PREFIX}{in_reply_to_account_id}</code> and shows "↩ {display_name}" of that account
above the text, in small text with a gray ↩ (or "↩ @{username}@{host}" with an empty <code>display_name</code>), linking to the account's <code>url</code>, without its avatar.
<code>in_reply_to_id</code> isn't needed. fixupx.com doesn't use this: it starts <code>content</code> with
<code>&lt;sub&gt;↩ &lt;a href="{profile URL}"&gt;{name} (@{handle})&lt;/a&gt;&lt;/sub&gt;&lt;br&gt;</code>, which looks the same, but with a ↩ in the color of the text.</li>
<li>Title: <code>spoiler_text</code>, linking to the pasted URL. <code>sensitive</code> doesn't blur the media.</li>
<li>Text: <code>content</code>, cut (followed by "…", in the middle of a word) after 1,000 UTF-8 bytes of its Markdown: letters, digits, spaces and commas count 1,
"é" and "ß" 2, "あ" 3, and Markdown characters such as "." and "-" count 2, escaped with a backslash, as line breaks seem to. Formatting doesn't count:
neither the <code>**</code> of bold nor the URLs of links, whose text isn't escaped. Also cut after 20 lines, and after about 200 emoji, without "…" (199 😀 showed). As HTML: <code>br</code>, <code>b</code>, <code>i</code>, <code>a</code>, <code>blockquote</code>, <code>code</code> and <code>pre</code> work,
and so do the links of mentions and hashtags, without <code>mentions</code> and <code>tags</code>. fixupx.com puts U+FE00 after line breaks, to keep empty lines.
After it, the <code>description</code> of the first image.</li>
<li>Poll: the <code>title</code> of each of <code>poll.options</code>, as a list, without the counts.</li>
<li>Quote (<code>quote.quoted_status</code>, as Mastodon 4.4 has them): its <code>account.display_name</code>, linking to its <code>url</code>, then its <code>spoiler_text</code> and its <code>content</code>.
Not its media.</li>
<li>Media: the <code>url</code> of images (not <code>preview_url</code> nor the remote URLs), and the <code>url</code> of videos, with <code>preview_url</code> as their cover:
an image that must load, shown whole inside the player (like <code>object-fit: contain</code>), which keeps the video's aspect ratio. <code>meta</code> isn't needed. Several images show in a grid, like a Media Gallery (over 20 show), but only the first video. After an image, a video doesn't show;
after a video, an image doesn't show either, but becomes the video's cover.</li>
<li>Footer: the page's <code>og:site_name</code> (or the <code>provider_name</code> of its oEmbed, which fixupx.com has), with the page's <code>apple-touch-icon</code>
as its icon (not its <code>rel="icon"</code>), and <code>created_at</code> as the time.</li>
<li>Color bar: the page's <code>theme-color</code>, else #6363ff, Mastodon's purple. Gray when Discord shows the Open Graph tags instead.</li>
<li>Discord custom emoji (<code>&lt;:name:id&gt;</code>) only show in the title and in the quoted status's author and title: not in the text, the author, the poll,
the image descriptions nor the footer. Mastodon custom emoji (<code>:shortcode:</code> with <code>emojis</code>) don't show.</li>
<li>Ignored: <code>url</code>, the counts, <code>edited_at</code>, <code>language</code>, <code>text</code>, <code>application</code>, <code>card</code>, <code>mentions</code>,
<code>tags</code>, <code>emojis</code>, and the account's <code>note</code>, <code>bot</code>, <code>locked</code>, <code>roles</code>, <code>fields</code>, counts and header.</li>
<li>No embed at all: when fields are missing (even with <code>id</code>, <code>created_at</code>, <code>content</code>, <code>media_attachments</code> and an account
with 6 fields), when the account's <code>avatar</code> isn't a URL (empty or "none"; a URL that gives 404 shows a broken image instead), when a video's
<code>preview_url</code> isn't an image that loads (null, empty, a 404, or the video's own URL), and when <code>${ACCOUNTS_PREFIX}{in_reply_to_account_id}</code>
doesn't answer with an account. The page warns of avatars and covers that aren't http(s) URLs, and of covers that are the video itself.</li>
</ul>
<h3>What the URL carries</h3>
<p>Only what Discord shows: the server fills in every other field of a Mastodon status, which Discord needs, and keeps the fields of the URL as they are.</p>
<ul>
<li><code>content</code>, <code>spoiler_text</code>, and <code>created_at</code> (the time of the request if missing).</li>
<li><code>account</code>: <code>display_name</code>, <code>username</code>, <code>url</code> and <code>avatar</code> (default the favicon).</li>
<li><code>in_reply_to_account</code>, which isn't part of a Mastodon status: an account like <code>account</code>, which the server turns into <code>in_reply_to_account_id</code>,
the base62 of its JSON. <code>${ACCOUNTS_PREFIX}{id}</code> then serves the account. Its <code>url</code> can be the replied post's, which the "↩" line then links to.</li>
<li><code>media_attachments</code>: <code>url</code>, <code>type</code> (<code>image</code> or <code>video</code>; if missing, video when the URL ends in .mp4, .webm or .mov),
<code>preview_url</code> for the cover of videos, <code>description</code>, and <code>meta.original</code> with <code>width</code> and <code>height</code>.</li>
<li><code>poll.options</code>, each with its <code>title</code>.</li>
<li><code>quote.quoted_status</code>, with the same fields as the status.</li>
<li><code>page</code>, which isn't part of the status: the tags of the <code>/d/${MASTODON_MARKER}</code> page, which Discord reads before fetching the status.
<code>site_name</code> (default "Discord embed tester") and <code>icon</code> (default the favicon) for the footer, and <code>theme_color</code> (none by default).</li>
</ul>
<h3>Not verified yet</h3>
<ul>
<li>Which other punctuation counts 2, whether the limits of the text also apply to the quoted status's, and whether the "↩" line counts in the 20 lines.</li>
<li>Whether the player takes its aspect ratio from <code>meta</code> or from the video.</li>
</ul>
<p>If Discord shows "Mastodon status not fetched", it used the page's Open Graph tags: it didn't fetch the status, or couldn't use it.
If the id in the API URL isn't a valid status, the API returns a status that describes the error.
Every request to the activity link and the API is logged in the Netlify function logs, which shows whether Discord fetched the activity link itself.</p>
<h3>Example</h3>
<p><button id="use-mastodon-example" type="button">Use this example</button></p>
<pre id="mastodon-example">${escapeHtml(JSON.stringify(MASTODON_EXAMPLE, null, 4))}</pre>`;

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
// use it. The Mastodon embed shows og:site_name in its footer, with the apple-touch-icon as its icon.
function mastodonPageResponse(headers: Record<string, string>, page: PageOptions, activityUrl: string, intro: string, after: string): Response {
    const headTags = [
        `<link rel="apple-touch-icon" href="${escapeHtml(page.icon)}">`,
        metaTag("og:site_name", page.site_name),
        ...(page.theme_color === null ? [] : [metaTag("theme-color", page.theme_color)]),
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
    const page = { ...PAGE_DEFAULTS, site_name: `Mastodon test: id of ${id.length} characters` };
    return mastodonPageResponse(await responseHeaders(HASH_CHECK_SCRIPT), page, activityUrl, intro, "");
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
