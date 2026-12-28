// Helpers for bytes. The data of the Base64 page is always a Uint8Array: it only becomes a string to be shown.

export const EMPTY = new Uint8Array(0);

export function concatBytes(chunks) {
    const result = new Uint8Array(chunks.reduce((length, chunk) => length + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
    }
    return result;
}

export function utf8Bytes(text) {
    return new TextEncoder().encode(text);
}

// The text of bytes that are ASCII, such as an encoder writes them. Much faster than concatenating characters.
export function asciiText(bytes) {
    return new TextDecoder().decode(bytes);
}

export function bytesEqual(a, b) {
    return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

const HEX_DIGITS = "0123456789abcdef";

export function bytesToHex(bytes, separator = "") {
    const parts = new Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
        parts[i] = HEX_DIGITS[bytes[i] >> 4] + HEX_DIGITS[bytes[i] & 15];
    }
    return parts.join(separator);
}

// "1.2 kB", with the units of file managers (1 kB = 1000 bytes)
export function formatSize(byteCount) {
    if (byteCount < 1000) {
        return `${byteCount} byte${byteCount === 1 ? "" : "s"}`;
    }
    const units = ["kB", "MB", "GB", "TB"];
    let value = byteCount;
    let unit = -1;
    do {
        value /= 1000;
        unit++;
    } while (value >= 1000 && unit < units.length - 1);
    return `${value < 10 ? value.toFixed(2) : value < 100 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

// "3 spaces", "1 space"
export function plural(count, noun, pluralNoun = `${noun}s`) {
    return `${count.toLocaleString("en-US")} ${count === 1 ? noun : pluralNoun}`;
}

// How a character is named in a message: itself if it can be seen, and its code point
export function describeChar(text, index) {
    const codePoint = text.codePointAt(index);
    const char = String.fromCodePoint(codePoint);
    const hex = `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
    return /[\p{L}\p{N}\p{P}\p{S}]/u.test(char) ? `"${char}" (${hex})` : hex;
}
