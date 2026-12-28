// JSON Schema of a Discord component embed, for the editor of the https://zez.dev/discord page (articles/discord.md).
// From https://docs.discord.com/developers/link-previews/component-embeds, which says what embeds support, and
// https://docs.discord.com/developers/components/reference, which has the fields of each component.
// It is built here rather than written as JSON, as where a component can go is said in several places: the types that its parent
// takes, their names, and the snippets that the editor suggests there.

const ACTION_ROW = 1;
const BUTTON = 2;
const SECTION = 9;
const TEXT_DISPLAY = 10;
const THUMBNAIL = 11;
const MEDIA_GALLERY = 12;
const SEPARATOR = 14;
const CONTAINER = 17;
const COLLAPSIBLE = 24;
const OVERFLOW_MENU = 25;
const MENU_ACTION_ITEM = 26;

// In snippets, $1 and $2 are where the cursor goes, and "^" inserts what follows as is, instead of as a string
const CONTAINER_SNIPPET = { type: CONTAINER, components: ["^$0"] };
const TEXT_DISPLAY_SNIPPET = { type: TEXT_DISPLAY, content: "$1" };
const BUTTON_SNIPPET = { type: BUTTON, style: 5, label: "$1", url: "$2" };
const MENU_ACTION_ITEM_SNIPPET = { type: MENU_ACTION_ITEM, style: 3, label: "$1", url: "$2" };

// The components that can be in several places: the key of their definition, their name, and what the editor suggests for them
const COMPONENTS = new Map([
    [TEXT_DISPLAY, { key: "textDisplay", name: "Text Display", snippet: TEXT_DISPLAY_SNIPPET }],
    [SECTION, { key: "section", name: "Section", snippet: { type: SECTION, components: [TEXT_DISPLAY_SNIPPET], accessory: { type: THUMBNAIL, media: { url: "$2" } } } }],
    [THUMBNAIL, { key: "thumbnail", name: "Thumbnail", snippet: { type: THUMBNAIL, media: { url: "$1" } } }],
    [MEDIA_GALLERY, { key: "mediaGallery", name: "Media Gallery", snippet: { type: MEDIA_GALLERY, items: [{ media: { url: "$1" } }] } }],
    [SEPARATOR, { key: "separator", name: "Separator", snippet: { type: SEPARATOR, divider: true, spacing: 1 } }],
    [ACTION_ROW, { key: "actionRow", name: "Action Row", snippet: { type: ACTION_ROW, components: [BUTTON_SNIPPET] } }],
    [BUTTON, { key: "button", name: "Button", snippet: BUTTON_SNIPPET }],
    [COLLAPSIBLE, { key: "collapsible", name: "Collapsible", snippet: { type: COLLAPSIBLE, items: [{ label: "$1", components: [{ type: TEXT_DISPLAY, content: "$2" }] }] } }],
    [OVERFLOW_MENU, { key: "overflowMenu", name: "Overflow Menu", snippet: { type: OVERFLOW_MENU, groups: [{ components: [MENU_ACTION_ITEM_SNIPPET] }] } }],
]);

// A component of one of the given types. Its fields are checked against the definition of its type, rather than against every
// definition (anyOf), so that a type that can't be here is the only problem reported for it.
function oneOf(...types) {
    return {
        type: "object",
        required: ["type"],
        properties: {
            type: {
                enum: types,
                enumDescriptions: types.map(type => COMPONENTS.get(type).name),
            },
        },
        allOf: types.map(type => ({
            if: { required: ["type"], properties: { type: { const: type } } },
            then: { $ref: `#/definitions/${COMPONENTS.get(type).key}` },
        })),
        defaultSnippets: types.map(type => ({ label: COMPONENTS.get(type).name, body: COMPONENTS.get(type).snippet })),
    };
}

function component(type, description, { required = [], properties = {}, ...rest }) {
    return {
        type: "object",
        required: ["type", ...required],
        properties: {
            type: { description, const: type },
            id: { description: "Optional identifier, a 32-bit integer. Discord generates it if missing.", type: "integer" },
            ...properties,
        },
        ...rest,
    };
}

const media = { $ref: "#/definitions/media" };
const emoji = { $ref: "#/definitions/emoji" };
const altText = { description: "Alt text", type: ["string", "null"], maxLength: 1024 };
const spoiler = { description: "Whether it is blurred until clicked", type: "boolean", default: false };
const disabled = { type: "boolean", default: false };
const linkUrl = { type: "string", maxLength: 512 };

