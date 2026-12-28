// The formats of the Base64 page: the variants of Base64, and the other encodings of bytes as text. One function encodes and
// one decodes, whatever the format, from options that the page has:
//
// { id, padding, wrap, newline, label, strict, perLine }
//
// - id: the format, one of FORMATS.
// - padding, wrap (the length of the lines, 0 for none), label (of the "BEGIN" line of a PEM block, or the file name of
//   uuencode): for the formats that have them, see `has`.
// - newline ("\n" or "\r\n"): the line endings, which the page has no option for. They are the ones of the format, or of the
//   text that was decoded.
// - strict: only what the format itself allows is decoded. Otherwise the decoder reads through what it can tell from the
//   data (spaces, quotes, a "data:" prefix...), and says so.
// - perLine: each line is a text of its own, which is a line of the decoded text.

import { concatBytes, plural } from "./bytes.js";
import { decodeBase64, encodeBase64, STANDARD_ALPHABET, URL_ALPHABET } from "./base64.js";
import { BASE32_ALPHABETS, decodeBase32, encodeBase32 } from "./base32.js";
import { BASE58_ALPHABETS, decodeBase58, encodeBase58 } from "./base58.js";
import { BASE85_ALPHABETS, decodeBase85, encodeBase85 } from "./base85.js";
import { decodeBase32768, encodeBase32768 } from "./base32768.js";
import { decodeUuencode, encodeUuencode, isUuencode } from "./uuencode.js";
import { decodeJwt, encodeJwt, parseJwt } from "./jwt.js";
import { crc24 } from "./hashes.js";
import { Report } from "./report.js";

const ALPHANUMERIC = STANDARD_ALPHABET.slice(0, 62);
const UPPER = ALPHANUMERIC.slice(0, 26);
const LOWER = ALPHANUMERIC.slice(26, 52);
const DIGITS = ALPHANUMERIC.slice(52);

