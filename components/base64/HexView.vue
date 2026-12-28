<!--
The data of the Base64 page as a hex dump, in three columns that are apart: the offsets, the hex and the characters. Each of the
last two is selected and copied by itself, and what is selected in one is highlighted in the other.

The hex can be typed in, in any of the ways that hex is written, unless the view is read-only: it is then a text field, which is
laid out as the dump again once it is left. A text field costs much more than text to lay out, which is why a long dump is
read-only.
-->

<template>
    <div ref="root" class="hex-view" data-active="hex" :style="{ '--line': `${LINE_HEIGHT}px`, '--lines': lineCount, '--block-lines': BLOCK_LINES }" @click="onClick" @focusout="onFocusOut">
        <div class="columns">
            <div class="offsets" aria-hidden="true">
                <div v-for="(block, index) in blocks.offsets" :key="index" class="block" :style="blockStyle(index)">{{ block }}</div>
            </div>
            <div class="column hex" @pointerdown="activate('hex')" @focusin="activate('hex')">
                <div v-for="(box, index) in hexBoxes" :key="index" class="box" :style="box"></div>
                <textarea
                    v-if="isField"
                    ref="hexField"
                    :class="{ typed: typed !== undefined }"
                    :value="typed ?? hexText"
                    placeholder="Type hex here: 48 65 6c 6c 6f"
                    aria-label="Hex"
                    spellcheck="false"
                    autocapitalize="off"
                    autocomplete="off"
                    autocorrect="off"
                    @input="emit('update:typed', $event.target.value)"
                    @blur="emit('blur')"
                ></textarea>
                <div v-else ref="hexLines" class="text" tabindex="0" aria-label="Hex" @keydown="onKeyDown">
                    <div v-for="(block, index) in blocks.hex" :key="index" class="block" :style="blockStyle(index)">{{ block }}</div>
                </div>
            </div>
            <div class="column chars" @pointerdown="activate('chars')" @focusin="activate('chars')">
                <div v-for="(box, index) in charsBoxes" :key="index" class="box" :style="box"></div>
                <div ref="charsLines" class="text" tabindex="0" aria-label="Characters" @keydown="onKeyDown">
                    <div v-for="(block, index) in blocks.chars" :key="index" class="block" :style="blockStyle(index)">{{ block }}</div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup>

import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue';
import { BYTES_PER_LINE, bytesOfCharsRange, bytesOfHexRange, CHARS_WIDTH, HEX_WIDTH, hexColumn, hexDumpBoxes, hexDumpColumns } from '../../base64/hexdump.js';

// Of each line of the dump, in px
const LINE_HEIGHT = 19;
// A column is cut in blocks of this many lines, which the browser only lays out when they are in sight: what makes a dump of
// thousands of lines cost as little as a short one
const BLOCK_LINES = 256;

const props = defineProps({
    bytes: {
        type: Uint8Array,
        required: true,
    },
    // The dump is of this many bytes at most
    limit: {
        type: Number,
        required: true,
    },
    // The hex that was typed, which the hex column shows as it is instead of the hex of the bytes
    typed: {
        type: String,
        default: undefined,
    },
    // The hex can't be typed in
    readOnly: Boolean,
    // The bytes { start, end } to highlight in both columns
    highlight: {
        type: Object,
        default: undefined,
    },
});

const emit = defineEmits([
    // The hex was typed in: its text
    "update:typed",
    // The bytes { start, end } that are selected in a column, or undefined
    "select",
    // The text field of the hex was left
    "blur",
]);

const root = useTemplateRef("root");
const hexField = useTemplateRef("hexField");
// The lines of a column that is text, in their blocks
const hexLines = useTemplateRef("hexLines");
const charsLines = useTemplateRef("charsLines");

const shown = computed(() => props.bytes.length > props.limit ? props.bytes.subarray(0, props.limit) : props.bytes);
const dump = computed(() => hexDumpColumns(shown.value));
const lineCount = computed(() => Math.max(1, dump.value.hex.length));
// What was typed stays in its text field until it is the dump again
const isField = computed(() => !props.readOnly || props.typed !== undefined);
const hexText = computed(() => dump.value.hex.join("\n"));

function cut(lines) {
    const texts = [];
    for (let start = 0; start < lines.length; start += BLOCK_LINES) {
        texts.push(lines.slice(start, start + BLOCK_LINES).join("\n"));
    }
    return texts;
}

