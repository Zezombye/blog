<!-- What a JSON Web Token says, claim by claim, and whether its signature is the one that a key makes -->

<template>
    <div class="jwt">
        <section v-for="part in parts" :key="part.title" class="part">
            <div class="heading">{{ part.title }}</div>
            <p v-if="part.rows.length === 0" class="muted">{{ part.empty }}</p>
            <table v-else>
                <tbody>
                    <tr v-for="row in part.rows" :key="row.name">
                        <th scope="row"><code>{{ row.name }}</code></th>
                        <td class="meaning">{{ row.meaning }}</td>
                        <td>
                            <code>{{ row.value }}</code>
                            <span v-if="row.date" class="date" :class="row.tone"> {{ row.date }}</span>
                        </td>
                    </tr>
                </tbody>
            </table>
        </section>
        <section>
            <div class="heading">Signature</div>
            <p v-if="jwt.kind === 'JWE'" class="muted">An encrypted token (JWE): its content can only be read with the key, and it has no signature to verify.</p>
            <p v-else-if="jwt.header.alg === 'none'" class="bad">Not signed: "alg" is "none". Anyone can have made this token.</p>
            <p v-else-if="kind === undefined" class="muted">This page doesn't verify "alg": {{ JSON.stringify(jwt.header.alg) }}.</p>
            <template v-else>
                <p class="muted">{{ jwt.signature ? plural(jwt.signature.length, "byte") : "Not valid Base64url" }}. Nothing here checks who made the token until a key is given: the key stays in this page.</p>
                <textarea v-model="key" class="key" rows="4" spellcheck="false" :placeholder="kind === 'secret' ? 'The secret that signed the token' : 'The public key of the signer: PEM, JWK or JWKS, or its certificate'" aria-label="Key"></textarea>
                <label v-if="kind === 'secret'" class="option"><input v-model="secretIsBase64" type="checkbox"> The secret is written in Base64</label>
                <p v-if="verdict" :class="verdict.tone">{{ verdict.text }}</p>
            </template>
        </section>
    </div>
</template>

<script setup>

import { computed, ref, shallowRef, watch } from 'vue';
import { plural } from '../../base64/bytes.js';
import { keyKind, verifyJwt } from '../../base64/jwt-verify.js';
import { UserError } from '../../base64/report.js';
import { claimDate, formatUtc, relativeTime } from '../../base64/time.js';

const HEADER_NAMES = {
    alg: "Algorithm", typ: "Type", cty: "Content type", kid: "Key ID", jku: "JWK Set URL", jwk: "Public key", x5u: "Certificate URL", x5c: "Certificate chain",
    x5t: "Certificate SHA-1 thumbprint", "x5t#S256": "Certificate SHA-256 thumbprint", crit: "Critical", enc: "Encryption", zip: "Compression",
};
const CLAIM_NAMES = {
    iss: "Issuer", sub: "Subject", aud: "Audience", exp: "Expires", nbf: "Not valid before", iat: "Issued at", jti: "Token ID", azp: "Authorized party",
    scope: "Scopes", scp: "Scopes", nonce: "Nonce", auth_time: "Authenticated at", sid: "Session ID", name: "Name", email: "Email", roles: "Roles",
    updated_at: "Updated at", client_id: "Client ID",
};
// The claims that are a date, as a number of seconds
const TIME_CLAIMS = ["exp", "nbf", "iat", "auth_time", "updated_at"];

const props = defineProps({
    // What parseJwt() returns
    jwt: {
        type: Object,
        required: true,
    },
});

function rows(object, names) {
    const now = new Date();
    return Object.entries(object).map(([name, value]) => {
        const date = TIME_CLAIMS.includes(name) ? claimDate(value) : undefined;
        return {
            name,
            meaning: names[name] ?? "",
            value: typeof value === "string" ? value : JSON.stringify(value),
            date: date && `${formatUtc(date)}, ${relativeTime(date, now)}`,
            // A token is not valid once it has expired, nor before it starts to be
            tone: date === undefined ? undefined : name === "exp" && date <= now || name === "nbf" && date > now ? "bad" : "muted",
        };
    });
}

const parts = computed(() => [
    { title: "Header", rows: rows(props.jwt.header, HEADER_NAMES) },
    { title: "Payload", rows: props.jwt.payload === undefined ? [] : rows(props.jwt.payload, CLAIM_NAMES), empty: props.jwt.kind === "JWE" ? "Encrypted." : "Not a JSON object." },
]);

// What the algorithm of the token takes as a key: "secret", "public key", or undefined if the page can't verify it
const kind = computed(() => keyKind(props.jwt.header.alg));
const key = ref("");
const secretIsBase64 = ref(false);
// { tone, text }, once there is a key
const verdict = shallowRef(undefined);

watch([() => props.jwt, key, secretIsBase64], async (current, previous, onCleanup) => {
    let outdated = false;
    onCleanup(() => {
        outdated = true;
    });
    verdict.value = undefined;
    if (key.value.trim() === "" || kind.value === undefined || props.jwt.kind !== "JWS") {
        return;
    }
    let result;
    try {
        const valid = await verifyJwt(props.jwt, key.value, { secretIsBase64: secretIsBase64.value });
        result = valid ? { tone: "good", text: "The signature is valid: this key signed this token." } : { tone: "bad", text: "The signature doesn't match: the token was changed, or another key signed it." };
    } catch (error) {
        if (!(error instanceof UserError)) {
            throw error;
        }
        result = { tone: "bad", text: error.message };
    }
    if (!outdated) {
        verdict.value = result;
    }
});

</script>

<style scoped>
.jwt {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr));
    gap: 8px 32px;
    /* The columns are as wide as the grid says, whatever is in them */
    overflow-wrap: anywhere;
    font-size: 13px;
    line-height: 1.5;
}

.jwt section {
    min-width: 0;
}

.heading {
    margin: 0 0 6px;
    font-size: 14px;
    font-weight: 600;
}

.jwt p {
    margin: 0 0 8px;
}

.jwt table {
    display: table;
    width: 100%;
    margin: 0;
    border-collapse: collapse;
}

.jwt tr {
    border: 0;
    background-color: transparent;
}

.jwt th, .jwt td {
    border: 0;
    border-top: 1px solid var(--vp-c-divider);
    padding: 3px 12px 3px 0;
    background-color: transparent;
    font-size: 13px;
    font-weight: normal;
    text-align: left;
    vertical-align: top;
}

/* The names stay whole, and the values take what is left: they break anywhere, as they are often one long word */
.jwt th, .jwt .meaning {
    white-space: nowrap;
}

.jwt td:last-child {
    width: 100%;
    padding-right: 0;
    overflow-wrap: anywhere;
}

.meaning {
    color: var(--vp-c-text-2);
}

.jwt code {
    font-size: 12px;
}

.muted {
    color: var(--vp-c-text-2);
}

.good {
    color: var(--vp-c-success-1);
}

.bad {
    color: var(--vp-c-danger-1);
}

.key {
    display: block;
    width: 100%;
    margin-bottom: 6px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 5px;
    padding: 6px 8px;
    background-color: #1e1e1e;
    font-family: var(--vp-font-family-mono);
    font-size: 12px;
    line-height: 1.4;
    resize: vertical;

    &:focus {
        border-color: var(--vp-c-brand-1);
    }
}

.jwt .option {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 8px;
}
</style>
