<!--
The Base64 page: two editors that show the same data, as text in a format on the left and as what it is on the right. Typing in
one updates the other. Everything is done in the page: see base64/ for the formats, and base64/session.js for what the page
holds and what happens to it. This component is what the reader sees and touches: the editors, files, the clipboard.
-->

<template>
    <div class="base64">
        <p v-if="failure" class="failure">This page hit a bug, and may not show what it should: {{ failure }}</p>
        <div class="panes">
            <section class="pane" :class="{ dropping: dropPane === 'encoded' }" aria-label="Encoded" @dragover.capture="onDragOver('encoded', $event)" @dragleave="onDragLeave" @drop.capture="onDrop('encoded', $event)">
                <header class="pane-header">
                    <select class="field" :value="options.id" aria-label="Format" @change="setFormat($event.target.value)">
                        <optgroup v-for="[group, formats] in FORMAT_GROUPS" :key="group" :label="group">
                            <option v-for="candidate in formats" :key="candidate.id" :value="candidate.id">{{ candidate.name }}</option>
                        </optgroup>
                    </select>
                    <PopoverButton label="Options">
                        <div class="options">
                            <label v-if="format.has.includes('padding')" class="check"><input type="checkbox" :checked="options.padding" @change="setOption('padding', $event.target.checked)"> Padding with <code>=</code></label>
                            <label v-if="format.has.includes('wrap')">
                                Lines of
                                <select class="field" :value="wrapChoice" @change="chooseWrap($event.target.value)">
                                    <option value="0">any length (one line)</option>
                                    <option value="64">64 characters</option>
                                    <option value="76">76 characters</option>
                                    <option value="custom">another length</option>
                                </select>
                                <input v-if="wrapChoice === 'custom'" class="field number" type="number" min="1" step="1" :value="options.wrap" aria-label="Characters per line" @change="setCustomWrap($event.target)">
                            </label>
                            <label v-if="format.has.includes('label')">
                                {{ format.family === "uuencode" ? "File name" : "Label" }}
                                <input class="field" type="text" :value="options.label" :placeholder="format.armor === 'pem' ? 'CERTIFICATE (none: no BEGIN line)' : ''" spellcheck="false" @change="setLabel($event.target)">
                            </label>
                            <label v-if="!isMultiline(format)" class="check" title="Each line of one pane is a line of the other"><input type="checkbox" :checked="options.perLine" @change="setOption('perLine', $event.target.checked)"> Each line by itself</label>
                            <label class="check" title="Without it, the page reads through spaces, quotes, a data: prefix, percent-encoding and the like, and says so"><input type="checkbox" :checked="options.strict" @change="setOption('strict', $event.target.checked)"> Strict: only what the format allows</label>
                        </div>
                    </PopoverButton>
                    <span v-if="format.hint" class="hint">{{ format.hint }}</span>
                    <span v-if="pending > 0" class="working">Working…</span>
                </header>
                <div class="pane-body" @paste.capture="onPaste('encoded', $event)">
                    <VsCode
                        ref="encodedEditor"
                        class="pane-editor"
                        :model-value="encodedShown"
                        :placeholder="`Paste ${format.family === 'base64' ? 'Base64 or a JWT' : format.name} here, or drop a file of it`"
                        :autofocus="autofocus"
                        :read-only="encodedTruncated"
                        keep-line-endings
                        :markers="encodedMarkers"
                        :highlights="encodedDecorations"
                        @update:model-value="editEncoded"
                        @selection="selectEncoded"
                    />
                </div>
                <div class="status">
                    <span v-if="encodedText !== ''">{{ encodedStats }}</span>
                    <span v-if="encodedTruncated" class="warning">Only the first {{ TEXT_LIMIT.toLocaleString("en-US") }} characters are shown, and can't be edited here</span>
                    <span v-if="encodeFailure" class="error">Not encoded: {{ encodeFailure }}</span>
                    <button v-else-if="encodedProblem" type="button" class="problem" :class="encodedProblem.severity" title="Show it in the text" @click="encodedEditor.reveal(encodedProblem.start, encodedProblem.end)">{{ encodedProblem.text }}</button>
                    <span v-else-if="source === 'encoded' && encodedText !== ''" class="good">Valid {{ formatTitle(format) }}</span>
                </div>
                <footer class="actions">
                    <button type="button" class="btn" :disabled="encodedText === ''" @click="copy('encoded', encodedText)"><CopyLabel :done="copied === 'encoded'">Copy</CopyLabel></button>
                    <PopoverButton :disabled="bytes.length === 0" opens-up>
                        <template #label><CopyLabel :done="copied === 'as'">Copy as</CopyLabel></template>
                        <template #default="{ close }">
                            <div class="menu">
                                <button v-for="wrapper in wrappers" :key="wrapper.id" type="button" @click="copyAs(wrapper); close()">{{ wrapper.name }}</button>
                            </div>
                        </template>
                    </PopoverButton>
                    <button type="button" class="btn" :disabled="encodedText === ''" :title="encodedFileName" @click="save(encodedFileName, [encodedText], 'text/plain')">Download</button>
                    <button type="button" class="btn" @click="pasteInto('encoded')">Paste</button>
                    <button type="button" class="btn" @click="encodedFiles.click()">Open file</button>
                    <button type="button" class="btn" :disabled="encodedText === '' && bytes.length === 0" @click="clear">Clear</button>
                    <button type="button" class="btn" :aria-pressed="panel === 'code'" title="Code that does the same" @click="togglePanel('code')">Code</button>
                    <input ref="encodedFiles" type="file" multiple hidden @change="onFilesPicked('encoded', $event.target)">
                </footer>
            </section>

            <section class="pane" :class="{ dropping: dropPane === 'decoded' }" aria-label="Decoded" @dragover.capture="onDragOver('decoded', $event)" @dragleave="onDragLeave" @drop.capture="onDrop('decoded', $event)">
                <header class="pane-header">
                    <div class="tabs" role="tablist">
                        <button v-for="candidate in availableViews" :key="candidate.id" type="button" role="tab" class="tab" :aria-selected="candidate.id === view" @click="showView(candidate.id)">{{ candidate.name }}</button>
                    </div>
                    <span class="spacer"></span>
                    <label v-if="view === 'text' && prettyLanguage" class="check"><input type="checkbox" :checked="pretty" @change="setPretty($event.target.checked)"> Pretty-print</label>
                    <select v-if="view === 'text'" v-model="decodedEol" class="field" :disabled="!canEditDecoded" aria-label="Line endings" title="The line endings of the text">
                        <option value="&#10;">LF</option>
                        <option value="&#13;&#10;">CRLF</option>
                    </select>
                    <select v-if="view === 'text'" class="field" :value="charsetChoice" aria-label="Character encoding" @change="chooseCharset($event.target)">
                        <option value="auto">Auto: {{ charsetName }}</option>
                        <option v-for="candidate in CHARSETS" :key="candidate.id" :value="candidate.id">{{ candidate.name }}</option>
                    </select>
                </header>
                <div class="pane-body" @paste.capture="onPaste('decoded', $event)">
                    <!-- Kept when another view is shown: an editor takes time to make -->
                    <VsCode
                        v-show="view === 'text'"
                        ref="decodedEditor"
                        class="pane-editor"
                        v-model:eol="decodedEol"
                        :model-value="decodedShown"
                        :language="language"
                        placeholder="Type text here, or drop any file, to encode it"
                        :read-only="!canEditDecoded"
                        keep-line-endings
                        :markers="view === 'text' ? decodedProblems : []"
                        :highlights="decodedHighlights"
                        @update:model-value="editDecoded"
                        @selection="selectDecoded"
                    />
                    <HexView v-if="view === 'hex'" ref="hexView" class="pane-editor" :bytes="bytes" :limit="HEX_LIMIT" :typed="hexTyped" :read-only="!canEditDecoded" :highlight="highlightedBytes" @update:typed="editHex" @select="selectDecodedBytes" @blur="leaveHex"/>
                    <DataPreview v-else-if="view === 'preview'" class="pane-editor" :bytes="bytes" :type="type"/>
                    <DataInfo v-else-if="view === 'info'" class="pane-editor" :bytes="bytes" :type="type" :encoded-length="encodedText.length" :format-name="formatTitle(format)" :hash="data => call('hashes', data)"/>
                    <FileList v-else-if="view === 'files'" class="pane-editor" :files="files" :selected="selectedFile" :encodes="filesPane === 'decoded'" :format-name="formatTitle(format)" @select="selectFile" @copy="copyFile" @download="downloadFile" @zip="zipFiles"/>
                </div>
                <div class="status">
                    <span>{{ decodedStats }}</span>
                    <button v-if="decodedProblems.length > 0" type="button" class="problem error" title="Show it in the text" @click="(view === 'hex' ? hexView : decodedEditor).reveal(decodedProblems[0].start, decodedProblems[0].end)">{{ decodedProblems[0].message }}{{ decodedProblems.length > 1 ? `, and ${plural(decodedProblems.length - 1, "more problem")}` : "" }}</button>
                    <span v-for="warning in decodedWarnings" :key="warning" class="warning">{{ warning }}</span>
                </div>
                <footer class="actions">
                    <button v-if="view === 'text' || view === 'hex'" type="button" class="btn" :disabled="bytes.length === 0" @click="copy('decoded', decodedCopyText())"><CopyLabel :done="copied === 'decoded'">Copy</CopyLabel></button>
                    <button v-else-if="view === 'preview' && type.mime === 'image/png'" type="button" class="btn" @click="copyImage"><CopyLabel :done="copied === 'decoded'">Copy image</CopyLabel></button>
                    <button type="button" class="btn" :disabled="bytes.length === 0" :title="dataFileName" @click="save(dataFileName, [bytes], type.mime)">Download</button>
                    <button type="button" class="btn" @click="pasteInto('decoded')">Paste</button>
                    <button type="button" class="btn" @click="decodedFiles.click()">Open file</button>
                    <button type="button" class="btn" :disabled="encodedText === '' && bytes.length === 0" @click="clear">Clear</button>
                    <input ref="decodedFiles" type="file" multiple hidden @change="onFilesPicked('decoded', $event.target)">
                </footer>
            </section>
        </div>

        <div class="insights">
            <div v-for="insight in insights" :key="insight.text" class="chip" :class="insight.tone" :title="insight.title">
                <span>{{ insight.text }}</span>
                <button v-for="action in insight.actions" :key="action.label" type="button" class="btn" @click="action.run">{{ action.label }}</button>
            </div>
        </div>

        <section v-if="shownPanel" class="panel" :aria-label="shownPanel.title">
            <header class="panel-header">
                <strong>{{ shownPanel.title }}</strong>
                <button type="button" class="btn" @click="panel = undefined">Close</button>
            </header>
            <JwtPanel v-if="panel === 'jwt'" :jwt="jwt"/>
            <DerPanel v-else-if="panel === 'der'" :bytes="bytes" @select="selectBytes"/>
            <SnippetsPanel v-else :options="options"/>
        </section>
    </div>