// - family: which encoding it is a variant of. The other properties are the variant, and the default of each option.
// - hint: what tells the format from the others, shown next to its name.
// - has: the options that the format has.
// - detected: a format that is recognized in a text to decode, unless strict: the page then shows it as the format. The others
//   can't be told from the data, and are decoded when they are the format that is selected.
// - armor: the lines that are around the text.
// - textOnly: what is decoded is always text, which the page doesn't show as bytes.
export const FORMATS = [
    { id: "standard", group: "Base64", name: "Standard", family: "base64", alphabet: STANDARD_ALPHABET, padding: true, has: ["padding", "wrap"], detected: true },
    { id: "url", group: "Base64", name: "URL-safe", hint: "with - and _", family: "base64", alphabet: URL_ALPHABET, padding: true, has: ["padding", "wrap"], detected: true },
    { id: "mime", group: "Base64", name: "MIME", hint: "RFC 2045: lines of 76", family: "base64", alphabet: STANDARD_ALPHABET, padding: true, wrap: 76, newline: "\r\n", has: ["padding", "wrap"], detected: true },
    { id: "pem", group: "Base64", name: "PEM", hint: "RFC 7468: lines of 64, BEGIN and END", family: "base64", alphabet: STANDARD_ALPHABET, padding: true, wrap: 64, armor: "pem", has: ["padding", "wrap", "label"], detected: true },

    { id: "jwt", group: "More Base64 variants", name: "JWT", hint: "JSON Web Token", family: "jwt", textOnly: true, has: [], detected: true },
    { id: "openpgp", group: "More Base64 variants", name: "OpenPGP armor", hint: "RFC 9580: with a checksum", family: "base64", alphabet: STANDARD_ALPHABET, padding: true, wrap: 64, armor: "openpgp", label: "PGP MESSAGE", has: ["wrap", "label"], detected: true },
    { id: "uuencode", group: "More Base64 variants", name: "uuencode", hint: "the ancestor of Base64", family: "uuencode", label: "data", has: ["label"], detected: true },
    { id: "imap", group: "More Base64 variants", name: "IMAP", hint: "RFC 3501: with + and ,", family: "base64", alphabet: `${ALPHANUMERIC}+,`, padding: false, has: ["padding"] },
    { id: "bcrypt", group: "More Base64 variants", name: "bcrypt", hint: "./A-Za-z0-9", family: "base64", alphabet: `./${UPPER}${LOWER}${DIGITS}`, padding: false, has: ["padding"] },
    { id: "crypt", group: "More Base64 variants", name: "crypt(3)", hint: "./0-9A-Za-z", family: "base64", alphabet: `./${DIGITS}${UPPER}${LOWER}`, padding: false, has: ["padding"] },
    { id: "nmtoken", group: "More Base64 variants", name: "XML Nmtoken", hint: "with . and -", family: "base64", alphabet: `${ALPHANUMERIC}.-`, padding: false, has: ["padding"] },
    { id: "xmlname", group: "More Base64 variants", name: "XML Name", hint: "with _ and :", family: "base64", alphabet: `${ALPHANUMERIC}_:`, padding: false, has: ["padding"] },

    { id: "base32", group: "Other formats", name: "Base32", family: "base32", alphabet: BASE32_ALPHABETS.rfc4648, padding: true, has: ["padding"] },
    { id: "base32hex", group: "Other formats", name: "Base32 hex", hint: "0-9A-V", family: "base32", alphabet: BASE32_ALPHABETS.hex, padding: true, has: ["padding"] },
    { id: "crockford", group: "Other formats", name: "Base32 Crockford", hint: "without I, L, O, U", family: "base32", alphabet: BASE32_ALPHABETS.crockford, crockford: true, padding: false, has: [] },
    { id: "zbase32", group: "Other formats", name: "z-base-32", hint: "easier to read and say", family: "base32", alphabet: BASE32_ALPHABETS.zbase32, padding: false, has: [] },
    { id: "base58", group: "Other formats", name: "Base58", hint: "Bitcoin", family: "base58", alphabet: BASE58_ALPHABETS.bitcoin, has: [] },
    { id: "base58flickr", group: "Other formats", name: "Base58 Flickr", hint: "lower case first", family: "base58", alphabet: BASE58_ALPHABETS.flickr, has: [] },
    { id: "base58ripple", group: "Other formats", name: "Base58 Ripple", hint: "XRP Ledger", family: "base58", alphabet: BASE58_ALPHABETS.ripple, has: [] },
    { id: "ascii85", group: "Other formats", name: "Ascii85", hint: "PostScript, PDF", family: "base85", alphabet: BASE85_ALPHABETS.ascii85, zeroShortcut: true, delimiters: true, has: [] },
    { id: "z85", group: "Other formats", name: "Z85", hint: "ZeroMQ", family: "base85", alphabet: BASE85_ALPHABETS.z85, has: [] },
    { id: "base85", group: "Other formats", name: "Base85", hint: "RFC 1924, Git", family: "base85", alphabet: BASE85_ALPHABETS.rfc1924, has: [] },
    { id: "base32768", group: "Other formats", name: "Base32768 (qntm)", hint: "qntm", family: "base32768", variant: "qntm", has: [] },
    { id: "base32768z", group: "Other formats", name: "Base32768 (Zez)", hint: "safer in file names", family: "base32768", variant: "zezombye", has: [] },
];

export function getFormat(id) {
    const format = FORMATS.find(candidate => candidate.id === id);
    if (format === undefined) {
        throw new Error(`No format ${id}`);
    }
    return format;
}

// What a format is called in a sentence: "URL-safe Base64", "Base32", "PEM"
export function formatTitle(format) {
    return format.family === "base64" && format.armor === undefined ? `${format.name} Base64` : format.name;
}

// The options of a format as it is defined. `kept` has the options that are not the format's: strict and perLine.
export function formatOptions(id, kept = {}) {
    const format = getFormat(id);
    return {
        id,
        padding: format.padding ?? false,
        wrap: format.wrap ?? 0,
        newline: format.newline ?? "\n",
        label: format.label ?? "",
        strict: kept.strict ?? false,
        perLine: kept.perLine ?? false,
    };
}

