// VitePress builds all the CSS of the site into one file, which every page loads. This keeps the CSS of Monaco (180 kB) out of it:
// each CSS file that Monaco imports becomes a module that adds it to the page, so it is loaded with Monaco, by the pages that use it
// (see components/monaco.js). Only when building: the dev server only loads the CSS that a page imports.

const PREFIX = "\0lazy-monaco-css:";
// Without it, the module's name would end with ".css", and Vite would read the module as CSS
const SUFFIX = ".js";

export const lazyMonacoCssPlugin = {
    name: "lazy-monaco-css",
    apply: "build",
    enforce: "pre",
    async resolveId(source, importer, options) {
        if (!source.endsWith(".css")) {
            return;
        }
        const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
        if (resolved?.id.includes("/node_modules/monaco-editor/")) {
            return PREFIX + resolved.id + SUFFIX;
        }
    },
    load(id) {
        if (id.startsWith(PREFIX)) {
            const cssFile = id.slice(PREFIX.length, -SUFFIX.length);
            // "?inline" gives the CSS as a string, and leaves it out of the CSS file
            return `import css from ${JSON.stringify(cssFile + "?inline")};
const style = document.createElement("style");
style.textContent = css;
document.head.append(style);
`;
        }
    },
};
