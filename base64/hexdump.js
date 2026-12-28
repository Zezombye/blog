// Bytes as a hex dump, in the layout of xxd, and the hex that people write as bytes.
//
// 00000000: 4865 6c6c 6f2c 2077 6f72 6c64 210a       Hello, world!.
//
// The page shows the three columns of a dump apart: the offsets, the hex and the characters. The text of a column is its lines,
// one for 16 bytes, with a line break between them.

import { describeChar } from "./bytes.js";
import { Report } from "./report.js";

export const BYTES_PER_LINE = 16;
// The length of a full line of the hex and of the characters, without its line break
export const HEX_WIDTH = 39;
export const CHARS_WIDTH = BYTES_PER_LINE;

const HEX = Array.from({ length: 256 }, (unused, byte) => byte.toString(16).padStart(2, "0"));

// Where the hex of a byte starts in its line of the hex column, from the index of the byte in the line
export function hexColumn(index) {
    return index * 2 + (index >> 1);
}

// [offset, hex, characters] for each line of a dump
function* dumpLines(bytes) {
    for (let offset = 0; offset < bytes.length; offset += BYTES_PER_LINE) {
        const end = Math.min(bytes.length, offset + BYTES_PER_LINE);
        let hex = "";
        let chars = "";
        for (let i = offset; i < end; i++) {
            hex += (i > offset && (i - offset) % 2 === 0 ? " " : "") + HEX[bytes[i]];
            chars += bytes[i] >= 32 && bytes[i] < 127 ? String.fromCharCode(bytes[i]) : ".";
        }
        yield [offset.toString(16).padStart(8, "0"), hex, chars];
    }
}

export function formatHexDump(bytes) {
    const lines = [];
    for (const [offset, hex, chars] of dumpLines(bytes)) {
        lines.push(`${offset}: ${hex.padEnd(HEX_WIDTH)}  ${chars}`);
    }
    return lines.join("\n");
}

// The lines of each column of a dump: { offsets, hex, chars }
export function hexDumpColumns(bytes) {
    const offsets = [];
    const hex = [];
    const chars = [];
    for (const [lineOffset, lineHex, lineChars] of dumpLines(bytes)) {
        offsets.push(lineOffset);
        hex.push(lineHex);
        chars.push(lineChars);
    }
    return { offsets, hex, chars };
}

// The bytes { start, end } that text[start, end) of the hex column is of, for a range that has characters: those that have a
// digit in it. `end` is not after `start` if there is none.
export function bytesOfHexRange(start, end) {
    const lineLength = HEX_WIDTH + 1;
    // Each pair of bytes takes 5 columns: 4 digits and a space
    const startColumn = start % lineLength;
    const startInPair = startColumn % 5;
    const endColumn = end % lineLength;
    const endInPair = endColumn % 5;
    return {
        // The first byte that has a digit at the offset or after it
        start: Math.floor(start / lineLength) * BYTES_PER_LINE + Math.floor(startColumn / 5) * 2 + (startInPair >= 4 ? 2 : startInPair >= 2 ? 1 : 0),
        // After the last byte that has a digit before the offset
        end: Math.floor(end / lineLength) * BYTES_PER_LINE + Math.floor(endColumn / 5) * 2 + (endInPair >= 3 ? 2 : endInPair >= 1 ? 1 : 0),
    };
}

// The bytes { start, end } that text[start, end) of the characters column is of: `end` is not after `start` if there is none
export function bytesOfCharsRange(start, end) {
    const lineLength = CHARS_WIDTH + 1;
    const byteAt = offset => Math.floor(offset / lineLength) * BYTES_PER_LINE + offset % lineLength;
    return { start: byteAt(start), end: byteAt(end) };
}

// Where bytes[start, end) are in a column of a dump, as boxes that cover them: [{ line, lineCount, first, last }], the bytes
// `first` to `last` of each of the `lineCount` lines from `line`
export function hexDumpBoxes(start, end) {
    if (end <= start) {
        return [];
    }
    const firstLine = Math.floor(start / BYTES_PER_LINE);
    const lastLine = Math.floor((end - 1) / BYTES_PER_LINE);
    const first = start % BYTES_PER_LINE;
    const last = (end - 1) % BYTES_PER_LINE;
    if (firstLine === lastLine) {
        return [{ line: firstLine, lineCount: 1, first, last }];
    }
    const boxes = [{ line: firstLine, lineCount: 1, first, last: BYTES_PER_LINE - 1 }];
    if (lastLine > firstLine + 1) {
        boxes.push({ line: firstLine + 1, lineCount: lastLine - firstLine - 1, first: 0, last: BYTES_PER_LINE - 1 });
    }
    boxes.push({ line: lastLine, lineCount: 1, first: 0, last });
    return boxes;
}

function isHexDigit(char) {
    return char !== undefined && /[0-9a-fA-F]/.test(char);
}

// The bytes of hex in any of the ways it is written: a dump such as formatHexDump or xxd make (the offsets and the characters
// are not read), the hex column of one, "48656c6c6f", "48 65 6c", "48:65:6c", "0x48, 0x65", "\x48\x65". Returns { bytes, report }.
export function parseHex(text) {
    const report = new Report();
    const bytes = [];
    let lineStart = 0;
    while (lineStart <= text.length) {
        let lineEnd = text.indexOf("\n", lineStart);
        if (lineEnd < 0) {
            lineEnd = text.length;
        }
        const line = text.slice(lineStart, lineEnd);
        const dump = /^\s*[0-9a-fA-F]{4,}: /.exec(line);
        let i = lineStart + (dump ? dump[0].length : 0);
        // In a dump, the hex ends where the characters start: after two spaces
        const end = dump && line.indexOf("  ", dump[0].length) >= 0 ? lineStart + line.indexOf("  ", dump[0].length) : lineEnd;
        while (i < end) {
            const char = text[i];
            if (isHexDigit(char)) {
                // "0x" and "\x" start a byte, which may then have one digit
                const prefixed = (char === "0" && /[xX]/.test(text[i + 1] ?? "") && isHexDigit(text[i + 2]));
                if (prefixed) {
                    i += 2;
                }
                if (isHexDigit(text[i + 1]) && i + 1 < end) {
                    bytes.push(parseInt(text.slice(i, i + 2), 16));
                    i += 2;
                } else if (prefixed) {
                    bytes.push(parseInt(text[i], 16));
                    i++;
                } else {
                    report.error("A hex digit alone: a byte is two digits", i);
                    i++;
                }
            } else if (char === "\\" && /[xX]/.test(text[i + 1] ?? "") && isHexDigit(text[i + 2])) {
                i += 2;
                const digits = isHexDigit(text[i + 1]) ? 2 : 1;
                bytes.push(parseInt(text.slice(i, i + digits), 16));
                i += digits;
            } else if (/[\s,;:{}()[\]-]/.test(char)) {
                i++;
            } else {
                const length = text.codePointAt(i) > 0xFFFF ? 2 : 1;
                report.error(`${describeChar(text, i)} is not a hex digit`, i, i + length);
                i += length;
            }
        }
        lineStart = lineEnd + 1;
    }
    return { bytes: Uint8Array.from(bytes), report };
}
