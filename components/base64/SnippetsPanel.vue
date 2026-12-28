<!-- Code that encodes and decodes as the Base64 page does with the options that are selected -->

<template>
    <div class="snippets">
        <div class="languages" role="tablist">
            <button v-for="snippet in list" :key="snippet.language" type="button" role="tab" class="language" :aria-selected="snippet.language === language" @click="language = snippet.language">{{ snippet.language }}</button>
        </div>
        <p v-if="shown.note" class="note">{{ shown.note }}</p>
        <div class="codes">
            <section v-for="[title, code] in [['Encode', shown.encode], ['Decode', shown.decode]]" :key="title">
                <template v-if="code !== undefined">
                    <div class="heading">{{ title }} <button type="button" class="btn" @click="copy(title, code)"><CopyLabel :done="copied === title">Copy</CopyLabel></button></div>
                    <pre>{{ code }}</pre>
                </template>
            </section>
        </div>
    </div>
</template>

<script setup>

import { computed, ref, watch } from 'vue';
import { snippets } from '../../base64/snippets.js';
import CopyLabel from './CopyLabel.vue';

const props = defineProps({
    // The options of the format: see formats.js
    options: {
        type: Object,
        required: true,
    },
});

const list = computed(() => snippets(props.options));
const language = ref("Python");
const shown = computed(() => list.value.find(snippet => snippet.language === language.value));
// The title of the code that was just copied
const copied = ref(undefined);

async function copy(title, code) {
    await navigator.clipboard.writeText(code);
    copied.value = title;
}

watch([shown], () => {
    copied.value = undefined;
});

</script>

<style scoped>
.snippets {
    font-size: 13px;
    line-height: 1.5;
}

.languages {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-bottom: 8px;
}

.language {
    border-radius: 5px;
    padding: 1px 10px;
    color: var(--vp-c-text-2);

    &:hover {
        color: var(--vp-c-text-1);
    }

    &[aria-selected="true"] {
        background-color: var(--vp-c-default-soft);
        color: var(--vp-c-text-1);
    }
}

.snippets .note {
    margin: 0 0 8px;
    color: var(--vp-c-text-2);
}

.codes {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr));
    gap: 8px 24px;
}

.heading {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0 0 6px;
    font-size: 14px;
    font-weight: 600;
}

.heading .btn {
    font-size: 13px;
    font-weight: normal;
}

.snippets pre {
    margin: 0;
    border-radius: 6px;
    padding: 10px 12px;
    background-color: #1e1e1e;
    font-size: 12px;
    line-height: 1.5;
    overflow-x: auto;
}
</style>
