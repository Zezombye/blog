// Text in the character encodings that browsers know. A browser decodes all of them (TextDecoder) but only encodes UTF-8, so
// the other encoders are here: UTF-16 and Latin-1 by their definition, and the rest with a table made by decoding every
// sequence of 1 or 2 bytes, which is what these encodings have.

import { describeChar } from "./bytes.js";
import { UserError } from "./report.js";

// id: the label that TextDecoder takes, but for iso-8859-1 (see LATIN_1). bytes: 1 or 2 for the encodings that have a table.
export const CHARSETS = [
    { id: "utf-8", name: "UTF-8" },
    { id: "utf-16le", name: "UTF-16 LE" },
    { id: "utf-16be", name: "UTF-16 BE" },
    { id: "iso-8859-1", name: "ISO-8859-1 (Latin-1)", bytes: 1 },
    { id: "windows-1252", name: "Windows-1252 (Western)", bytes: 1 },
    { id: "iso-8859-15", name: "ISO-8859-15 (Latin-9)", bytes: 1 },
    { id: "macintosh", name: "Mac Roman", bytes: 1 },
    { id: "ibm866", name: "IBM866 (DOS Cyrillic)", bytes: 1 },
    { id: "iso-8859-2", name: "ISO-8859-2 (Central European)", bytes: 1 },
    { id: "windows-1250", name: "Windows-1250 (Central European)", bytes: 1 },
    { id: "iso-8859-3", name: "ISO-8859-3 (South European)", bytes: 1 },
    { id: "iso-8859-4", name: "ISO-8859-4 (Baltic)", bytes: 1 },
    { id: "iso-8859-13", name: "ISO-8859-13 (Baltic)", bytes: 1 },
    { id: "windows-1257", name: "Windows-1257 (Baltic)", bytes: 1 },
    { id: "iso-8859-5", name: "ISO-8859-5 (Cyrillic)", bytes: 1 },
    { id: "windows-1251", name: "Windows-1251 (Cyrillic)", bytes: 1 },
    { id: "koi8-r", name: "KOI8-R (Russian)", bytes: 1 },
    { id: "koi8-u", name: "KOI8-U (Ukrainian)", bytes: 1 },
    { id: "x-mac-cyrillic", name: "Mac Cyrillic", bytes: 1 },
    { id: "iso-8859-7", name: "ISO-8859-7 (Greek)", bytes: 1 },
    { id: "windows-1253", name: "Windows-1253 (Greek)", bytes: 1 },
    { id: "windows-1254", name: "Windows-1254 (Turkish)", bytes: 1 },
    { id: "iso-8859-8", name: "ISO-8859-8 (Hebrew)", bytes: 1 },
    { id: "windows-1255", name: "Windows-1255 (Hebrew)", bytes: 1 },
    { id: "iso-8859-6", name: "ISO-8859-6 (Arabic)", bytes: 1 },
    { id: "windows-1256", name: "Windows-1256 (Arabic)", bytes: 1 },
    { id: "windows-874", name: "Windows-874 (Thai)", bytes: 1 },
    { id: "windows-1258", name: "Windows-1258 (Vietnamese)", bytes: 1 },
    { id: "iso-8859-10", name: "ISO-8859-10 (Nordic)", bytes: 1 },
    { id: "iso-8859-14", name: "ISO-8859-14 (Celtic)", bytes: 1 },
    { id: "iso-8859-16", name: "ISO-8859-16 (Romanian)", bytes: 1 },
    { id: "shift_jis", name: "Shift_JIS (Japanese)", bytes: 2 },
    { id: "euc-jp", name: "EUC-JP (Japanese)", bytes: 2 },
    { id: "iso-2022-jp", name: "ISO-2022-JP (Japanese)" },
    { id: "gbk", name: "GBK (Chinese)", bytes: 2 },
    { id: "gb18030", name: "GB18030 (Chinese)", bytes: 2 },
    { id: "big5", name: "Big5 (Chinese)", bytes: 2 },
    { id: "euc-kr", name: "EUC-KR (Korean)", bytes: 2 },
];

// What ISO-8859-1 is: each byte is the code point of the same number. For TextDecoder, as for the web, "iso-8859-1" is another
// name of windows-1252, which has printable characters where Latin-1 has control characters (0x80 to 0x9F).
const LATIN_1 = "iso-8859-1";

function charsetName(charset) {
    return CHARSETS.find(({ id }) => id === charset).name;
}

// The encoding that bytes are most likely text in: by the byte order mark, by the zero bytes of UTF-16 text (which is also
// valid UTF-8, when it is ASCII), by being valid UTF-8, and otherwise windows-1252, which gives a character to nearly every byte
export function detectCharset(bytes) {
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) {
        return "utf-16le";
    }
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) {
        return "utf-16be";
    }
    if (bytes.length % 2 === 0 && bytes.length >= 4) {
        // Text that is mostly ASCII has a zero byte in every other place
        const sample = bytes.subarray(0, 4096);
        let evenZeros = 0;
        let oddZeros = 0;
        for (let i = 0; i < sample.length; i++) {
            if (sample[i] === 0) {
                i % 2 === 0 ? evenZeros++ : oddZeros++;
            }
        }
        if (oddZeros > sample.length * 0.3 && evenZeros < sample.length * 0.05) {
            return "utf-16le";
        }
        if (evenZeros > sample.length * 0.3 && oddZeros < sample.length * 0.05) {
            return "utf-16be";
        }
    }
    if (isValidUtf8(bytes)) {
        return "utf-8";
    }
    return "windows-1252";
}

