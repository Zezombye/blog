// What a decoder says about the text it was given, besides the bytes: the problems, each with its place in the text, and the
// notes, which say what was accepted although it isn't part of the format (nothing is repaired silently).

// More problems than this are counted, but not kept: a binary file read as Base64 has one per character
const MAX_PROBLEMS = 200;

export class Report {
    // { severity: "error" | "warning", message, start, end, code }: start and end are offsets in the text, in UTF-16 units. The
    // code is there for the problems that the page offers to fix: "missing-padding".
    problems = [];
    errorCount = 0;
    warningCount = 0;
    // Sentences without a full stop, such as "3 spaces ignored"
    notes = [];

    error(message, start, end = start + 1, code = undefined) {
        this.errorCount++;
        this.#add("error", message, start, end, code);
    }

    warning(message, start, end = start + 1) {
        this.warningCount++;
        this.#add("warning", message, start, end);
    }

    note(note) {
        this.notes.push(note);
    }

    #add(severity, message, start, end, code) {
        if (this.problems.length < MAX_PROBLEMS) {
            this.problems.push({ severity, message, start, end: Math.max(end, start + 1), code });
        }
    }
}

// An error that is the user's to fix, with a message for them: text that can't be encoded, a key that can't be read...
export class UserError extends Error {
    // The place of the error in the text that was given, if it has one
    constructor(message, start, end) {
        super(message);
        this.name = "UserError";
        this.start = start;
        this.end = end;
    }
}

// Spaces, tabs, and what a copy from a web page or a document may add: no-break space, zero-width space, byte order mark
export function isSpace(code) {
    return code === 32 || code === 9 || code === 11 || code === 12 || code === 160 || code === 0x200B || code === 0xFEFF;
}

export function isLineBreak(code) {
    return code === 10 || code === 13;
}

// What the decoders that have no use for white space do with it: an error each when strict, otherwise one note for all.
// Returns the number of characters of white space at text[index], 0 if there is none.
export class WhitespaceReader {
    #count = 0;

    constructor(report, strict, formatName) {
        this.report = report;
        this.strict = strict;
        this.formatName = formatName;
    }

    read(text, index) {
        const code = text.charCodeAt(index);
        if (!isSpace(code) && !isLineBreak(code)) {
            return 0;
        }
        if (this.strict) {
            this.report.error(`White space: strict ${this.formatName} has none`, index);
        }
        this.#count++;
        return 1;
    }

    finish() {
        if (this.#count > 0 && !this.strict) {
            this.report.note(`${this.#count.toLocaleString("en-US")} white space character${this.#count === 1 ? "" : "s"} ignored`);
        }
    }
}
