// The state of the Base64 page, and everything that changes it. The page has two panes that show the same data: as text in a
// format (the encoded pane) and as what it is (the decoded pane). The one that was edited last is the source, which the other
// follows: a source is never rewritten while it is typed in.

import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from "vue";
import { describeDer, isDer, parseDer } from "../../base64/asn1.js";
import { asciiText, EMPTY } from "../../base64/bytes.js";
import { byteOffsetOfText, canEncode, decodeText, detectCharset, encodeText, textOffsetOfByte } from "../../base64/charsets.js";
import { Codec } from "../../base64/client.js";
import { applyDetected, formatOptions, formatTitle, getFormat } from "../../base64/formats.js";
import { parseHex } from "../../base64/hexdump.js";
import { compressionOf, COMPRESSIONS, decompress, isRawDeflate, looksLikeBase64 } from "../../base64/inspect.js";
import { parseJwt } from "../../base64/jwt.js";
import { formatJson, formatMarkup, isJson } from "../../base64/pretty.js";
import { UserError } from "../../base64/report.js";
import { sniff } from "../../base64/sniff.js";

// More than this is not shown in the decoded pane, which shows the start and can't be edited: characters of text, and bytes of
// a hex dump, which has 4 characters for each. Copy and Download give everything.
export const TEXT_LIMIT = 1_000_000;
export const HEX_LIMIT = 256 * 1024;
// Up to this many bytes, the hex of the dump can be typed in: it is then in a text field, which costs much more than text to
// show
export const HEX_EDIT_LIMIT = 16 * 1024;
// Up to this many characters, the page knows which characters are which bytes, to show the selection of a pane in the other
const LINK_LIMIT = TEXT_LIMIT;
// Up to this many bytes, the data is looked into for what it holds: compressed data, Base64 again, a certificate
const ANALYSIS_LIMIT = 4_000_000;
// Raw deflate is only found by decompressing: once the data has stopped changing for this long, in ms
const RAW_DEFLATE_DELAY = 300;

export const VIEWS = [
    { id: "text", name: "Text" },
    { id: "hex", name: "Hex" },
    { id: "preview", name: "Preview" },
    { id: "info", name: "Info" },
    { id: "files", name: "Files" },
];
const PREVIEW_KINDS = ["image", "audio", "video", "pdf"];

// The view that shows data of a type best
function viewFor(type) {
    return PREVIEW_KINDS.includes(type.kind) ? "preview" : type.kind === "text" ? "text" : "hex";
}

// What the decoder says of a text that has no problem, and of a text that was just encoded
const NO_READING = Object.freeze({ problems: [], errorCount: 0, warningCount: 0, notes: [], facts: {}, map: undefined });

// The extensions of files that hold encoded data, which the name of the decoded data doesn't have: "photo.png.b64.txt" is of
// "photo.png"
const ENCODED_EXTENSIONS_END = /(?:\.(?:txt|b64|base64|pem|asc|uue|uu|jwt|crt|cer|key|csr))+$/i;
const ENCODED_EXTENSIONS = { pem: "pem", openpgp: "asc", uuencode: "uue", jwt: "jwt" };

// What a detection changed, as the words of a sentence: "URL-safe", "lines of 64"
function describeDetected(changes) {
    const parts = [];
    if (changes.id !== undefined) {
        parts.push(getFormat(changes.id).name);
    }
    if (changes.padding !== undefined) {
        parts.push("with padding");
    }
    if (changes.wrap !== undefined) {
        parts.push(changes.wrap === 0 ? "on one line" : `lines of ${changes.wrap}`);
    }
    if (changes.label) {
        parts.push(`"${changes.label}"`);
    }
    return parts;
}

// The index of the first element of a sorted array that is at least a value
function lowerBound(sorted, value) {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
        const middle = low + high >> 1;
        if (sorted[middle] < value) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }
    return low;
}

// The text of a file that is text, or undefined
function fileText(bytes) {
    const { charset } = sniff(bytes);
    return charset === undefined ? undefined : decodeText(bytes, charset).text;
}

