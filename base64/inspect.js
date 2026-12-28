// What decoded bytes can be told to be, besides the type of file they are, and that the page offers to act on: compressed
// data, to decompress; Base64 again, to decode again.

import { asciiText } from "./bytes.js";
import { decode, formatOptions } from "./formats.js";
import { parseJwt } from "./jwt.js";
import { UserError } from "./report.js";

// The compression formats that browsers decompress, by the name that DecompressionStream takes
export const COMPRESSIONS = {
    gzip: "gzip",
    deflate: "zlib",
    "deflate-raw": "raw deflate",
};

// The format of bytes that start as compressed data does, or undefined. Raw deflate, which SAML uses, starts with nothing
// that tells it: see isRawDeflate.
export function compressionOf(bytes) {
    if (bytes[0] === 0x1F && bytes[1] === 0x8B && bytes[2] === 8) {
        return "gzip";
    }
    // zlib: deflate with a window of at most 32 kB, then flags that make the two bytes a multiple of 31
    if ((bytes[0] & 0x0F) === 8 && bytes[0] >> 4 <= 7 && (bytes[0] << 8 | bytes[1]) % 31 === 0 && bytes.length > 2) {
        return "deflate";
    }
    return undefined;
}

// The decompressed bytes. Throws a UserError if the bytes are not valid in this format.
export async function decompress(bytes, format) {
    try {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch (error) {
        // What browsers and Node throw for data that isn't valid
        if (error instanceof TypeError || error?.code?.startsWith?.("Z_") || error?.code === "ERR_TRAILING_JUNK_AFTER_STREAM_END") {
            throw new UserError(`Not valid ${COMPRESSIONS[format]} data: ${error.message}`);
        }
        throw error;
    }
}

// More than this is not tried as raw deflate
const RAW_DEFLATE_LIMIT = 4_000_000;

// Whether bytes are raw deflate data: found by decompressing them, as nothing else tells. Data that isn't deflate nearly
// never decompresses without an error.
export async function isRawDeflate(bytes) {
    if (bytes.length < 8 || bytes.length > RAW_DEFLATE_LIMIT) {
        return false;
    }
    try {
        return (await decompress(bytes, "deflate-raw")).length > 0;
    } catch (error) {
        if (error instanceof UserError) {
            return false;
        }
        throw error;
    }
}

// Whether bytes are text that is Base64 itself, or a JWT, which can be decoded again. A word or a hex number is valid
// Base64 too: to be taken for Base64, the text must have upper and lower case, and be of some length.
export function looksLikeBase64(bytes) {
    if (bytes.length < 16 || bytes.length > 50_000_000 || bytes.some(byte => byte >= 127 || byte < 32 && byte !== 10 && byte !== 13)) {
        return false;
    }
    const text = asciiText(bytes).trim();
    if (parseJwt(text) !== undefined) {
        return true;
    }
    if (!/^[A-Za-z0-9+/_\r\n-]+={0,2}$/.test(text) || !/[a-z]/.test(text) || !/[A-Z]/.test(text)) {
        return false;
    }
    const decoded = decode(text, { ...formatOptions("standard"), padding: text.endsWith("=") });
    return decoded.errorCount === 0 && decoded.warningCount === 0 && decoded.bytes.length > 0;
}
