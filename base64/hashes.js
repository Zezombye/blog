// Checksums and hashes of bytes, as hex.

import { bytesToHex } from "./bytes.js";

const CRC32_TABLE = new Uint32Array(256);
for (let byte = 0; byte < 256; byte++) {
    let value = byte;
    for (let bit = 0; bit < 8; bit++) {
        value = value & 1 ? value >>> 1 ^ 0xEDB88320 : value >>> 1;
    }
    CRC32_TABLE[byte] = value;
}

// The CRC-32 of ZIP and PNG, as a number
export function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
        crc = CRC32_TABLE[(crc ^ bytes[i]) & 255] ^ crc >>> 8;
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
}

// The CRC-24 of OpenPGP (RFC 9580, section 6.1.1), as a number
export function crc24(bytes) {
    let crc = 0xB704CE;
    for (let i = 0; i < bytes.length; i++) {
        crc ^= bytes[i] << 16;
        for (let bit = 0; bit < 8; bit++) {
            crc <<= 1;
            if (crc & 0x1000000) {
                crc ^= 0x1864CFB;
            }
        }
    }
    return crc & 0xFFFFFF;
}

// MD5 (RFC 1321), which Web Crypto doesn't have
const MD5_SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const MD5_CONSTANTS = Int32Array.from({ length: 64 }, (unused, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32));

export function md5(bytes) {
    // The bytes, a 1 bit, zeros up to 8 bytes before a multiple of 64, and the length in bits
    const padded = new Uint8Array((bytes.length + 8 >> 6) + 1 << 6);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 8, bytes.length * 8 >>> 0, true);
    view.setUint32(padded.length - 4, Math.floor(bytes.length / 2 ** 29), true);

    let a0 = 0x67452301;
    let b0 = 0xEFCDAB89 | 0;
    let c0 = 0x98BADCFE | 0;
    let d0 = 0x10325476;
    const words = new Int32Array(16);
    for (let block = 0; block < padded.length; block += 64) {
        for (let i = 0; i < 16; i++) {
            words[i] = view.getInt32(block + i * 4, true);
        }
        let a = a0;
        let b = b0;
        let c = c0;
        let d = d0;
        for (let i = 0; i < 64; i++) {
            let f;
            let word;
            if (i < 16) {
                f = b & c | ~b & d;
                word = i;
            } else if (i < 32) {
                f = d & b | ~d & c;
                word = (5 * i + 1) % 16;
            } else if (i < 48) {
                f = b ^ c ^ d;
                word = (3 * i + 5) % 16;
            } else {
                f = c ^ (b | ~d);
                word = 7 * i % 16;
            }
            const sum = a + f + MD5_CONSTANTS[i] + words[word] | 0;
            const shift = MD5_SHIFTS[(i >> 4) * 4 + i % 4];
            a = d;
            d = c;
            c = b;
            b = b + (sum << shift | sum >>> 32 - shift) | 0;
        }
        a0 = a0 + a | 0;
        b0 = b0 + b | 0;
        c0 = c0 + c | 0;
        d0 = d0 + d | 0;
    }
    const digest = new Uint8Array(16);
    new DataView(digest.buffer).setInt32(0, a0, true);
    new DataView(digest.buffer).setInt32(4, b0, true);
    new DataView(digest.buffer).setInt32(8, c0, true);
    new DataView(digest.buffer).setInt32(12, d0, true);
    return bytesToHex(digest);
}

// algorithm: "SHA-1", "SHA-256", "SHA-384" or "SHA-512"
export async function sha(algorithm, bytes) {
    return bytesToHex(new Uint8Array(await crypto.subtle.digest(algorithm, bytes)));
}
