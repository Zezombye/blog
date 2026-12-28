<!-- One value of a DER structure, with those that it holds: see DerPanel -->

<template>
    <li class="der-node">
        <div class="row" @mouseenter="select(node.start, node.end)" @mouseleave="select()">
            <button v-if="node.children" type="button" class="toggle" :aria-expanded="open" :aria-label="open ? 'Collapse' : 'Expand'" @click="open = !open">{{ open ? "▾" : "▸" }}</button>
            <span v-else class="toggle"></span>
            <span class="name">{{ node.name }}</span>
            <span v-if="node.children" class="count">{{ node.encapsulated ? "holds " : "" }}{{ plural(node.children.length, "value") }}</span>
            <span v-else class="value">{{ node.value }}</span>
            <span class="place">{{ plural(node.end - node.start, "byte") }} at {{ node.start }}</span>
        </div>
        <ul v-if="node.children && open">
            <DerNode v-for="child in node.children" :key="child.start" :node="child" :depth="depth + 1"/>
        </ul>
    </li>
</template>

<script setup>

import { inject, ref } from 'vue';
import { plural } from '../../base64/bytes.js';

const props = defineProps({
    // A node of the tree that parseDer() returns
    node: {
        type: Object,
        required: true,
    },
    depth: {
        type: Number,
        default: 0,
    },
});

// (start, end): shows where bytes of the data are, or stops showing it without arguments. From DerPanel.
const select = inject("selectDerBytes");
// The first levels are what the structure is; under them is the detail
const open = ref(props.depth < 3);

</script>

<style scoped>
.der-node {
    margin: 0;
}

.der-node > ul {
    margin: 0;
    padding: 0 0 0 18px;
    list-style: none;
}

.row {
    display: flex;
    align-items: baseline;
    gap: 8px;
    border-radius: 3px;
    padding: 0 4px;

    &:hover {
        background-color: var(--vp-c-default-soft);
    }
}

.toggle {
    flex: none;
    width: 12px;
    color: var(--vp-c-text-2);
}

.name {
    white-space: nowrap;
}

.value {
    font-family: var(--vp-font-family-mono);
    font-size: 12px;
    color: var(--vp-c-brand-1);
    overflow-wrap: anywhere;
}

.count, .place {
    color: var(--vp-c-text-3);
    white-space: nowrap;
}

.place {
    margin-left: auto;
}
</style>
