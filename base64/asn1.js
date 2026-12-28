// A reader of DER, the binary form of ASN.1 structures: X.509 certificates, keys, signatures, PKCS files. It gives the tree
// of what the bytes hold, with the names of what it knows, and a summary for a certificate.

import { bytesToHex } from "./bytes.js";
import { UserError } from "./report.js";

const MAX_DEPTH = 64;
const MAX_NODES = 20000;

const UNIVERSAL_TAGS = {
    1: "BOOLEAN", 2: "INTEGER", 3: "BIT STRING", 4: "OCTET STRING", 5: "NULL", 6: "OBJECT IDENTIFIER", 7: "ObjectDescriptor", 8: "EXTERNAL",
    9: "REAL", 10: "ENUMERATED", 12: "UTF8String", 13: "RELATIVE-OID", 16: "SEQUENCE", 17: "SET", 18: "NumericString", 19: "PrintableString",
    20: "T61String", 21: "VideotexString", 22: "IA5String", 23: "UTCTime", 24: "GeneralizedTime", 25: "GraphicString", 26: "VisibleString",
    27: "GeneralString", 28: "UniversalString", 30: "BMPString",
};

// The object identifiers that certificates and keys usually have
const OIDS = {
    "2.5.4.3": "commonName", "2.5.4.4": "surname", "2.5.4.5": "serialNumber", "2.5.4.6": "countryName", "2.5.4.7": "localityName",
    "2.5.4.8": "stateOrProvinceName", "2.5.4.9": "streetAddress", "2.5.4.10": "organizationName", "2.5.4.11": "organizationalUnitName",
    "2.5.4.12": "title", "2.5.4.13": "description", "2.5.4.15": "businessCategory", "2.5.4.17": "postalCode", "2.5.4.42": "givenName",
    "2.5.4.97": "organizationIdentifier", "1.2.840.113549.1.9.1": "emailAddress", "0.9.2342.19200300.100.1.25": "domainComponent",
    "0.9.2342.19200300.100.1.1": "userId", "1.3.6.1.4.1.311.60.2.1.1": "jurisdictionLocalityName",
    "1.3.6.1.4.1.311.60.2.1.2": "jurisdictionStateOrProvinceName", "1.3.6.1.4.1.311.60.2.1.3": "jurisdictionCountryName",

    "2.5.29.9": "subjectDirectoryAttributes", "2.5.29.14": "subjectKeyIdentifier", "2.5.29.15": "keyUsage", "2.5.29.16": "privateKeyUsagePeriod",
    "2.5.29.17": "subjectAltName", "2.5.29.18": "issuerAltName", "2.5.29.19": "basicConstraints", "2.5.29.20": "cRLNumber",
    "2.5.29.21": "reasonCode", "2.5.29.24": "invalidityDate", "2.5.29.28": "issuingDistributionPoint", "2.5.29.30": "nameConstraints",
    "2.5.29.31": "cRLDistributionPoints", "2.5.29.32": "certificatePolicies", "2.5.29.32.0": "anyPolicy", "2.5.29.33": "policyMappings",
    "2.5.29.35": "authorityKeyIdentifier", "2.5.29.36": "policyConstraints", "2.5.29.37": "extKeyUsage", "2.5.29.37.0": "anyExtendedKeyUsage",
    "2.5.29.46": "freshestCRL", "2.5.29.54": "inhibitAnyPolicy", "1.3.6.1.5.5.7.1.1": "authorityInfoAccess",
    "1.3.6.1.5.5.7.1.11": "subjectInfoAccess", "1.3.6.1.5.5.7.1.24": "tlsFeature", "1.3.6.1.4.1.11129.2.4.2": "signedCertificateTimestampList",
    "1.3.6.1.4.1.11129.2.4.3": "certificateTransparencyPoison", "1.3.6.1.5.5.7.48.1": "ocsp", "1.3.6.1.5.5.7.48.2": "caIssuers",
    "1.3.6.1.5.5.7.2.1": "cps", "1.3.6.1.5.5.7.2.2": "userNotice", "1.3.6.1.5.5.7.3.1": "serverAuth", "1.3.6.1.5.5.7.3.2": "clientAuth",
    "1.3.6.1.5.5.7.3.3": "codeSigning", "1.3.6.1.5.5.7.3.4": "emailProtection", "1.3.6.1.5.5.7.3.8": "timeStamping",
    "1.3.6.1.5.5.7.3.9": "OCSPSigning", "2.23.140.1.1": "extendedValidation", "2.23.140.1.2.1": "domainValidated",
    "2.23.140.1.2.2": "organizationValidated", "2.23.140.1.2.3": "individualValidated", "2.16.840.1.113730.1.1": "netscapeCertType",
    "2.16.840.1.113730.1.13": "netscapeComment", "1.3.6.1.4.1.311.20.2": "certificateTemplateName", "1.3.6.1.4.1.311.21.7": "certificateTemplate",

    "1.2.840.113549.1.1.1": "rsaEncryption", "1.2.840.113549.1.1.4": "md5WithRSAEncryption", "1.2.840.113549.1.1.5": "sha1WithRSAEncryption",
    "1.2.840.113549.1.1.7": "rsaesOaep", "1.2.840.113549.1.1.8": "mgf1", "1.2.840.113549.1.1.9": "pSpecified", "1.2.840.113549.1.1.10": "rsassaPss",
    "1.2.840.113549.1.1.11": "sha256WithRSAEncryption", "1.2.840.113549.1.1.12": "sha384WithRSAEncryption",
    "1.2.840.113549.1.1.13": "sha512WithRSAEncryption", "1.2.840.113549.1.1.14": "sha224WithRSAEncryption",
    "1.2.840.10045.2.1": "ecPublicKey", "1.2.840.10045.4.1": "ecdsaWithSHA1", "1.2.840.10045.4.3.1": "ecdsaWithSHA224",
    "1.2.840.10045.4.3.2": "ecdsaWithSHA256", "1.2.840.10045.4.3.3": "ecdsaWithSHA384", "1.2.840.10045.4.3.4": "ecdsaWithSHA512",
    "1.2.840.10045.3.1.7": "prime256v1 (P-256)", "1.3.132.0.34": "secp384r1 (P-384)", "1.3.132.0.35": "secp521r1 (P-521)",
    "1.3.132.0.10": "secp256k1", "1.3.101.110": "X25519", "1.3.101.111": "X448", "1.3.101.112": "Ed25519", "1.3.101.113": "Ed448",
    "1.2.840.10040.4.1": "dsa", "1.2.840.10040.4.3": "dsaWithSHA1", "1.2.840.113549.1.3.1": "dhKeyAgreement",
    "1.3.14.3.2.26": "sha1", "2.16.840.1.101.3.4.2.1": "sha256", "2.16.840.1.101.3.4.2.2": "sha384", "2.16.840.1.101.3.4.2.3": "sha512",
    "2.16.840.1.101.3.4.2.4": "sha224", "1.2.840.113549.2.5": "md5", "1.2.840.113549.2.7": "hmacWithSHA1", "1.2.840.113549.2.9": "hmacWithSHA256",
    "2.16.840.1.101.3.4.1.2": "aes128-CBC", "2.16.840.1.101.3.4.1.22": "aes192-CBC", "2.16.840.1.101.3.4.1.42": "aes256-CBC",
    "2.16.840.1.101.3.4.1.6": "aes128-GCM", "2.16.840.1.101.3.4.1.46": "aes256-GCM", "1.2.840.113549.3.7": "des-EDE3-CBC",
    "2.16.840.1.101.3.4.3.17": "ML-DSA-44", "2.16.840.1.101.3.4.3.18": "ML-DSA-65", "2.16.840.1.101.3.4.3.19": "ML-DSA-87",
    "2.16.840.1.101.3.4.4.1": "ML-KEM-512", "2.16.840.1.101.3.4.4.2": "ML-KEM-768", "2.16.840.1.101.3.4.4.3": "ML-KEM-1024",

    "1.2.840.113549.1.5.12": "PBKDF2", "1.2.840.113549.1.5.13": "PBES2", "1.2.840.113549.1.7.1": "data", "1.2.840.113549.1.7.2": "signedData",
    "1.2.840.113549.1.7.3": "envelopedData", "1.2.840.113549.1.7.6": "encryptedData", "1.2.840.113549.1.9.3": "contentType",
    "1.2.840.113549.1.9.4": "messageDigest", "1.2.840.113549.1.9.5": "signingTime", "1.2.840.113549.1.9.14": "extensionRequest",
    "1.2.840.113549.1.9.20": "friendlyName", "1.2.840.113549.1.9.21": "localKeyId", "1.2.840.113549.1.9.22.1": "x509Certificate",
    "1.2.840.113549.1.12.10.1.1": "keyBag", "1.2.840.113549.1.12.10.1.2": "pkcs8ShroudedKeyBag", "1.2.840.113549.1.12.10.1.3": "certBag",
    "1.2.840.113549.1.12.1.3": "pbeWithSHAAnd3-KeyTripleDES-CBC", "1.2.840.113549.1.12.1.6": "pbeWithSHAAnd40BitRC2-CBC",
};

