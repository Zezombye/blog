<!-- The data of the Base64 page as what it is, for the types that a browser shows: an image, a sound, a video, a PDF -->

<template>
    <div class="preview">
        <template v-if="type.kind === 'image'">
            <img class="checkerboard" :src="url" alt="The decoded image" @load="onImageLoad" @error="failed = true">
            <p v-if="failed" class="caption error">The browser can't show this image: it is damaged or cut off.</p>
            <p v-else-if="dimensions" class="caption">{{ dimensions }}</p>
        </template>
        <audio v-else-if="type.kind === 'audio'" controls :src="url"></audio>
        <video v-else-if="type.kind === 'video'" controls :src="url"></video>
        <iframe v-else-if="type.kind === 'pdf'" :src="url" title="The decoded PDF"></iframe>
    </div>
</template>

<script setup>

import { onBeforeUnmount, ref, watch } from 'vue';

const props = defineProps({
    // Uint8Array
    bytes: {
        type: Object,
        required: true,
    },
    // What sniff() says of the bytes, whose kind is one of those above
    type: {
        type: Object,
        required: true,
    },
});

// An address of the data, which the page has until it frees it
const url = ref(undefined);
const dimensions = ref(undefined);
const failed = ref(false);

function free() {
    if (url.value !== undefined) {
        URL.revokeObjectURL(url.value);
    }
}

watch(() => props.bytes, bytes => {
    free();
    dimensions.value = undefined;
    failed.value = false;
    url.value = URL.createObjectURL(new Blob([bytes], { type: props.type.mime }));
}, { immediate: true });
onBeforeUnmount(free);

function onImageLoad({ target }) {
    // An SVG image without a size has none
    dimensions.value = target.naturalWidth > 0 ? `${target.naturalWidth} × ${target.naturalHeight} pixels` : undefined;
}

</script>

<style scoped>
.preview {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 12px;
    background-color: #1e1e1e;
    overflow: auto;
}

.preview img {
    /* Whole in the pane, and not larger than it is */
    min-height: 0;
    max-width: 100%;
    object-fit: contain;
}

/* What is behind the transparent parts of an image */
.checkerboard {
    background: repeating-conic-gradient(#2a2a2a 0% 25%, #333 0% 50%) 0 0 / 16px 16px;
}

.preview video {
    min-height: 0;
    max-width: 100%;
}

.preview iframe {
    width: 100%;
    height: 100%;
    border: 0;
    background-color: white;
}

.preview .caption {
    margin: 0;
    color: var(--vp-c-text-2);
    font-size: 13px;
    line-height: 1.4;
}

.preview .error {
    color: var(--vp-c-danger-1);
}
</style>
