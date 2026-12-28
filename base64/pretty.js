// Pretty-printing of JSON, XML and HTML. Nothing is parsed into values and written again: the text is only given other white
// space, so a number keeps its digits and an object keeps its keys, in their order, even if a key is there twice.

const INDENT = "    ";

function isJsonSpace(char) {
    return char === " " || char === "\n" || char === "\r" || char === "\t";
}

// Calls onString(start, end) for each string and onChar(char, index) for each other character that isn't white space
function walkJson(text, onString, onChar) {
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (char === '"') {
            const start = i;
            i++;
            while (i < text.length && text[i] !== '"') {
                i += text[i] === "\\" ? 2 : 1;
            }
            onString(start, Math.min(i + 1, text.length));
        } else if (!isJsonSpace(char)) {
            onChar(char, i);
        }
    }
}

// Whether a text is a JSON object or array: a text that is only a number or a string is not what is called JSON
export function isJson(text) {
    if (!/^\s*[{[]/.test(text)) {
        return false;
    }
    try {
        JSON.parse(text);
        return true;
    } catch (error) {
        if (error instanceof SyntaxError) {
            return false;
        }
        throw error;
    }
}

// The JSON text with one member or element per line. `depth` is the indentation of the lines after the first.
export function formatJson(text, depth = 0) {
    const parts = [];
    // An opening bracket whose content is yet to come: nothing is written between the brackets of an empty object or array
    let pendingOpen = false;
    function beforeContent() {
        if (pendingOpen) {
            parts.push("\n", INDENT.repeat(depth));
            pendingOpen = false;
        }
    }
    walkJson(text, (start, end) => {
        beforeContent();
        parts.push(text.slice(start, end));
    }, char => {
        if (char === "{" || char === "[") {
            beforeContent();
            parts.push(char);
            depth++;
            pendingOpen = true;
        } else if (char === "}" || char === "]") {
            depth = Math.max(0, depth - 1);
            if (pendingOpen) {
                pendingOpen = false;
            } else {
                parts.push("\n", INDENT.repeat(depth));
            }
            parts.push(char);
        } else if (char === ",") {
            parts.push(",\n", INDENT.repeat(depth));
        } else if (char === ":") {
            parts.push(": ");
        } else {
            beforeContent();
            parts.push(char);
        }
    });
    return parts.join("");
}

// The JSON text without its white space
export function minifyJson(text) {
    const parts = [];
    walkJson(text, (start, end) => parts.push(text.slice(start, end)), char => parts.push(char));
    return parts.join("");
}

// Where the values of the members of a JSON object are in its text: a Map of [start, end] by key. The text must be valid JSON.
export function jsonMembers(text) {
    const members = new Map();
    let depth = 0;
    let key;
    let valueStart;
    // The value ends before `index`, and before the white space that is there
    function endValue(index) {
        while (index > 0 && isJsonSpace(text[index - 1])) {
            index--;
        }
        if (key !== undefined && valueStart !== undefined) {
            members.set(key, [valueStart, index]);
        }
        key = undefined;
        valueStart = undefined;
    }
    walkJson(text, (start, end) => {
        if (depth === 1 && key === undefined) {
            key = JSON.parse(text.slice(start, end));
        } else if (depth === 1 && valueStart === undefined) {
            valueStart = start;
        }
    }, (char, index) => {
        if (char === "}" || char === "]") {
            if (depth === 1) {
                endValue(index);
            }
            depth--;
        } else if (depth === 1 && char === ",") {
            endValue(index);
        } else if (depth === 1 && char !== ":" && key !== undefined && valueStart === undefined) {
            valueStart = index;
        }
        if (char === "{" || char === "[") {
            depth++;
        }
    });
    return members;
}

// Comments, CDATA sections, processing instructions, declarations, tags (whose attributes may have a ">"), and text
const XML_TOKEN = /<!--[^]*?-->|<!\[CDATA\[[^]*?\]\]>|<\?[^]*?\?>|<![^>]*>|<\/[^>]*>|<[A-Za-z_:](?:"[^"]*"|'[^']*'|[^>"'])*>|[^<]+|</g;
// The HTML elements that have no closing tag, and those whose content is not markup or is laid out by its white space
const VOID_ELEMENTS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW_ELEMENTS = new Set(["script", "style", "pre", "textarea"]);

// Whether a text is XML or HTML, and which: "xml", "html" or undefined. Not a validation: it looks at how the text starts and
// ends.
export function markupKind(text) {
    const trimmed = text.replace(/^\uFEFF/, "").trim();
    if (!trimmed.startsWith("<") || !trimmed.endsWith(">")) {
        return undefined;
    }
    if (/^<!DOCTYPE html|^<html[\s>]/i.test(trimmed)) {
        return "html";
    }
    if (/^<\?xml\s|^<!DOCTYPE\s/i.test(trimmed)) {
        return "xml";
    }
    // An element that is closed, as a document is
    const root = /^(?:<!--[^]*?-->\s*)*<([A-Za-z_][\w:.-]*)[\s/>]/.exec(trimmed);
    if (!root) {
        return undefined;
    }
    const isHtml = /^(?:html|head|body|div|span|p|a|ul|ol|table|h[1-6]|section|article|main|nav|form|img|br|meta|link|script|style)$/i.test(root[1]);
    return trimmed.endsWith("/>") || new RegExp(`</${root[1].replace(/[.]/g, "\\.")}\\s*>$`).test(trimmed) || isHtml ? (isHtml ? "html" : "xml") : undefined;
}

// The XML or HTML text with one element per line, but the elements that only have text
export function formatMarkup(text, kind) {
    const tokens = text.match(XML_TOKEN) ?? [];
    const lines = [];
    let depth = 0;
    const tagName = token => /^<\/?([^\s/>]+)/.exec(token)?.[1].toLowerCase();
    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        const indent = () => INDENT.repeat(depth);
        if (token.startsWith("</")) {
            depth = Math.max(0, depth - 1);
            lines.push(indent() + token);
        } else if (/^<[A-Za-z_:]/.test(token)) {
            const name = tagName(token);
            const closes = token.endsWith("/>") || kind === "html" && VOID_ELEMENTS.has(name);
            if (closes) {
                lines.push(indent() + token);
            } else if (kind === "html" && RAW_ELEMENTS.has(name)) {
                // As it is, up to the closing tag
                let raw = token;
                while (i + 1 < tokens.length && tagName(tokens[i + 1]) !== name) {
                    raw += tokens[++i];
                }
                raw += tokens[++i] ?? "";
                lines.push(indent() + raw);
            } else if (i + 2 < tokens.length && !tokens[i + 1].startsWith("<") && tokens[i + 2].startsWith("</")) {
                // <name>text</name>
                lines.push(indent() + token + tokens[i + 1].trim() + tokens[i + 2]);
                i += 2;
            } else if (i + 1 < tokens.length && tokens[i + 1].startsWith("</")) {
                lines.push(indent() + token + tokens[i + 1]);
                i++;
            } else {
                lines.push(indent() + token);
                depth++;
            }
        } else if (token.startsWith("<") && token.length > 1) {
            lines.push(indent() + token);
        } else if (token.trim() !== "") {
            lines.push(indent() + token.trim());
        }
    }
    return lines.join("\n");
}