// How the attributes of a name are abbreviated, as in "CN=example.com, O=Example"
const NAME_ABBREVIATIONS = {
    commonName: "CN", surname: "SN", countryName: "C", localityName: "L", stateOrProvinceName: "ST", streetAddress: "STREET",
    organizationName: "O", organizationalUnitName: "OU", emailAddress: "E", domainComponent: "DC", userId: "UID",
};

function decodeOid(bytes) {
    const parts = [];
    let value = 0n;
    for (const byte of bytes) {
        value = value << 7n | BigInt(byte & 0x7F);
        if ((byte & 0x80) === 0) {
            if (parts.length === 0) {
                // The first two numbers are one value: 40 times the first, which is 0, 1 or 2, plus the second
                const first = value < 80n ? value / 40n : 2n;
                parts.push(first, value - first * 40n);
            } else {
                parts.push(value);
            }
            value = 0n;
        }
    }
    return parts.join(".");
}

// "250131120000Z" (UTCTime) or "20250131120000Z" (GeneralizedTime) as { text, date }: the text is the date in ISO form, or the
// text that was given if it isn't a date
function decodeTime(text, isUtcTime) {
    const match = (isUtcTime ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(Z|[+-]\d{4})?$/ : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})?(\d{2})?(?:[.,]\d+)?(Z|[+-]\d{4})?$/).exec(text);
    if (!match) {
        return { text };
    }
    // UTCTime has 2 digits for the year, which are 1950 to 2049
    const year = isUtcTime ? (Number(match[1]) < 50 ? 2000 : 1900) + Number(match[1]) : Number(match[1]);
    const zone = !match[7] || match[7] === "Z" ? "Z" : `${match[7].slice(0, 3)}:${match[7].slice(3)}`;
    const date = new Date(`${String(year).padStart(4, "0")}-${match[2]}-${match[3]}T${match[4]}:${match[5] ?? "00"}:${match[6] ?? "00"}${zone}`);
    return Number.isNaN(date.getTime()) ? { text } : { text: date.toISOString().replace(".000Z", "Z").replace("T", " "), date };
}