export function isValidUtf8(bytes) {
    try {
        new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        return true;
    } catch (error) {
        if (error instanceof TypeError) {
            return false;
        }
        throw error;
    }
}

// The text of bytes, and whether some of them are not text in this encoding (they are then the character U+FFFD). A byte
// order mark is kept, as the character it is: the text has every byte.
export function decodeText(bytes, charset) {
    if (charset === LATIN_1) {
        const parts = [];
        for (let i = 0; i < bytes.length; i += 8192) {
            parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)));
        }
        return { text: parts.join(""), malformed: false };
    }
    try {
        return { text: new TextDecoder(charset, { fatal: true, ignoreBOM: true }).decode(bytes), malformed: false };
    } catch (error) {
        if (error instanceof TypeError) {
            return { text: new TextDecoder(charset, { ignoreBOM: true }).decode(bytes), malformed: true };
        }
        throw error;
    }
}

// The byte sequences of the characters of an encoding that has a table, once it is used: a Map of bytes, or of two bytes as
// one number, by character
const tables = new Map();

function getTable(charset, byteCount) {
    if (!tables.has(charset)) {
        const table = new Map();
        const decoder = new TextDecoder(charset);
        const add = (sequence, value) => {
            const text = decoder.decode(sequence);
            // One character, that no shorter or lower sequence already gives
            if (!text.includes("\uFFFD") && [...text].length === 1 && !table.has(text)) {
                table.set(text, value);
            }
        };
        for (let byte = 0; byte < 256; byte++) {
            add(Uint8Array.of(byte), byte);
        }
        if (byteCount === 2) {
            for (let lead = 0x81; lead <= 0xFE; lead++) {
                for (let trail = 0x40; trail <= 0xFF; trail++) {
                    add(Uint8Array.of(lead, trail), lead << 8 | trail);
                }
            }
        }
        tables.set(charset, table);
    }
    return tables.get(charset);
}

// Whether text can be written in this encoding here. Not the one that switches between character sets with escape sequences.
export function canEncode(charset) {
    return charset.startsWith("utf-") || CHARSETS.find(({ id }) => id === charset).bytes !== undefined;
}

// The bytes of a text. Throws a UserError, with the place of the character, if the encoding doesn't have one.
export function encodeText(text, charset) {
    if (charset === "utf-8") {
        // By code points, of which a surrogate is one only when it isn't half of a pair
        const lone = /\p{Surrogate}/u.exec(text);
        if (lone) {
            throw new UserError("Half of a surrogate pair: not a character, so it has no bytes in UTF-8", lone.index, lone.index + 1);
        }
        return new TextEncoder().encode(text);
    }
    if (charset === "utf-16le" || charset === "utf-16be") {
        const bytes = new Uint8Array(text.length * 2);
        const low = charset === "utf-16le" ? 0 : 1;
        for (let i = 0; i < text.length; i++) {
            const unit = text.charCodeAt(i);
            bytes[i * 2 + low] = unit & 255;
            bytes[i * 2 + 1 - low] = unit >> 8;
        }
        return bytes;
    }
    const { bytes: byteCount } = CHARSETS.find(({ id }) => id === charset);
    if (byteCount === undefined) {
        throw new UserError(`This page can read ${charsetName(charset)} but not write it`);
    }
    const table = charset === LATIN_1 ? undefined : getTable(charset, byteCount);
    const bytes = new Uint8Array(text.length * byteCount);
    let written = 0;
    for (let i = 0; i < text.length;) {
        const codePoint = text.codePointAt(i);
        const char = String.fromCodePoint(codePoint);
        const value = charset === LATIN_1 ? (codePoint < 256 ? codePoint : undefined) : table.get(char);
        if (value === undefined) {
            throw new UserError(`${describeChar(text, i)} is not a character of ${charsetName(charset)}`, i, i + char.length);
        }
        if (value > 255) {
            bytes[written++] = value >> 8;
        }
        bytes[written++] = value & 255;
        i += char.length;
    }
    return bytes.slice(0, written);
}

// For the encodings where it can be told without decoding again: where in the text (in UTF-16 units) the byte at an offset
// is, and the other way round. The bytes must be valid in the encoding. undefined for the other encodings.
export function textOffsetOfByte(bytes, charset, byteOffset) {
    if (charset === "utf-8") {
        let units = 0;
        for (let i = 0; i < byteOffset; i++) {
            // Each byte that starts a character is a unit, or two for the characters of 4 bytes
            if ((bytes[i] & 0xC0) !== 0x80) {
                units += bytes[i] >= 0xF0 ? 2 : 1;
            }
        }
        return units;
    }
    if (charset === "utf-16le" || charset === "utf-16be") {
        return byteOffset >> 1;
    }
    return CHARSETS.find(({ id }) => id === charset).bytes === 1 ? byteOffset : undefined;
}

export function byteOffsetOfText(bytes, charset, textOffset) {
    if (charset === "utf-8") {
        let units = 0;
        let i = 0;
        for (; i < bytes.length && units < textOffset; i++) {
            if ((bytes[i] & 0xC0) !== 0x80) {
                units += bytes[i] >= 0xF0 ? 2 : 1;
            }
        }
        // Up to the end of the character
        while (i < bytes.length && (bytes[i] & 0xC0) === 0x80) {
            i++;
        }
        return i;
    }
    if (charset === "utf-16le" || charset === "utf-16be") {
        return textOffset * 2;
    }
    return CHARSETS.find(({ id }) => id === charset).bytes === 1 ? textOffset : undefined;
}
