<!-- The editor of the /discord page: makes the http://zez.dev/d/ URL of the embed written in the selected tab -->

<template>
    <div ref="root" class="url-maker">
        <div class="editor">
            <div class="tabs" role="tablist">
                <button v-for="tab in TABS" :key="tab.kind" type="button" role="tab" class="tab" :aria-selected="tab.kind === kind" @click="select(tab.kind)">{{ tab.label }}</button>
            </div>
            <VsCode
                v-for="tab in TABS"
                v-show="tab.kind === kind"
                :key="tab.kind"
                :ref="editor => editors[tab.kind] = editor"
                v-model="texts[tab.kind]"
                :language="tab.language"
                :schema="tab.schema"
                :placeholder="tab.placeholder"
                :autofocus="tab.kind === kind"
            />
        </div>
        <pre v-if="made?.error !== undefined" class="error">{{ made.error }}</pre>
        <template v-else-if="made">
            <p><button type="button" class="btn" @click="copy">{{ copied ? "Copied" : "Copy" }}</button></p>
            <pre><a class="no-icon" :href="made.url" target="_blank">{{ made.url }}</a></pre>
            <p>{{ made.details }}</p>
        </template>
    </div>
</template>

<script setup>

import { nextTick, reactive, ref, useTemplateRef, watch } from 'vue';
import VsCode from './VsCode.vue';
import componentEmbedSchema from '../discord/component-embed.schema.js';
import mastodonStatusSchema from '../discord/mastodon-status.schema.json';
import componentsShowcase from '../discord/showcase/components.json?raw';
import metaShowcase from '../discord/showcase/meta.html?raw';
import mastodonShowcase from '../discord/showcase/mastodon.json?raw';
import { makeEmbedUrl } from '../discord/embed-url.ts';

// The kinds of embed that makeEmbedUrl takes. Each tab starts with its showcase: an embed with everything that its kind can show
// (but videos, as the site has none to link to), whose texts say which component or field they are, so that its URL shows in Discord
// what each one does. The placeholder is for an emptied tab.
const TABS = [
    { kind: "components", label: "Components", language: "json", schema: componentEmbedSchema, showcase: componentsShowcase, placeholder: '{"component": {"type": 17, "components": [...]}}' },
    { kind: "meta", label: "Meta tags", language: "html", showcase: metaShowcase, placeholder: '<meta property="og:title" content="..."/>' },
    { kind: "mastodon", label: "Mastodon", language: "json", schema: mastodonStatusSchema, showcase: mastodonShowcase, placeholder: '{"content": "...", "account": {"display_name": "...", "username": "..."}}' },
];

const kind = ref(TABS[0].kind);
const texts = reactive(Object.fromEntries(TABS.map(tab => [tab.kind, tab.showcase])));
// What makeEmbedUrl returned for the selected tab
const made = ref(null);
const copied = ref(false);
const root = useTemplateRef("root");
const editors = {};

watch(() => [kind.value, texts[kind.value]], async ([tab, text], previous, onCleanup) => {
    let outdated = false;
    onCleanup(() => {
        outdated = true;
    });
    const result = await makeEmbedUrl(tab, text);
    // Compression is asynchronous: the text may have changed meanwhile
    if (!outdated) {
        made.value = result;
        copied.value = false;
    }
}, { immediate: true });

async function select(tab) {
    kind.value = tab;
    // Once the editor is shown
    await nextTick();
    editors[tab].focus();
}

async function copy() {
    await navigator.clipboard.writeText(made.value.url);
    copied.value = true;
}

defineExpose({
    // Replaces the text of a tab, and shows it
    async load(tab, text) {
        texts[tab] = text;
        await select(tab);
        root.value.scrollIntoView({ behavior: "smooth" });
    },
});

</script>

<style scoped>
.url-maker {
    margin: var(--vp-paragraph-gap) 0;
    /* For load(), like the headings */
    scroll-margin-top: calc(var(--vp-nav-height) + 20px);
}

.editor {
    border: 1px solid var(--vp-c-divider);
    border-radius: 8px;
    overflow: hidden;
}

/* The tab bar of VS Code, in its dark theme */
.tabs {
    display: flex;
    background-color: #252526;
}

.tab {
    padding: 6px 16px;
    border-top: 1px solid transparent;
    background-color: #2d2d2d;
    color: var(--vp-c-text-2);
    font-size: 13px;

    &:hover {
        color: var(--vp-c-text-1);
    }

    &[aria-selected="true"] {
        border-top-color: var(--vp-c-brand-1);
        background-color: #1e1e1e;
        color: var(--vp-c-text-1);
    }
}

pre {
    margin: var(--vp-paragraph-gap) 0;
    border-radius: 8px;
    padding: 12px;
    background-color: var(--vp-code-block-bg);
    font-size: var(--vp-code-font-size);
    line-height: var(--vp-code-line-height);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

/* The URL fills its lines, instead of breaking after each "-" of a compressed embed */
pre a {
    word-break: break-all;
}

.error {
    color: var(--vp-c-danger-1);
    font-weight: bold;
}
</style>