function prettify(text, language) {
    if (language === "json") {
        // The language was told from the start of the data, which the rest may not follow
        return isJson(text) ? formatJson(text) : text;
    }
    return language === "xml" || language === "html" ? formatMarkup(text, language) : text;
}

export function useBase64() {
    // The worker, which only the browser has
    let codec;
    let rawDeflateTimer;
    onMounted(() => {
        codec = new Codec();
    });
    onBeforeUnmount(() => {
        codec.terminate();
        clearTimeout(rawDeflateTimer);
    });

    // --- What the two panes are of

    // { id, padding, wrap, newline, label, strict, perLine }: see formats.js
    const options = reactive(formatOptions("standard"));
    // What the rest follows:
    // - "encoded": the text of the encoded pane.
    // - "data": the bytes, such as a file that was opened.
    // - "text": the text that was typed in the decoded pane, which is other bytes in another character encoding.
    const source = ref("encoded");
    // All of it, which the editor may only show the start of
    const encodedText = shallowRef("");
    const bytes = shallowRef(EMPTY);
    // What the decoder said of the encoded text: see decode() in formats.js. A text that was encoded from the data has no
    // problem.
    const reading = shallowRef(NO_READING);
    // Why the data can't be encoded in the format, as a token is only made from the JSON that has its parts. The encoded pane
    // then still has what it had.
    const encodeFailure = ref(undefined);
    // What the last decoding changed in the options, as the text showed them to be others: words for a sentence. Empty once
    // the options are what the text shows.
    const detected = shallowRef([]);
    // After a change of options that converted the encoded text: { text, format }, the text that was there, and what the
    // format it was read as is called. The change could also have meant that the text is to be read otherwise, which is offered.
    const converted = shallowRef(undefined);
    // What "Decompress" and "Decode again" replaced, to go back to: [{ label, text, options }]
    const steps = shallowRef([]);
    // A sentence about what the last action did that isn't what was asked, or why it did nothing
    const notice = ref(undefined);
    // The message of an error that is not the user's to fix: a bug, which the page says it had
    const failure = ref(undefined);
    // The number of calls that the worker has not answered
    const pending = ref(0);

    // --- The decoded pane

    const type = shallowRef(sniff(EMPTY));
    // What the data holds, which the page offers to act on: { compression, nested, der }
    const findings = shallowRef({});
    // The view and the encoding that the data called for when it arrived, which the reader's choices replace. They don't
    // change with what is typed in the decoded pane.
    const autoView = ref("text");
    const detectedCharset = ref("utf-8");
    const language = ref("plaintext");
    const pinnedView = ref(undefined);
    // "auto", or the id of one of CHARSETS
    const charsetChoice = ref("auto");
    const pretty = ref(false);
    // The content of the editor of the decoded pane, which is the text view
    const decodedShown = ref("");
    const decodedTruncated = ref(false);
    // Bytes that are not text in the encoding are shown as U+FFFD
    const malformed = ref(false);
    // The text is shown with other white space than it has
    const prettyShown = ref(false);
    // The text has line endings of several kinds, which an editor makes all the same once the text is edited
    const mixedLineEndings = ref(false);
    // What is wrong in what was typed in the decoded pane: hex that isn't, a character that the encoding doesn't have. Their
    // places are in the text of the view that is shown.
    const decodedProblems = shallowRef([]);
    // The hex that was typed in the hex view, which is not laid out as the dump of the data is. Undefined when the view shows
    // the dump.
    const hexTyped = ref(undefined);
    // The name of the file that the data is, if it was opened from one: for downloads
    const dataName = ref(undefined);
    // The files that were opened together, with the data of each: [{ name, bytes, errorCount }]. `filesPane` is the pane that
    // they were opened in: "decoded" for files to encode, "encoded" for files of text that were decoded.
    const files = shallowRef([]);
    const filesPane = ref("decoded");
    const selectedFile = ref(-1);
    // The bytes that are selected in a pane, to highlight in the other: { start, end, from }, where `from` is "encoded",
    // "decoded", or "panel" for a part of the data that a panel shows
    const selectedBytes = shallowRef(undefined);
    // The panel that is open under the panes: "jwt", "der", "code", or undefined
    const panel = ref(undefined);

    const format = computed(() => getFormat(options.id));
    const charset = computed(() => charsetChoice.value === "auto" ? detectedCharset.value : charsetChoice.value);
    const previewable = computed(() => PREVIEW_KINDS.includes(type.value.kind) && bytes.value.length > 0);
    const availableViews = computed(() => VIEWS.filter(({ id }) => id === "preview" ? previewable.value : id === "files" ? files.value.length > 0 : id === "hex" ? !format.value.textOnly : true));
    const view = computed(() => {
        const isAvailable = id => availableViews.value.some(candidate => candidate.id === id);
        return isAvailable(pinnedView.value) ? pinnedView.value : isAvailable(autoView.value) ? autoView.value : "text";
    });
    const encodedTruncated = computed(() => encodedText.value.length > TEXT_LIMIT);
    const encodedShown = computed(() => encodedTruncated.value ? encodedText.value.slice(0, TEXT_LIMIT) : encodedText.value);
    // A token, when the encoded pane has one: see parseJwt
    const jwt = computed(() => options.id === "jwt" && encodeFailure.value === undefined && !encodedTruncated.value ? parseJwt(encodedText.value) : undefined);
    // What was typed in the hex can be fixed, however long it is
    const canEditDecoded = computed(() => view.value === "hex" ? hexTyped.value !== undefined || bytes.value.length <= HEX_EDIT_LIMIT : !decodedTruncated.value && canEncode(charset.value));

    // The name of a file of the data, and of a file of its encoded text
    const dataFileName = computed(() => {
        const extension = findings.value.der ? "der" : type.value.extension;
        return dataName.value ?? reading.value.facts.fileName ?? `data.${extension}`;
    });
    const encodedFileName = computed(() => `${dataName.value ?? (options.id === "jwt" ? "token" : format.value.family)}.${ENCODED_EXTENSIONS[options.id] ?? "txt"}`);

    // --- The worker

    async function call(method, ...args) {
        pending.value++;
        try {
            return await codec.call(method, ...args);
        } catch (error) {
            if (!(error instanceof UserError)) {
                failure.value = error.message;
            }
            throw error;
        } finally {
            pending.value--;
        }
    }

    // Decoding and encoding take time for large data, during which more may be asked: only what was asked last is applied
    let lastTicket = 0;

    // The data of the encoded text
    async function decodeEncoded() {
        const ticket = ++lastTicket;
        const text = encodedText.value;
        const result = await call("decode", text, { ...options, positions: text.length <= LINK_LIMIT });
        if (ticket !== lastTicket) {
            return;
        }
        detected.value = describeDetected(result.detected);
        Object.assign(options, applyDetected({ ...options }, result.detected));
        reading.value = result;
        encodeFailure.value = undefined;
        setData(result.bytes);
    }

    // The encoded text of the data
    async function encodeData() {
        const ticket = ++lastTicket;
        const data = bytes.value;
        let result;
        try {
            // The text is at least as long as the data
            result = await call("encode", data, { ...options }, data.length <= LINK_LIMIT / 2);
        } catch (error) {
            if (!(error instanceof UserError)) {
                throw error;
            }
            if (ticket === lastTicket) {
                encodeFailure.value = error.message;
            }
            return;
        }
        if (ticket !== lastTicket) {
            return;
        }
        encodedText.value = result.text;
        reading.value = { ...NO_READING, map: result.map };
        encodeFailure.value = undefined;
    }

    // --- The data

    // `typed`: the data is what was just typed in the decoded pane, which stays as it is
    function setData(data, { typed = false } = {}) {
        bytes.value = data;
        type.value = sniff(data);
        analyze(data);
        if (typed) {
            // Text that is typed gets its colours once it is JSON or markup, and keeps them while it is edited
            if (type.value.language !== undefined && type.value.language !== "plaintext") {
                language.value = type.value.language;
            }
            return;
        }
        language.value = type.value.language ?? "plaintext";
        detectedCharset.value = type.value.charset ?? detectCharset(data);
        autoView.value = viewFor(type.value);
        renderDecoded();
    }

    function analyze(data) {
        clearTimeout(rawDeflateTimer);
        const found = {};
        if (data.length > 0 && data.length <= ANALYSIS_LIMIT) {
            found.compression = compressionOf(data);
            found.nested = type.value.kind === "text" && looksLikeBase64(data);
            if (isDer(data)) {
                found.der = describeDer(parseDer(data)) ?? { kind: "ASN.1 structure (DER)" };
            }
            if (found.compression === undefined && found.der === undefined && type.value.mime === "application/octet-stream") {
                rawDeflateTimer = setTimeout(async () => {
                    if (await isRawDeflate(data) && bytes.value === data) {
                        findings.value = { ...findings.value, compression: "deflate-raw" };
                    }
                }, RAW_DEFLATE_DELAY);
            }
        }
        findings.value = found;
    }

    // Shows the data in the decoded pane as it is, instead of what was typed there. The text view has an editor, which is given
    // the text.
    function renderDecoded() {
        decodedProblems.value = [];
        hexTyped.value = undefined;
        const data = bytes.value;
        if (view.value === "hex") {
            decodedTruncated.value = data.length > HEX_LIMIT;
            malformed.value = false;
            prettyShown.value = false;
            mixedLineEndings.value = false;
        } else if (view.value === "text") {
            const truncated = data.length > TEXT_LIMIT;
            let end = truncated ? TEXT_LIMIT : data.length;
            if (truncated && charset.value === "utf-8") {
                // Not the start of a character without its end
                while (end > 0 && (data[end] & 0xC0) === 0x80) {
                    end--;
                }
            }
            const decoded = decodeText(data.subarray(0, end), charset.value);
            const text = pretty.value && !truncated && !decoded.malformed ? prettify(decoded.text, language.value) : decoded.text;
            decodedShown.value = text;
            decodedTruncated.value = truncated;
            malformed.value = decoded.malformed;
            prettyShown.value = text !== decoded.text;
            mixedLineEndings.value = [/\r\n/, /(?:^|[^\r])\n/, /\r(?!\n)/].filter(lineEnding => lineEnding.test(text)).length > 1;
        }
        // The other views show the data itself. The editor gets the text when it is shown again.
    }

    // What is forgotten when the content of the panes is replaced by something else
    function forget() {
        detected.value = [];
        converted.value = undefined;
        selectedBytes.value = undefined;
        dataName.value = undefined;
        selectedFile.value = -1;
        notice.value = undefined;
    }

    // --- What the reader does

    // The encoded pane was typed in, or is given a text
    function editEncoded(text) {
        forget();
        encodedText.value = text;
        source.value = "encoded";
        return decodeEncoded();
    }

    // The editor of the decoded pane, which has the text, was typed in
    function editDecoded(text) {
        forget();
        // The view that is typed in is the one that this data is shown in
        autoView.value = view.value;
        decodedShown.value = text;
        prettyShown.value = false;
        source.value = "text";
        let data;
        try {
            data = encodeText(text, charset.value);
        } catch (error) {
            if (!(error instanceof UserError)) {
                throw error;
            }
            // The data stays what it was
            decodedProblems.value = [{ severity: "error", message: error.message, start: error.start, end: error.end }];
            return undefined;
        }
        decodedProblems.value = [];
        malformed.value = false;
        mixedLineEndings.value = false;
        setData(data, { typed: true });
        return encodeData();
    }

    // The hex of the hex view was typed in
    function editHex(text) {
        forget();
        autoView.value = view.value;
        const parsed = parseHex(text);
        hexTyped.value = text;
        decodedProblems.value = parsed.report.problems;
        source.value = "data";
        setData(parsed.bytes, { typed: true });
        return encodeData();
    }

    // The hex was left: what was typed is written again as the dump of what it is, unless something is still to be fixed in it
    function leaveHex() {
        if (hexTyped.value !== undefined && decodedProblems.value.length === 0) {
            renderDecoded();
        }
    }

    // Gives the page data to encode, such as a file
    function loadData(data, name) {
        forget();
        dataName.value = name;
        source.value = "data";
        setData(data);
        return encodeData();
    }

    // Gives the decoded pane a text, as if it had been typed there: hex in the hex view, and otherwise text
    function loadDecodedText(text) {
        if (view.value === "hex") {
            if (text.length <= TEXT_LIMIT) {
                const done = editHex(text);
                // It was not typed there: it is shown as the dump of what it is at once
                leaveHex();
                return done;
            }
            // More than the view takes
            const parsed = parseHex(text);
            if (parsed.report.errorCount > 0) {
                notice.value = `This is not hex: ${parsed.report.problems[0].message}`;
                return undefined;
            }
            return loadData(parsed.bytes);
        }
        // Shown as the text that it is, whatever was shown before
        pinnedView.value = undefined;
        autoView.value = "text";
        if (!canEncode(charset.value)) {
            charsetChoice.value = "utf-8";
        }
        if (text.length <= TEXT_LIMIT) {
            return editDecoded(text);
        }
        let data;
        try {
            data = encodeText(text, charset.value);
        } catch (error) {
            if (!(error instanceof UserError)) {
                throw error;
            }
            notice.value = error.message;
            return undefined;
        }
        return loadData(data);
    }

    // The name of the data that a file of encoded text holds
    function decodedName(name, data) {
        const base = name.replace(ENCODED_EXTENSIONS_END, "");
        return /\.[A-Za-z0-9]{1,8}$/.test(base) ? base : `${base}.${isDer(data) ? "der" : sniff(data).extension}`;
    }

    // Opens files in a pane: [{ name, bytes }]. A file is what its pane shows: data in the decoded pane, text to decode in the
    // encoded pane, where a file that isn't text can only be data.
    async function loadFiles(pane, entries) {
        if (entries.length === 0) {
            return;
        }
        if (entries.length === 1) {
            const [{ name, bytes: content }] = entries;
            const text = pane === "encoded" ? fileText(content) : undefined;
            files.value = [];
            if (pane === "decoded") {
                await loadData(content, name);
            } else if (text === undefined) {
                await loadData(content, name);
                notice.value = `${name} is not text: it was opened as data to encode`;
            } else {
                await editEncoded(text);
                dataName.value = decodedName(name, bytes.value);
            }
            return;
        }
        const loaded = [];
        for (const { name, bytes: content } of entries) {
            const text = pane === "encoded" ? fileText(content) : undefined;
            if (text === undefined) {
                loaded.push({ name, bytes: content, errorCount: 0 });
            } else {
                const result = await call("decode", text, { ...options });
                loaded.push({ name: decodedName(name, result.bytes), bytes: result.bytes, errorCount: result.errorCount });
            }
        }
        files.value = loaded;
        filesPane.value = pane;
        pinnedView.value = "files";
        await selectFile(0);
    }

    // Shows one of the files in the panes
    async function selectFile(index) {
        const file = files.value[index];
        await loadData(file.bytes, file.name);
        selectedFile.value = index;
    }

    // The encoded text of each of the files, in the format that is selected
    function encodeFile(file) {
        return call("encode", file.bytes, { ...options }).then(result => result.text);
    }

    function clear() {
        forget();
        lastTicket++;
        files.value = [];
        steps.value = [];
        panel.value = undefined;
        pinnedView.value = undefined;
        encodedText.value = "";
        reading.value = NO_READING;
        encodeFailure.value = undefined;
        source.value = "encoded";
        setData(EMPTY);
    }

    // After a change of the options. `rereads`: the option is about how the text is read, not about how it is written.
    function optionsChanged(previousName, rereads) {
        detected.value = [];
        if (source.value !== "encoded") {
            return encodeData();
        }
        if (rereads || reading.value.errorCount > 0 || encodedText.value === "") {
            // A text that can't be read as what it was said to be is read as what it is now said to be
            converted.value = undefined;
            return decodeEncoded();
        }
        // A text that was read without a problem is written in the new format
        converted.value ??= { text: encodedText.value, format: previousName };
        return encodeData();
    }

    function setFormat(id) {
        if (id === options.id) {
            return undefined;
        }
        const previousName = formatTitle(format.value);
        const previousView = view.value;
        Object.assign(options, formatOptions(id, options));
        if (id === "pem" && findings.value.der?.label !== undefined) {
            // What the block of this structure is called
            options.label = findings.value.der.label;
        }
        if (view.value !== previousView) {
            // The format doesn't have the view that was shown
            renderDecoded();
        }
        return optionsChanged(previousName, false);
    }

    function setOption(key, value) {
        if (options[key] === value) {
            return undefined;
        }
        const previousName = formatTitle(format.value);
        options[key] = value;
        return optionsChanged(previousName, key === "strict" || key === "perLine");
    }

    // Instead of the conversion that a change of options made: the text that was there, read with the options as they now are
    function rereadConverted() {
        const { text } = converted.value;
        return editEncoded(text);
    }

    // The view that the reader chooses stays for what comes next, unless it is the one that the data calls for: the page then
    // goes on choosing
    function showView(id) {
        autoView.value = viewFor(type.value);
        pinnedView.value = id === autoView.value ? undefined : id;
        // What was selected in the view that is left
        selectDecodedBytes(undefined);
        renderDecoded();
    }

    // For data, another encoding is another text of the same bytes. For text that was typed, it is other bytes of the same
    // text. Returns whether the encoding could be changed: text can't be written in every one.
    function setCharset(choice) {
        const previousChoice = charsetChoice.value;
        const previous = charset.value;
        charsetChoice.value = choice;
        if (source.value !== "text") {
            renderDecoded();
            return true;
        }
        const text = view.value === "text" && !prettyShown.value ? decodedShown.value : decodeText(bytes.value, previous).text;
        let data;
        try {
            if (!canEncode(charset.value)) {
                throw new UserError("This page reads this encoding, but doesn't write it");
            }
            data = encodeText(text, charset.value);
        } catch (error) {
            if (!(error instanceof UserError)) {
                throw error;
            }
            charsetChoice.value = previousChoice;
            notice.value = `${error.message}: the text is still in ${previous.toUpperCase()}`;
            return false;
        }
        decodedProblems.value = [];
        setData(data, { typed: true });
        if (view.value !== "text") {
            renderDecoded();
        }
        encodeData();
        return true;
    }

    function setPretty(value) {
        pretty.value = value;
        renderDecoded();
    }

    // --- What the data holds

    function pushStep(label) {
        steps.value = [...steps.value, { label, text: encodedText.value, options: { ...options } }];
    }

    async function decompressData() {
        const compression = findings.value.compression;
        let data;
        try {
            data = await decompress(bytes.value, compression);
        } catch (error) {
            if (!(error instanceof UserError)) {
                throw error;
            }
            notice.value = error.message;
            return;
        }
        pushStep(`${COMPRESSIONS[compression]} data`);
        await loadData(data);
    }

    // The data is the text of a format itself: it becomes the encoded text
    function decodeAgain() {
        const text = asciiText(bytes.value);
        pushStep("text that held this one");
        Object.assign(options, formatOptions("standard", options), { padding: text.trimEnd().endsWith("=") });
        return editEncoded(text);
    }

    // Back to what the last "Decompress" or "Decode again" replaced
    function stepBack() {
        const step = steps.value.at(-1);
        steps.value = steps.value.slice(0, -1);
        Object.assign(options, step.options);
        return editEncoded(step.text);
    }

    // --- The selection of a pane, shown in the other

    function selectEncoded({ start, end }) {
        const { map } = reading.value;
        if (start === end || map === undefined) {
            if (selectedBytes.value?.from === "encoded") {
                selectedBytes.value = undefined;
            }
            return;
        }
        // The characters of the selection that are data
        const first = lowerBound(map.positions, start);
        const last = lowerBound(map.positions, end) - 1;
        const byteStart = Math.floor(first * map.bitsPerChar / 8);
        const byteEnd = Math.min(bytes.value.length, Math.floor(((last + 1) * map.bitsPerChar - 1) / 8) + 1);
        selectedBytes.value = last >= first && byteEnd > byteStart ? { start: byteStart, end: byteEnd, from: "encoded" } : undefined;
    }

    // The bytes { start, end } that are selected in the decoded pane, or undefined
    function selectDecodedBytes(range) {
        if (range !== undefined && range.end > range.start) {
            selectedBytes.value = { start: range.start, end: Math.min(range.end, bytes.value.length), from: "decoded" };
        } else if (selectedBytes.value?.from === "decoded") {
            selectedBytes.value = undefined;
        }
    }

    // The selection of the editor of the decoded pane, in the text
    function selectDecoded({ start, end }) {
        let range;
        // Not in a text that isn't the data as it is: one that can't be encoded, or that is shown otherwise
        if (start !== end && view.value === "text" && decodedProblems.value.length === 0 && !prettyShown.value && !malformed.value) {
            const byteStart = byteOffsetOfText(bytes.value, charset.value, start);
            range = byteStart === undefined ? undefined : { start: byteStart, end: byteOffsetOfText(bytes.value, charset.value, end) };
        }
        selectDecodedBytes(range);
    }

    // A panel shows a part of the data: it is highlighted in both panes
    function selectBytes(start, end) {
        selectedBytes.value = start === undefined ? undefined : { start, end, from: "panel" };
    }

    const encodedHighlights = computed(() => {
        const selection = selectedBytes.value;
        const { map } = reading.value;
        if (selection === undefined || selection.from === "encoded" || map === undefined || map.positions.length === 0) {
            return [];
        }
        const first = Math.floor(selection.start * 8 / map.bitsPerChar);
        const last = Math.min(map.positions.length - 1, Math.floor((selection.end * 8 - 1) / map.bitsPerChar));
        return first > last ? [] : [{ start: map.positions[first], end: map.positions[last] + 1 }];
    });

    const decodedHighlights = computed(() => {
        const selection = selectedBytes.value;
        if (selection === undefined || selection.from === "decoded" || view.value !== "text" || prettyShown.value || malformed.value || decodedTruncated.value) {
            return [];
        }
        const start = textOffsetOfByte(bytes.value, charset.value, selection.start);
        return start === undefined ? [] : [{ start, end: textOffsetOfByte(bytes.value, charset.value, selection.end) }];
    });

    // The bytes { start, end } to highlight in the hex view: those that are selected elsewhere
    const highlightedBytes = computed(() => selectedBytes.value?.from === "decoded" ? undefined : selectedBytes.value);

    return {
        options, format, source, encodedText, encodedShown, encodedTruncated, bytes, reading, encodeFailure, detected, converted, steps, notice,
        failure, pending, type, findings, language, view, availableViews, charset, charsetChoice, pretty, decodedShown, decodedTruncated,
        malformed, prettyShown, mixedLineEndings, decodedProblems, hexTyped, canEditDecoded, files, filesPane, selectedFile, panel, jwt, dataFileName,
        encodedFileName, encodedHighlights, decodedHighlights, highlightedBytes,
        call, editEncoded, editDecoded, editHex, leaveHex, loadData, loadDecodedText, loadFiles, selectFile, encodeFile, clear, setFormat, setOption,
        rereadConverted, showView, setCharset, setPretty, decompressData, decodeAgain, stepBack, selectEncoded, selectDecoded, selectDecodedBytes, selectBytes,
    };
}
