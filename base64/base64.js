// Base64 itself: 6 bits per character. Its variants differ by the characters of some values, by the padding, and by the line
// breaks, which are all options here; formats.js has the list of variants.

import { asciiText, describeChar, plural } from "./bytes.js";
import { isSpace } from "./report.js";

export const STANDARD_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export const URL_ALPHABET = STANDARD_ALPHABET.slice(0, 62) + "-_";

const PAD = 61;
const LF = 10;
const CR = 13;

function isHexDigit(code) {
    return code >= 48 && code <= 57 || code >= 65 && code <= 70 || code >= 97 && code <= 102;
}

// The text of bytes, without line breaks. Options: alphabet (64 characters) and padding.
function encodeUnwrapped(bytes, { alphabet, padding }) {
    const codes = Uint8Array.from(alphabet, char => char.charCodeAt(0));
    const remainder = bytes.length % 3;
    const fullGroups = (bytes.length - remainder) / 3;
    const output = new Uint8Array(fullGroups * 4 + (remainder === 0 ? 0 : padding ? 4 : remainder + 1));
    let written = 0;
    let read = 0;
    for (let group = 0; group < fullGroups; group++) {
        const value = bytes[read] << 16 | bytes[read + 1] << 8 | bytes[read + 2];
        read += 3;
        output[written++] = codes[value >> 18];
        output[written++] = codes[value >> 12 & 63];
        output[written++] = codes[value >> 6 & 63];
        output[written++] = codes[value & 63];
    }
    if (remainder === 1) {
        output[written++] = codes[bytes[read] >> 2];
        output[written++] = codes[bytes[read] << 4 & 63];
    } else if (remainder === 2) {
        output[written++] = codes[bytes[read] >> 2];
        output[written++] = codes[(bytes[read] << 4 | bytes[read + 1] >> 4) & 63];
        output[written++] = codes[bytes[read + 1] << 2 & 63];
    }
    if (padding) {
        output.fill(PAD, written);
    }
    return output;
}

// Cuts ASCII codes into lines of a given length
export function wrapLines(codes, wrap, newline) {
    if (wrap <= 0 || codes.length <= wrap) {
        return codes;
    }
    const breakCount = Math.ceil(codes.length / wrap) - 1;
    const output = new Uint8Array(codes.length + breakCount * newline.length);
    let written = 0;
    for (let read = 0; read < codes.length; read += wrap) {
        if (read > 0) {
            for (let i = 0; i < newline.length; i++) {
                output[written++] = newline.charCodeAt(i);
            }
        }
        output.set(codes.subarray(read, read + wrap), written);
        written += Math.min(wrap, codes.length - read);
    }
    return output;
}

// Options: alphabet (64 characters), padding, wrap (the length of the lines, 0 for one line) and newline
export function encodeBase64(bytes, { alphabet, padding, wrap = 0, newline = "\n" }) {
    return asciiText(wrapLines(encodeUnwrapped(bytes, { alphabet, padding }), wrap, newline));
}