</template>

<script setup>

import { computed, onBeforeUnmount, ref, useTemplateRef } from 'vue';
import { formatSize, plural, utf8Bytes } from '../base64/bytes.js';
import { CHARSETS, decodeText } from '../base64/charsets.js';
import { FORMATS, formatTitle, isMultiline } from '../base64/formats.js';
import { formatHexDump } from '../base64/hexdump.js';
import { COMPRESSIONS } from '../base64/inspect.js';
import { claimDate, relativeTime } from '../base64/time.js';
import { wrappersFor } from '../base64/wrappers.js';
import CopyLabel from './base64/CopyLabel.vue';
import DataInfo from './base64/DataInfo.vue';
import DataPreview from './base64/DataPreview.vue';
import DerPanel from './base64/DerPanel.vue';
import FileList from './base64/FileList.vue';
import HexView from './base64/HexView.vue';
import JwtPanel from './base64/JwtPanel.vue';
import PopoverButton from './base64/PopoverButton.vue';
import SnippetsPanel from './base64/SnippetsPanel.vue';
import { HEX_EDIT_LIMIT, HEX_LIMIT, TEXT_LIMIT, useBase64 } from './base64/session.js';
import VsCode from './VsCode.vue';

// [[group, formats]], in the order of FORMATS
const FORMAT_GROUPS = [];
for (const candidate of FORMATS) {
    if (FORMAT_GROUPS.at(-1)?.[0] !== candidate.group) {
        FORMAT_GROUPS.push([candidate.group, []]);
    }
    FORMAT_GROUPS.at(-1)[1].push(candidate);
}

