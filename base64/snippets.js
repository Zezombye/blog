// Code that encodes and decodes as the page does with the options that are selected, in the languages that people most ask
// for it in. Only with what each language comes with: where it has nothing for a format, the snippet says so.

import { STANDARD_ALPHABET, URL_ALPHABET } from "./base64.js";
import { getFormat } from "./formats.js";

const NONE = undefined;

function quote(text, quoteChar = '"') {
    return `${quoteChar}${text.replaceAll("\\", "\\\\").replaceAll(quoteChar, `\\${quoteChar}`)}${quoteChar}`;
}

function base64Snippets(format, options) {
    const { alphabet } = format;
    const isStandard = alphabet === STANDARD_ALPHABET;
    const isUrl = alphabet === URL_ALPHABET;
    const tail = alphabet.slice(62);
    // An alphabet that is the standard one but for its last two characters, or one that is in another order
    const sameOrder = alphabet.startsWith(STANDARD_ALPHABET.slice(0, 62));
    const { padding, wrap } = options;
    const newline = options.newline === "\r\n" ? "\\r\\n" : "\\n";

    const python = {
        encode: [
            "import base64",
            "",
            isStandard ? "encoded = base64.b64encode(data).decode()"
                : isUrl ? "encoded = base64.urlsafe_b64encode(data).decode()"
                : sameOrder ? `encoded = base64.b64encode(data, altchars=b${quote(tail)}).decode()`
                : `encoded = base64.b64encode(data).decode().translate(str.maketrans(${quote(STANDARD_ALPHABET)}, ${quote(alphabet)}))`,
            ...padding ? [] : ['encoded = encoded.rstrip("=")'],
            ...wrap > 0 ? [`encoded = "${newline}".join(encoded[i:i + ${wrap}] for i in range(0, len(encoded), ${wrap}))`] : [],
        ],
        decode: [
            "import base64",
            "",
            // The length that is padded is the one without the line breaks
            ...padding ? [] : [...wrap > 0 ? ['encoded = "".join(encoded.split())'] : [], 'encoded += "=" * (-len(encoded) % 4)'],
            isStandard ? "data = base64.b64decode(encoded)"
                : isUrl ? "data = base64.urlsafe_b64decode(encoded)"
                : sameOrder ? `data = base64.b64decode(encoded, altchars=b${quote(tail)})`
                : `data = base64.b64decode(encoded.translate(str.maketrans(${quote(alphabet)}, ${quote(STANDARD_ALPHABET)})))`,
        ],
    };

    const jsTranslate = (from, to) => sameOrder
        ? `.replaceAll(${quote(from[62])}, ${quote(to[62])}).replaceAll(${quote(from[63])}, ${quote(to[63])})`
        : `.replace(/[^=\\s]/g, char => ${quote(to)}[${quote(from)}.indexOf(char)])`;
    const javascript = {
        encode: [
            `let encoded = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""))${isStandard ? "" : jsTranslate(STANDARD_ALPHABET, alphabet)}${padding ? "" : '.replace(/=+$/, "")'};`,
            ...wrap > 0 ? [`encoded = encoded.match(/.{1,${wrap}}/g).join("${newline}");`] : [],
        ],
        decode: [
            // atob() takes Base64 without padding, and ignores white space
            `const bytes = Uint8Array.from(atob(encoded${isStandard ? "" : jsTranslate(alphabet, STANDARD_ALPHABET)}), char => char.charCodeAt(0));`,
        ],
    };

    const tr = (from, to) => sameOrder ? ` | tr -- ${quote(from.slice(62), "'")} ${quote(to.slice(62), "'")}` : ` | tr -- ${quote(from, "'")} ${quote(to, "'")}`;
    // base64 -d reads through line breaks, but not through the \r of Windows ones. Without padding, the length that is padded
    // is the one without the line breaks.
    const carriageReturns = wrap > 0 && options.newline === "\r\n" ? " | tr -d '\\r'" : "";
    const bash = {
        encode: [
            "# GNU coreutils. On macOS: base64 -i file" + (wrap > 0 ? ` -b ${wrap}` : ""),
            `base64 -w ${wrap} file${isStandard ? "" : tr(STANDARD_ALPHABET, alphabet)}${padding ? "" : " | tr -d '='"}${wrap > 0 && options.newline === "\r\n" ? " | sed 's/$/\\r/'" : ""}`,
        ],
        decode: [
            ...padding ? [`printf '%s' "$encoded"${carriageReturns}${isStandard ? "" : tr(alphabet, STANDARD_ALPHABET)} | base64 -d > file`] : [
                "# base64 -d wants the padding",
                ...wrap > 0 ? [`encoded=$(printf '%s' "$encoded" | tr -d '\\r\\n')`] : [],
                `padding=$(printf '%*s' $(( (4 - \${#encoded} % 4) % 4 )) '' | tr ' ' '=')`,
                `printf '%s%s' "$encoded" "$padding"${carriageReturns}${isStandard ? "" : tr(alphabet, STANDARD_ALPHABET)} | base64 -d > file`,
            ],
        ],
    };

    const psTranslate = (from, to) => sameOrder
        ? `.Replace(${quote(from[62], "'")}, ${quote(to[62], "'")}).Replace(${quote(from[63], "'")}, ${quote(to[63], "'")})`
        : NONE;
    const powershell = !isStandard && !sameOrder ? {
        note: "PowerShell has nothing to replace each character of an alphabet by another: the standard alphabet must be translated by a loop.",
    } : {
        encode: [
            `$encoded = [Convert]::ToBase64String([IO.File]::ReadAllBytes("file"))${isStandard ? "" : psTranslate(STANDARD_ALPHABET, alphabet)}${padding ? "" : ".TrimEnd('=')"}`,
            ...wrap > 0 ? [`$encoded = ($encoded -split "(.{${wrap}})" -ne "") -join "${options.newline === "\r\n" ? "`r`n" : "`n"}"`] : [],
        ],
        decode: [
            ...padding ? [] : [...wrap > 0 ? ["$encoded = $encoded -replace '\\s', ''"] : [], "$encoded = $encoded.PadRight($encoded.Length + (4 - $encoded.Length % 4) % 4, '=')"],
            `[IO.File]::WriteAllBytes("file", [Convert]::FromBase64String($encoded${isStandard ? "" : psTranslate(alphabet, STANDARD_ALPHABET)}))`,
        ],
    };
    return { Python: python, JavaScript: javascript, Bash: bash, PowerShell: powershell };
}

// What the languages have for the formats that are not Base64: [encode, decode] as lines, or a note
const OTHER_SNIPPETS = {
    base32: {
        Python: [["import base64", "", "encoded = base64.b32encode(data).decode()"], ["import base64", "", "data = base64.b32decode(encoded, casefold=True)"]],
        Bash: [["base32 -w 0 file"], [`printf '%s' "$encoded" | base32 -d > file`]],
    },
    base32hex: {
        Python: [["import base64", "", "encoded = base64.b32hexencode(data).decode()"], ["import base64", "", "data = base64.b32hexdecode(encoded, casefold=True)"]],
        Bash: [["basenc --base32hex -w 0 file"], [`printf '%s' "$encoded" | basenc --base32hex -d > file`]],
    },
    ascii85: {
        Python: [["import base64", "", "encoded = base64.a85encode(data).decode()"], ["import base64", "", '# adobe=True for a text between "<~" and "~>"', "data = base64.a85decode(encoded)"]],
    },
    base85: {
        Python: [["import base64", "", "encoded = base64.b85encode(data).decode()"], ["import base64", "", "data = base64.b85decode(encoded)"]],
    },
    z85: {
        Python: [["import base64", "", "# Python 3.13", "encoded = base64.z85encode(data).decode()"], ["import base64", "", "data = base64.z85decode(encoded)"]],
    },
    uuencode: {
        Python: [["import binascii", "", 'lines = [binascii.b2a_uu(data[i:i + 45], backtick=True).decode() for i in range(0, len(data), 45)]', 'encoded = "begin 644 data\\n" + "".join(lines) + "`\\nend\\n"'], ["import binascii", "", 'data = b"".join(binascii.a2b_uu(line) for line in encoded.splitlines()[1:-2])']],
        Bash: [["# From the sharutils package", "uuencode file data"], [`printf '%s\\n' "$encoded" | uudecode -o file`]],
    },
    base32768: {
        JavaScript: [['import { encode } from "base32768"; // npm install base32768', "", "const encoded = encode(bytes);"], ['import { decode } from "base32768";', "", "const bytes = decode(encoded);"]],
    },
    jwt: {
        Python: [NONE, ["import base64, json", "", 'header, payload = (json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))) for part in token.split(".")[:2])']],
        JavaScript: [NONE, ['const [header, payload] = token.split(".").slice(0, 2).map(part => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part.replaceAll("-", "+").replaceAll("_", "/")), char => char.charCodeAt(0)))));']],
        Bash: [NONE, [`printf '%s' "$token" | cut -d. -f2 | tr -- '-_' '+/' | base64 -d 2>/dev/null`]],
    },
};

const LANGUAGES = ["Python", "JavaScript", "Bash", "PowerShell"];

// For each language: { language, encode, decode, note }. encode and decode are code, undefined where the language has nothing
// for the format; the note then says so, or says what the code doesn't do.
export function snippets(options) {
    const format = getFormat(options.id);
    let byLanguage;
    let note;
    if (format.family === "base64") {
        byLanguage = base64Snippets(format, options);
        if (format.armor !== undefined) {
            note = `Without the "-----BEGIN" and "-----END" lines${format.armor === "openpgp" ? ", and without the checksum" : ""}, which are to be added and removed.`;
        } else if (options.perLine) {
            note = "For one line: to be done for each.";
        }
    } else {
        byLanguage = Object.fromEntries(Object.entries(OTHER_SNIPPETS[format.id] ?? {}).map(([language, [encode, decode]]) => [language, { encode, decode }]));
    }
    return LANGUAGES.map(language => {
        const snippet = byLanguage[language];
        return {
            language,
            encode: snippet?.encode?.join("\n"),
            decode: snippet?.decode?.join("\n"),
            note: snippet?.note ?? (snippet === undefined ? `${language} comes with nothing for ${format.name}.` : note),
        };
    });
}