// The bits that each character of a format has, for the formats where a character is always the same bits of the data: what
// tells which bytes a character is
const BITS_PER_CHAR = { base64: 6, base32: 5, base32768: 15 };

function pemBlock(body, label, newline) {
    return `-----BEGIN ${label}-----${newline}${body}${newline}-----END ${label}-----`;
}

function encodeOne(bytes, format, options) {
    switch (format.family) {
        case "base64": {
            const body = encodeBase64(bytes, { alphabet: format.alphabet, padding: options.padding, wrap: options.wrap, newline: options.newline });
            if (format.armor === "openpgp") {
                const checksum = crc24(bytes);
                const checksumText = encodeBase64(Uint8Array.of(checksum >> 16, checksum >> 8 & 255, checksum & 255), { alphabet: STANDARD_ALPHABET, padding: true });
                // An empty line ends the headers, of which there are none
                return pemBlock(`${options.newline}${body}${options.newline}=${checksumText}`, options.label || format.label, options.newline);
            }
            return format.armor === "pem" && options.label !== "" ? pemBlock(body, options.label, options.newline) : body;
        }
        case "base32":
            return encodeBase32(bytes, { alphabet: format.alphabet, padding: options.padding });
        case "base58":
            return encodeBase58(bytes, format);
        case "base85":
            return encodeBase85(bytes, format);
        case "base32768":
            return encodeBase32768(bytes, format);
        case "uuencode":
            return encodeUuencode(bytes, options);
        case "jwt":
            return encodeJwt(bytes);
        default:
            throw new Error(`No encoder for ${format.family}`);
    }
}

// The formats that are several lines by themselves, which "each line by itself" can't be about
export function isMultiline(format) {
    return format.armor !== undefined || format.family === "uuencode" || format.family === "jwt";
}

// The text of bytes. May throw a UserError: a JWT is only made from a document that has its parts.
export function encode(bytes, options) {
    const format = getFormat(options.id);
    if (!options.perLine || isMultiline(format)) {
        return encodeOne(bytes, format, options);
    }
    const lines = [];
    for (let start = 0; start <= bytes.length;) {
        let end = bytes.indexOf(10, start);
        if (end < 0) {
            end = bytes.length;
        }
        // A line that ends with \r\n ends before the \r
        const lineEnd = end > start && bytes[end - 1] === 13 ? end - 1 : end;
        lines.push(encodeOne(bytes.subarray(start, lineEnd), format, { ...options, wrap: 0 }));
        start = end + 1;
    }
    return lines.join(options.newline);
}