const PANEL_TITLES = { jwt: "JSON Web Token", der: "Structure", code: "Code for this format" };
// How long a button says "Copied", in ms
const COPIED_TIME = 1500;

const {
    options, format, source, encodedText, encodedShown, encodedTruncated, bytes, reading, encodeFailure, detected, converted, steps, notice,
    failure, pending, type, findings, language, view, availableViews, charset, charsetChoice, pretty, decodedShown, decodedTruncated,
    malformed, prettyShown, mixedLineEndings, decodedProblems, hexTyped, canEditDecoded, files, filesPane, selectedFile, panel, jwt, dataFileName,
    encodedFileName, encodedHighlights, decodedHighlights, highlightedBytes,
    call, editEncoded, editDecoded, editHex, leaveHex, loadDecodedText, loadFiles, selectFile, encodeFile, clear, setFormat, setOption,
    rereadConverted, showView, setCharset, setPretty, decompressData, decodeAgain, stepBack, selectEncoded, selectDecoded, selectDecodedBytes, selectBytes,
} = useBase64();

const encodedEditor = useTemplateRef("encodedEditor");
const decodedEditor = useTemplateRef("decodedEditor");
const hexView = useTemplateRef("hexView");
const encodedFiles = useTemplateRef("encodedFiles");
const decodedFiles = useTemplateRef("decodedFiles");
// Not where the keyboard is on the screen, which focusing an editor opens
const autofocus = typeof matchMedia === "function" && matchMedia("(pointer: fine)").matches;

