// uuencode, the ancestor of Base64: lines of 45 bytes, each starting with the character of its length, between a "begin" line
// with a file mode and a file name, and an "end" line. A value of 6 bits is the character that has its code plus 32.

import { asciiText, describeChar } from "./bytes.js";

const BYTES_PER_LINE = 45;

// A zero is "`" instead of a space, which mail software would remove at the end of a line
function encodeValue(value) {
    return value === 0 ? 96 : value + 32;
}

// Options: label (the file name of the "begin" line)
export function encodeUuencode(bytes, { label }) {
    const lines = [`begin 644 ${label || "data"}`];
    for (let read = 0; read < bytes.length; read += BYTES_PER_LINE) {
        const lineBytes = bytes.subarray(read, read + BYTES_PER_LINE);
        const line = new Uint8Array(1 + Math.ceil(lineBytes.length / 3) * 4);
        line[0] = encodeValue(lineBytes.length);
        for (let i = 0, written = 1; i < lineBytes.length; i += 3) {
            // Past the end of the bytes, zeros
            const value = lineBytes[i] << 16 | (lineBytes[i + 1] ?? 0) << 8 | (lineBytes[i + 2] ?? 0);
            line[written++] = encodeValue(value >> 18);
            line[written++] = encodeValue(value >> 12 & 63);
            line[written++] = encodeValue(value >> 6 & 63);
            line[written++] = encodeValue(value & 63);
        }
        lines.push(asciiText(line));
    }
    lines.push("`", "end");
    return lines.join("\n");
}

// Whether a text starts as a uuencoded file does
export function isUuencode(text) {
    return /^\s*begin [0-7]{3,4} \S/.test(text);
}

// Decodes text[start, end), as decodeBase64 does. Options: strict. Also returns the label, which is the file name.
export function decodeUuencode(text, start, end, { strict = false }, report) {
    const bytes = new Uint8Array(Math.ceil((end - start) * 3 / 4));
    let byteCount = 0;
    let label;
    let begun = false;
    let ended = false;
    let lineStart = start;
    while (lineStart < end) {
        let lineEnd = text.indexOf("\n", lineStart);
        if (lineEnd < 0 || lineEnd > end) {
            lineEnd = end;
        }
        const nextLine = lineEnd + 1;
        if (lineEnd > lineStart && text[lineEnd - 1] === "\r") {
            lineEnd--;
        }
        const line = text.slice(lineStart, lineEnd);
        const begin = /^begin [0-7]{3,4} (.*)$/.exec(line);
        if (ended) {
            if (line.trim() !== "") {
                report.warning('What follows "end" is not decoded', lineStart, end);
                break;
            }
        } else if (begin && !begun && byteCount === 0) {
            begun = true;
            label = begin[1];
        } else if (line === "end") {
            ended = true;
        } else if (line !== "") {
            if (!begun && strict) {
                report.error('Strict uuencode starts with a "begin" line', lineStart, lineEnd);
                begun = true;
            }
            const lineBytes = text.charCodeAt(lineStart) - 32 & 63;
            const charCount = Math.ceil(lineBytes / 3) * 4;
            if (text.charCodeAt(lineStart) < 32 || text.charCodeAt(lineStart) > 96) {
                report.error(`${describeChar(text, lineStart)} can't be the length of a line: it is a character from " " to "\`"`, lineStart);
            } else {
                if (line.length - 1 < charCount) {
                    // Mail software removes the spaces at the end of lines, which are zeros
                    const message = `This line says it has ${lineBytes} bytes, which are ${charCount} characters, and has ${line.length - 1}`;
                    if (strict || line.length - 1 < charCount - 3 || /[^ ]$/.test(line) && line.length - 1 < charCount - 2) {
                        report.error(message, lineStart, lineEnd);
                    } else {
                        report.warning(`${message}: those that are missing are read as spaces, which are zeros`, lineStart, lineEnd);
                    }
                } else if (line.length - 1 > charCount) {
                    report.warning(`This line says it has ${lineBytes} bytes, which are ${charCount} characters: the rest of it is not decoded`, lineStart + 1 + charCount, lineEnd);
                }
                for (let group = 0, written = 0; group < charCount / 4; group++) {
                    let value = 0;
                    for (let i = 0; i < 4; i++) {
                        const index = lineStart + 1 + group * 4 + i;
                        const code = index < lineEnd ? text.charCodeAt(index) : 32;
                        if (code < 32 || code > 96) {
                            report.error(`${describeChar(text, index)} is not a uuencode character, which are from " " to "\`"`, index);
                        }
                        value = value << 6 | code - 32 & 63;
                    }
                    for (let i = 0; i < 3 && written < lineBytes; i++, written++) {
                        bytes[byteCount++] = value >> 16 - 8 * i & 255;
                    }
                }
            }
        }
        lineStart = nextLine;
    }
    if (strict && !ended) {
        report.error('Strict uuencode ends with an "end" line', Math.max(start, end - 1));
    }
    return { bytes: bytes.slice(0, byteCount), label };
}