// What is around the Base64 of text[start, end), which isn't Base64 but says what it is: white space, quotes, the prefix of a
// "data:" URI or of an "Authorization: Basic" header, the lines of a PEM block. Returns the range of what is inside, and what
// was found, in `facts`.
function unwrap(text, start, end, { strict, armor }, report) {
    const facts = {};
    const trim = () => {
        while (start < end && /\s/.test(text[start])) {
            start++;
        }
        while (end > start && /\s/.test(text[end - 1])) {
            end--;
        }
    };
    trim();
    if (!strict) {
        if (end - start >= 2 && "\"'`".includes(text[start]) && text[end - 1] === text[start]) {
            start++;
            end--;
            report.note("quotes around the text ignored");
            trim();
        }
        const dataUri = /^data:([^,;]*)((?:;[^,;]*)*),/i.exec(text.slice(start, Math.min(end, start + 300)));
        const basic = /^(?:(?:Proxy-)?Authorization:\s*)?Basic\s+/i.exec(text.slice(start, Math.min(end, start + 100)));
        if (dataUri) {
            const parameters = dataUri[2].split(";").filter(parameter => parameter !== "");
            if (parameters.some(parameter => parameter.toLowerCase() === "base64")) {
                facts.dataUri = { mime: dataUri[1] || "text/plain", parameters: parameters.filter(parameter => parameter.toLowerCase() !== "base64") };
                report.note('"data:" URI prefix read');
            } else {
                report.error('This "data:" URI doesn\'t say ";base64": its data is text, with percent-encoding', start, start + dataUri[0].length);
            }
            start += dataUri[0].length;
        } else if (basic) {
            facts.basicAuth = true;
            report.note("HTTP Basic authentication prefix read");
            start += basic[0].length;
        }
    }

    const begin = /^-----BEGIN ([^-\r\n]+)-----[ \t]*(?:\r?\n|$)/.exec(text.slice(start, Math.min(end, start + 200)));
    if (begin && (!strict || armor !== undefined)) {
        facts.armor = { label: begin[1], openpgp: begin[1].startsWith("PGP ") };
        let bodyStart = start + begin[0].length;
        const endLine = `-----END ${begin[1]}-----`;
        let bodyEnd = text.indexOf(endLine, bodyStart);
        if (bodyEnd < 0 || bodyEnd >= end) {
            report.error(`No "${endLine}" line: the text is cut off`, start, start + begin[0].trimEnd().length);
            bodyEnd = end;
        } else {
            const after = bodyEnd + endLine.length;
            if (text.slice(after, end).trim() !== "") {
                const more = text.slice(after, end).split("-----BEGIN ").length - 1;
                report.warning(more > 0 ? `Only the first block is decoded: ${plural(more, "more block")} here` : "What follows the block is not decoded", after + (text.slice(after, end).length - text.slice(after, end).trimStart().length), end);
            }
        }
        // Headers ("Proc-Type: 4,ENCRYPTED", "Comment: ..."), which an empty line ends
        const headers = /^(?:[A-Za-z0-9-]+:[^\n]*\r?\n(?:[ \t][^\n]*\r?\n)*)*[ \t]*\r?\n/.exec(text.slice(bodyStart, bodyEnd));
        if (headers) {
            if (headers[0].trim() !== "") {
                facts.armor.headers = headers[0].trim().split(/\r?\n/);
            }
            bodyStart += headers[0].length;
        }
        if (facts.armor.openpgp) {
            // The last line is the checksum of the data: "=" and 4 characters
            const checksum = /(?:^|\n)=([A-Za-z0-9+/]{4})\s*$/.exec(text.slice(bodyStart, bodyEnd));
            if (checksum) {
                facts.armor.checksum = { value: checksum[1], start: bodyStart + checksum.index + checksum[0].indexOf("="), end: bodyStart + checksum.index + checksum[0].trimEnd().length };
                bodyEnd = bodyStart + checksum.index;
            }
        }
        start = bodyStart;
        end = bodyEnd;
        trim();
    }
    return { start, end, facts };
}

// How text[start, end) is cut in lines: { wrap, newline } if all lines but the last have the same length, which the last
// doesn't exceed, and undefined if there is one line, or lines of any length
function lineLayout(text, start, end) {
    const firstBreak = text.indexOf("\n", start);
    if (firstBreak < 0 || firstBreak >= end) {
        return undefined;
    }
    const newline = text[firstBreak - 1] === "\r" ? "\r\n" : "\n";
    const wrap = firstBreak - start - (newline.length - 1);
    if (wrap <= 0) {
        return undefined;
    }
    const step = wrap + newline.length;
    let lineStart = start;
    for (; lineStart + step <= end; lineStart += step) {
        if (!text.startsWith(newline, lineStart + wrap) || text.slice(lineStart, lineStart + wrap).includes("\n")) {
            return undefined;
        }
    }
    return /[\r\n]/.test(text.slice(lineStart, end)) ? undefined : { wrap, newline };
}

// The lines that are longer than the format has them, which a strict decoder refuses
function checkLineLengths(text, start, end, wrap, report) {
    for (let lineStart = start; lineStart < end;) {
        let lineEnd = text.indexOf("\n", lineStart);
        if (lineEnd < 0 || lineEnd > end) {
            lineEnd = end;
        }
        const contentEnd = text[lineEnd - 1] === "\r" ? lineEnd - 1 : lineEnd;
        if (contentEnd - lineStart > wrap) {
            report.error(`A line of ${contentEnd - lineStart} characters: the lines are ${wrap} at most`, lineStart + wrap, contentEnd);
        }
        lineStart = lineEnd + 1;
    }
}