// --- The options

// The reader chose to give a length that isn't in the list, which may still be one of those of the list
const customWrap = ref(false);
const wrapChoice = computed(() => customWrap.value || ![0, 64, 76].includes(options.wrap) ? "custom" : String(options.wrap));

function chooseWrap(choice) {
    customWrap.value = choice === "custom";
    if (choice !== "custom") {
        setOption("wrap", Number(choice));
    } else if (options.wrap === 0) {
        setOption("wrap", 80);
    }
}

function setCustomWrap(input) {
    const wrap = Math.floor(Number(input.value));
    if (wrap >= 1) {
        setOption("wrap", wrap);
    }
    // What the option is, if the field had something else
    input.value = options.wrap;
}

function setLabel(input) {
    // The label is between dashes on its line, and the file name of uuencode ends its line
    setOption("label", input.value.replace(format.value.family === "uuencode" ? /[\r\n]/g : /[-\r\n]/g, "").trim());
    input.value = options.label;
}

function chooseCharset(select) {
    setCharset(select.value);
    // The choice may have been refused
    select.value = charsetChoice.value;
}

// The line endings of the text of the decoded pane, "\n" or "\r\n": those of the data, and of the lines that are typed
const decodedEol = ref("\n");
const charsetName = computed(() => CHARSETS.find(({ id }) => id === charset.value).name);
const prettyLanguage = computed(() => ["json", "xml", "html"].includes(language.value));

// --- What the editors show besides the text

// "line 3, column 5" of an offset in a text, or "character 5" if the text is one line
function place(text, offset) {
    let line = 1;
    let lineStart = 0;
    for (let lineBreak = text.indexOf("\n"); lineBreak >= 0 && lineBreak < offset; lineBreak = text.indexOf("\n", lineBreak + 1)) {
        line++;
        lineStart = lineBreak + 1;
    }
    return text.includes("\n") ? `line ${line}, column ${offset - lineStart + 1}` : `character ${offset + 1}`;
}

// The problems that are in what the editor shows of the text
const encodedMarkers = computed(() => reading.value.problems
    .filter(problem => problem.start < encodedShown.value.length || encodedShown.value.length === encodedText.value.length)
    .map(problem => ({ ...problem, end: Math.min(problem.end, encodedShown.value.length) })));

// The problem that the status says: the first error, or the first warning if there is none
const encodedProblem = computed(() => {
    const { problems, errorCount, warningCount } = reading.value;
    const problem = problems.find(({ severity }) => severity === "error") ?? problems[0];
    if (problem === undefined) {
        return undefined;
    }
    const others = errorCount + warningCount - 1;
    return { ...problem, text: `${problem.message} (${place(encodedText.value, problem.start)})${others > 0 ? `, and ${plural(others, "more problem")}` : ""}` };
});

// The parts of a token each have their colour, as they do where tokens are usually read
const encodedDecorations = computed(() => [
    ...(jwt.value?.parts ?? []).map((part, index) => ({ start: part.start, end: part.start + part.text.length, className: `base64-jwt-part-${index}` })),
    ...encodedHighlights.value,
]);

