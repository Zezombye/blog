// JSON Web Tokens: parts of Base64url without padding, joined with dots. A signed token (JWS) has 3: header, payload and
// signature. An encrypted one (JWE) has 5.
//
// As a format of the page, a token is decoded to a JSON document that has its parts, and such a document is encoded to a
// token: {"header": {...}, "payload": {...}, "signature": "..."}. The header and the payload are there as JSON, the parts
// that are not JSON as the Base64url they are in the token.

import { utf8Bytes } from "./bytes.js";
import { decodeBase64, encodeBase64, URL_ALPHABET } from "./base64.js";
import { formatJson, isJson, jsonMembers, minifyJson } from "./pretty.js";
import { Report, UserError } from "./report.js";

const BASE64URL = { alphabet: URL_ALPHABET, padding: false, strict: true };
// The names that the parts have in the document, after the header
const JWS_PARTS = ["payload", "signature"];
const JWE_PARTS = ["encryptedKey", "initializationVector", "ciphertext", "authenticationTag"];
// The name of a payload that is not JSON
const RAW_PAYLOAD = "payloadBase64url";

function decodePart(text) {
    const report = new Report();
    const { bytes } = decodeBase64(text, 0, text.length, BASE64URL, report);
    return report.errorCount === 0 ? bytes : undefined;
}

// The text of bytes that are UTF-8, or undefined
function utf8Text(bytes) {
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (error) {
        if (error instanceof TypeError) {
            return undefined;
        }
        throw error;
    }
}

function jsonObject(bytes) {
    const text = bytes && utf8Text(bytes);
    if (text === undefined || !isJson(text)) {
        return undefined;
    }
    const value = JSON.parse(text);
    return Array.isArray(value) ? undefined : { text, value };
}

// The parts of a token, or undefined if the text isn't one: { kind: "JWS" | "JWE", parts: [{ text, start }], header, payload,
// signature }. `header` and `payload` are the JSON objects (the payload is undefined if it isn't one), `signature` the bytes.
export function parseJwt(text) {
    const start = text.length - text.trimStart().length;
    const token = text.trim();
    if (!/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]*){2}(\.[A-Za-z0-9_-]*){0,2}$/.test(token) || token.split(".").length === 4) {
        return undefined;
    }
    let offset = start;
    const parts = token.split(".").map(part => {
        const located = { text: part, start: offset };
        offset += part.length + 1;
        return located;
    });
    const header = jsonObject(decodePart(parts[0].text));
    if (header === undefined || typeof header.value.alg !== "string") {
        return undefined;
    }
    const kind = parts.length === 5 ? "JWE" : "JWS";
    const payload = kind === "JWS" ? jsonObject(decodePart(parts[1].text)) : undefined;
    return { kind, parts, header: header.value, headerText: header.text, payload: payload?.value, payloadText: payload?.text, signature: kind === "JWS" ? decodePart(parts[2].text) : undefined };
}

// Decodes the token in text[start, end) to its JSON document
export function decodeJwt(text, start, end, options, report) {
    const jwt = parseJwt(text.slice(start, end));
    if (jwt === undefined) {
        report.error("Not a JSON Web Token: 3 or 5 parts of Base64url joined with dots, the first one a JSON object with an \"alg\"", start, end);
        return { bytes: new Uint8Array(0) };
    }
    const members = [`"header": ${formatJson(jwt.headerText, 1)}`];
    const names = jwt.kind === "JWS" ? JWS_PARTS : JWE_PARTS;
    jwt.parts.slice(1).forEach((part, index) => {
        if (names[index] === "payload" && jwt.payloadText !== undefined) {
            members.push(`"payload": ${formatJson(jwt.payloadText, 1)}`);
        } else {
            members.push(`"${names[index] === "payload" ? RAW_PAYLOAD : names[index]}": "${part.text}"`);
        }
    });
    return { bytes: utf8Bytes(`{\n    ${members.join(",\n    ")}\n}`) };
}

// The token of a JSON document such as decodeJwt makes
export function encodeJwt(bytes) {
    const text = utf8Text(bytes);
    const shape = 'A JSON Web Token is made from a JSON object with "header", "payload" and "signature"';
    if (text === undefined) {
        throw new UserError(`${shape}: this is not text`);
    }
    let document;
    try {
        document = JSON.parse(text);
    } catch (error) {
        if (error instanceof SyntaxError) {
            throw new UserError(`${shape}: this is not JSON (${error.message})`);
        }
        throw error;
    }
    if (typeof document !== "object" || document === null || typeof document.header !== "object" || document.header === null) {
        throw new UserError(shape);
    }
    const members = jsonMembers(text);
    const jsonPart = name => encodeBase64(utf8Bytes(minifyJson(text.slice(...members.get(name)))), BASE64URL);
    const rawPart = name => {
        const part = document[name] ?? "";
        if (typeof part !== "string" || !/^[A-Za-z0-9_-]*$/.test(part)) {
            throw new UserError(`"${name}" must be a string of Base64url, without padding`);
        }
        return part;
    };
    const isJwe = JWE_PARTS.some(name => name in document);
    if (isJwe) {
        return [jsonPart("header"), ...JWE_PARTS.map(rawPart)].join(".");
    }
    if (!("payload" in document) && !(RAW_PAYLOAD in document)) {
        throw new UserError(shape);
    }
    return [jsonPart("header"), "payload" in document ? jsonPart("payload") : rawPart(RAW_PAYLOAD), rawPart("signature")].join(".");
}
