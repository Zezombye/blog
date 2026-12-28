<!--
A text field that is the editor of VS Code: <VsCode v-model="text" language="json" :schema="schema"/>

Besides the text, a page can give it problems to underline and ranges to highlight, and is told of the selection. All the
places in the text are offsets in the value of v-model, in UTF-16 units.
-->

<template>
    <div class="vscode">
        <div ref="container" class="vscode-editor"></div>
    </div>
</template>

<script setup>

import { onBeforeUnmount, onMounted, toRaw, useTemplateRef, watch } from 'vue';

const props = defineProps({
    // One of the languages that monaco.js registers
    language: {
        type: String,
        default: "plaintext",
    },
    // JSON Schema that the text is validated against and completed from, when the language is json
    schema: {
        type: Object,
        default: undefined,
    },
    placeholder: {
        type: String,
        default: "",
    },
    autofocus: Boolean,
    readOnly: Boolean,
    // The value has the line endings of the text, "\n" or "\r\n", instead of always "\n". Mixed line endings can't be kept: they
    // all become the most frequent one once the text is edited.
    keepLineEndings: Boolean,
    // Problems to underline, with their message when they are hovered: [{ severity: "error" | "warning" | "info", message, start, end }]
    markers: {
        type: Array,
        default: () => [],
    },
    // Ranges to highlight: [{ start, end, className }]. The class is a global one, "vscode-highlight" if none is given.
    highlights: {
        type: Array,
        default: () => [],
    },
});

const emit = defineEmits([
    // The selection changed: { start, end }
    "selection",
]);

// With "\n" line endings, like the value of a textarea, unless keepLineEndings. Only updated for a change made in the editor,
// not to echo a value that the page gave.
const text = defineModel({ type: String, default: "" });
// With keepLineEndings: the line ending of the text, "\n" or "\r\n", which is also the one of the lines that the reader adds,
// and that what is pasted gets. Setting it changes the line endings of the text. A text that the page gives has its own.
const eol = defineModel("eol", { type: String, default: "\n" });

const container = useTemplateRef("container");
// Set once Monaco is loaded
let monaco;
let model;
let instance;
let highlightDecorations;
let unmounted = false;
// The value that the editor shows: the last one that the page gave, or the last one that the editor emitted. What offsets are
// in. The model may differ from it by its line endings, which it has one kind of.
let current = text.value;
// The offset of the start of each line of `current`, made when a place is asked for
let lineStarts;
// The value is being changed for the page, which doesn't need to be told
let applying = false;

onMounted(async () => {
    monaco = await import("./monaco.js");
    if (unmounted) {
        return;
    }
    createModel();
    instance = monaco.editor.create(container.value, {
        model,
        theme: "vs-dark",
        placeholder: props.placeholder,
        readOnly: props.readOnly,
        automaticLayout: true,
        // See overflowWidgets. Fixed, as they are positioned from the page, not from the editor.
        overflowWidgetsDomNode: monaco.overflowWidgets,
        fixedOverflowWidgets: true,
        wordWrap: "on",
        padding: { top: 8, bottom: 8 },
        lineNumbersMinChars: 3,
        scrollBeyondLastLine: false,
        // Scrolls the page once the editor is at its top or bottom
        scrollbar: { alwaysConsumeMouseWheel: false },
        minimap: { enabled: false },
        stickyScroll: { enabled: false },
        renderLineHighlight: "none",
        overviewRulerLanes: 0,
        // The browser's menu, which can paste
        contextmenu: false,
        // Curly quotes, dashes and the like are expected in text
        unicodeHighlight: { ambiguousCharacters: false },
        // URLs are text to edit, not links to follow
        links: false,
        // The text is kept as it is, without asking whether to remove the line separators that are not \n or \r\n
        unusualLineTerminators: "off",
        // What is dropped is the page's to take
        dropIntoEditor: { enabled: false },
        ...languageOptions(),
    });
    highlightDecorations = instance.createDecorationsCollection();
    instance.onDidChangeCursorSelection(({ selection }) => {
        emit("selection", { start: offsetAt(selection.startLineNumber, selection.startColumn), end: offsetAt(selection.endLineNumber, selection.endColumn) });
    });
    showMarkers();
    showHighlights();
    if (props.autofocus) {
        instance.focus();
    }
});