function isPrintable(bytes) {
    return bytes.length > 0 && bytes.every(byte => byte >= 32 && byte < 127);
}

function latin1(bytes) {
    return Array.from(bytes, byte => String.fromCharCode(byte)).join("");
}

function hexPreview(bytes) {
    return bytes.length <= 32 ? bytesToHex(bytes, " ") : `${bytesToHex(bytes.subarray(0, 32), " ")} … (${bytes.length} bytes)`;
}

// A node: { name, tagClass, tag, constructed, start, end, contentStart, value, oid, date, children, encapsulated }.
// - name: what the tag is ("SEQUENCE", "[0]"), value: what it holds, as text, for the nodes that have no children.
// - encapsulated: its children are what its bytes hold as DER of their own, as the extensions of a certificate are.
class Reader {
    nodeCount = 0;

    constructor(bytes) {
        this.bytes = bytes;
    }

    read(offset, end, depth) {
        const { bytes } = this;
        if (depth > MAX_DEPTH || ++this.nodeCount > MAX_NODES) {
            throw new UserError("Too large or too deep a structure to show");
        }
        const start = offset;
        if (offset + 2 > end) {
            throw new UserError(`Cut off at byte ${offset}`);
        }
        const first = bytes[offset++];
        const tagClass = first >> 6;
        const constructed = (first & 0x20) !== 0;
        let tag = first & 0x1F;
        if (tag === 0x1F) {
            tag = 0;
            let byte;
            do {
                if (offset >= end) {
                    throw new UserError(`Cut off at byte ${offset}`);
                }
                byte = bytes[offset++];
                tag = tag * 128 + (byte & 0x7F);
            } while (byte & 0x80);
        }
        let length = bytes[offset++];
        if (length === 0x80) {
            throw new UserError(`A length that isn't given, at byte ${offset - 1}: this is BER, not DER`);
        }
        if (length > 0x80) {
            const lengthBytes = length & 0x7F;
            if (lengthBytes > 6 || offset + lengthBytes > end) {
                throw new UserError(`A length that is too long, at byte ${offset - 1}`);
            }
            length = 0;
            for (let i = 0; i < lengthBytes; i++) {
                length = length * 256 + bytes[offset++];
            }
        }
        if (offset + length > end) {
            throw new UserError(`The value at byte ${start} says it has ${length} bytes, which is more than there are`);
        }
        const node = { tagClass, tag, constructed, start, contentStart: offset, end: offset + length };
        const content = bytes.subarray(offset, offset + length);
        node.name = tagClass === 0 ? UNIVERSAL_TAGS[tag] ?? `Universal ${tag}` : `${["", "Application ", "", "Private "][tagClass]}[${tag}]`;
        if (constructed) {
            node.children = this.readAll(offset, offset + length, depth + 1);
        } else if (tagClass === 0) {
            this.readValue(node, content, depth);
        } else {
            node.value = isPrintable(content) ? JSON.stringify(latin1(content)) : hexPreview(content);
        }
        return node;
    }