const encodedStats = computed(() => {
    const characters = plural(encodedText.value.length, "character");
    if (bytes.value.length === 0 || encodeFailure.value !== undefined) {
        return characters;
    }
    const percent = Math.round((encodedText.value.length / bytes.value.length - 1) * 100);
    return `${characters} for ${plural(bytes.value.length, "byte")} (${percent < 0 ? "−" : "+"}${Math.abs(percent)}%)`;
});

const decodedStats = computed(() => {
    const parts = [bytes.value.length < 1000 ? plural(bytes.value.length, "byte") : `${plural(bytes.value.length, "byte")} (${formatSize(bytes.value.length)})`];
    if (bytes.value.length > 0) {
        // A structure that the page reads is more than the binary data that its bytes look like
        parts.push(findings.value.der?.kind ?? type.value.name);
    }
    return parts.join(" · ");
});

const decodedWarnings = computed(() => {
    const warnings = [];
    if (view.value === "text" || view.value === "hex") {
        if (decodedTruncated.value) {
            warnings.push(`Only the first ${formatSize(view.value === "hex" ? HEX_LIMIT : TEXT_LIMIT)} are shown, and can't be edited here`);
        } else if (!canEditDecoded.value) {
            warnings.push(view.value === "hex" ? `More than ${formatSize(HEX_EDIT_LIMIT)} can't be edited as hex here` : `${charsetName.value} can be read here, but not written: the text can't be edited`);
        }
    }
    if (view.value === "text") {
        if (malformed.value) {
            warnings.push(`Not all of it is ${charsetName.value} text: "�" is where it isn't`);
        }
        if (prettyShown.value) {
            warnings.push("Shown with other spaces than it has: editing it makes them the data's");
        }
        if (mixedLineEndings.value) {
            warnings.push("Line endings of several kinds: editing the text makes them all the same");
        }
    }
    return warnings;
});

// --- What the page found, and what it offers to do

function togglePanel(id) {
    panel.value = panel.value === id ? undefined : id;
}

const shownPanel = computed(() => {
    // A panel is about what the panes have, which may not be there any more
    const shown = panel.value === "jwt" ? jwt.value !== undefined : panel.value === "der" ? findings.value.der !== undefined : panel.value === "code";
    return shown ? { title: PANEL_TITLES[panel.value] } : undefined;
});

// "expired 3 days ago": what the dates of a token say of it now
function tokenValidity(payload) {
    const now = new Date();
    const notBefore = claimDate(payload?.nbf);
    const expires = claimDate(payload?.exp);
    if (notBefore !== undefined && notBefore > now) {
        return { tone: "warning", text: `not valid yet: starts ${relativeTime(notBefore, now)}` };
    }
    if (expires === undefined) {
        return { text: "no expiry" };
    }
    return expires <= now ? { tone: "error", text: `expired ${relativeTime(expires, now)}` } : { tone: "good", text: `expires ${relativeTime(expires, now)}` };
}

