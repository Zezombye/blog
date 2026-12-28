// Base58: the bytes as one big number, written in base 58, with an alphabet that has no characters that look alike.

import { bytesToHex, describeChar } from "./bytes.js";
import { WhitespaceReader } from "./report.js";

export const BASE58_ALPHABETS = {
    bitcoin: "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz",
    flickr: "123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ",
    ripple: "rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz",
};

// Big numbers are converted by halves, which is much faster than digit by digit, down to chunks of this many digits, whose
// value fits in a Number: 58^8 < 2^53
const CHUNK_DIGITS = 8;
const CHUNK_BASE = 58 ** CHUNK_DIGITS;

// CHUNK_BASE^(2^level), for each level
const powers = [BigInt(CHUNK_BASE)];

function power(level) {
    while (powers.length <= level) {
        powers.push(powers.at(-1) * powers.at(-1));
    }
    return powers[level];
}

// Writes the 2^level chunks of a number, most significant first, at chunks[offset]
function split(value, level, chunks, offset) {
    if (level === 0) {
        chunks[offset] = Number(value);
    } else {
        const half = power(level - 1);
        split(value / half, level - 1, chunks, offset);
        split(value % half, level - 1, chunks, offset + (1 << level - 1));
    }
}

// The number that chunks[from, from + 2^level) are
function join(chunks, from, level) {
    return level === 0 ? BigInt(chunks[from]) : join(chunks, from, level - 1) * power(level - 1) + join(chunks, from + (1 << level - 1), level - 1);
}

// Options: alphabet (58 characters)
export function encodeBase58(bytes, { alphabet }) {
    let zeros = 0;
    while (zeros < bytes.length && bytes[zeros] === 0) {
        zeros++;
    }
    // Each zero byte at the start is the first character of the alphabet: the number alone would lose them
    let text = alphabet[0].repeat(zeros);
    if (zeros === bytes.length) {
        return text;
    }
    const value = BigInt(`0x${bytesToHex(bytes.subarray(zeros))}`);
    let level = 0;
    while (power(level) <= value) {
        level++;
    }
    const chunks = new Array(1 << level);
    split(value, level, chunks, 0);
    const digits = [];
    for (const chunk of chunks) {
        let rest = chunk;
        const chunkDigits = new Array(CHUNK_DIGITS);
        for (let i = CHUNK_DIGITS - 1; i >= 0; i--) {
            chunkDigits[i] = alphabet[rest % 58];
            rest = Math.floor(rest / 58);
        }
        digits.push(chunkDigits.join(""));
    }
    text += digits.join("").replace(new RegExp(`^${alphabet[0]}+`), "");
    return text;
}

// Decodes text[start, end), as decodeBase64 does. Options: alphabet, strict.
export function decodeBase58(text, start, end, { alphabet, strict = false }, report) {
    const whitespace = new WhitespaceReader(report, strict, "Base58");
    const digits = [];
    for (let i = start; i < end; i++) {
        const value = alphabet.indexOf(text[i]);
        if (value >= 0) {
            digits.push(value);
        } else if (whitespace.read(text, i) === 0) {
            const lookalike = "0OIl".includes(text[i]) ? ": Base58 leaves out 0, O, I and l, which look alike" : "";
            report.error(`${describeChar(text, i)} is not a character of this Base58 alphabet${lookalike}`, i, i + (text.charCodeAt(i) >= 0xD800 && text.charCodeAt(i) <= 0xDBFF ? 2 : 1));
        }
    }
    whitespace.finish();
    let zeros = 0;
    while (zeros < digits.length && digits[zeros] === 0) {
        zeros++;
    }
    if (zeros === digits.length) {
        return { bytes: new Uint8Array(zeros) };
    }
    // Chunks of digits, from the end; as many as a power of two, with zeros before
    const chunkCount = Math.ceil((digits.length - zeros) / CHUNK_DIGITS);
    const level = Math.ceil(Math.log2(chunkCount));
    const chunks = new Array(1 << level).fill(0);
    for (let chunk = 0; chunk < chunkCount; chunk++) {
        const chunkEnd = digits.length - chunk * CHUNK_DIGITS;
        let value = 0;
        for (let i = Math.max(zeros, chunkEnd - CHUNK_DIGITS); i < chunkEnd; i++) {
            value = value * 58 + digits[i];
        }
        chunks[chunks.length - 1 - chunk] = value;
    }
    let hex = join(chunks, 0, level).toString(16);
    if (hex.length % 2 === 1) {
        hex = `0${hex}`;
    }
    const bytes = new Uint8Array(zeros + hex.length / 2);
    for (let i = 0; i < hex.length; i += 2) {
        bytes[zeros + i / 2] = parseInt(hex.slice(i, i + 2), 16);
    }
    return { bytes };
}
