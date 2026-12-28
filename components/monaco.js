// Monaco, the editor of VS Code, as the VsCode component uses it: every feature of the editor, but only the languages that the
// pages need. To be imported with import(), from the browser: it is several megabytes, and doesn't load on the server.

// The paths have their ".js": without it, Vite 5 takes the "/js" of "/json/" for the extension, and doesn't find the file
import { editor } from "monaco-editor/editor.js";
// The JSON language loads every feature when it starts, which is too late for the editors that already exist
import "monaco-editor/features/register.all.js";
// Languages: add the ones that a page needs. A definition only highlights; a feature also completes and validates, from a worker.
import "monaco-editor/languages/definitions/html/register.js";
import { jsonDefaults } from "monaco-editor/languages/features/json/register.js";
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";
import JsonWorker from "monaco-editor/languages/features/json/json.worker.js?worker";

self.MonacoEnvironment = {
    getWorker: (workerId, label) => label === "json" ? new JsonWorker() : new EditorWorker(),
};

// Where the editors put what can go beyond their edges, such as hovers and suggestions. Outside of the page's content, whose
// styles would apply to them, and of the editors' containers, which would clip them.
export const overflowWidgets = document.createElement("div");
overflowWidgets.className = "monaco-editor";
document.body.append(overflowWidgets);

// Monaco has one list of schemas for all JSON models, each with the models that it applies to
const schemasByModel = new Map();

function updateJsonOptions() {
    jsonDefaults.setDiagnosticsOptions({
        validate: true,
        // As strict as JSON.parse
        allowComments: false,
        trailingCommas: "error",
        schemas: Array.from(schemasByModel, ([modelUri, schema]) => ({ uri: `${modelUri}/schema`, fileMatch: [modelUri], schema })),
    });
}
updateJsonOptions();

// Validates a JSON model against the schema, and completes from it. Without schema, stops doing so.
export function setJsonSchema(model, schema) {
    const modelUri = model.uri.toString();
    if (schema !== undefined) {
        schemasByModel.set(modelUri, schema);
    } else if (!schemasByModel.delete(modelUri)) {
        return;
    }
    updateJsonOptions();
}

export { editor };