// Decodes text[start, end), and says in the report what is wrong with it. Whatever the problems, what can be decoded is: a
// character that isn't Base64 is left out, and a text that is cut off gives its complete bytes.
//
// Options:
// - alphabet: the 64 characters of the variant.
// - bothAlphabets: + and -, / and _ are the same values, whatever the alphabet (which must be the standard or the URL-safe one).
// - padding: whether the variant has padding. Without padding where it is expected, the text is taken for a text that is cut
//   off, which is an error. Padding that is there is accepted anyway, unless strict.
// - strict: nothing but the variant itself. Otherwise spaces, percent-encoding (%2B) and JSON escapes (\/) are read through,
//   and noted in the report.
// - lineBreaks: the variant has lines, so line breaks are no matter for a note, nor a problem when strict.
// - positions: also return the offset in the text of each character that gave 6 bits.
//
// Returns the bytes, usedStandard and usedUrl (whether "+" or "/", "-" or "_" were found), hadPadding, and positions.
export function decodeBase64(text, start, end, options, report) {
    const { alphabet, bothAlphabets = false, padding, strict = false, lineBreaks = false } = options;
    const values = new Int8Array(128).fill(-1);
    for (let value = 0; value < 64; value++) {
        values[alphabet.charCodeAt(value)] = value;
    }
    if (bothAlphabets) {
        values[43] = values[45] = 62;
        values[47] = values[95] = 63;
    }

    const bytes = new Uint8Array(Math.ceil((end - start) * 3 / 4));
    const positions = options.positions ? new Uint32Array(end - start) : undefined;
    let byteCount = 0;
    let sextetCount = 0;
    // The group of 4 characters being read: its bits, how many characters it has, and where they are
    let group = 0;
    let groupSize = 0;
    const groupStarts = [0, 0, 0];
    const groupEnds = [0, 0, 0];
    // The "=" found since the last character
    let padCount = 0;
    let padStart = 0;
    let padEnd = 0;
    const found = { usedStandard: false, usedUrl: false, hadPadding: false };
    const counts = { spaces: 0, lineBreaks: 0, percent: 0, escapes: 0 };

    // The end of the text, or of a part of it that ends with padding
    function finishGroup() {
        const expectedPadding = groupSize === 2 ? 2 : groupSize === 3 ? 1 : 0;
        const lastStart = groupStarts[groupSize - 1];
        const lastEnd = groupEnds[groupSize - 1];
        if (groupSize === 1) {
            report.error("A character alone can't make a byte: the text is cut off, or has a character too many", lastStart, lastEnd);
        } else if (groupSize > 1) {
            const unusedBits = groupSize === 2 ? group & 15 : group & 3;
            if (groupSize === 2) {
                bytes[byteCount++] = group >> 4;
            } else {
                bytes[byteCount++] = group >> 10;
                bytes[byteCount++] = group >> 2 & 255;
            }
            if (unusedBits !== 0) {
                const canonical = alphabet[(group ^ unusedBits) & 63];
                const message = `The bits of ${describeChar(text, lastStart)} that no byte uses are not zero: an encoder would have written "${canonical}"`;
                if (strict) {
                    report.error(message, lastStart, lastEnd);
                } else {
                    report.warning(`${message}. Some decoders reject it.`, lastStart, lastEnd);
                }
            }
        }
        if (padCount > 0) {
            if (groupSize !== 1 && padCount !== expectedPadding) {
                report.error(expectedPadding === 0 ? `Padding that pads nothing: the characters before it are complete groups of 4` : `Wrong padding: ${plural(expectedPadding, '"="', '"="')} expected here, ${padCount} found`, padStart, padEnd);
            } else if (strict && !padding) {
                report.error("This variant has no padding", padStart, padEnd);
            } else if (groupSize !== 1) {
                found.hadPadding = true;
            }
        } else if (expectedPadding > 0 && padding) {
            report.error(`Missing padding: ${plural(expectedPadding, '"="', '"="')} expected after this. The text may be cut off.`, groupStarts[0], lastEnd, "missing-padding");
        }
        group = 0;
        groupSize = 0;
        padCount = 0;
    }

    for (let i = start; i < end;) {
        let code = text.charCodeAt(i);
        let length = 1;
        if (!strict) {
            if (code === 37 && i + 2 < end && isHexDigit(text.charCodeAt(i + 1)) && isHexDigit(text.charCodeAt(i + 2))) {
                // %2B, as in a URL
                code = parseInt(text.slice(i + 1, i + 3), 16);
                length = 3;
                counts.percent++;
            } else if (code === 92 && i + 1 < end) {
                // \/ and \n, as in a JSON string
                const escaped = text[i + 1];
                const unescaped = escaped === "/" ? 47 : escaped === "n" ? LF : escaped === "r" ? CR : escaped === "t" ? 9 : undefined;
                if (unescaped !== undefined) {
                    code = unescaped;
                    length = 2;
                    counts.escapes++;
                } else if (escaped === "u" && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6)) && i + 6 <= end) {
                    code = parseInt(text.slice(i + 2, i + 6), 16);
                    length = 6;
                    counts.escapes++;
                }
            }
        }

        const value = code < 128 ? values[code] : -1;
        if (value >= 0) {
            if (padCount > 0) {
                report.error("Padding in the middle of the text: what follows it is decoded as another Base64 text", padStart, padEnd);
                finishGroup();
            }
            if (bothAlphabets) {
                found.usedStandard ||= code === 43 || code === 47;
                found.usedUrl ||= code === 45 || code === 95;
            }
            if (positions) {
                positions[sextetCount] = i;
            }
            sextetCount++;
            if (groupSize === 3) {
                group = group << 6 | value;
                bytes[byteCount++] = group >> 16;
                bytes[byteCount++] = group >> 8 & 255;
                bytes[byteCount++] = group & 255;
                group = 0;
                groupSize = 0;
            } else {
                group = group << 6 | value;
                groupStarts[groupSize] = i;
                groupEnds[groupSize] = i + length;
                groupSize++;
            }
        } else if (code === PAD) {
            if (padCount === 0) {
                padStart = i;
            }
            padCount++;
            padEnd = i + length;
        } else if (code === LF || code === CR) {
            if (strict && !lineBreaks) {
                report.error("Line break: this variant is written on one line", i, i + length);
            }
            // \r\n is one line break
            if (!(code === LF && i > start && text.charCodeAt(i - 1) === CR)) {
                counts.lineBreaks++;
            }
        } else if (isSpace(code)) {
            if (strict) {
                report.error(`${describeChar(text, i)} is not a Base64 character`, i, i + length);
            }
            counts.spaces++;
        } else {
            // Both halves of a character outside of the Basic Multilingual Plane
            length = code >= 0xD800 && code <= 0xDBFF && i + 1 < end ? 2 : length;
            // A character of another variant
            const what = "+/-_.,:".includes(text[i]) ? "a character of this variant" : "a Base64 character";
            report.error(`${describeChar(text, i)} is not ${what}`, i, i + length);
        }
        i += length;
    }
    finishGroup();

    if (!strict) {
        if (counts.spaces > 0) {
            report.note(`${plural(counts.spaces, "space")} ignored`);
        }
        if (counts.lineBreaks > 0 && !lineBreaks) {
            report.note(`${plural(counts.lineBreaks, "line break")} ignored`);
        }
        if (counts.percent > 0) {
            report.note(`${plural(counts.percent, "percent-encoded character")} read (%2B is "+")`);
        }
        if (counts.escapes > 0) {
            report.note(`${plural(counts.escapes, "JSON escape")} read (\\/ is "/")`);
        }
        if (found.usedStandard && found.usedUrl) {
            report.note('standard ("+", "/") and URL-safe ("-", "_") characters are mixed');
        }
    }
    return { bytes: bytes.slice(0, byteCount), ...found, positions: positions?.subarray(0, sextetCount) };
}
