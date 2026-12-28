// The page's side of worker.js: call("decode", text, options) returns a promise of what decode() returns in the worker.

import CodecWorker from "./worker.js?worker";
import { UserError } from "./report.js";

export class Codec {
    #worker = new CodecWorker();
    // The functions that settle the promise of each call that isn't answered yet, by the id of the call
    #pending = new Map();
    #lastId = 0;

    constructor() {
        this.#worker.onmessage = ({ data: { id, result, error } }) => {
            const { resolve, reject } = this.#pending.get(id);
            this.#pending.delete(id);
            if (error === undefined) {
                resolve(result);
            } else if (error.name === "UserError") {
                reject(new UserError(error.message, error.start, error.end));
            } else {
                reject(Object.assign(new Error(`In the Base64 worker: ${error.message}`), { stack: error.stack }));
            }
        };
        // The worker itself failed, such as its script not loading: no call will be answered
        this.#worker.onerror = event => {
            const error = new Error(`The Base64 worker failed: ${event.message ?? "it could not be loaded"}`);
            for (const { reject } of this.#pending.values()) {
                reject(error);
            }
            this.#pending.clear();
        };
    }

    call(method, ...args) {
        return new Promise((resolve, reject) => {
            const id = ++this.#lastId;
            this.#pending.set(id, { resolve, reject });
            this.#worker.postMessage({ id, method, args });
        });
    }

    terminate() {
        this.#worker.terminate();
    }
}
