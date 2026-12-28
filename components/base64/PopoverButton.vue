<!--
A button that opens a box under it, for options or a menu: <PopoverButton label="Options">...</PopoverButton>

The label can also be given as the slot "label".
-->

<template>
    <div ref="root" class="popover">
        <button type="button" class="btn" aria-haspopup="true" :aria-expanded="open" :disabled="disabled" @click="open = !open"><slot name="label">{{ label }}</slot> <span class="caret">▾</span></button>
        <div v-if="open" class="popover-box" :class="{ 'align-right': alignRight, 'opens-up': opensUp }">
            <slot :close="close"/>
        </div>
    </div>
</template>

<script setup>

import { onBeforeUnmount, ref, useTemplateRef, watch } from 'vue';

defineProps({
    label: {
        type: String,
        default: "",
    },
    disabled: Boolean,
    // The box is under the right end of the button instead of its left end, or above it instead of under it
    alignRight: Boolean,
    opensUp: Boolean,
});

const open = ref(false);
const root = useTemplateRef("root");

function close() {
    open.value = false;
}

function onPointerDown(event) {
    if (!root.value.contains(event.target)) {
        close();
    }
}

function onKeyDown(event) {
    if (event.key === "Escape") {
        close();
    }
}

function listen(listening) {
    const change = listening ? "addEventListener" : "removeEventListener";
    document[change]("pointerdown", onPointerDown, true);
    document[change]("keydown", onKeyDown, true);
}

// Closes with Escape, or with a click outside
watch(open, listen);
onBeforeUnmount(() => listen(false));

</script>

<style scoped>
.popover {
    position: relative;
    display: inline-block;
}

.caret {
    color: var(--vp-c-text-2);
}

.popover-box {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    /* Above the editors */
    z-index: 20;
    width: max-content;
    max-width: min(340px, 90vw);
    max-height: 60vh;
    overflow-y: auto;
    border: 1px solid var(--vp-c-divider);
    border-radius: 6px;
    padding: 6px;
    background-color: #252526;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.5);

    &.align-right {
        left: auto;
        right: 0;
    }

    &.opens-up {
        top: auto;
        bottom: calc(100% + 4px);
    }
}
</style>
