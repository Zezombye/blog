// Dates as the Base64 page shows them: when a token or a certificate expires, and how long ago or from now that is.

const UNITS = [["year", 365 * 86400], ["month", 30 * 86400], ["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1]];

// "in 3 days", "2 hours ago": where a date is from now, in the largest unit that it is at least one of
export function relativeTime(date, now = new Date()) {
    const seconds = (date - now) / 1000;
    const [unit, size] = UNITS.find(([, unitSize]) => Math.abs(seconds) >= unitSize) ?? UNITS.at(-1);
    return new Intl.RelativeTimeFormat("en", { numeric: "always" }).format(Math.trunc(seconds / size), unit);
}

// "2026-01-31 14:05:09 UTC": the same for every reader, unlike the date of their own time zone
export function formatUtc(date) {
    return `${date.toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

// The date of a time claim of a token, which is a number of seconds since 1970, or undefined if the value isn't one
export function claimDate(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        return undefined;
    }
    const date = new Date(value * 1000);
    return Number.isNaN(date.getTime()) ? undefined : date;
}