onBeforeUnmount(() => {
    unmounted = true;
    if (instance !== undefined) {
        instance.dispose();
        model.dispose();
    }
});

// Plain text is not code: the editor completes, closes and colours nothing in it, as a text field doesn't
function isCode() {
    return props.language !== "plaintext";
}

// Only options that an editor has for itself: some are for all the editors of the page, whatever editor they are given to
function languageOptions() {
    return {
        quickSuggestions: isCode(),
        autoClosingBrackets: isCode() ? "languageDefined" : "never",
        autoClosingQuotes: isCode() ? "languageDefined" : "never",
        autoSurround: isCode() ? "languageDefined" : "never",
        matchBrackets: isCode() ? "always" : "never",
    };
}

// The colours of brackets, which are red when they are not closed, are of the model
function colorBrackets() {
    model.updateOptions({ bracketColorizationOptions: { enabled: isCode(), independentColorPoolPerBracketType: false } });
}

function createModel() {
    // The schema is sent to a worker, which a reactive object can't be
    model = monaco.createModel(current, props.language, toRaw(props.schema));
    colorBrackets();
    if (props.keepLineEndings) {
        // Of the text if it has lines, and otherwise the one that is asked for: not the one of the reader's system, which a model has
        // when its text doesn't say
        model.setEOL(sequenceOf(dominantEol(current) ?? eol.value));
        eol.value = model.getEOL();
    }
    model.onDidChangeContent(() => {
        if (!applying) {
            current = getText();
            lineStarts = undefined;
            text.value = current;
        }
        if (props.keepLineEndings) {
            eol.value = model.getEOL();
        }
    });
}

function sequenceOf(lineEnding) {
    return lineEnding === "\r\n" ? monaco.editor.EndOfLineSequence.CRLF : monaco.editor.EndOfLineSequence.LF;
}

// A byte order mark that starts the text is part of the value, although the model keeps it apart from its text
function getText() {
    return model.getValue(props.keepLineEndings ? monaco.editor.EndOfLinePreference.TextDefined : monaco.editor.EndOfLinePreference.LF, true);
}

function hasBom(value) {
    return value.charCodeAt(0) === 0xFEFF;
}

// The line endings that a text mostly has, or undefined if it is one line
function dominantEol(value) {
    const lineFeeds = value.split("\n").length - 1;
    const windows = value.split("\r\n").length - 1;
    return lineFeeds === 0 ? undefined : windows * 2 > lineFeeds ? "\r\n" : "\n";
}

// The line and the column of an offset in the value. A line break is \r\n, \n or \r, as it is for the model: lines and columns
// are the same in both, whatever the line endings of each.
function positionAt(offset) {
    if (lineStarts === undefined) {
        // The first line of the model starts after the byte order mark
        lineStarts = [hasBom(current) ? 1 : 0];
        for (const lineBreak of current.matchAll(/\r\n|\n|\r/g)) {
            lineStarts.push(lineBreak.index + lineBreak[0].length);
        }
    }
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
        const middle = low + high + 1 >> 1;
        if (lineStarts[middle] <= offset) {
            low = middle;
        } else {
            high = middle - 1;
        }
    }
    return { lineNumber: low + 1, column: Math.max(1, offset - lineStarts[low] + 1) };
}

function offsetAt(lineNumber, column) {
    positionAt(0);
    return (lineStarts[lineNumber - 1] ?? current.length) + column - 1;
}

function rangeOf({ start, end }) {
    const from = positionAt(start);
    const to = positionAt(end);
    return { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column };
}

function showMarkers() {
    const severities = { error: monaco.MarkerSeverity.Error, warning: monaco.MarkerSeverity.Warning, info: monaco.MarkerSeverity.Info };
    monaco.editor.setModelMarkers(model, "vscode-component", props.markers.map(marker => ({ ...rangeOf(marker), severity: severities[marker.severity], message: marker.message })));
}

function showHighlights() {
    highlightDecorations.set(props.highlights.map(highlight => ({ range: rangeOf(highlight), options: { inlineClassName: highlight.className ?? "vscode-highlight" } })));
}

