// What bytes are, from how they start: the type of a file, for its name when it is downloaded and for how it is shown.

import { decodeText, detectCharset } from "./charsets.js";
import { isJson, markupKind } from "./pretty.js";

// The start of the bytes is enough to tell text from the rest
const TEXT_SAMPLE = 65536;

function has(bytes, signature, offset = 0) {
    if (bytes.length < offset + signature.length) {
        return false;
    }
    for (let i = 0; i < signature.length; i++) {
        const expected = typeof signature === "string" ? signature.charCodeAt(i) : signature[i];
        if (bytes[offset + i] !== expected) {
            return false;
        }
    }
    return true;
}

// The files that start with a box named "ftyp", by its brand
function isoMedia(bytes) {
    const brand = String.fromCharCode(...bytes.subarray(8, 12));
    if (brand === "avif" || brand === "avis") {
        return ["AVIF image", "image/avif", "avif", "image"];
    }
    if (["heic", "heix", "hevc", "mif1", "msf1"].includes(brand)) {
        return ["HEIF image", "image/heic", "heic", "binary"];
    }
    if (brand.startsWith("M4A")) {
        return ["MPEG-4 audio", "audio/mp4", "m4a", "audio"];
    }
    if (brand === "qt  ") {
        return ["QuickTime video", "video/quicktime", "mov", "video"];
    }
    if (brand.startsWith("3g")) {
        return ["3GPP video", "video/3gpp", "3gp", "video"];
    }
    return ["MPEG-4 video", "video/mp4", "mp4", "video"];
}