// [{ text, tone, title, actions: [{ label, run }] }]: the line under the panes
const insights = computed(() => {
    const list = [];
    const { facts, notes, problems } = reading.value;
    const inspect = id => ({ label: panel.value === id ? "Close" : "Inspect", run: () => togglePanel(id) });
    if (steps.value.length > 0) {
        list.push({ text: `Opened from ${steps.value.at(-1).label}`, actions: [{ label: "Back", run: stepBack }] });
    }
    if (notice.value !== undefined) {
        list.push({ tone: "warning", text: notice.value });
    }
    if (detected.value.length > 0) {
        list.push({ text: `Detected: ${detected.value.join(", ")}`, title: "What the text shows it is, which the options now say" });
    }
    if (converted.value !== undefined) {
        list.push({ text: `Converted from ${converted.value.format}`, actions: [{ label: `Read the text as ${formatTitle(format.value)} instead`, run: rereadConverted }] });
    }
    if (problems.some(({ code }) => code === "missing-padding")) {
        list.push({ tone: "error", text: "The padding is missing", actions: [{ label: "Read without padding", run: () => setOption("padding", false) }] });
    }
    if (notes.length > 0) {
        list.push({ text: `Read through: ${notes.join("; ")}`, title: "What is not the format itself, and was read anyway. Strict refuses it." });
    }
    if (facts.dataUri) {
        list.push({ text: `Data URI of ${[facts.dataUri.mime, ...facts.dataUri.parameters].join("; ")}` });
    }
    if (facts.basicAuth) {
        const credentials = decodeText(bytes.value, "utf-8").text;
        const colon = credentials.indexOf(":");
        list.push(colon < 0
            ? { tone: "warning", text: "HTTP Basic authentication, but without the \":\" between user and password" }
            : { text: `HTTP Basic authentication: user "${credentials.slice(0, colon)}", password "${credentials.slice(colon + 1)}"` });
    }
    if (facts.armor) {
        const headers = facts.armor.headers ? ` (${facts.armor.headers.join("; ")})` : "";
        list.push({ text: `${facts.armor.openpgp ? "OpenPGP armor" : "PEM block"}: ${facts.armor.label}${headers}${facts.armor.checksum && reading.value.errorCount === 0 ? ", checksum correct" : ""}` });
    }
    if (facts.fileName !== undefined) {
        list.push({ text: `uuencode of the file "${facts.fileName}"` });
    }
    if (jwt.value !== undefined) {
        const validity = jwt.value.kind === "JWE" ? { text: `encrypted with ${jwt.value.header.enc}` } : tokenValidity(jwt.value.payload);
        list.push({ tone: validity.tone, text: `JSON Web Token, ${jwt.value.header.alg === "none" ? "not signed" : jwt.value.header.alg}, ${validity.text}`, actions: [inspect("jwt")] });
    }
    if (findings.value.compression !== undefined) {
        const name = COMPRESSIONS[findings.value.compression];
        list.push({ text: findings.value.compression === "deflate-raw" ? "The data decompresses as raw deflate" : `The data is ${name} compressed`, actions: [{ label: "Decompress", run: decompressData }] });
    }
    if (findings.value.nested) {
        list.push({ text: "The data is Base64 text itself", actions: [{ label: "Decode again", run: decodeAgain }] });
    }
    if (findings.value.der !== undefined) {
        const { kind, certificate } = findings.value.der;
        const expired = certificate?.notAfter !== undefined && certificate.notAfter <= new Date();
        list.push({
            tone: expired ? "error" : undefined,
            text: certificate ? `${kind} of ${certificate.subject}${certificate.notAfter ? `, ${expired ? "expired" : "expires"} ${relativeTime(certificate.notAfter)}` : ""}` : kind,
            actions: [inspect("der")],
        });
    }
    return list;
});

const wrappers = computed(() => wrappersFor(type.value));

// --- The clipboard

// What was just copied: "encoded", "decoded" or "as", for its button to say so
const copied = ref(undefined);
let copiedTimer;
onBeforeUnmount(() => clearTimeout(copiedTimer));

// `text` is a string, or a promise of one that is being made: the clipboard is asked for at once, while the click allows it
async function copy(what, text) {
    if (typeof text === "string") {
        await navigator.clipboard.writeText(text);
    } else {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then(value => new Blob([value], { type: "text/plain" })) })]);
    }
    showCopied(what);
}

function showCopied(what) {
    copied.value = what;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
        copied.value = undefined;
    }, COPIED_TIME);
}

// All of the decoded pane, which may only show the start of it: the text, or the whole dump, whose columns are each selected
// and copied by themselves in the view
function decodedCopyText() {
    if (view.value === "hex") {
        return formatHexDump(bytes.value);
    }
    return decodedTruncated.value ? decodeText(bytes.value, charset.value).text : decodedShown.value;
}

async function copyImage() {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([bytes.value], { type: "image/png" }) })]);
    showCopied("decoded");
}

// The data inside what uses it: a "data:" URI, an HTML tag...
function copyAs(wrapper) {
    const label = format.value.armor !== undefined && options.label !== "" ? options.label : findings.value.der?.label ?? "DATA";
    const data = { text: encodedText.value, type: type.value, name: dataFileName.value, label };
    return copy("as", call("standardBase64", bytes.value).then(base64 => wrapper.make({ ...data, base64 })));
}

function copyFile(file, done) {
    return copy(undefined, encodeFile(file)).then(done);
}