// A value that the page gives is an edit like the others, which Ctrl+Z undoes: of what differs only, so that the editor keeps
// its place, and that a value which follows something else at each keystroke costs little
watch(text, value => {
    if (instance === undefined || value === current) {
        return;
    }
    applying = true;
    if (hasBom(value) !== hasBom(getText())) {
        // The model only takes or drops a byte order mark with a whole text
        model.setValue(value);
    } else {
        model.pushStackElement();
        const lineEnding = props.keepLineEndings ? dominantEol(value) ?? model.getEOL() : model.getEOL();
        if (lineEnding !== model.getEOL()) {
            model.pushEOL(sequenceOf(lineEnding));
        }
        const previous = model.getValue();
        const next = value.slice(hasBom(value) ? 1 : 0).replace(/\r\n|\r|\n/g, lineEnding);
        let prefix = 0;
        const limit = Math.min(previous.length, next.length);
        while (prefix < limit && previous.charCodeAt(prefix) === next.charCodeAt(prefix)) {
            prefix++;
        }
        let suffix = 0;
        while (suffix < limit - prefix && previous.charCodeAt(previous.length - 1 - suffix) === next.charCodeAt(next.length - 1 - suffix)) {
            suffix++;
        }
        // Not between the two halves of a line ending or of a character
        while (prefix > 0 && /[\r\uD800-\uDBFF]/.test(previous[prefix - 1])) {
            prefix--;
        }
        while (suffix > 0 && /[\n\uDC00-\uDFFF]/.test(previous[previous.length - suffix])) {
            suffix--;
        }
        if (prefix + suffix < previous.length || prefix + suffix < next.length) {
            const from = model.getPositionAt(prefix);
            const to = model.getPositionAt(previous.length - suffix);
            // On the model: an editor refuses the edits of a text that is read-only, which is only so for the reader
            model.pushEditOperations(null, [{ range: { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column }, text: next.slice(prefix, next.length - suffix) }], () => null);
        }
        model.pushStackElement();
    }
    applying = false;
    current = value;
    lineStarts = undefined;
    // The places of the markers and of the highlights are in the new value
    showMarkers();
    showHighlights();
});
watch(eol, value => {
    if (instance !== undefined && props.keepLineEndings && value !== model.getEOL()) {
        // An edit of the text, which the page is told of as it is of the others
        model.pushEOL(sequenceOf(value));
    }
});
watch(() => props.language, language => {
    if (instance !== undefined) {
        monaco.editor.setModelLanguage(model, language);
        instance.updateOptions(languageOptions());
        colorBrackets();
    }
});
watch(() => props.schema, () => {
    if (instance !== undefined) {
        // A model keeps the schema that it was made with: the editor gets another model, with the same text and nothing to undo
        const previous = model;
        createModel();
        instance.setModel(model);
        previous.dispose();
        showMarkers();
        showHighlights();
    }
});
watch(() => props.placeholder, placeholder => instance?.updateOptions({ placeholder }));
watch(() => props.readOnly, readOnly => instance?.updateOptions({ readOnly }));
watch(() => props.markers, () => {
    if (instance !== undefined) {
        showMarkers();
    }
});
watch(() => props.highlights, () => {
    if (instance !== undefined) {
        showHighlights();
    }
});

defineExpose({
    focus: () => instance?.focus(),
    // Selects a range of the text, and scrolls to it
    reveal(start, end) {
        if (instance !== undefined) {
            const range = rangeOf({ start, end });
            instance.setSelection(range);
            instance.revealRangeInCenterIfOutsideViewport(range);
            instance.focus();
        }
    },
});

</script>

<style scoped>
.vscode {
    height: 21em;
    /* Left of the line numbers, which the editor puts against its edge, and has no option to move */
    padding-left: 8px;
    /* Of the vs-dark theme: for the padding, and until the editor is loaded */
    background-color: #1e1e1e;
    /* Like a textarea, which needs the overflow to be hidden */
    resize: vertical;
    overflow: hidden;
}

.vscode-editor {
    height: 100%;
}
</style>

<style>
/* The editor's own elements, which a scoped style doesn't reach */
.vscode-highlight {
    background-color: rgba(255, 213, 79, 0.32);
}
</style>
