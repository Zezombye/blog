// The format of the http://zez.dev/d/ URLs, which netlify/edge-functions/discord.ts serves as Discord embeds and describes.
// This is what that edge function shares with the https://zez.dev/discord page (articles/discord.md), which makes the URLs:
// the limits, and how an embed is compressed. The edge function has the decompression.

export const COMPONENT_EMBED_MAX_BYTES = 3000;
// Longest URL that Discord previews, once everything in it is percent-encoded: it gives no preview at all from 2,048 characters (verified)
export const MAX_URL_LENGTH = 2047;
// Path of the activity link of a Mastodon embed, before the compressed status
export const ACTIVITY_PREFIX = "/users/a/statuses/";
export const MASTODON_MARKER = "$";
// Discord ignores an activity link whose id has any ASCII character but letters and digits (verified), so the compressed status is
// written in base62: the bytes, after a 0x01 byte that keeps their leading zeros, as one big number. It is 0.8% longer than base64url.
export const BASE62_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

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
export const ESCAPE_BYTE = 0x00;
export const TOKEN_BYTES = [...Array.from({ length: 0x1F }, (_, index) => 0x01 + index), 0x7F, ...Array.from({ length: 0x80 }, (_, index) => 0x80 + index)];
export const DICTIONARY = [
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

// Dictionary entries by first character, longest first, for the longest match
const tokensByFirstChar = new Map<string, { entry: string, byte: number }[]>();
for (const token of DICTIONARY.map((entry, index) => ({ entry, byte: TOKEN_BYTES[index] })).sort((a, b) => b.entry.length - a.entry.length)) {
    tokensByFirstChar.set(token.entry[0], [...(tokensByFirstChar.get(token.entry[0]) ?? []), token]);
}

// Replaces dictionary entries by their byte, and escapes every other character that isn't printable ASCII
function tokenize(text: string): Uint8Array<ArrayBuffer> {
    const encoder = new TextEncoder();
    const bytes: number[] = [];
    for (let i = 0; i < text.length;) {
        const token = (tokensByFirstChar.get(text[i]) ?? []).find(({ entry }) => text.startsWith(entry, i));
        if (token !== undefined) {
            bytes.push(token.byte);
            i += token.entry.length;
            continue;
        }
        const code = text.codePointAt(i)!;
        const char = String.fromCodePoint(code);
        if (code >= 0x20 && code < 0x7F) {
            bytes.push(code);
        } else {
            bytes.push(ESCAPE_BYTE, ...encoder.encode(char));
        }
        i += char.length;
    }
    return new Uint8Array(bytes);
}

export async function compress(text: string): Promise<Uint8Array> {
    const stream = new Blob([tokenize(text)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function base64url(bytes: Uint8Array): string {
    return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join("")).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

// See BASE62_ALPHABET
export function base62(bytes: Uint8Array): string {
    let number = BigInt("0x01" + Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join(""));
    const digits: string[] = [];
    while (number > 0n) {
        digits.push(BASE62_ALPHABET[Number(number % 62n)]);
        number /= 62n;
    }
    return digits.reverse().join("");
}

// The JSON of a component embed as it is put in its <script> element, which is what its size limit counts. Inside the element,
// "</" can close it and "<!--" changes how the HTML parser reads it. In valid JSON they can only be inside strings, where "\/"
// and "\u003c" are valid escapes.
export function escapeForScript(json: string): string {
    return json.replaceAll("</", "<\\/").replaceAll("<!--", "\\u003c!--");
}