// The Paste buttons, for those who have no keyboard shortcut for it: the browser asks whether the page may read the clipboard
async function pasteInto(pane) {
    notice.value = undefined;
    let text;
    let image;
    try {
        if (navigator.clipboard.read !== undefined) {
            for (const item of await navigator.clipboard.read()) {
                const imageType = item.types.find(itemType => itemType.startsWith("image/"));
                if (item.types.includes("text/plain")) {
                    text = await (await item.getType("text/plain")).text();
                } else if (imageType !== undefined) {
                    image = await item.getType(imageType);
                }
            }
        } else {
            text = await navigator.clipboard.readText();
        }
    } catch (error) {
        // What browsers throw when the reader refuses, and when the clipboard has nothing that a page can read
        if (!["NotAllowedError", "NotFoundError", "DataError"].includes(error.name)) {
            throw error;
        }
        notice.value = error.name === "NotAllowedError" ? "The browser didn't let the page read the clipboard: paste in the pane itself" : "The clipboard has nothing to paste";
        return;
    }
    if (text !== undefined) {
        await (pane === "encoded" ? editEncoded(text) : loadDecodedText(text));
    } else if (image !== undefined) {
        await loadFiles(pane, [{ name: `clipboard.${image.type.slice("image/".length)}`, bytes: new Uint8Array(await image.arrayBuffer()) }]);
    } else {
        notice.value = "The clipboard has nothing to paste";
    }
}

// Pasting in a pane: a file or a screenshot is opened, and a text that is more than an editor takes is not given to the
// editor. The rest is the editor's to paste.
function onPaste(pane, event) {
    const { clipboardData } = event;
    const text = clipboardData.getData("text/plain");
    // Text first: what is copied from a spreadsheet or a document is both text and a picture of it
    if (text === "" && clipboardData.files.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        openFiles(pane, clipboardData.files);
    } else if (text.length > TEXT_LIMIT) {
        event.preventDefault();
        event.stopPropagation();
        pane === "encoded" ? editEncoded(text) : loadDecodedText(text);
    }
}

// --- Files

async function openFiles(pane, fileList) {
    const entries = await Promise.all(Array.from(fileList, async file => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
    await loadFiles(pane, entries);
}

async function onFilesPicked(pane, input) {
    const picked = Array.from(input.files);
    // The same file can be picked again
    input.value = "";
    await openFiles(pane, picked);
}

// The pane that files are being dragged over
const dropPane = ref(undefined);

function hasFiles(event) {
    return event.dataTransfer.types.includes("Files");
}

// Before the editor, which would take the drop as text. Text that is dragged is the editor's.
function onDragOver(pane, event) {
    if (hasFiles(event)) {
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "copy";
        dropPane.value = pane;
    }
}

function onDragLeave(event) {
    // Not when going over what is inside the pane
    if (!event.currentTarget.contains(event.relatedTarget)) {
        dropPane.value = undefined;
    }
}

function onDrop(pane, event) {
    if (hasFiles(event)) {
        event.preventDefault();
        event.stopPropagation();
        dropPane.value = undefined;
        openFiles(pane, event.dataTransfer.files);
    }
}

// How long the browser has to start a download before its data is freed, in ms
const DOWNLOAD_TIME = 60_000;

function save(name, parts, mime) {
    const url = URL.createObjectURL(new Blob(parts, { type: mime }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_TIME);
}

async function downloadFile(file, kind) {
    if (kind === "decoded") {
        save(file.name, [file.bytes], "application/octet-stream");
    } else {
        save(`${file.name}.txt`, [await encodeFile(file)], "text/plain");
    }
}

async function zipFiles(kind) {
    const entries = kind === "decoded"
        ? files.value.map(file => ({ name: file.name, bytes: file.bytes }))
        : await Promise.all(files.value.map(async file => ({ name: `${file.name}.txt`, bytes: utf8Bytes(await encodeFile(file)) })));
    save(kind === "decoded" ? "decoded.zip" : `${format.value.family}.zip`, [await call("zip", entries)], "application/zip");
}

</script>

<style scoped>
.base64 {
    /* Of the editors and of the views that take their place: what is left of the window once the rest of the tool is there */
    --pane-height: clamp(220px, calc(100vh - 600px), 1000px);
    margin: var(--vp-paragraph-gap) 0;
    font-size: 13px;
    line-height: 1.5;
}

.failure {
    margin: 0 0 12px;
    border: 1px solid var(--vp-c-danger-1);
    border-radius: 8px;
    padding: 8px 12px;
    color: var(--vp-c-danger-1);
}

.panes {
    display: grid;
    /* Two halves, whatever is in them */
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 0 12px;
}

/* The colours of VS Code, in its dark theme. The 4 parts of a pane are rows of the grid, so that each is at the same height in
   both panes, whatever each has in its header and under its editor. */
.pane {
    display: grid;
    grid-row: span 4;
    grid-template-rows: subgrid;
    min-width: 0;
    border: 1px solid var(--vp-c-divider);
    border-radius: 8px;
    background-color: #252526;

    &.dropping {
        outline: 2px dashed var(--vp-c-brand-1);
        outline-offset: -2px;
    }
}

.pane-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    min-height: 40px;
    padding: 6px 8px;
}

.pane-header .spacer {
    flex: 1;
}

.hint, .working {
    color: var(--vp-c-text-2);
}

/* Only for work that takes long enough to be waited for */
.working {
    margin-left: auto;
    animation: appear 0s 0.3s both;
}

@keyframes appear {
    from {
        visibility: hidden;
    }
}

.field {
    max-width: 100%;
    border: 1px solid var(--vp-c-divider);
    border-radius: 5px;
    padding: 1px 6px;
    background-color: #3c3c3c;
    font-size: 13px;

    &:focus {
        border-color: var(--vp-c-brand-1);
    }
}

/* With its arrow, which the theme removes */
select.field {
    appearance: auto;
    padding: 2px 4px;
}

.field.number {
    width: 5em;
}

.check {
    display: flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
}

.options {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 4px 6px;
}

.options label:not(.check) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}

.menu {
    display: flex;
    flex-direction: column;
}

.menu button {
    border-radius: 4px;
    padding: 2px 10px;
    text-align: left;

    &:hover {
        background-color: #094771;
    }
}

.tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
}

