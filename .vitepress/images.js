// What the build does with the images of the site: data URIs, for the images that a page must not be shown without, and smaller variants.

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const MIME_TYPES = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
};

// The data URI of an image, from its content. The type is the one of the file name's extension.
export function dataUri(fileName, content) {
    const mimeType = MIME_TYPES[path.extname(fileName).toLowerCase()];
    if (mimeType === undefined) {
        throw new Error(`Can't make a data URI of ${fileName}: its extension is not one of ${Object.keys(MIME_TYPES).join(", ")}`);
    }
    return `data:${mimeType};base64,${content.toString("base64")}`;
}

// The data URI of an image file
export function fileDataUri(file) {
    return dataUri(file, fs.readFileSync(file));
}

// Square variants of an image, one for each size, in the image's format. Each has its content and its file name, which is the image's with the size: pfp_64x64.jpg for pfp.jpg.
export function squareVariants(file, sizes) {
    const { name, ext } = path.parse(file);
    return Promise.all(sizes.map(async size => ({
        fileName: `${name}_${size}x${size}${ext}`,
        // The JPEG quality, when the image is a JPEG, is above the default, for an image that has already lost in quality once
        content: await sharp(file).resize(size, size).jpeg({ quality: 90, force: false }).toBuffer(),
    })));
}