const STANDARD_FAMILY = ["standard", "mime", "pem", "openpgp"];

function decodeBase64Text(text, start, end, format, options, report, detect) {
    const outer = unwrap(text, start, end, { strict: options.strict, armor: format.armor }, report);
    const { facts } = outer;
    const layout = lineLayout(text, outer.start, outer.end);
    const isStandardOrUrl = format.alphabet === STANDARD_ALPHABET || format.alphabet === URL_ALPHABET;
    const decoded = decodeBase64(text, outer.start, outer.end, {
        alphabet: format.alphabet,
        bothAlphabets: !options.strict && isStandardOrUrl,
        padding: options.padding,
        strict: options.strict,
        // Lines that are all of one length are how the text is written, even if the options don't say so, unless strict
        lineBreaks: !options.strict && layout !== undefined || options.wrap > 0 || facts.armor !== undefined,
        positions: options.positions,
    }, report);
    if (options.strict && options.wrap > 0) {
        checkLineLengths(text, outer.start, outer.end, options.wrap, report);
    }
    if (facts.armor?.checksum) {
        const expected = crc24(decoded.bytes);
        const expectedText = encodeBase64(Uint8Array.of(expected >> 16, expected >> 8 & 255, expected & 255), { alphabet: STANDARD_ALPHABET, padding: true });
        if (expectedText !== facts.armor.checksum.value) {
            report.error(`The checksum doesn't match the data, whose checksum is ${expectedText}: the text was changed or is cut off`, facts.armor.checksum.start, facts.armor.checksum.end);
        }
    }

    // What the text shows of its format, and that the options don't say
    const detected = {};
    if (detect) {
        let id = format.id;
        if (facts.armor) {
            id = facts.armor.openpgp ? "openpgp" : "pem";
            detected.label = facts.armor.label;
        } else if (id === "openpgp") {
            id = "standard";
        } else if (id === "pem") {
            detected.label = "";
        }
        if (decoded.usedUrl && !decoded.usedStandard && STANDARD_FAMILY.includes(id) && !facts.armor) {
            id = "url";
        } else if (decoded.usedStandard && !decoded.usedUrl && id === "url") {
            id = "standard";
        }
        if (layout) {
            detected.wrap = layout.wrap;
            detected.newline = layout.newline;
            if (id === "standard" && layout.wrap === 76 && layout.newline === "\r\n") {
                id = "mime";
            } else if (id === "standard" && layout.wrap === 64) {
                id = "pem";
            }
        } else if (options.wrap > 0 && outer.end - outer.start > options.wrap && !/[\r\n]/.test(text.slice(outer.start, outer.end))) {
            // One line, longer than the lines are said to be
            detected.wrap = 0;
            if ((id === "mime" || id === "pem") && !facts.armor) {
                id = "standard";
            }
        }
        if (decoded.hadPadding && !options.padding) {
            detected.padding = true;
        }
        if (id !== format.id) {
            detected.id = id;
        }
        for (const key of ["label", "wrap", "newline"]) {
            if (detected[key] === options[key]) {
                delete detected[key];
            }
        }
    }
    return { bytes: decoded.bytes, facts, detected, positions: decoded.positions };
}

function decodeOne(text, start, end, format, options, report, detect) {
    switch (format.family) {
        case "base64":
            return decodeBase64Text(text, start, end, format, options, report, detect);
        case "base32":
            return decodeBase32(text, start, end, { alphabet: format.alphabet, crockford: format.crockford, padding: options.padding, strict: options.strict, positions: options.positions }, report);
        case "base58":
            return decodeBase58(text, start, end, { alphabet: format.alphabet, strict: options.strict }, report);
        case "base85":
            return decodeBase85(text, start, end, { ...format, strict: options.strict }, report);
        case "base32768":
            return decodeBase32768(text, start, end, { variant: format.variant, strict: options.strict, positions: options.positions }, report);
        case "uuencode": {
            const decoded = decodeUuencode(text, start, end, options, report);
            return { bytes: decoded.bytes, facts: { fileName: decoded.label }, detected: decoded.label !== undefined && decoded.label !== options.label ? { label: decoded.label } : {} };
        }
        case "jwt":
            return decodeJwt(text, start, end, options, report);
        default:
            throw new Error(`No decoder for ${format.family}`);
    }
}

