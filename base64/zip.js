// Makes a ZIP archive of files, without compressing them: what is put in one here is mostly Base64 text or files that are
// compressed already, and the point is to download several files as one.

import { utf8Bytes } from "./bytes.js";
import { crc32 } from "./hashes.js";
import { UserError } from "./report.js";

const MAX_SIZE = 0xFFFFFFFF;

// The time as MS-DOS has it, which is what ZIP has: [time, date]
function dosDateTime(date) {
    return [
        date.getHours() << 11 | date.getMinutes() << 5 | date.getSeconds() >> 1,
        Math.max(0, date.getFullYear() - 1980) << 9 | date.getMonth() + 1 << 5 | date.getDate(),
    ];
}

// files: [{ name, bytes }]. Names that are there several times get a number. Returns the parts of the archive, for a Blob.
export function makeZip(files, date = new Date()) {
    const [time, day] = dosDateTime(date);
    const parts = [];
    const directory = [];
    const usedNames = new Set();
    let offset = 0;
    for (const file of files) {
        let name = file.name;
        for (let copy = 2; usedNames.has(name); copy++) {
            name = file.name.replace(/(\.[^.]*)?$/, ` (${copy})$1`);
        }
        usedNames.add(name);
        const nameBytes = utf8Bytes(name);
        const crc = crc32(file.bytes);
        // What the header of the file and its entry in the directory have in common: version 2.0, names in UTF-8, no compression
        const common = new DataView(new ArrayBuffer(26));
        common.setUint16(0, 20, true);
        common.setUint16(2, 0x0800, true);
        common.setUint16(4, 0, true);
        common.setUint16(6, time, true);
        common.setUint16(8, day, true);
        common.setUint32(10, crc, true);
        common.setUint32(14, file.bytes.length, true);
        common.setUint32(18, file.bytes.length, true);
        common.setUint16(22, nameBytes.length, true);
        common.setUint16(24, 0, true);

        const header = new Uint8Array(30 + nameBytes.length);
        new DataView(header.buffer).setUint32(0, 0x04034B50, true);
        header.set(new Uint8Array(common.buffer), 4);
        header.set(nameBytes, 30);

        const entry = new Uint8Array(46 + nameBytes.length);
        const entryView = new DataView(entry.buffer);
        entryView.setUint32(0, 0x02014B50, true);
        entryView.setUint16(4, 20, true);
        entry.set(new Uint8Array(common.buffer), 6);
        entryView.setUint32(42, offset, true);
        entry.set(nameBytes, 46);

        parts.push(header, file.bytes);
        directory.push(entry);
        offset += header.length + file.bytes.length;
        if (offset > MAX_SIZE || files.length > 0xFFFF) {
            throw new UserError("Too much for a ZIP archive without the ZIP64 extension, which this page doesn't write: 4 GB, or 65,535 files");
        }
    }
    const directorySize = directory.reduce((size, entry) => size + entry.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054B50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, directorySize, true);
    end.setUint32(16, offset, true);
    return [...parts, ...directory, new Uint8Array(end.buffer)];
}
