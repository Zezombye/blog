// Base32: 5 bits per character, in groups of 8 characters for 5 bytes.

import { asciiText, describeChar, plural } from "./bytes.js";
import { WhitespaceReader } from "./report.js";

export const BASE32_ALPHABETS = {
    rfc4648: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567",
    hex: "0123456789ABCDEFGHIJKLMNOPQRSTUV",
    crockford: "0123456789ABCDEFGHJKMNPQRSTVWXYZ",
    zbase32: "ybndrfg8ejkmcpqxot1uwisza345h769",
};

// What Crockford's Base32 reads besides its alphabet: the letters that look like digits
const CROCKFORD_ALIASES = { I: "1", L: "1", O: "0" };

// The padding that follows a last group of this many characters. A group of 1, 3 or 6 characters is cut off.
const PADDING_AFTER = [0, undefined, 6, undefined, 4, 3, undefined, 1];

// Options: alphabet (32 characters) and padding
export function encodeBase32(bytes, { alphabet, padding }) {
    const codes = Uint8Array.from(alphabet, char => char.charCodeAt(0));
    const charCount = Math.ceil(bytes.length * 8 / 5);
    const output = new Uint8Array(padding ? Math.ceil(charCount / 8) * 8 : charCount).fill(61);
    let bits = 0;
    let bitCount = 0;
    let written = 0;
    for (const byte of bytes) {
        bits = (bits << 8 | byte) & 0xFFF;
        bitCount += 8;
        while (bitCount >= 5) {
            bitCount -= 5;
            output[written++] = codes[bits >> bitCount & 31];
        }
    }
    if (bitCount > 0) {
        output[written++] = codes[bits << 5 - bitCount & 31];
    }
    return asciiText(output);
}

// Decodes text[start, end), as decodeBase64 does. Options: alphabet, padding, strict, crockford (its aliases, and hyphens
// between groups), positions.
export function decodeBase32(text, start, end, options, report) {
    const { alphabet, padding, strict = false, crockford = false } = options;
    const values = new Int8Array(128).fill(-1);
    // Whether a character was read in the case that the alphabet doesn't have
    let otherCase = false;
    const otherCaseValues = new Int8Array(128).fill(-1);
    for (let value = 0; value < 32; value++) {
        const char = alphabet[value];
        values[char.charCodeAt(0)] = value;
        const swapped = char === char.toUpperCase() ? char.toLowerCase() : char.toUpperCase();
        otherCaseValues[swapped.charCodeAt(0)] = value;
    }
    if (crockford) {
        for (const [alias, char] of Object.entries(CROCKFORD_ALIASES)) {
            otherCaseValues[alias.charCodeAt(0)] = otherCaseValues[alias.toLowerCase().charCodeAt(0)] = alphabet.indexOf(char);
        }
    }

    const bytes = new Uint8Array(Math.ceil((end - start) * 5 / 8));
    const positions = options.positions ? new Uint32Array(end - start) : undefined;
    const whitespace = new WhitespaceReader(report, strict, "Base32");
    let byteCount = 0;
    let charCount = 0;
    let bits = 0;
    let bitCount = 0;
    // The characters since the start of the text, or since padding
    let groupChars = 0;
    let lastStart = 0;
    let padCount = 0;
    let padStart = 0;
    let padEnd = 0;
    let hyphens = 0;

    function finishGroup() {
        const expectedPadding = PADDING_AFTER[groupChars % 8];
        if (expectedPadding === undefined) {
            report.error("The text is cut off, or has a character too many: the last group can't have this many characters", lastStart);
        } else {
            if (bitCount > 0 && (bits & (1 << bitCount) - 1) !== 0) {
                const message = `The bits of ${describeChar(text, lastStart)} that no byte uses are not zero`;
                if (strict) {
                    report.error(message, lastStart);
                } else {
                    report.warning(`${message}. Some decoders reject it.`, lastStart);
                }
            }
            if (padCount > 0) {
                if (padCount !== expectedPadding) {
                    report.error(expectedPadding === 0 ? "Padding that pads nothing: the characters before it are complete groups of 8" : `Wrong padding: ${plural(expectedPadding, '"="', '"="')} expected here, ${padCount} found`, padStart, padEnd);
                } else if (strict && !padding) {
                    report.error("This variant has no padding", padStart, padEnd);
                }
            } else if (expectedPadding > 0 && padding) {
                report.error(`Missing padding: ${plural(expectedPadding, '"="', '"="')} expected after this. The text may be cut off.`, lastStart, lastStart + 1, "missing-padding");
            }
        }
        bits = 0;
        bitCount = 0;
        groupChars = 0;
        padCount = 0;
    }

    for (let i = start; i < end; i++) {
        const code = text.charCodeAt(i);
        let value = code < 128 ? values[code] : -1;
        if (value < 0 && code < 128 && otherCaseValues[code] >= 0) {
            if (strict) {
                report.error(`${describeChar(text, i)} is not in the alphabet, which has the other case`, i);
                continue;
            }
            value = otherCaseValues[code];
            otherCase = true;
        }
        if (value >= 0) {
            if (padCount > 0) {
                report.error("Padding in the middle of the text: what follows it is decoded as another Base32 text", padStart, padEnd);
                finishGroup();
            }
            if (positions) {
                positions[charCount] = i;
            }
            charCount++;
            groupChars++;
            lastStart = i;
            bits = (bits << 5 | value) & 0xFFF;
            bitCount += 5;
            if (bitCount >= 8) {
                bitCount -= 8;
                bytes[byteCount++] = bits >> bitCount & 255;
            }
        } else if (code === 61) {
            if (padCount === 0) {
                padStart = i;
            }
            padCount++;
            padEnd = i + 1;
        } else if (crockford && code === 45) {
            hyphens++;
        } else if (whitespace.read(text, i) === 0) {
            report.error(`${describeChar(text, i)} is not a character of this Base32 alphabet`, i, i + (code >= 0xD800 && code <= 0xDBFF ? 2 : 1));
        }
    }
    finishGroup();
    whitespace.finish();
    if (otherCase) {
        report.note(crockford ? "lower case and the letters I, L, O read as Crockford's Base32 has them" : "letters read whatever their case");
    }
    if (hyphens > 0) {
        report.note(`${plural(hyphens, "hyphen")} ignored`);
    }
    return { bytes: bytes.slice(0, byteCount), positions: positions?.subarray(0, charCount) };
}