// Decodes a text. Never throws for what the text is: the problems are in what it returns.
//
// {
//     bytes,                    what could be decoded
//     problems,                 [{ severity: "error" | "warning", message, start, end }], the first ones if there are many
//     errorCount, warningCount,
//     notes,                    what was read although it isn't the format ("3 spaces ignored")
//     detected,                 the options that the text shows to be others than the ones given: to be set, and shown
//     facts,                    what was found around the data: dataUri { mime, parameters }, basicAuth, armor { label,
//                               headers }, fileName
//     map,                      { positions, bitsPerChar }: where the characters that are data are in the text, for the formats
//                               that have a number of bits per character; only if options.positions
// }
export function decode(text, options) {
    const report = new Report();
    let format = getFormat(options.id);
    const detect = !options.strict && format.detected === true;
    let detectedId;
    if (detect) {
        // The formats that a text shows to be by its shape. Otherwise it is Base64, of one of the detected variants.
        const shape = options.perLine ? undefined : parseJwt(text) ? "jwt" : isUuencode(text) ? "uuencode" : undefined;
        const id = shape ?? (format.family === "base64" ? options.id : "standard");
        if (id !== options.id) {
            detectedId = id;
            options = { ...applyDetected(options, { id }), positions: options.positions };
            format = getFormat(id);
        }
    }

    let result;
    if (options.perLine && !isMultiline(format)) {
        const chunks = [];
        const detected = {};
        const lineOptions = { ...options, wrap: 0, positions: false };
        for (let lineStart = 0; lineStart <= text.length;) {
            let lineEnd = text.indexOf("\n", lineStart);
            if (lineEnd < 0) {
                lineEnd = text.length;
            }
            const contentEnd = text[lineEnd - 1] === "\r" && lineEnd > lineStart ? lineEnd - 1 : lineEnd;
            if (lineStart > 0) {
                chunks.push(Uint8Array.of(10));
            }
            if (contentEnd > lineStart) {
                const line = decodeOne(text, lineStart, contentEnd, format, lineOptions, report, detect);
                if (line.bytes.includes(10)) {
                    report.warning("This line is several lines once decoded: encoding the result gives more lines than there are here", lineStart, contentEnd);
                }
                chunks.push(line.bytes);
                // The variant of the first line that shows one
                for (const [key, value] of Object.entries(line.detected ?? {})) {
                    if (key !== "wrap" && key !== "newline") {
                        detected[key] ??= value;
                    }
                }
            }
            lineStart = lineEnd + 1;
        }
        result = { bytes: concatBytes(chunks), detected, facts: {} };
    } else {
        result = decodeOne(text, 0, text.length, format, options, report, detect);
    }

    const detected = { ...result.detected };
    if (detectedId !== undefined && detected.id === undefined) {
        detected.id = detectedId;
    }
    const bitsPerChar = BITS_PER_CHAR[format.family];
    return {
        bytes: result.bytes,
        problems: report.problems,
        errorCount: report.errorCount,
        warningCount: report.warningCount,
        notes: report.notes,
        detected,
        facts: result.facts ?? {},
        map: result.positions && bitsPerChar ? { positions: result.positions, bitsPerChar } : undefined,
    };
}

// The options once what a text was detected to be is applied to them. A format that is another family starts from its own
// options.
export function applyDetected(options, detected) {
    const base = detected.id !== undefined && getFormat(detected.id).family !== getFormat(options.id).family ? formatOptions(detected.id, options) : options;
    return { ...base, ...detected };
}