// The files that are a ZIP archive with given files in it, by the name of the first one, and by the names near the start
function zipKind(bytes) {
    const start = String.fromCharCode(...bytes.subarray(0, 4096));
    const mimetype = /^PK\x03\x04[^]{26}mimetype(application\/[a-z0-9.+-]+)/.exec(start)?.[1];
    if (mimetype === "application/epub+zip") {
        return ["EPUB book", mimetype, "epub", "binary"];
    }
    if (mimetype?.startsWith("application/vnd.oasis.opendocument.")) {
        const kind = mimetype.split(".").at(-1);
        return [`OpenDocument ${kind}`, mimetype, { text: "odt", spreadsheet: "ods", presentation: "odp" }[kind] ?? "odf", "binary"];
    }
    if (start.includes("[Content_Types].xml") || start.includes("_rels/.rels")) {
        if (start.includes("word/")) {
            return ["Word document", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx", "binary"];
        }
        if (start.includes("xl/")) {
            return ["Excel workbook", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx", "binary"];
        }
        if (start.includes("ppt/")) {
            return ["PowerPoint presentation", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "pptx", "binary"];
        }
    }
    if (start.includes("META-INF/MANIFEST.MF")) {
        return ["Java archive", "application/java-archive", "jar", "binary"];
    }
    if (start.includes("AndroidManifest.xml")) {
        return ["Android package", "application/vnd.android.package-archive", "apk", "binary"];
    }
    return ["ZIP archive", "application/zip", "zip", "binary"];
}

// Each: a test of the bytes, and [name, MIME type, extension, kind] or a function that returns them. The kind is how the
// page can show the file: "image", "audio", "video", "pdf", or "binary" for what a browser doesn't show.
const SIGNATURES = [
    [bytes => has(bytes, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), ["PNG image", "image/png", "png", "image"]],
    [bytes => has(bytes, [0xFF, 0xD8, 0xFF]), ["JPEG image", "image/jpeg", "jpg", "image"]],
    [bytes => has(bytes, "GIF87a") || has(bytes, "GIF89a"), ["GIF image", "image/gif", "gif", "image"]],
    [bytes => has(bytes, "RIFF") && has(bytes, "WEBP", 8), ["WebP image", "image/webp", "webp", "image"]],
    [bytes => has(bytes, "RIFF") && has(bytes, "WAVE", 8), ["WAV audio", "audio/wav", "wav", "audio"]],
    [bytes => has(bytes, "RIFF") && has(bytes, "AVI ", 8), ["AVI video", "video/x-msvideo", "avi", "binary"]],
    [bytes => has(bytes, "BM") && [12, 40, 52, 56, 108, 124].includes(bytes[14]) && bytes[15] === 0, ["BMP image", "image/bmp", "bmp", "image"]],
    [bytes => has(bytes, [0, 0, 1, 0]) && bytes[4] > 0 && bytes[5] === 0 && bytes[9] === 0 && bytes.length >= 22, ["Icon", "image/x-icon", "ico", "image"]],
    [bytes => has(bytes, "II*\0") || has(bytes, "MM\0*"), ["TIFF image", "image/tiff", "tif", "binary"]],
    [bytes => has(bytes, "8BPS"), ["Photoshop image", "image/vnd.adobe.photoshop", "psd", "binary"]],
    [bytes => has(bytes, "ftyp", 4), isoMedia],
    [bytes => has(bytes, "%PDF-"), ["PDF document", "application/pdf", "pdf", "pdf"]],
    [bytes => has(bytes, "PK\x03\x04") || has(bytes, "PK\x05\x06"), zipKind],
    [bytes => has(bytes, [0x1F, 0x8B, 0x08]), ["gzip compressed data", "application/gzip", "gz", "binary"]],
    [bytes => has(bytes, "BZh") && bytes[3] >= 0x31 && bytes[3] <= 0x39, ["bzip2 compressed data", "application/x-bzip2", "bz2", "binary"]],
    [bytes => has(bytes, [0xFD, 0x37, 0x7A, 0x58, 0x5A, 0x00]), ["XZ compressed data", "application/x-xz", "xz", "binary"]],
    [bytes => has(bytes, [0x28, 0xB5, 0x2F, 0xFD]), ["Zstandard compressed data", "application/zstd", "zst", "binary"]],
    [bytes => has(bytes, [0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C]), ["7-Zip archive", "application/x-7z-compressed", "7z", "binary"]],
    [bytes => has(bytes, "Rar!\x1A\x07"), ["RAR archive", "application/vnd.rar", "rar", "binary"]],
    [bytes => has(bytes, "ustar", 257), ["tar archive", "application/x-tar", "tar", "binary"]],
    [bytes => has(bytes, "ID3") || bytes[0] === 0xFF && [0xFB, 0xF3, 0xF2, 0xFA].includes(bytes[1]), ["MP3 audio", "audio/mpeg", "mp3", "audio"]],
    [bytes => bytes[0] === 0xFF && (bytes[1] === 0xF1 || bytes[1] === 0xF9), ["AAC audio", "audio/aac", "aac", "audio"]],
    [bytes => has(bytes, "OggS"), ["Ogg audio", "audio/ogg", "ogg", "audio"]],
    [bytes => has(bytes, "fLaC"), ["FLAC audio", "audio/flac", "flac", "audio"]],
    [bytes => has(bytes, "MThd"), ["MIDI music", "audio/midi", "mid", "binary"]],
    [bytes => has(bytes, [0x1A, 0x45, 0xDF, 0xA3]), bytes => String.fromCharCode(...bytes.subarray(0, 64)).includes("webm") ? ["WebM video", "video/webm", "webm", "video"] : ["Matroska video", "video/x-matroska", "mkv", "video"]],
    [bytes => has(bytes, [0, 0, 1, 0xBA]), ["MPEG video", "video/mpeg", "mpg", "binary"]],
    [bytes => has(bytes, "wOFF"), ["WOFF font", "font/woff", "woff", "binary"]],
    [bytes => has(bytes, "wOF2"), ["WOFF2 font", "font/woff2", "woff2", "binary"]],
    [bytes => has(bytes, "OTTO"), ["OpenType font", "font/otf", "otf", "binary"]],
    [bytes => has(bytes, [0, 1, 0, 0, 0]) && bytes[5] > 0 && bytes[5] < 64, ["TrueType font", "font/ttf", "ttf", "binary"]],
    [bytes => has(bytes, "\0asm"), ["WebAssembly module", "application/wasm", "wasm", "binary"]],
    [bytes => has(bytes, "\x7FELF"), ["ELF executable", "application/x-elf", "elf", "binary"]],
    [bytes => has(bytes, "MZ") && bytes.length >= 64, ["Windows executable", "application/vnd.microsoft.portable-executable", "exe", "binary"]],
    // A Java class and a Mach-O file for several processors start alike: what follows is the version of one, at least 45, and
    // the number of processors of the other
    [bytes => has(bytes, [0xCA, 0xFE, 0xBA, 0xBE]), bytes => bytes[7] >= 45 ? ["Java class", "application/java-vm", "class", "binary"] : ["Mach-O executable", "application/x-mach-binary", "macho", "binary"]],
    [bytes => [[0xFE, 0xED, 0xFA, 0xCE], [0xFE, 0xED, 0xFA, 0xCF], [0xCE, 0xFA, 0xED, 0xFE], [0xCF, 0xFA, 0xED, 0xFE]].some(magic => has(bytes, magic)), ["Mach-O executable", "application/x-mach-binary", "macho", "binary"]],
    [bytes => has(bytes, "SQLite format 3\0"), ["SQLite database", "application/vnd.sqlite3", "sqlite", "binary"]],
    // zlib: a method and a window size, then flags that make the two bytes a multiple of 31
    [bytes => bytes[0] === 0x78 && [0x01, 0x5E, 0x9C, 0xDA].includes(bytes[1]), ["zlib compressed data", "application/zlib", "zlib", "binary"]],
];

// Text has no control characters but those of line breaks, tabs, and the escape of terminal colours
function hasBinaryControls(text) {
    return /[\x00-\x08\x0B\x0E-\x1A\x1C-\x1F\x7F]/.test(text);
}

// The type of bytes: { name, mime, extension, kind, charset, language }.
// - kind: "image", "audio", "video", "pdf", "text" or "binary".
// - charset: for bytes that are text (which an image may be: SVG), the encoding they are most likely in.
// - language: of the text, for its colours: "json", "xml", "html" or "plaintext".
export function sniff(bytes) {
    if (bytes.length === 0) {
        return { name: "Empty", mime: "text/plain", extension: "txt", kind: "text", charset: "utf-8", language: "plaintext" };
    }
    for (const [test, type] of SIGNATURES) {
        if (test(bytes)) {
            const [name, mime, extension, kind] = typeof type === "function" ? type(bytes) : type;
            return { name, mime, extension, kind };
        }
    }

    const charset = detectCharset(bytes);
    let sample = bytes.subarray(0, TEXT_SAMPLE);
    if (sample.length < bytes.length && charset === "utf-8") {
        // Not the start of a character that the sample doesn't have the end of
        let end = sample.length;
        while (end > 0 && (sample[end - 1] & 0xC0) === 0x80) {
            end--;
        }
        sample = sample.subarray(0, Math.max(0, end - 1));
    }
    const { text, malformed } = decodeText(sample, charset);
    // Bytes that are not valid UTF-8 are always text in windows-1252, which proves nothing: they are text if they look like it
    const isText = !malformed && !hasBinaryControls(text) && (charset !== "windows-1252" || !/[\x80-\x9F]/.test(String.fromCharCode(...sample.subarray(0, 4096))) && bytes.length >= 2);
    if (!isText) {
        return { name: "Binary data", mime: "application/octet-stream", extension: "bin", kind: "binary" };
    }
    const whole = sample.length === bytes.length;
    const markup = markupKind(whole ? text : `${text}>`);
    if (whole ? isJson(text) : /^\s*[{[]\s*["{[\d]/.test(text)) {
        return { name: "JSON", mime: "application/json", extension: "json", kind: "text", charset, language: "json" };
    }
    if (markup !== undefined && /<svg[\s>]/.test(text.slice(0, 2000)) && !/<html[\s>]/i.test(text.slice(0, 2000))) {
        return { name: "SVG image", mime: "image/svg+xml", extension: "svg", kind: "image", charset, language: "xml" };
    }
    if (markup === "html") {
        return { name: "HTML", mime: "text/html", extension: "html", kind: "text", charset, language: "html" };
    }
    if (markup === "xml") {
        return { name: "XML", mime: "application/xml", extension: "xml", kind: "text", charset, language: "xml" };
    }
    if (/^-----BEGIN [A-Z0-9 ]+-----/.test(text)) {
        return { name: "PEM file", mime: "application/x-pem-file", extension: "pem", kind: "text", charset, language: "plaintext" };
    }
    return { name: "Text", mime: "text/plain", extension: "txt", kind: "text", charset, language: "plaintext" };
}
