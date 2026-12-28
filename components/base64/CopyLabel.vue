<!--
The label of a button that copies, which says "Copied" for a moment once it did: <button><CopyLabel :done="copied">Copy</CopyLabel></button>

It is as wide as the wider of the two, so that the button doesn't change its width, and move what is next to it.
-->

<template>
    <span class="copy-label">
        <span :class="{ away: done }"><slot/></span>
        <span :class="{ away: !done }">Copied</span>
    </span>
</template>

<script setup>

defineProps({
    done: Boolean,
});

</script>

<style scoped>
.copy-label {
    display: inline-grid;
    justify-items: center;
}

/* One over the other */
.copy-label > span {
    grid-area: 1 / 1;
}

.copy-label > .away {
    visibility: hidden;
}
</style>
