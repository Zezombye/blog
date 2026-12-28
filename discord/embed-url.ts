// Makes the http://zez.dev/d/ URLs for the https://zez.dev/discord page (articles/discord.md), or says why the edge function
// (netlify/edge-functions/discord.ts) would reject the embed.

import { ACTIVITY_PREFIX, COMPONENT_EMBED_MAX_BYTES, MASTODON_MARKER, MAX_URL_LENGTH, base62, base64url, compress, escapeForScript } from "./embed-format.ts";

// Message length limit without Nitro, which counts the characters of the pasted URL
const MAX_MESSAGE_LENGTH = 2000;
// http rather than https, one character shorter. The edge function only serves embeds on zez.dev.
const URL_PREFIX = "http://zez.dev/d/";
// What the edge function puts before the compressed status in the activity link of a Mastodon embed
const ACTIVITY_URL_PREFIX = "https://zez.dev" + ACTIVITY_PREFIX;

// A component embed (JSON), <meta .../> tags (HTML), or a Mastodon status (JSON)
export type EmbedKind = "components" | "meta" | "mastodon";
export type MadeUrl = { url: string, details: string } | { error: string };

// Returns null for an empty embed, { error } for an embed that the edge function would reject, and { url, details } otherwise
export async function makeEmbedUrl(kind: EmbedKind, text: string): Promise<MadeUrl | null> {
    text = text.trim();
    if (text === "") {
        return null;
    }
    if (kind === "mastodon") {
        return makeMastodonUrl(text);
    }
    let embed = text;
    let description = "HTML";
    if (kind === "meta") {
        if (!/^<meta\s/i.test(text) || !text.endsWith("/>")) {
            return { error: `HTML must start with "<meta " and end with "/>".` };
        }
    } else {
        const minified = minifyJsonObject(text, "component embed");
        if ("error" in minified) {
            return minified;
        }
        embed = minified.json;
        const bytes = new TextEncoder().encode(escapeForScript(embed)).length;
        if (bytes > COMPONENT_EMBED_MAX_BYTES) {
            return { error: `The JSON is ${bytes} bytes once minified, over the ${COMPONENT_EMBED_MAX_BYTES}-byte limit of component embeds.` };
        }
        description = "JSON, minified";
    }
    let url = URL_PREFIX + encodeEmbed(embed);
    let requested = requestedLength(url);
    if (requested > MAX_URL_LENGTH || url.length > MAX_MESSAGE_LENGTH) {
        const readable = describeLengths(url, requested);
        url = URL_PREFIX + base64url(await compress(embed));
        requested = requestedLength(url);
        if (requested > MAX_URL_LENGTH) {
            return { error: `Too long, even compressed: the URL would be ${readable}, or ${describeLengths(url, requested)} compressed.` };
        }
        description += `, compressed, as the readable URL would be ${readable}`;
    }
    return { url, details: `${description} · ${describeLengths(url, requested)}.${nitroWarning(url)}` };
}

// A Mastodon status is always compressed, in base62: Discord takes nothing but letters and digits in the id of the activity link
async function makeMastodonUrl(text: string): Promise<MadeUrl> {
    const minified = minifyJsonObject(text, "Mastodon status");
    if ("error" in minified) {
        return minified;
    }
    const data = base62(await compress(minified.json));
    const url = URL_PREFIX + MASTODON_MARKER + data;
    const requested = requestedLength(url);
    const activityLength = ACTIVITY_URL_PREFIX.length + data.length;
    const lengths = `${describeLengths(url, requested)}, activity link ${activityLength} characters (${MAX_URL_LENGTH} max)`;
    if (requested > MAX_URL_LENGTH || activityLength > MAX_URL_LENGTH) {
        return { error: `Too long, even compressed: ${lengths}.` };
    }
    return { url, details: `Mastodon status, minified and compressed · ${lengths}.${nitroWarning(url)}` };
}

function minifyJsonObject(text: string, what: string): { json: string } | { error: string } {
    let json: string;
    try {
        json = JSON.stringify(JSON.parse(text));
    } catch (e) {
        if (!(e instanceof SyntaxError)) {
            throw e;
        }
        return { error: `A ${what} must be JSON.\n\nJSON parse error: ${e.message}` };
    }
    if (!json.startsWith("{")) {
        return { error: `The ${what} must be a JSON object: {...}.` };
    }
    return { json };
}

// Like encodeURIComponent, but keeps as is what works as is in a path: the characters that JSON is mostly made of, "+=", and
// the characters that aren't ASCII, except spaces, controls and invisible characters, which could end the link in Discord
function encodeEmbed(text: string): string {
    let encoded = "";
    for (const char of text) {
        const keep = /^[\w.!~*'()",:{}[\]+=-]$/.test(char) || (char.codePointAt(0)! > 0x7F && !/[\s\p{C}]/u.test(char));
        encoded += keep ? char : encodeURIComponent(char);
    }
    return encoded;
}

// Length of the URL that Discord requests, if everything is percent-encoded except letters, digits, "_-+=" and the escapes already there.
// Discord escapes some characters of a pasted URL, by rules of its own.
function requestedLength(url: string): number {
    let length = URL_PREFIX.length;
    for (const [part] of url.slice(URL_PREFIX.length).matchAll(/%[0-9A-Fa-f]{2}|[^]/gu)) {
        if (part.startsWith("%") && part.length === 3) {
            length += 3;
        } else {
            length += /^[\w+=-]$/.test(part) ? 1 : 3 * new TextEncoder().encode(part).length;
        }
    }
    return length;
}

function describeLengths(url: string, requested: number): string {
    return `${url.length} characters to copy (${MAX_MESSAGE_LENGTH} max without Nitro), ${requested} once percent-encoded (${MAX_URL_LENGTH} max)`;
}

function nitroWarning(url: string): string {
    return url.length > MAX_MESSAGE_LENGTH ? " Too long to send without Nitro." : "";
}