    readAll(offset, end, depth) {
        const nodes = [];
        while (offset < end) {
            const node = this.read(offset, end, depth);
            nodes.push(node);
            offset = node.end;
        }
        return nodes;
    }

    // What an OCTET STRING or a BIT STRING holds, if it is DER itself
    readEncapsulated(node, offset, depth) {
        const saved = this.nodeCount;
        try {
            const children = this.readAll(offset, node.end, depth + 1);
            // Not bytes that only happen to start like a structure
            if (children.length > 0 && children.every(child => child.tagClass === 0 && UNIVERSAL_TAGS[child.tag] !== undefined && (child.constructed || child.end - child.start > 2 || child.tag === 5))) {
                node.children = children;
                node.encapsulated = true;
                return true;
            }
        } catch (error) {
            if (!(error instanceof UserError)) {
                throw error;
            }
        }
        this.nodeCount = saved;
        return false;
    }

    readValue(node, content, depth) {
        const { tag } = node;
        if (tag === 1) {
            node.value = content[0] ? "TRUE" : "FALSE";
        } else if (tag === 2 || tag === 10) {
            // As serial numbers are written: without the zero byte that only says the number is positive
            node.hex = bytesToHex(content[0] === 0 && content.length > 1 ? content.subarray(1) : content, ":");
            if (content.length <= 6) {
                let value = content[0] & 0x80 ? -1 : 0;
                for (const byte of content) {
                    value = value * 256 + byte;
                }
                node.value = String(value);
            } else {
                // Without the zero byte that only says the number is positive
                const magnitude = content[0] === 0 ? content.subarray(1) : content;
                node.value = `${hexPreview(magnitude)}${magnitude.length > 32 ? "" : ` (${magnitude.length * 8} bits)`}`;
                node.bits = magnitude.length * 8;
            }
        } else if (tag === 3) {
            const unusedBits = content[0] ?? 0;
            if (unusedBits === 0 && content.length > 1 && this.readEncapsulated(node, node.contentStart + 1, depth)) {
                return;
            }
            node.value = content.length <= 5 ? `${Array.from(content.subarray(1), byte => byte.toString(2).padStart(8, "0")).join("").slice(0, (content.length - 1) * 8 - unusedBits)} (${(content.length - 1) * 8 - unusedBits} bits)` : hexPreview(content.subarray(1));
        } else if (tag === 4) {
            if (content.length > 1 && this.readEncapsulated(node, node.contentStart, depth)) {
                return;
            }
            node.value = isPrintable(content) ? `${JSON.stringify(latin1(content))}` : hexPreview(content);
        } else if (tag === 5) {
            node.value = "";
        } else if (tag === 6) {
            node.oid = decodeOid(content);
            node.value = OIDS[node.oid] ? `${OIDS[node.oid]} (${node.oid})` : node.oid;
        } else if (tag === 12) {
            node.value = new TextDecoder().decode(content);
        } else if (tag === 30) {
            node.value = new TextDecoder("utf-16be").decode(content);
        } else if (tag === 28) {
            node.value = Array.from({ length: content.length >> 2 }, (unused, i) => String.fromCodePoint(new DataView(content.buffer, content.byteOffset + i * 4, 4).getUint32(0) & 0x1FFFFF)).join("");
        } else if (tag === 23 || tag === 24) {
            const { text, date } = decodeTime(latin1(content), tag === 23);
            node.value = text;
            node.date = date;
        } else if (tag >= 18 && tag <= 27) {
            node.value = latin1(content);
        } else {
            node.value = hexPreview(content);
        }
    }
}

