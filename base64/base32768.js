// Base32768: 15 bits per character, for text that is counted in UTF-16 units (Windows file names, JavaScript strings, tweets
// once upon a time), where it is twice as dense as Base64. From https://github.com/qntm/base32768 (MIT license), whose
// algorithm this is.
//
// Each character has 15 bits, except the last one when 7 bits or less are left: it is then from a second, smaller set of
// characters, which has 7 bits. Bits that are missing to make 15, or 7, are ones.

import { describeChar } from "./bytes.js";
import { WhitespaceReader } from "./report.js";

// The characters of a variant, as pairs of a first and a last character: [those of 15 bits, those of 7 bits]. `replace` has
// characters that are replaced in them.
const REPERTOIRES = {
    qntm: {
        pairs: [
            "\u04A0\u04BF\u0500\u051F\u0680\u06BF\u0760\u079F\u07C0\u07DF\u1000\u101F\u10A0\u10BF\u1100\u115F\u1180\u119F\u11E0\u123F\u1260\u127F\u12E0\u12FF\u1320\u133F\u13A0\u13DF\u1420\u165F\u16A0\u16DF\u1780\u179F\u1820\u185F\u18C0\u18DF\u1980\u199F\u19E0\u19FF\u1A20\u1A3F\u1BC0\u1BDF\u1C00\u1C1F\u1D00\u1D1F\u21E0\u21FF\u22C0\u22DF\u2340\u23DF\u2400\u241F\u2500\u275F\u2780\u27BF\u2800\u297F\u29A0\u29BF\u2A20\u2A5F\u2A80\u2ABF\u2AE0\u2B5F\u2C00\u2C1F\u2C80\u2CDF\u2D00\u2D1F\u2D40\u2D5F\u2EA0\u2EDF\u31C0\u31DF\u3400\u4D9F\u4DC0\u9FBF\uA000\uA47F\uA4A0\uA4BF\uA500\uA5FF\uA640\uA65F\uA6A0\uA6DF\uA700\uA75F\uA780\uA79F\uA840\uA85F",
            "\u0180\u019F\u0240\u029F",
        ],
        replace: {},
    },
    // Zezombye's, with the alphabet of kapitainsky (https://github.com/qntm/base32768/issues/21), which has the characters
    // that are safe in the file names of more systems
    zezombye: {
        pairs: [
            "\u0260\u029F\u0560\u057F\u0680\u06BF\u0760\u079F\u07C0\u07DF\u08A0\u08BF\u1000\u101F\u1100\u115F\u1180\u119F\u11E0\u123F\u1260\u127F\u12E0\u12FF\u1320\u133F\u1420\u165F\u16A0\u16DF\u1780\u179F\u1820\u185F\u18C0\u18DF\u1980\u199F\u19E0\u19FF\u1A20\u1A3F\u1BC0\u1BDF\u1C00\u1C1F\u1D00\u1D1F\u21E0\u21FF\u22C0\u22DF\u2340\u241F\u2500\u275F\u2780\u27BF\u2820\u297F\u29A0\u29BF\u2A20\u2A5F\u2A80\u2ABF\u2AE0\u2B5F\u2BA0\u2BFF\u2C40\u2C5F\u2D00\u2D1F\u2D40\u2D5F\u2EA0\u2EDF\u31A0\u31DF\u3400\uA47F\uA4A0\uA4BF\uA500\uA5FF\uA6A0\uA6DF\uA700\uA71F\uA840\uA85F\uA900\uA91F",
            "\uAA00\uAA1F\uAA80\uAA9F\uAB80\uABBF",
        ],
        // U+115F is a filler that has no width
        replace: { "\u115F": "\uFFED" },
    },
};

// For each variant, once it is used: the characters of 15 and of 7 bits, by value, and for each UTF-16 unit, its value plus
// 0x10000 if it has 7 bits, or -1
const tables = {};

