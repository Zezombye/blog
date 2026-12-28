<!-- What a DER structure holds, such as a certificate or a key: its main fields if it is a certificate, and its tree -->

<template>
    <div class="der">
        <p v-if="error" class="bad">{{ error }}</p>
        <template v-else>
            <dl v-if="certificate">
                <template v-for="[name, value, tone] in certificate" :key="name">
                    <dt>{{ name }}</dt>
                    <dd :class="tone">{{ value }}</dd>
                </template>
            </dl>
            <ul class="tree">
                <DerNode :node="tree"/>
            </ul>
        </template>
    </div>
</template>

<script setup>

import { computed, provide } from 'vue';
import { describeDer, parseDer } from '../../base64/asn1.js';
import { UserError } from '../../base64/report.js';
import { formatUtc, relativeTime } from '../../base64/time.js';
import DerNode from './DerNode.vue';

const props = defineProps({
    // Uint8Array
    bytes: {
        type: Object,
        required: true,
    },
});

const emit = defineEmits([
    // (start, end): the bytes of the value that is pointed at, or nothing once none is
    "select",
]);
provide("selectDerBytes", (start, end) => emit("select", start, end));

const parsed = computed(() => {
    try {
        return { tree: parseDer(props.bytes) };
    } catch (error) {
        if (!(error instanceof UserError)) {
            throw error;
        }
        return { error: error.message };
    }
});
const tree = computed(() => parsed.value.tree);
const error = computed(() => parsed.value.error);

// The fields of a certificate that people look for: [name, value, tone]
const certificate = computed(() => {
    const fields = tree.value && describeDer(tree.value)?.certificate;
    if (fields === undefined) {
        return undefined;
    }
    const now = new Date();
    const date = value => value === undefined ? "Not a date" : `${formatUtc(value)}, ${relativeTime(value, now)}`;
    return [
        ["Subject", fields.subject],
        ["Issuer", fields.issuer === fields.subject ? `${fields.issuer} (self-signed)` : fields.issuer],
        ["Valid from", date(fields.notBefore), fields.notBefore > now ? "bad" : undefined],
        ["Valid until", date(fields.notAfter), fields.notAfter <= now ? "bad" : undefined],
        ...(fields.alternativeNames.length > 0 ? [["Names", fields.alternativeNames.join(", ")]] : []),
        ["Public key", fields.publicKey],
        ["Signature", fields.signatureAlgorithm],
        ["Serial number", fields.serialNumber],
    ];
});

</script>

<style scoped>
.der {
    font-size: 13px;
    line-height: 1.6;
}

.der dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 2px 16px;
    margin: 0 0 12px;
}

.der dt {
    margin: 0;
    color: var(--vp-c-text-2);
    font-weight: normal;
}

.der dd {
    margin: 0;
    overflow-wrap: anywhere;
}

.der .tree {
    margin: 0;
    padding: 0;
    list-style: none;
}

.der .bad {
    color: var(--vp-c-danger-1);
}
</style>
