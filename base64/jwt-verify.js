// Verifies the signature of a JSON Web Token with Web Crypto, from a key as people have it: a secret, a PEM public key or
// certificate, a JWK or a set of them.

import { utf8Bytes } from "./bytes.js";
import { describeDer, parseDer, rsaPublicKeyInfo } from "./asn1.js";
import { decode, formatOptions } from "./formats.js";
import { UserError } from "./report.js";

// By "alg": how the key is imported, and how the signature is verified if that is said otherwise. `secret`: the key is one
// that both sides have, instead of a public key.
const ALGORITHMS = {
    HS256: { key: { name: "HMAC", hash: "SHA-256" }, secret: true },
    HS384: { key: { name: "HMAC", hash: "SHA-384" }, secret: true },
    HS512: { key: { name: "HMAC", hash: "SHA-512" }, secret: true },
    RS256: { key: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } },
    RS384: { key: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-384" } },
    RS512: { key: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-512" } },
    PS256: { key: { name: "RSA-PSS", hash: "SHA-256" }, verify: { name: "RSA-PSS", saltLength: 32 } },
    PS384: { key: { name: "RSA-PSS", hash: "SHA-384" }, verify: { name: "RSA-PSS", saltLength: 48 } },
    PS512: { key: { name: "RSA-PSS", hash: "SHA-512" }, verify: { name: "RSA-PSS", saltLength: 64 } },
    ES256: { key: { name: "ECDSA", namedCurve: "P-256" }, verify: { name: "ECDSA", hash: "SHA-256" } },
    ES384: { key: { name: "ECDSA", namedCurve: "P-384" }, verify: { name: "ECDSA", hash: "SHA-384" } },
    ES512: { key: { name: "ECDSA", namedCurve: "P-521" }, verify: { name: "ECDSA", hash: "SHA-512" } },
    EdDSA: { key: { name: "Ed25519" } },
    Ed25519: { key: { name: "Ed25519" } },
};

// What a token's "alg" needs as a key: "secret", "public key", or undefined for a token that this can't verify
export function keyKind(alg) {
    return ALGORITHMS[alg] === undefined ? undefined : ALGORITHMS[alg].secret ? "secret" : "public key";
}

// Web Crypto says little about why it refuses a key
function importError(error, what) {
    if (error instanceof DOMException || error instanceof TypeError || error instanceof SyntaxError) {
        return new UserError(`${what}${error.message ? `: ${error.message}` : ""}`);
    }
    return error;
}

async function importKey(keyText, alg, kid, secretIsBase64) {
    const { key: parameters, secret } = ALGORITHMS[alg];
    const text = keyText.trim();
    if (text.startsWith("{")) {
        let jwk;
        try {
            jwk = JSON.parse(text);
        } catch (error) {
            throw importError(error, "The key starts as JSON does, but isn't JSON");
        }
        if (Array.isArray(jwk.keys)) {
            // A set of keys: the one that the token names, or the only one
            const named = jwk.keys.find(candidate => kid !== undefined && candidate.kid === kid);
            if (named === undefined && jwk.keys.length !== 1) {
                throw new UserError(kid === undefined ? `The token doesn't say which of these ${jwk.keys.length} keys signed it (it has no "kid")` : `None of these ${jwk.keys.length} keys has the "kid" of the token, ${JSON.stringify(kid)}`);
            }
            jwk = named ?? jwk.keys[0];
        }
        try {
            return await crypto.subtle.importKey("jwk", jwk, parameters, false, ["verify"]);
        } catch (error) {
            throw importError(error, `This JWK is not a key for ${alg}`);
        }
    }
    if (secret) {
        let bytes = utf8Bytes(keyText);
        if (secretIsBase64) {
            const decoded = decode(keyText, { ...formatOptions("standard"), padding: keyText.trim().endsWith("=") });
            if (decoded.errorCount > 0) {
                throw new UserError(`The secret is not Base64: ${decoded.problems[0].message}`);
            }
            bytes = decoded.bytes;
        }
        return crypto.subtle.importKey("raw", bytes, parameters, false, ["verify"]);
    }
    if (!text.startsWith("-----BEGIN ")) {
        throw new UserError(`${alg} is verified with a public key: paste it as PEM ("-----BEGIN PUBLIC KEY-----"), as a certificate, or as a JWK`);
    }
    const pem = decode(text, formatOptions("pem"));
    if (pem.errorCount > 0) {
        throw new UserError(`The key can't be read: ${pem.problems[0].message}`);
    }
    const label = pem.facts.armor.label;
    let publicKeyInfo;
    if (label === "PUBLIC KEY") {
        publicKeyInfo = pem.bytes;
    } else if (label === "RSA PUBLIC KEY") {
        publicKeyInfo = rsaPublicKeyInfo(pem.bytes);
    } else if (label === "CERTIFICATE") {
        const certificate = describeDer(parseDer(pem.bytes))?.certificate;
        if (certificate === undefined) {
            throw new UserError("This certificate can't be read");
        }
        publicKeyInfo = pem.bytes.subarray(...certificate.publicKeyRange);
    } else if (label.includes("PRIVATE KEY")) {
        throw new UserError("This is a private key. A signature is verified with the public key, and a private key has no business in a web page.");
    } else {
        throw new UserError(`A "${label}" is not a public key or a certificate`);
    }
    try {
        return await crypto.subtle.importKey("spki", publicKeyInfo, parameters, false, ["verify"]);
    } catch (error) {
        throw importError(error, `This is not a key for ${alg}`);
    }
}

// Whether the signature of a token is the one that the key makes. `jwt` is what parseJwt returns. Throws a UserError when it
// can't be told: no signature, an algorithm or a key that can't be used.
export async function verifyJwt(jwt, keyText, { secretIsBase64 = false } = {}) {
    const { alg, kid } = jwt.header;
    if (jwt.kind !== "JWS") {
        throw new UserError("An encrypted token (JWE) has no signature to verify");
    }
    if (alg === "none") {
        throw new UserError('This token is not signed: its "alg" is "none". Anyone can have made it.');
    }
    if (ALGORITHMS[alg] === undefined) {
        throw new UserError(`This page doesn't verify "alg": ${JSON.stringify(alg)}`);
    }
    if (jwt.signature === undefined) {
        throw new UserError("The signature is not valid Base64url");
    }
    const key = await importKey(keyText, alg, kid, secretIsBase64);
    const signed = utf8Bytes(`${jwt.parts[0].text}.${jwt.parts[1].text}`);
    return crypto.subtle.verify(ALGORITHMS[alg].verify ?? ALGORITHMS[alg].key, key, jwt.signature, signed);
}
