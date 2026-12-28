<!-- A text field that is the editor of VS Code: <VsCode v-model="text" language="json" :schema="schema"/> -->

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
});

// With "\n" line endings, like the value of a textarea
const text = defineModel({ type: String, default: "" });

const container = useTemplateRef("container");
// Set once Monaco is loaded
let monaco;
let model;
let instance;
let unmounted = false;

onMounted(async () => {
    monaco = await import("./monaco.js");
    if (unmounted) {
        return;
    }
    model = monaco.editor.createModel(text.value, props.language);
    // The schema is sent to a worker, which a reactive object can't be
    monaco.setJsonSchema(model, toRaw(props.schema));
    instance = monaco.editor.create(container.value, {
        model,
        theme: "vs-dark",
        placeholder: props.placeholder,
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
    });
    model.onDidChangeContent(() => {
        text.value = getText();
    });
    if (props.autofocus) {
        instance.focus();
    }
});

onBeforeUnmount(() => {
    unmounted = true;
    if (instance !== undefined) {
        monaco.setJsonSchema(model, undefined);
        instance.dispose();
        model.dispose();
    }
});

function getText() {
    return model.getValue(monaco.editor.EndOfLinePreference.LF);
}

watch(text, value => {
    if (instance !== undefined && value !== getText()) {
        // As an edit, which Ctrl+Z undoes, unlike setValue
        instance.pushUndoStop();
        instance.executeEdits("v-model", [{ range: model.getFullModelRange(), text: value }]);
        instance.pushUndoStop();
    }
});
watch(() => props.language, language => {
    if (instance !== undefined) {
        monaco.editor.setModelLanguage(model, language);
    }
});
watch(() => props.schema, schema => {
    if (instance !== undefined) {
        monaco.setJsonSchema(model, toRaw(schema));
    }
});
watch(() => props.placeholder, placeholder => instance?.updateOptions({ placeholder }));

defineExpose({
    focus: () => instance?.focus(),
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
