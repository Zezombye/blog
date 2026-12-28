// The worker of the Base64 page: what takes time on large data is done here, so that the page stays responsive whatever the
// size. See client.js for the other side.

import { decode, encode } from "./formats.js";
import { crc32, md5, sha } from "./hashes.js";
import { makeZip } from "./zip.js";

const methods = {
    decode,
    // { text, map }: the map says where the characters of the text are, as the one of decode() does, if `withMap`
    encode(bytes, options, withMap = false) {
        const text = encode(bytes, options);
        // Strict: the text is read as the format that it was just written in, without looking for another one
        return { text, map: withMap ? decode(text, { ...options, strict: true, positions: true }).map : undefined };
    },
    async hashes(bytes) {
        return {
            "CRC-32": crc32(bytes).toString(16).padStart(8, "0"),
            MD5: md5(bytes),
            "SHA-1": await sha("SHA-1", bytes),
            "SHA-256": await sha("SHA-256", bytes),
        };
    },
    // The standard Base64 of bytes, on one line: what a "data:" URI has
    standardBase64(bytes) {
        return encode(bytes, { id: "standard", padding: true, wrap: 0, newline: "\n", label: "", strict: false, perLine: false });
    },
    zip(files) {
        return new Blob(makeZip(files), { type: "application/zip" });
    },
};

// The buffers of what is sent back, which are given to the page instead of being copied
function buffersOf(result) {
    const buffers = [];
    if (result?.bytes instanceof Uint8Array) {
        buffers.push(result.bytes.buffer);
    }
    if (result?.map?.positions) {
        buffers.push(result.map.positions.buffer);
    }
    return buffers;
}

self.onmessage = async ({ data: { id, method, args } }) => {
    try {
        const result = await methods[method](...args);
        self.postMessage({ id, result }, buffersOf(result));
    } catch (error) {
        // The page throws it again: an error is an object of the worker's, which is sent by its properties
        self.postMessage({ id, error: { name: error.name, message: error.message, stack: error.stack, start: error.start, end: error.end } });
    }
};
