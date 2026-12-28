<!-- The files that were opened together in the Base64 page: each can be shown in the panes, copied and downloaded -->

<template>
    <div class="files">
        <ul>
            <li v-for="(file, index) in files" :key="index" :class="{ selected: index === selected }">
                <button type="button" class="name" :title="`Show ${file.name} in the panes`" @click="$emit('select', index)">{{ file.name }}</button>
                <span class="size">{{ formatSize(file.bytes.length) }}</span>
                <span v-if="file.errorCount > 0" class="error">{{ plural(file.errorCount, "error") }}</span>
                <span class="row-actions">
                    <template v-if="encodes">
                        <button type="button" class="btn" :title="`Copy its ${formatName}`" @click="copy(index, file)"><CopyLabel :done="copied === index">Copy encoded</CopyLabel></button>
                        <button type="button" class="btn" :title="`${file.name}.txt, with its ${formatName}`" @click="$emit('download', file, 'encoded')">Download encoded</button>
                    </template>
                    <button v-else type="button" class="btn" @click="$emit('download', file, 'decoded')">Download</button>
                </span>
            </li>
        </ul>
        <p class="all">
            <button type="button" class="btn" @click="$emit('zip', encodes ? 'encoded' : 'decoded')">Download all {{ encodes ? "encoded" : "decoded" }} (ZIP)</button>
            <span>{{ encodes ? `${plural(files.length, "file")}, each as a text file of its ${formatName}` : `${plural(files.length, "file")} that were decoded` }}</span>
        </p>
    </div>
</template>

<script setup>

import { onBeforeUnmount, ref, watch } from 'vue';
import { formatSize, plural } from '../../base64/bytes.js';
import CopyLabel from './CopyLabel.vue';

const props = defineProps({
    // [{ name, bytes, errorCount }]
    files: {
        type: Array,
        required: true,
    },
    // The index of the file that the panes show, or -1
    selected: {
        type: Number,
        required: true,
    },
    // Whether the files are data to encode, which is downloaded encoded, or were decoded, and are downloaded as they are
    encodes: Boolean,
    // What the format is called in a sentence
    formatName: {
        type: String,
        required: true,
    },
});

const emit = defineEmits([
    // (index): show this file in the panes
    "select",
    // (file, done): copy the encoded text of the file, then call done
    "copy",
    // (file, "encoded" | "decoded")
    "download",
    // ("encoded" | "decoded")
    "zip",
]);

// How long a button says "Copied", in ms
const COPIED_TIME = 1500;
// The index of the file that was just copied
const copied = ref(-1);
let copiedTimer;

function forgetCopied() {
    clearTimeout(copiedTimer);
    copied.value = -1;
}

function copy(index, file) {
    emit("copy", file, () => {
        forgetCopied();
        copied.value = index;
        copiedTimer = setTimeout(forgetCopied, COPIED_TIME);
    });
}

watch(() => props.files, forgetCopied);
onBeforeUnmount(forgetCopied);

</script>

<style scoped>
.files {
    display: flex;
    flex-direction: column;
    background-color: #1e1e1e;
    font-size: 13px;
    line-height: 1.5;
    overflow: auto;
}

.files ul {
    flex: 1;
    margin: 0;
    padding: 6px 0;
    list-style: none;
}

.files li {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 0;
    padding: 4px 12px;

    &.selected {
        background-color: #094771;
    }
}

.name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;

    &:hover {
        text-decoration: underline;
    }
}

.files .all .btn {
    color: var(--vp-c-text-1);
}

.size {
    color: var(--vp-c-text-2);
    white-space: nowrap;
}

.error {
    color: var(--vp-c-danger-1);
    white-space: nowrap;
}

.row-actions {
    display: flex;
    gap: 6px;
    white-space: nowrap;
}

.files .all {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin: 0;
    border-top: 1px solid var(--vp-c-divider);
    padding: 8px 12px;
    color: var(--vp-c-text-2);
}
</style>