function getTables(variant) {
    if (tables[variant] === undefined) {
        const { pairs, replace } = REPERTOIRES[variant];
        const [long, short] = pairs.map(pairString => {
            const codes = [];
            for (let pair = 0; pair < pairString.length; pair += 2) {
                for (let code = pairString.charCodeAt(pair); code <= pairString.charCodeAt(pair + 1); code++) {
                    codes.push((replace[String.fromCharCode(code)] ?? String.fromCharCode(code)).charCodeAt(0));
                }
            }
            return Uint16Array.from(codes);
        });
        if (long.length !== 32768 || short.length !== 128) {
            throw new Error(`The Base32768 variant ${variant} has ${long.length} and ${short.length} characters instead of 32768 and 128`);
        }
        const values = new Int32Array(65536).fill(-1);
        long.forEach((code, value) => values[code] = value);
        short.forEach((code, value) => values[code] = value + 0x10000);
        tables[variant] = { long, short, values };
    }
    return tables[variant];
}

// Options: variant ("qntm" or "zezombye")
export function encodeBase32768(bytes, { variant }) {
    const { long, short } = getTables(variant);
    // UTF-16, little-endian, which a TextDecoder turns into a string much faster than characters can be concatenated
    const output = new Uint8Array(Math.ceil(bytes.length * 8 / 15) * 2);
    let written = 0;
    let bits = 0;
    let bitCount = 0;
    function write(code) {
        output[written++] = code & 255;
        output[written++] = code >> 8;
    }
    for (const byte of bytes) {
        bits = (bits << 8 | byte) & 0x3FFFFF;
        bitCount += 8;
        if (bitCount >= 15) {
            bitCount -= 15;
            write(long[bits >> bitCount & 0x7FFF]);
        }
    }
    if (bitCount > 0) {
        const padBits = (bitCount <= 7 ? 7 : 15) - bitCount;
        const value = (bits << padBits | (1 << padBits) - 1) & (bitCount <= 7 ? 0x7F : 0x7FFF);
        write(bitCount <= 7 ? short[value] : long[value]);
    }
    return new TextDecoder("utf-16le").decode(output.subarray(0, written));
}

// Decodes text[start, end), as decodeBase64 does. Options: variant, strict, positions.
export function decodeBase32768(text, start, end, options, report) {
    const { variant, strict = false } = options;
    const { values } = getTables(variant);
    const bytes = new Uint8Array(Math.ceil((end - start) * 15 / 8));
    const positions = options.positions ? new Uint32Array(end - start) : undefined;
    const whitespace = new WhitespaceReader(report, strict, "Base32768");
    let byteCount = 0;
    let charCount = 0;
    let bits = 0;
    let bitCount = 0;
    // Where the character of 7 bits is: it must be the last one
    let shortAt = -1;
    for (let i = start; i < end; i++) {
        const value = values[text.charCodeAt(i)];
        if (value < 0) {
            if (whitespace.read(text, i) === 0) {
                const code = text.charCodeAt(i);
                report.error(`${describeChar(text, i)} is not a character of this Base32768 variant`, i, i + (code >= 0xD800 && code <= 0xDBFF ? 2 : 1));
            }
            continue;
        }
        if (shortAt >= 0) {
            report.error(`${describeChar(text, shortAt)} is a character of 7 bits, which only the end of the text can have`, shortAt);
            // What it left is not bytes
            bits = 0;
            bitCount = 0;
            shortAt = -1;
        }
        if (positions) {
            positions[charCount] = i;
        }
        charCount++;
        const valueBits = value >= 0x10000 ? 7 : 15;
        if (valueBits === 7) {
            shortAt = i;
        }
        bits = (bits << valueBits | value & 0x7FFF) & 0x3FFFFF;
        bitCount += valueBits;
        while (bitCount >= 8) {
            bitCount -= 8;
            bytes[byteCount++] = bits >> bitCount & 255;
        }
    }
    // The bits that are left were added by the encoder, as ones
    if (bitCount > 0 && (bits & (1 << bitCount) - 1) !== (1 << bitCount) - 1) {
        report.error("The text is cut off, or its last character is wrong: the bits it has after the last byte are not ones", positions ? positions[charCount - 1] : end - 1);
    }
    whitespace.finish();
    return { bytes: bytes.slice(0, byteCount), positions: positions?.subarray(0, charCount) };
}