// The text of each block of each column
const blocks = computed(() => ({
    offsets: dump.value.offsets.length === 0 ? ["00000000"] : cut(dump.value.offsets),
    hex: isField.value ? [] : cut(dump.value.hex),
    chars: cut(dump.value.chars),
}));

// A block has the height of its lines whether it is laid out or not: all but the last have as many
function blockStyle(index) {
    const lines = Math.min(BLOCK_LINES, lineCount.value - index * BLOCK_LINES);
    return lines === BLOCK_LINES ? undefined : { height: `calc(var(--line) * ${lines})` };
}

// What is typed may have lines that are longer than the column is wide, which are folded: the field is then as high as its
// text is, instead of as the lines of the dump are
function fitField() {
    const element = hexField.value;
    if (element === null) {
        return;
    }
    if (props.typed === undefined) {
        element.style.height = "";
        return;
    }
    // Measuring makes the field have no height for a moment, which must not move the view
    const { scrollTop } = root.value;
    element.style.height = "0";
    element.style.height = `${Math.max(LINE_HEIGHT, element.scrollHeight)}px`;
    root.value.scrollTop = scrollTop;
}
watch([() => props.typed, isField], fitField, { flush: "post" });

// --- The selection

// The bytes that are selected in a column: { start, end, column }, where `column` is "hex" or "chars"
const selection = shallowRef(undefined);

function setSelection(value) {
    if (value?.start === selection.value?.start && value?.end === selection.value?.end && value?.column === selection.value?.column) {
        return;
    }
    selection.value = value;
    emit("select", value && { start: value.start, end: value.end });
}

// A selection can't start in a column and end in another, nor have the offsets: only the column that was last pressed in, or
// that has the keyboard, can be selected in
function activate(column) {
    root.value.dataset.active = column;
}

// The offset in the text of a column of a place of the document, which is in the column
function textOffset(element, lineWidth, container, offset) {
    // With the line break that is between two blocks
    const blockLength = BLOCK_LINES * (lineWidth + 1);
    if (container === element) {
        // Between two blocks
        return offset * blockLength;
    }
    const block = container.parentNode === element ? container : container.parentNode;
    const index = Array.prototype.indexOf.call(element.children, block);
    // In the block itself: before its text, or after it
    return index * blockLength + (container === block ? offset * block.textContent.length : offset);
}

// What is selected in the view: in the text field if it is where the keyboard is, and otherwise in the text of a column
function readSelection() {
    const field = hexField.value;
    if (field !== null && document.activeElement === field) {
        // What is typed is not laid out as the dump is: which bytes are where is not known
        return props.typed === undefined && field.selectionEnd > field.selectionStart ? { ...bytesOfHexRange(field.selectionStart, field.selectionEnd), column: "hex" } : undefined;
    }
    const selected = document.getSelection();
    if (selected.rangeCount === 0 || selected.isCollapsed) {
        return undefined;
    }
    const range = selected.getRangeAt(0);
    for (const [column, element, lineWidth, bytesOf] of [["hex", hexLines.value, HEX_WIDTH, bytesOfHexRange], ["chars", charsLines.value, CHARS_WIDTH, bytesOfCharsRange]]) {
        if (element !== null && element.contains(range.startContainer) && element.contains(range.endContainer)) {
            const start = textOffset(element, lineWidth, range.startContainer, range.startOffset);
            const end = textOffset(element, lineWidth, range.endContainer, range.endOffset);
            return end > start ? { ...bytesOf(start, end), column } : undefined;
        }
    }
    return undefined;
}

function onSelectionChange() {
    const selected = readSelection();
    const end = Math.min(selected?.end ?? 0, shown.value.length);
    setSelection(selected !== undefined && end > selected.start ? { start: selected.start, end, column: selected.column } : undefined);
}
// Browsers don't all tell of the selection of a text field in the same way: from all that may change it
const SELECTION_EVENTS = ["selectionchange", "pointerup", "keyup"];

onMounted(() => {
    for (const type of SELECTION_EVENTS) {
        document.addEventListener(type, onSelectionChange);
    }
    fitField();
});
onBeforeUnmount(() => {
    for (const type of SELECTION_EVENTS) {
        document.removeEventListener(type, onSelectionChange);
    }
    setSelection(undefined);
});
// A text that is replaced has lost its selection
watch(() => props.bytes, onSelectionChange, { flush: "post" });

