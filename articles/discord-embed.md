---
aside: false
otherArticles: false
---

<script setup>

import { useTemplateRef } from "vue"
import DiscordEmbedUrlMaker from "../components/DiscordEmbedUrlMaker.vue"
import mastodonExample from "../discord/mastodon-example.json?raw"

const urlMaker = useTemplateRef("urlMaker")

</script>

# Discord embed tester

Paste a [component embed](https://docs.discord.com/developers/link-previews/component-embeds) JSON, `<meta .../>` tags, or a [Mastodon status](#mastodon-embeds), each in its tab. If the URL would be too long for Discord, it is compressed.

A query string does nothing: add one to a URL, such as `?2`, for Discord to preview the embed again instead of showing the preview that it kept.

<DiscordEmbedUrlMaker ref="urlMaker"/>

## Mastodon embeds

When a page has this tag:

```html
<link rel="alternate" type="application/activity+json"
      href="https://{host}/users/{user}/statuses/{id}">
```

Discord fetches the status from the Mastodon API of that host, `https://{host}/api/v1/statuses/{id}`, and makes the embed from its JSON instead of the page's Open Graph tags. This is how fixupx.com makes its embeds.

- Discord only checks the shape of the link: `{id}` can only have letters and digits. With any other ASCII character, Discord shows the Open Graph tags.
- Discord drops the query string: from `/users/a/statuses/1?abc`, it fetches `/api/v1/statuses/1`.
- Links of 2,000 characters work (tested with a 2,000-digit id).
- From the Mastodon tab, this page makes `/d/${compressed status}` URLs, whose activity link is `/users/a/statuses/{compressed status}`. The status is compressed like other embeds, then written in base62 (letters and digits): the bytes, after a 0x01 byte that keeps their leading zeros, as one big number. This is 0.8% longer than base64url.

### Testing activity links

`https://zez.dev/discord-mastodon/{anything}` is a page whose activity link is `https://zez.dev/users/a/statuses/{anything}`, with everything after `/discord-mastodon/` as the browser sent it, percent-encoded or not, query string included. When the id isn't a compressed status, the API answers with a status that says why, followed by what Discord requested: the id after `/api/v1/statuses/` and the query string, with their lengths. The id `example` serves the example below. The footer shows the page's `og:site_name`, "Mastodon test: id of N characters", the length of what the page put after `/users/a/statuses/`. If Discord shows "Mastodon status not fetched", it didn't accept the activity link.

### What Discord shows

Tested with a status for each field, with the field's name as its value.

- Author: `account.display_name` and "(@`account.username`@{host})", cut at about 70 characters, linking to `account.url`, with `account.avatar` as a round icon (not `avatar_static`). With an empty `display_name`, only "@{username}@{host}"; with an empty `username`, "(@@{host})".
- Reply: with `in_reply_to_account_id`, Discord fetches `/api/v1/accounts/{in_reply_to_account_id}` and shows "↩ {display_name}" of that account above the text, in small text with a gray ↩ (or "↩ @{username}@{host}" with an empty `display_name`), linking to the account's `url`, without its avatar. `in_reply_to_id` isn't needed. fixupx.com doesn't use this: it starts `content` with the following, which looks the same, but with a ↩ in the color of the text.
  ```html
  <sub>↩ <a href="{profile URL}">{name} (@{handle})</a></sub><br>
  ```
- Title: `spoiler_text`, linking to the pasted URL. `sensitive` doesn't blur the media.
- Text: `content`, cut (followed by `…`, in the middle of a word) after 1,000 UTF-8 bytes of its Markdown: letters, digits, spaces and commas count 1, "é" and "ß" 2, "あ" 3, and Markdown characters such as "." and "-" count 2, escaped with a backslash, as line breaks seem to. Formatting doesn't count: neither the `**` of bold nor the URLs of links, whose text isn't escaped. Also cut after 20 lines, and after about 200 emoji, without `…` (199 😀 showed). As HTML: `br`, `b`, `i`, `a`, `sub` (small text), `blockquote`, `code` and `pre` work, and so do the links of mentions and hashtags, without `mentions` and `tags`. fixupx.com puts U+FE00 after line breaks, to keep empty lines, and ends `content` with its counts: a `b` of emoji that are links, each followed by its count and `&ensp;`. After the text, the `description` of the first image.
- Poll: the `title` of each of `poll.options`, as a list, without the counts.
- Quote (`quote.quoted_status`, as Mastodon 4.4 has them): its `account.display_name`, linking to its `url`, then its `spoiler_text` and its `content`. Not its media.
- Media: the `url` of images (not `preview_url` nor the remote URLs), and the `url` of videos, with `preview_url` as their cover: an image that must load, shown whole inside the player (like `object-fit: contain`), which keeps the video's aspect ratio. `meta` isn't needed. Several images show in a grid, like a Media Gallery (over 20 show), but only the first video. After an image, a video doesn't show; after a video, an image doesn't show either, but becomes the video's cover.
- Footer: the page's `og:site_name` (or the `provider_name` of its oEmbed, which fixupx.com has), with the page's `apple-touch-icon` as its icon (not its `rel="icon"`), and `created_at` as the time.
- Color bar: the page's `theme-color`, else #6363ff, Mastodon's purple. Gray when Discord shows the Open Graph tags instead.
- Discord custom emoji (`<:name:id>`) only show in the title and in the quoted status's author and title: not in the text, the author, the poll, the image descriptions nor the footer. Mastodon custom emoji (`:shortcode:` with `emojis`) don't show.
- Ignored: `url`, the counts, `edited_at`, `language`, `text`, `application`, `card`, `mentions`, `tags`, `emojis`, and the account's `note`, `bot`, `locked`, `roles`, `fields`, counts and header.
- No embed at all: when fields are missing (even with `id`, `created_at`, `content`, `media_attachments` and an account with 6 fields), when the account's `avatar` isn't a URL (empty or "none"; a URL that gives 404 shows a broken image instead), when a video's `preview_url` isn't an image that loads (null, empty, a 404, or the video's own URL), and when `/api/v1/accounts/{in_reply_to_account_id}` doesn't answer with an account. The page warns of avatars and covers that aren't http(s) URLs, and of covers that are the video itself.

### What the URL carries

Only what Discord shows: the server fills in every other field of a Mastodon status, which Discord needs, and keeps the fields of the URL as they are.

- `content`, `spoiler_text`, and `created_at` (the time of the request if missing).
- `account`: `display_name`, `username`, `url` and `avatar` (default the favicon).
- `in_reply_to_account`, which isn't part of a Mastodon status: an account like `account`, which the server turns into `in_reply_to_account_id`, the base62 of its JSON. `/api/v1/accounts/{id}` then serves the account. Its `url` can be the replied post's, which the "↩" line then links to.
- `media_attachments`: `url`, `type` (`image` or `video`; if missing, video when the URL ends in .mp4, .webm or .mov), `preview_url` for the cover of videos, `description`, and `meta.original` with `width` and `height`.
- `poll.options`, each with its `title`.
- `quote.quoted_status`, with the same fields as the status.
- `page`, which isn't part of the status: the tags of the `/d/$` page, which Discord reads before fetching the status. `site_name` (default "Discord embed tester") and `icon` (default the favicon) for the footer, and `theme_color` (none by default).

### Not verified yet

- Which other punctuation counts 2, whether the limits of the text also apply to the quoted status's, and whether the "↩" line counts in the 20 lines.
- Whether the player takes its aspect ratio from `meta` or from the video.

If Discord shows "Mastodon status not fetched", it used the page's Open Graph tags: it didn't fetch the status, or couldn't use it. If the id in the API URL isn't a valid status, the API returns a status that describes the error. Every request to the activity link and the API is logged in the Netlify function logs, which shows whether Discord fetched the activity link itself.

### Example

<button class="btn" @click="urlMaker.load('mastodon', mastodonExample)">Use this example</button>

<<< ../discord/mastodon-example.json