.tab {
    border-radius: 5px;
    padding: 1px 10px;
    color: var(--vp-c-text-2);

    &:hover {
        color: var(--vp-c-text-1);
    }

    &[aria-selected="true"] {
        background-color: #1e1e1e;
        color: var(--vp-c-text-1);
    }
}

/* The editor, and the views that take its place. Over the height that the editor has when it is elsewhere. */
.pane-body {
    /* Not the width of what is in it: an editor is as wide as it was made, until it is laid out again */
    min-width: 0;
    overflow: hidden;
}

.pane-body > .pane-editor {
    height: var(--pane-height);
    resize: none;
}

.status {
    display: flex;
    flex-wrap: wrap;
    align-content: start;
    gap: 2px 14px;
    /* Two lines, so that a problem that comes and goes while typing doesn't move what is under */
    min-height: 46px;
    padding: 4px 10px 0;
    color: var(--vp-c-text-2);
}

.status .problem {
    text-align: left;

    &:hover {
        text-decoration: underline;
    }
}

.error {
    color: var(--vp-c-danger-1);
}

.warning {
    color: var(--vp-c-warning-1);
}

.good {
    color: var(--vp-c-success-1);
}

.actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 6px 8px 8px;
}

.btn[aria-pressed="true"] {
    border-color: var(--vp-c-brand-1);
}

.insights {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    min-height: 30px;
    margin-top: 12px;
}

.chip {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 10px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 6px;
    padding: 3px 10px;
    background-color: var(--vp-c-bg-soft);
    overflow-wrap: anywhere;

    &.error, &.warning, &.good {
        border-color: currentColor;
    }
}

/* Of the colour of the text, not of the chip */
.chip .btn {
    color: var(--vp-c-text-1);
}

.panel {
    margin-top: 12px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 8px;
    padding: 10px 16px 14px;
    background-color: #252526;
}

.panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 10px;
    font-size: 14px;
}

.panel-header .btn {
    font-size: 13px;
}

/* One pane above the other, each a part of the window */
@media (max-width: 860px) {
    .base64 {
        --pane-height: clamp(160px, 34vh, 420px);
    }

    .panes {
        grid-template-columns: minmax(0, 1fr);
    }

    .pane + .pane {
        margin-top: 12px;
    }

    .hint {
        display: none;
    }
}
</style>

<style>
/* In the editor's own elements, which a scoped style doesn't reach: the parts of a token */
.base64-jwt-part-0 {
    color: #fb6f92 !important;
}

.base64-jwt-part-1, .base64-jwt-part-3 {
    color: #d7a6ff !important;
}

.base64-jwt-part-2, .base64-jwt-part-4 {
    color: #5ccfe6 !important;
}
</style>