// Once the keyboard is elsewhere in the page, nothing is selected in the view: a text field doesn't show its selection then,
// and neither do the columns
function onFocusOut(event) {
    if (event.relatedTarget === null || root.value.contains(event.relatedTarget)) {
        // To the other column, or to nothing, as when the window is left: what is selected then is still to be seen
        nextTick(onSelectionChange);
        return;
    }
    const selected = document.getSelection();
    if (selected.rangeCount > 0 && root.value.contains(selected.getRangeAt(0).commonAncestorContainer)) {
        selected.removeAllRanges();
    }
    setSelection(undefined);
}

// Ctrl+A selects the column, as it does in a text field, instead of the page
function onKeyDown(event) {
    if (event.key.toLowerCase() === "a" && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        document.getSelection().selectAllChildren(event.currentTarget);
    }
}

// A click next to the columns is for the text field of the hex, which is a line high when there is no data
function onClick(event) {
    if (hexField.value !== null && !event.target.closest(".column")) {
        hexField.value.focus({ preventScroll: true });
    }
}

// --- The highlights

// The boxes of a column that cover what is selected elsewhere: in the page, or in the other column
function boxesOf(column) {
    const range = props.highlight ?? (selection.value?.column === column ? undefined : selection.value);
    if (range === undefined) {
        return [];
    }
    const { length } = shown.value;
    return hexDumpBoxes(Math.min(range.start, length), Math.min(range.end, length)).map(({ line, lineCount: lines, first, last }) => {
        const left = column === "hex" ? hexColumn(first) : first;
        const right = column === "hex" ? hexColumn(last) + 2 : last + 1;
        return { top: `calc(var(--line) * ${line})`, height: `calc(var(--line) * ${lines})`, left: `${left}ch`, width: `${right - left}ch` };
    });
}

const hexBoxes = computed(() => props.typed === undefined ? boxesOf("hex") : []);
const charsBoxes = computed(() => boxesOf("chars"));

defineExpose({
    // Selects text[start, end) of the hex that was typed, and scrolls to it
    reveal(start, end) {
        const element = hexField.value;
        element.focus({ preventScroll: true });
        element.setSelectionRange(start, end);
        // Where the line of the range is, if no line before it is folded
        const top = (element.value.slice(0, start).split("\n").length - 1) * LINE_HEIGHT;
        const view = root.value;
        if (top < view.scrollTop || top + 2 * LINE_HEIGHT > view.scrollTop + view.clientHeight) {
            view.scrollTop = Math.max(0, top - view.clientHeight / 2);
        }
    },
});

</script>

<style scoped>
/* The look of the editor that the text view has */
.hex-view {
    overflow: auto;
    background-color: #1e1e1e;
    color: #d4d4d4;
    font-family: Menlo, Monaco, Consolas, "Droid Sans Mono", monospace;
    font-size: 14px;
    line-height: var(--line);
}

.hex-view .columns {
    display: flex;
    gap: 3ch;
    width: max-content;
    padding: 8px 16px;
}

.hex-view .offsets {
    width: 8ch;
    color: #858585;
    user-select: none;
}

.hex-view .column {
    position: relative;
}

/* A bit more than the lines of the dump, which must not be folded for a rounding */
.hex-view .hex {
    width: 39.5ch;
}

.hex-view .chars {
    width: 16ch;
}

.hex-view[data-active="hex"] .chars, .hex-view[data-active="chars"] .hex {
    user-select: none;
}

.hex-view .text {
    /* Over the boxes */
    position: relative;
    outline: none;
}

/* The lines of a block are not laid out until it is in sight, or has something selected. Until then, it has the size that it is
   given. */
.hex-view .block {
    height: calc(var(--line) * var(--block-lines));
    white-space: pre;
    content-visibility: auto;
}

.hex-view textarea {
    display: block;
    position: relative;
    width: 100%;
    height: calc(var(--line) * var(--lines));
    margin: 0;
    border: 0;
    border-radius: 0;
    padding: 0;
    overflow: hidden;
    resize: none;
    outline: none;
    background: none;
    color: inherit;
    font: inherit;
    letter-spacing: 0;
    white-space: pre;

    &.typed {
        white-space: pre-wrap;
        word-break: break-all;
    }

    &::placeholder {
        color: #858585;
    }
}

.hex-view ::selection {
    background-color: #264f78;
}

/* Of the highlights of the editor */
.hex-view .box {
    position: absolute;
    background-color: rgba(255, 213, 79, 0.32);
    pointer-events: none;
}
</style>