// The tree of bytes that are one DER value. Throws a UserError if they are not.
export function parseDer(bytes) {
    const root = new Reader(bytes).read(0, bytes.length, 0);
    if (root.end !== bytes.length) {
        throw new UserError(`${bytes.length - root.end} bytes after the end of the structure`);
    }
    return root;
}

// Whether bytes are a DER structure: a SEQUENCE that is exactly as long as they are, and that can be read
export function isDer(bytes) {
    if (bytes.length < 4 || bytes.length > 5_000_000 || bytes[0] !== 0x30) {
        return false;
    }
    try {
        parseDer(bytes);
        return true;
    } catch (error) {
        if (error instanceof UserError) {
            return false;
        }
        throw error;
    }
}

function isSequence(node, minChildren = 0) {
    return node?.tagClass === 0 && node.tag === 16 && node.children.length >= minChildren;
}

// "CN=example.com, O=Example" of a Name
function nameText(name) {
    return name.children.flatMap(set => set.children ?? []).map(attribute => {
        const [type, value] = attribute.children ?? [];
        const typeName = OIDS[type?.oid] ?? type?.oid ?? "?";
        return `${NAME_ABBREVIATIONS[typeName] ?? typeName}=${value?.value ?? ""}`;
    }).join(", ");
}

function algorithmName(algorithm) {
    const oid = algorithm?.children?.[0]?.oid;
    return OIDS[oid] ?? oid ?? "?";
}

// What a SubjectPublicKeyInfo is: "RSA 2048 bits", "EC prime256v1 (P-256)", "Ed25519"
function publicKeyText(spki) {
    const algorithm = algorithmName(spki.children[0]);
    if (algorithm === "rsaEncryption") {
        const modulus = spki.children[1]?.children?.[0]?.children?.[0];
        return `RSA${modulus?.bits ? ` ${modulus.bits} bits` : ""}`;
    }
    if (algorithm === "ecPublicKey") {
        const curve = spki.children[0].children[1]?.oid;
        return `EC ${OIDS[curve] ?? curve ?? ""}`.trim();
    }
    return algorithm;
}

// The names of a subjectAltName extension
function alternativeNames(extensionValue) {
    return (extensionValue.children?.[0]?.children ?? []).filter(name => name.tagClass === 2).map(name => {
        const content = name.value ?? "";
        if (name.tag === 7) {
            // An IP address, which is bytes: the value is their hex
            const parts = content.split(" ").map(hex => parseInt(hex, 16));
            return parts.length === 4 ? parts.join(".") : content.replaceAll(" ", "").replace(/(.{4})(?=.)/g, "$1:");
        }
        return content.startsWith('"') ? JSON.parse(content) : content;
    });
}

