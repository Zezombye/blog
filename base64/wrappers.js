// The ways to copy encoded data inside what uses it: a "data:" URI, an HTML tag, a JSON string...

// Each: for which data it makes sense (the type that sniff() found; always, if there is no test), and what it makes from
// { text, base64, type, name, label }:
// - text: the text of the encoded pane, in the format that is selected.
// - base64: the data in standard Base64, on one line, which is what a "data:" URI has whatever the format selected.
// - name: a file name for the data. label: the label of a PEM block of it.
const dataUri = ({ base64, type }) => `data:${type.mime};base64,${base64}`;

export const WRAPPERS = [
    { id: "dataUri", name: "Data URI", make: dataUri },
    { id: "css", name: "CSS url()", when: type => type.kind === "image" || type.mime.startsWith("font/"), make: data => `url("${dataUri(data)}")` },
    { id: "img", name: "HTML <img>", when: type => type.kind === "image", make: data => `<img src="${dataUri(data)}" alt="">` },
    { id: "favicon", name: "HTML favicon", when: type => type.kind === "image", make: data => `<link rel="icon" type="${data.type.mime}" href="${dataUri(data)}">` },
    { id: "markdown", name: "Markdown image", when: type => type.kind === "image", make: data => `![](${dataUri(data)})` },
    { id: "audio", name: "HTML <audio>", when: type => type.kind === "audio", make: data => `<audio controls src="${dataUri(data)}"></audio>` },
    { id: "video", name: "HTML <video>", when: type => type.kind === "video", make: data => `<video controls src="${dataUri(data)}"></video>` },
    { id: "iframe", name: "HTML <iframe>", when: type => type.kind === "pdf" || type.mime === "text/html", make: data => `<iframe src="${dataUri(data)}"></iframe>` },
    { id: "link", name: "HTML <a> that downloads", make: data => `<a href="${dataUri(data)}" download="${data.name.replaceAll('"', "&quot;")}">${data.name.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</a>` },
    { id: "json", name: "JSON string", make: ({ text }) => JSON.stringify(text) },
    { id: "basic", name: "Basic auth header", when: type => type.kind === "text", make: ({ base64 }) => `Authorization: Basic ${base64}` },
    { id: "pem", name: "PEM block", make: ({ base64, label }) => `-----BEGIN ${label}-----\n${base64.replace(/(.{64})(?=.)/g, "$1\n")}\n-----END ${label}-----` },
];

export function wrappersFor(type) {
    return WRAPPERS.filter(wrapper => wrapper.when === undefined || wrapper.when(type));
}
