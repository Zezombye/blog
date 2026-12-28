// Monaco, the editor of VS Code, as the VsCode component uses it: every feature of the editor, but only the languages that the
// pages need. To be imported with import(), from the browser: it is several megabytes, and doesn't load on the server.

// The paths have their ".js": without it, Vite 5 takes the "/js" of "/json/" for the extension, and doesn't find the file
import { MarkerSeverity, Uri, editor } from "monaco-editor/editor.js";
// The JSON language loads every feature when it starts, which is too late for the editors that already exist
import "monaco-editor/features/register.all.js";
// Languages: add the ones that a page needs. A definition only highlights; a feature also completes and validates, from a worker.
import "monaco-editor/languages/definitions/html/register.js";
import "monaco-editor/languages/definitions/xml/register.js";
import { jsonDefaults } from "monaco-editor/languages/features/json/register.js";
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";
import JsonWorker from "monaco-editor/languages/features/json/json.worker.js?worker";

self.MonacoEnvironment = {
    getWorker: (workerId, label) => label === "json" ? new JsonWorker() : new EditorWorker(),
};

// Where the editors put what can go beyond their edges, such as hovers and suggestions. Outside of the page's content, whose
// styles would apply to them, and of the editors' containers, which would clip them. The page has one, which this module finds
// again when the dev server loads it anew, after a change.
const OVERFLOW_WIDGETS_ID = "vscode-overflow-widgets";
export const overflowWidgets = document.getElementById(OVERFLOW_WIDGETS_ID) ?? createOverflowWidgets();

function createOverflowWidgets() {
    const node = document.createElement("div");
    node.id = OVERFLOW_WIDGETS_ID;
    node.className = "monaco-editor";
    document.body.append(node);
    return node;
}

// Monaco has one list of schemas for all JSON models, and each change of the list stops the JSON worker and starts another. So a
// schema is added once, the first time that a model needs it, and stays: it applies to the models of its directory, which is in
// their URI. Editors can then come and go, as they do at each hot reload of a component, without the list changing.
const schemaDirectories = new Map();
let modelCount = 0;

function updateJsonOptions() {
    jsonDefaults.setDiagnosticsOptions({
        validate: true,
        // As strict as JSON.parse
        allowComments: false,
        trailingCommas: "error",
        schemas: Array.from(schemaDirectories, ([schema, directory]) => ({ uri: `inmemory://schema/${directory}`, fileMatch: [`${directory}/*`], schema })),
    });
}
updateJsonOptions();

// The model of an editor. With a schema, a JSON model is validated against it, and completed from it. Schemas are told apart as
// objects: models with the same schema must be given the same object.
export function createModel(text, language, schema) {
    let directory = "no-schema";
    if (schema !== undefined) {
        if (!schemaDirectories.has(schema)) {
            schemaDirectories.set(schema, `schema-${schemaDirectories.size + 1}`);
            updateJsonOptions();
        }
        directory = schemaDirectories.get(schema);
    }
    modelCount++;
    return editor.createModel(text, language, Uri.parse(`inmemory://model/${directory}/${modelCount}`));
}

export { MarkerSeverity, editor };
