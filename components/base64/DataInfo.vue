<!-- What the data of the Base64 page is: its type, its size, its checksums -->

<template>
    <dl class="info">
        <dt>Type</dt>
        <dd>{{ type.name }}</dd>
        <dt>MIME type</dt>
        <dd><code>{{ type.mime }}</code></dd>
        <dt>Extension</dt>
        <dd><code>.{{ type.extension }}</code></dd>
        <dt>Size</dt>
        <dd>{{ plural(bytes.length, "byte") }}<template v-if="bytes.length >= 1000"> ({{ formatSize(bytes.length) }})</template></dd>
        <dt>Encoded</dt>
        <dd>{{ plural(encodedLength, "character") }} of {{ formatName }}<template v-if="bytes.length > 0"> ({{ ratio }})</template></dd>
        <template v-for="name in HASHES" :key="name">
            <dt>{{ name }}</dt>
            <dd><code>{{ hashes?.[name] ?? "…" }}</code></dd>
        </template>
    </dl>
</template>

<script setup>

import { computed, shallowRef, watch } from 'vue';
import { formatSize, plural } from '../../base64/bytes.js';

const HASHES = ["CRC-32", "MD5", "SHA-1", "SHA-256"];

const props = defineProps({
    // Uint8Array
    bytes: {
        type: Object,
        required: true,
    },
    // What sniff() says of the bytes
    type: {
        type: Object,
        required: true,
    },
    encodedLength: {
        type: Number,
        required: true,
    },
    formatName: {
        type: String,
        required: true,
    },
    // bytes => a promise of the checksums by name, which are computed off the page
    hash: {
        type: Function,
        required: true,
    },
});

// The checksums of the bytes, once they are known
const hashes = shallowRef(undefined);

watch(() => props.bytes, async bytes => {
    hashes.value = undefined;
    const result = await props.hash(bytes);
    // The data may have changed meanwhile
    if (props.bytes === bytes) {
        hashes.value = result;
    }
}, { immediate: true });

// "+33%": how many more characters than bytes
const ratio = computed(() => {
    const percent = Math.round((props.encodedLength / props.bytes.length - 1) * 100);
    return `${percent < 0 ? "−" : "+"}${Math.abs(percent)}%`;
});

</script>

<style scoped>
.info {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 6px 16px;
    align-content: start;
    margin: 0;
    padding: 12px 16px;
    background-color: #1e1e1e;
    font-size: 13px;
    line-height: 1.5;
    overflow: auto;
}

.info dt {
    margin: 0;
    color: var(--vp-c-text-2);
    font-weight: normal;
}

.info dd {
    margin: 0;
    overflow-wrap: anywhere;
}

.info code {
    font-size: 12px;
}
</style>
