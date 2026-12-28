import { defineConfig } from 'vitepress'
import imageFiguresPlugin from './markdown-it-image-figures.js';
import { inlineHighlightPlugin } from './markdown-it-inline-highlight.js';
import overpyLanguage from './overpy-highlight.json';
import highlightLanguage from './highlight-language.json';
import { typographicReplacerPlugin } from './markdown-it-typographic-replacer.js';
import { markdownItFancyListPlugin } from './markdown-it-fancy-lists.ts';
import { fixPunctuationWrapPlugin } from './markdown-it-fix-punctuation-wrap.js';
import { lazyMonacoCssPlugin } from './vite-lazy-monaco-css.js';
import { dataUri, fileDataUri, squareVariants } from './images.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The profile picture in smaller sizes, which the build adds to the site: one for the logo, and one for the previews of the pages that have no image
const [pfpLogo, pfpPreview] = await squareVariants(fileURLToPath(new URL("../articles/public/pfp.jpg", import.meta.url)), [64, 200]);

// https://vitepress.dev/reference/site-config
export default defineConfig({
    title: "Zezombye's Blog",
    //description: "Programming, self-improvement, and various stuff",
    description: "Zezombye's Blog",
    srcDir: "articles",
    cleanUrls: true,
    lang: "en-US",
    appearance: "force-dark",
    lastUpdated: true,
    markdown: {
        image: {
            //lazyLoading: false, //to avoid potential issues with images not loading due to poor connection
            lazyLoading: false,
        },
        math: true,

        languages: [overpyLanguage, highlightLanguage],
        defaultHighlightLang: 'overpy',
        codeTransformers: [
            {
                line(line, lineNb) {
                    if (line.children.length === 0) {
                        return;
                    }
                    //Add indent as a separate span to allow for comment wrapping
                    //console.log("Code transformer line:", JSON.stringify(line, null, 4), lineNb);
                    let indent = line.children[0].children[0].value.match(/^ */)[0];

                    line.children[0].children[0].value = line.children[0].children[0].value.replace(/^ */, "");

                    if (indent) { //putting an empty span element breaks the line height for some reason
                        //We put two indent spans; the first one will get displayed as 2 spaces for mobile, the second one is additional indent (eg for a comment) and should be kept.
                        let indentStart = indent.slice(0, Math.floor(indent.length/4)*4);
                        let additionalIndent = indent.slice(Math.floor(indent.length/4)*4);
                        if (additionalIndent) {
                            line.children.unshift({
                                type: 'element',
                                tagName: 'span',
                                properties: {
                                    class: "indent",
                                },
                                children: [{
                                    type: "text",
                                    value: additionalIndent,
                                }],
                            });
                        }
                        if (indentStart) {
                            line.children.unshift({
                                type: 'element',
                                tagName: 'span',
                                properties: {
                                    class: "indent indent-start",
                                },
                                children: [
                                    {
                                        "type": "text",
                                        "value": indentStart,
                                    }
                                ],
                            });
                        }
                    }
                    for (let child of line.children) {
                        //Unfortunately I did not find how to properly add includeExplanation to the shiki highlight, so this has to be changed if the theme changes.
                        if (child.properties.style === "--shiki-light:#6A737D;--shiki-dark:#6A737D") {
                            child.properties.class = "comment";

                            //Add a span with the comment start to allow for even neater wrapping
                            let commentStart = child.children[0].value.match(/^(\s*(\/\/|#|\/\*)\s*)/);
                            if (!commentStart) {
                                continue; //could be a continuation of a multiline comment
                            }
                            child.children[0].value = child.children[0].value.slice(commentStart[0].length);
                            child.children.unshift({
                                type: "element",
                                tagName: "span",
                                properties: {
                                    class: "comment-start",
                                },
                                children: [{
                                    type: "text",
                                    value: commentStart[0],
                                }],
                            })
                        }
                    }
                }
            }
        ],

        config: md => {
            md.use(imageFiguresPlugin, {
                figcaption: 'alt',
                lazyLoading: true,
                className: 'image-figures'
            });
            md.use(markdownItFancyListPlugin);
            md.use(inlineHighlightPlugin);
            md.use(typographicReplacerPlugin);
            md.use(fixPunctuationWrapPlugin);
            md.set({ breaks: true });
        },
        emoji: {
            enabled: false,
            shortcuts: {},
        },
    },
    themeConfig: {

        // In each page, as a data URI, to be there as soon as the page is shown
        logo: dataUri(pfpLogo.fileName, pfpLogo.content),

        outline: {
            level: [2, 3],
            label: "Table of contents",
        },

        footer: {
            message: `<a href="https://vitepress.dev">VitePress is goat</a> | <a href="https://github.com/Zezombye/blog/">Source</a> | © ${new Date().getFullYear()} Zezombye`,
        },
        socialLinks: [
            { icon: 'github', link: 'https://github.com/Zezombye' },
            { icon: 'twitter', link: 'https://twitter.com/Zezombye' },
            { icon: 'youtube', link: 'https://youtube.com/@Zezombye' },
        ],
        notFound: {
            quote: "If this is not a typo, please report it to me so I can fix it :)",
            linkText: "Go to homepage",
        }
    },
    transformPageData(pageData, { siteConfig }) {
        const isHomePage = pageData.frontmatter.layout === 'home';

        // The image of a hero, given as a public file, is put in the page as a data URI. Nothing makes a browser wait for an image before it shows the page: images never block rendering, and attributes such as fetchpriority or a preload only make them load sooner.
        const heroImage = pageData.frontmatter.hero?.image;
        if (heroImage?.src?.startsWith("/")) {
            heroImage.src = fileDataUri(path.join(siteConfig.srcDir, "public", heroImage.src));
        }

        const pageTitle = pageData.title || pageData.frontmatter.title || "Zezombye's Blog";
        const pageDescription = isHomePage ? "Programming, self-improvement, and various stuff" : pageData.frontmatter.description || "Zezombye's Blog";
        const pageImage = pageData.frontmatter.image ? "https://zez.dev/"+pageData.frontmatter.image.replace(".svg", ".jpg") : "https://zez.dev/"+pfpPreview.fileName;

        const relativePath = isHomePage ? "" : pageData.relativePath.replace(/\.md$/, "");

        pageData.frontmatter.head ??= [];

        pageData.frontmatter.head.push(
            ["meta", { property: "og:title", content: pageTitle}],
            ["meta", { name: "twitter:description", content: pageDescription}],
            ["meta", { name: "twitter:title", content: pageTitle}],
            ["meta", { name: "twitter:description", content: pageDescription}],
            ["meta", { name: "twitter:creator", content: "@Zezombye"}],
            ["meta", { name: "twitter:card", content: pageData.frontmatter.image ? "summary_large_image" : "summary"}],
            ["meta", { property: "og:image", content: pageImage }],
            ["meta", { name: "twitter:image", content: pageImage }],
            ["link", { rel: "canonical", href: `https://zez.dev/${relativePath}` }],
        );
        if (isHomePage) {
            return {
                description: pageDescription,
            }
        }
    },
    buildEnd(siteConfig) {
        for (const { fileName, content } of [pfpLogo, pfpPreview]) {
            fs.writeFileSync(path.join(siteConfig.outDir, fileName), content);
        }
    },
    sitemap: {
        hostname: "https://zez.dev",
    },
    vite: {
        plugins: [lazyMonacoCssPlugin],
    },
})
