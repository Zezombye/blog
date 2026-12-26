import type { Config } from "@netlify/edge-functions";

// Test of the Mastodon-style embed that fixupx.com gets from Discord, to see whether it can show more than one video.
// /discord-mastodon/1 and /discord-mastodon/2 serve the tags of a fixupx.com page, with the first video or both videos of
// https://x.com/aj_dev_smith/status/2136537000954175521 (one from the post, one from the post it quotes).
// Discord reads the activity+json link, then fetches the post from /api/v1/statuses/{id}, as from a Mastodon server.
// The link's own URL redirects there too, in case Discord fetches it.

const ORIGIN = "https://zez.dev";
const TWEET_URL = "https://x.com/aj_dev_smith/status/2136537000954175521";
const AVATAR_URL = "https://pbs.twimg.com/profile_images/1657484206518280192/fpHqBs1a_200x200.jpg";

// What fixupx.com sends, except for the second video, which it leaves out because the post has media of its own.
// Like fixupx.com, the videos go through api.fxtwitter.com's redirect to video.twimg.com, and sizes over 1920 are halved.
const VIDEOS = [
    {
        id: "2136536234587774976",
        url: "https://video.twimg.com/amplify_video/2136536234587774976/vid/avc1/2076x1804/Gv1rT-waNs0JmMOM.mp4?tag=29",
        previewUrl: "https://pbs.twimg.com/amplify_video_thumb/2136536234587774976/img/sJTry4hQi5F4l6g8.jpg",
        width: 1038,
        height: 902,
    },
    {
        id: "2135284356901945344",
        url: "https://video.twimg.com/amplify_video/2135284356901945344/vid/avc1/1920x1080/YUebh0WRVi5w_cTo.mp4?tag=29",
        previewUrl: "https://pbs.twimg.com/amplify_video_thumb/2135284356901945344/img/CjieaPidz1loonRm.jpg",
        width: 1920,
        height: 1080,
    },
];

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

    const match = url.pathname.match(/^\/(discord-mastodon|users\/aj_dev_smith\/statuses|api\/v1\/statuses)\/(\d+)$/);
    const videoCount = match === null ? 0 : Number(match[2]);
    if (match === null || videoCount < 1 || videoCount > VIDEOS.length) {
        return new Response(`Not found: use /discord-mastodon/1 to /discord-mastodon/${VIDEOS.length}.\n`, {
            status: 404,
            headers: { "content-type": "text/plain; charset=utf-8" },
        });
    }
    if (match[1] === "discord-mastodon") {
        return new Response(page(videoCount), {
            headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        });
    }
    if (match[1] === "users/aj_dev_smith/statuses") {
        return Response.redirect(`${ORIGIN}/api/v1/statuses/${videoCount}`, 302);
    }
    return Response.json(status(videoCount), { headers: { "cache-control": "no-store" } });
};

export const config: Config = {
    path: ["/discord-mastodon/*", "/users/aj_dev_smith/statuses/*", "/api/v1/statuses/*"],
};

function page(videoCount: number): string {
    const label = `${videoCount} video${videoCount === 1 ? "" : "s"}`;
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
<link rel="alternate" type="application/activity+json" href="${ORIGIN}/users/aj_dev_smith/statuses/${videoCount}"/>
</head>
<body>
<p>Mastodon embed test with ${label}. Discord gets the post from <a href="/api/v1/statuses/${videoCount}">/api/v1/statuses/${videoCount}</a>.</p>
</body>
</html>
`;
}

// Mastodon v1 status, with the same fields as fixupx.com's
function status(videoCount: number) {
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
        content: CONTENT,
        spoiler_text: "",
        visibility: "public",
        application: { website: null },
        media_attachments: VIDEOS.slice(0, videoCount).map(video => ({
            id: video.id,
            type: "video",
            url: `https://api.fxtwitter.com/2/go?url=${encodeURIComponent(video.url)}`,
            preview_url: video.previewUrl,
            remote_url: null,
            preview_remote_url: null,
            text_url: null,
            description: null,
            meta: {
                original: {
                    width: video.width,
                    height: video.height,
                    size: `${video.width}x${video.height}`,
                    aspect: video.width / video.height,
                },
            },
        })),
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