export default {
    $schema: "http://json-schema.org/draft-07/schema#",
    title: "Discord component embed",
    description: "At most 3,000 bytes once minified, 40 components and 10 Media Gallery items in all.",
    type: "object",
    required: ["component"],
    properties: {
        component: { $ref: "#/definitions/container" },
    },
    defaultSnippets: [{ label: "Component embed", body: { component: CONTAINER_SNIPPET } }],
    definitions: {
        media: {
            type: "object",
            required: ["url"],
            properties: {
                url: {
                    description: "http or https URL of at most 2,048 characters. Images: .png, .gif, .jpg, .jpeg, .webp, .avif. Videos, in Media Galleries only: .mp4, .webm, .mov.",
                    type: "string",
                    pattern: "^https?://",
                    patternErrorMessage: "Media URLs must use http or https.",
                    maxLength: 2048,
                },
            },
        },
        emoji: {
            type: "object",
            properties: {
                name: { description: "The emoji itself, or the name of a custom emoji", type: ["string", "null"] },
                id: { description: "Id of a custom emoji", type: ["string", "null"] },
                animated: { type: "boolean" },
            },
        },
        container: component(CONTAINER, "Container: the only component at the top level, which holds all the others", {
            required: ["components"],
            properties: {
                components: { type: "array", items: oneOf(TEXT_DISPLAY, SECTION, MEDIA_GALLERY, SEPARATOR, ACTION_ROW, COLLAPSIBLE) },
                accent_color: {
                    description: "Color of the bar on the left, as an RGB integer from 0 (0x000000) to 16777215 (0xFFFFFF)",
                    type: ["integer", "null"],
                    minimum: 0,
                    maximum: 0xFFFFFF,
                },
                spoiler,
            },
            defaultSnippets: [{ label: "Container", body: CONTAINER_SNIPPET }],
        }),
        textDisplay: component(TEXT_DISPLAY, "Text Display: text, as Discord Markdown", {
            required: ["content"],
            properties: {
                content: { type: "string", maxLength: 4000 },
            },
        }),
        section: component(SECTION, "Section: 1 to 3 Text Displays, with an accessory on their right", {
            required: ["components", "accessory"],
            properties: {
                components: { type: "array", minItems: 1, maxItems: 3, items: { $ref: "#/definitions/textDisplay" } },
                accessory: oneOf(THUMBNAIL, BUTTON, OVERFLOW_MENU),
            },
        }),
        thumbnail: component(THUMBNAIL, "Thumbnail: a square image, as the accessory of a Section", {
            required: ["media"],
            properties: {
                media,
                description: altText,
                spoiler,
                size: {
                    enum: [0, 1, 2, 3, 4],
                    enumDescriptions: ["Large Responsive", "Large", "Medium Responsive", "Medium", "Small"],
                    default: 0,
                },
            },
        }),
        mediaGallery: component(MEDIA_GALLERY, "Media Gallery: 1 to 10 images and videos. An embed can have 10 items in all.", {
            required: ["items"],
            properties: {
                items: {
                    type: "array",
                    minItems: 1,
                    maxItems: 10,
                    items: {
                        type: "object",
                        required: ["media"],
                        properties: { media, description: altText, spoiler },
                        defaultSnippets: [{ label: "Media Gallery item", body: { media: { url: "$1" } } }],
                    },
                },
            },
        }),
        separator: component(SEPARATOR, "Separator: a line, or space, between two components", {
            properties: {
                divider: { description: "Whether a line is shown", type: "boolean", default: true },
                spacing: { enum: [1, 2], enumDescriptions: ["Small padding", "Large padding"], default: 1 },
            },
        }),
        actionRow: component(ACTION_ROW, "Action Row: up to 5 Buttons and Overflow Menus", {
            required: ["components"],
            properties: {
                components: { type: "array", minItems: 1, maxItems: 5, items: oneOf(BUTTON, OVERFLOW_MENU) },
            },
        }),
        button: component(BUTTON, "Button, which can only be a link. Any key other than id, type, url, style, label, emoji and disabled makes the whole embed invalid.", {
            required: ["style", "url"],
            anyOf: [{ required: ["label"] }, { required: ["emoji"] }],
            additionalProperties: false,
            properties: {
                style: { description: "Link, the only style that component embeds have", const: 5 },
                label: { description: "Text of the button. A button needs a label, an emoji, or both.", type: "string", maxLength: 80 },
                emoji,
                url: linkUrl,
                disabled,
            },
        }),
        collapsible: component(COLLAPSIBLE, "Collapsible: 1 to 10 items that expand when clicked. It can't be inside another Collapsible.", {
            required: ["items"],
            properties: {
                items: {
                    type: "array",
                    minItems: 1,
                    maxItems: 10,
                    items: {
                        type: "object",
                        required: ["label", "components"],
                        properties: {
                            label: { description: "Plain text, without Markdown", type: "string", minLength: 1, maxLength: 100 },
                            description: { description: "Plain text, without Markdown", type: "string", minLength: 1, maxLength: 100 },
                            expanded: { type: "boolean", default: false },
                            components: { type: "array", minItems: 1, items: oneOf(TEXT_DISPLAY, SECTION, MEDIA_GALLERY, SEPARATOR, ACTION_ROW) },
                        },
                        defaultSnippets: [{ label: "Collapsible item", body: { label: "$1", components: [{ type: TEXT_DISPLAY, content: "$2" }] } }],
                    },
                },
            },
        }),
        overflowMenu: component(OVERFLOW_MENU, "Overflow Menu: a menu of at most 8 Menu Action Items, in 1 to 8 groups", {
            required: ["groups"],
            properties: {
                groups: {
                    type: "array",
                    minItems: 1,
                    maxItems: 8,
                    items: {
                        type: "object",
                        required: ["components"],
                        properties: {
                            label: { description: "Header above the group", type: "string", minLength: 1, maxLength: 80 },
                            components: { type: "array", minItems: 1, maxItems: 8, items: { $ref: "#/definitions/menuActionItem" } },
                        },
                        defaultSnippets: [{ label: "Overflow Menu group", body: { components: [MENU_ACTION_ITEM_SNIPPET] } }],
                    },
                },
            },
        }),
        menuActionItem: component(MENU_ACTION_ITEM, "Menu Action Item, which can only be a link. Any key other than id, type, url, style, label, description, emoji and disabled makes the whole embed invalid.", {
            required: ["style", "label", "url"],
            additionalProperties: false,
            properties: {
                style: { description: "Link, the only style that component embeds have", const: 3 },
                label: { type: "string", minLength: 1, maxLength: 80 },
                description: { description: "Shown below the label", type: "string", minLength: 1, maxLength: 100 },
                url: linkUrl,
                emoji,
                disabled,
            },
            defaultSnippets: [{ label: "Menu Action Item", body: MENU_ACTION_ITEM_SNIPPET }],
        }),
    },
};
