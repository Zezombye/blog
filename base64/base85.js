// Base85: 5 characters for 4 bytes.

import { asciiText, describeChar } from "./bytes.js";
import { WhitespaceReader } from "./report.js";

export const BASE85_ALPHABETS = {
    // "!" to "u"
    ascii85: Array.from({ length: 85 }, (unused, value) => String.fromCharCode(33 + value)).join(""),
    z85: "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?&<>()[]{}@%$#",
    rfc1924: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~",
};

// Options: alphabet (85 characters), and zeroShortcut: whether "z" is written for 4 zero bytes, as Ascii85 does
export function encodeBase85(bytes, { alphabet, zeroShortcut = false }) {
    const codes = Uint8Array.from(alphabet, char => char.charCodeAt(0));
    const output = new Uint8Array(Math.ceil(bytes.length * 5 / 4));
    let written = 0;
    for (let read = 0; read < bytes.length; read += 4) {
        const groupBytes = Math.min(4, bytes.length - read);
        // A last group that isn't complete is completed with zero bytes, whose characters are not written
        let value = 0;
        for (let i = 0; i < 4; i++) {
            value = value * 256 + (i < groupBytes ? bytes[read + i] : 0);
        }
        if (value === 0 && zeroShortcut && groupBytes === 4) {
            output[written++] = 122;
            continue;
        }
        for (let i = 4; i >= 0; i--) {
            if (i <= groupBytes) {
                output[written + i] = codes[value % 85];
            }
            value = Math.floor(value / 85);
        }
        written += groupBytes + 1;
    }
    return asciiText(output.subarray(0, written));
}

// Decodes text[start, end), as decodeBase64 does. Options: alphabet, zeroShortcut, strict, and delimiters: whether the text
// may be between "<~" and "~>", as Ascii85 is in PostScript and PDF.
export function decodeBase85(text, start, end, { alphabet, zeroShortcut = false, delimiters = false, strict = false }, report) {
    const values = new Int8Array(128).fill(-1);
    for (let value = 0; value < 85; value++) {
        values[alphabet.charCodeAt(value)] = value;
    }
    if (delimiters) {
        if (text.startsWith("<~", start)) {
            start += 2;
        }
        const closing = text.indexOf("~>", start);
        if (closing >= 0 && closing < end) {
            if (text.slice(closing + 2, end).trim() !== "") {
                report.warning('What follows "~>", the end of the Ascii85 text, is not decoded', closing + 2, end);
            }
            end = closing;
        }
    }

    // A "z" is 4 bytes by itself
    const bytes = new Uint8Array(zeroShortcut ? (end - start) * 4 : Math.ceil((end - start) * 4 / 5) + 4);
    const whitespace = new WhitespaceReader(report, strict, "Base85");
    let byteCount = 0;
    let value = 0;
    let groupChars = 0;
    let groupStart = 0;

    function writeGroup(charCount, groupEnd) {
        if (value > 0xFFFFFFFF) {
            report.error("These 5 characters are a number that 4 bytes can't hold", groupStart, groupEnd);
        }
        for (let i = 0; i < charCount - 1; i++) {
            bytes[byteCount++] = Math.floor(value / 2 ** (24 - 8 * i)) & 255;
        }
        value = 0;
        groupChars = 0;
    }

    for (let i = start; i < end; i++) {
        const code = text.charCodeAt(i);
        const digit = code < 128 ? values[code] : -1;
        if (digit >= 0) {
            if (groupChars === 0) {
                groupStart = i;
            }
            value = value * 85 + digit;
            groupChars++;
            if (groupChars === 5) {
                writeGroup(5, i + 1);
            }
        } else if (zeroShortcut && code === 122) {
            if (groupChars > 0) {
                report.error('"z", which is 4 zero bytes, can\'t be inside a group of 5 characters', i);
            } else {
                byteCount += 4;
            }
        } else if (whitespace.read(text, i) === 0) {
            report.error(`${describeChar(text, i)} is not a character of this Base85 alphabet`, i, i + (code >= 0xD800 && code <= 0xDBFF ? 2 : 1));
        }
    }
    if (groupChars === 1) {
        report.error("A character alone can't make a byte: the text is cut off, or has a character too many", groupStart);
    } else if (groupChars > 1) {
        // The characters that are not there are the highest digit, so that the bytes that are kept come out right
        const charCount = groupChars;
        for (let i = charCount; i < 5; i++) {
            value = value * 85 + 84;
        }
        writeGroup(charCount, end);
    }
    whitespace.finish();
    return { bytes: bytes.slice(0, byteCount) };
}