// What kind of structure a tree is, for the usual ones: { kind, label } with the label that a PEM file of it has, and for a
// certificate, its main fields. undefined for another structure.
export function describeDer(root) {
    if (!isSequence(root, 2)) {
        return undefined;
    }
    const [first, second, third] = root.children;
    // Certificate: tbsCertificate, signatureAlgorithm, signature
    if (root.children.length === 3 && isSequence(first, 6) && isSequence(second, 1) && third.tag === 3) {
        const fields = first.children[0].tagClass === 2 ? first.children.slice(1) : first.children;
        const [serial, signature, issuer, validity, subject, spki] = fields;
        if (serial?.tag === 2 && isSequence(issuer) && isSequence(validity, 2) && isSequence(subject) && isSequence(spki, 2)) {
            const extensions = fields.find(field => field.tagClass === 2 && field.tag === 3)?.children?.[0]?.children ?? [];
            const alternative = extensions.find(extension => extension.children?.[0]?.oid === "2.5.29.17")?.children?.at(-1);
            return {
                kind: "X.509 certificate",
                label: "CERTIFICATE",
                certificate: {
                    subject: nameText(subject),
                    issuer: nameText(issuer),
                    notBefore: validity.children[0].date,
                    notAfter: validity.children[1].date,
                    serialNumber: serial.hex,
                    signatureAlgorithm: algorithmName(signature),
                    publicKey: publicKeyText(spki),
                    alternativeNames: alternative ? alternativeNames(alternative) : [],
                    // Where the public key is in the bytes, for what verifies signatures with it
                    publicKeyRange: [spki.start, spki.end],
                },
            };
        }
        if (first.children[0].tag === 2 && isSequence(first.children[1]) && isSequence(first.children[2], 2)) {
            return { kind: "Certificate signing request", label: "CERTIFICATE REQUEST" };
        }
    }
    // SubjectPublicKeyInfo: algorithm, key
    if (root.children.length === 2 && isSequence(first, 1) && first.children[0].tag === 6 && second.tag === 3) {
        return { kind: `Public key (${publicKeyText(root)})`, label: "PUBLIC KEY" };
    }
    // PKCS #8: version, algorithm, key
    if (first.tag === 2 && isSequence(second, 1) && second.children[0].tag === 6 && third?.tag === 4) {
        return { kind: `Private key (PKCS #8, ${algorithmName(second)})`, label: "PRIVATE KEY" };
    }
    if (isSequence(first, 1) && first.children[0].tag === 6 && second.tag === 4 && root.children.length === 2) {
        return { kind: "Encrypted private key (PKCS #8)", label: "ENCRYPTED PRIVATE KEY" };
    }
    // PKCS #1: version and 8 numbers, or 2 numbers
    if (root.children.every(child => child.tag === 2 && child.tagClass === 0)) {
        if (root.children.length === 9) {
            return { kind: "RSA private key (PKCS #1)", label: "RSA PRIVATE KEY" };
        }
        if (root.children.length === 2 && first.bits >= 512) {
            return { kind: `RSA public key (PKCS #1, ${first.bits} bits)`, label: "RSA PUBLIC KEY" };
        }
        if (root.children.length === 2) {
            return { kind: "ECDSA signature (r, s)" };
        }
    }
    // SEC 1: version 1, private key, [0] curve
    if (first.tag === 2 && first.value === "1" && second.tag === 4 && root.children.length <= 4) {
        return { kind: "EC private key (SEC 1)", label: "EC PRIVATE KEY" };
    }
    return undefined;
}

function derLength(length) {
    if (length < 128) {
        return [length];
    }
    const bytes = [];
    for (let rest = length; rest > 0; rest = Math.floor(rest / 256)) {
        bytes.unshift(rest & 255);
    }
    return [0x80 | bytes.length, ...bytes];
}

// The SubjectPublicKeyInfo of an RSA public key that is in the PKCS #1 form: what browsers import
export function rsaPublicKeyInfo(pkcs1) {
    // SEQUENCE { OID rsaEncryption, NULL }
    const algorithm = [0x30, 0x0D, 0x06, 0x09, 0x2A, 0x86, 0x48, 0x86, 0xF7, 0x0D, 0x01, 0x01, 0x01, 0x05, 0x00];
    const key = [0x03, ...derLength(pkcs1.length + 1), 0x00, ...pkcs1];
    return Uint8Array.from([0x30, ...derLength(algorithm.length + key.length), ...algorithm, ...key]);
}
