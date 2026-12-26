import type { Config } from "@netlify/edge-functions";

// Test of the Mastodon-style embed that fixupx.com gets from Discord.
// /discord-mastodon/{id} serves the tags of a fixupx.com page for https://x.com/aj_dev_smith/status/2136537000954175521, with an
// activity+json link to /users/aj_dev_smith/statuses/{id}. Discord reads it, then fetches the post from /api/v1/statuses/...,
// as from a Mastodon server. The link's own URL redirects there too, in case Discord fetches it.
// {id} is everything after /discord-mastodon/, slashes and query string included, to test what Discord passes on: the post's text
// starts with the path that Discord requested, and every request is logged, which shows it even when Discord shows no embed.

const ORIGIN = "https://zez.dev";
const TWEET_URL = "https://x.com/aj_dev_smith/status/2136537000954175521";
const AVATAR_URL = "https://pbs.twimg.com/profile_images/1657484206518280192/fpHqBs1a_200x200.jpg";

// Like fixupx.com, the video goes through api.fxtwitter.com's redirect to video.twimg.com, and sizes over 1920 are halved.
// Discord showed only this one when the post also had the quoted post's video.
const VIDEO = {
    id: "2136536234587774976",
    url: "https://video.twimg.com/amplify_video/2136536234587774976/vid/avc1/2076x1804/Gv1rT-waNs0JmMOM.mp4?tag=29",
    previewUrl: "https://pbs.twimg.com/amplify_video_thumb/2136536234587774976/img/sJTry4hQi5F4l6g8.jpg",
    width: 1038,
    height: 902,
};

const PAGE_PREFIX = "/discord-mastodon/";
const ACTIVITY_PREFIX = "/users/aj_dev_smith/statuses/";
const API_PREFIX = "/api/v1/statuses/";

// fixupx.com puts U+FE00 after line breaks, to keep empty lines
const CONTENT = "oh cool I'm going to use this to learn all star<br><br>"
    + `<blockquote><b><a href="https://x.com/colooooors/status/2135285539339121084">Quoting</a> david (<a href="https://x.com/colooooors">@colooooors</a>)</b><br>\uFE00<br>`
    + "I made a photorealistic pianist that plays any MIDI file in your browser.<br>\uFE00\uFE00<br>\uFE00\uFE00"
    + `Pick from 300+ pieces or drop in your own: <a href="https://piano.colooooors.pages.dev/">https://piano.colooooors.pages.dev/</a></blockquote>`;

export default async (request: Request) => {
    const url = new URL(request.url);
    // Only on zez.dev itself, as its subdomains are other sites
    if (url.hostname !== "zez.dev") {
        return;
    }
    console.log(`Mastodon test: ${request.method} ${request.url} (${request.headers.get("user-agent")})`);

    const prefix = [PAGE_PREFIX, ACTIVITY_PREFIX, API_PREFIX].find(prefix => url.pathname.startsWith(prefix));
    // Everything after the prefix as it was sent, percent-encoded, query string included
    const id = prefix === undefined ? "" : request.url.slice(url.origin.length + prefix.length);
    if (id === "") {
        return new Response(`Not found: use ${PAGE_PREFIX}{id}, where {id} can be anything.\n`, {
            status: 404,
            headers: { "content-type": "text/plain; charset=utf-8" },
        });
    }
    if (prefix === PAGE_PREFIX) {
        return new Response(page(id), {
            headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        });
    }
    if (prefix === ACTIVITY_PREFIX) {
        return Response.redirect(`${ORIGIN}${API_PREFIX}${id}`, 302);
    }
    return Response.json(status(id), { headers: { "cache-control": "no-store" } });
};

export const config: Config = {
    path: ["/discord-mastodon/*", "/users/aj_dev_smith/statuses/*", "/api/v1/statuses/*"],
};

function page(id: string): string {
    const label = `id of ${id.length} characters`;
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<link rel="canonical" href="${TWEET_URL}"/>
<meta property="og:url" content="${TWEET_URL}"/>
<meta property="twitter:site" content="@aj_dev_smith"/>
<meta property="twitter:creator" content="@aj_dev_smith"/>
<meta property="theme-color" content="#6363ff"/>
<meta property="twitter:title" content="A.J. (@aj_dev_smith)"/>
<link rel="apple-touch-icon" href="${AVATAR_URL}"/>
<meta property="twitter:card" content="player"/>
<meta property="og:title" content="A.J. (@aj_dev_smith)"/>
<meta property="og:description" content="oh cool I&#39;m going to use this to learn all star

Quoting david (@colooooors)

I made a photorealistic pianist that plays any MIDI file in your browser."/>
<meta property="og:site_name" content="zez.dev Mastodon test: ${label}"/>
<link rel="alternate" type="application/activity+json" href="${escapeHtml(ORIGIN + ACTIVITY_PREFIX + id)}"/>
</head>
<body>
<p>Mastodon embed test, ${label}. Discord should get the post from <a href="${escapeHtml(API_PREFIX + id)}">${escapeHtml(API_PREFIX + id)}</a>.</p>
</body>
</html>
`;
}

// Mastodon v1 status, with the same fields as fixupx.com's. The text starts with the path that was requested, cut in the middle if long.
function status(id: string) {
    const shownId = id.length > 300 ? `${id.slice(0, 150)}…${id.slice(-150)}` : id;
    return {
        id: "2136537000954175521",
        url: TWEET_URL,
        uri: TWEET_URL,
        created_at: "2026-12-25T18:58:10.000Z",
        edited_at: null,
        reblog: null,
        in_reply_to_id: null,
        in_reply_to_account_id: null,
        language: "en",
        content: `Requested ${escapeHtml(API_PREFIX + shownId)} (id of ${id.length} characters)<br><br>${CONTENT}`,
        spoiler_text: "",
        visibility: "public",
        application: { website: null },
        media_attachments: [{
            id: VIDEO.id,
            type: "video",
            url: `https://api.fxtwitter.com/2/go?url=${encodeURIComponent(VIDEO.url)}`,
            preview_url: VIDEO.previewUrl,
            remote_url: null,
            preview_remote_url: null,
            text_url: null,
            description: null,
            meta: {
                original: {
                    width: VIDEO.width,
                    height: VIDEO.height,
                    size: `${VIDEO.width}x${VIDEO.height}`,
                    aspect: VIDEO.width / VIDEO.height,
                },
            },
        }],
        account: {
            id: "1107412723183349761",
            display_name: "A.J.",
            username: "aj_dev_smith",
            acct: "aj_dev_smith",
            url: TWEET_URL,
            uri: TWEET_URL,
            created_at: "2019-03-17T22:45:42.000Z",
            locked: false,
            bot: false,
            discoverable: true,
            indexable: false,
            group: false,
            avatar: AVATAR_URL,
            avatar_static: AVATAR_URL,
            header: "",
            header_static: "",
            followers_count: 2063,
            following_count: 388,
            statuses_count: 744,
            hide_collections: false,
            noindex: false,
            emojis: [],
            roles: [],
            fields: [],
        },
        mentions: [],
        tags: [],
        emojis: [],
        card: null,
        poll: null,
    };
}

function escapeHtml(text: string): string {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}
