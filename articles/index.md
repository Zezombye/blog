---
# https://vitepress.dev/reference/default-theme-home-page
layout: home

hero:
  name: "Zezombye's Blog"
  #text: ""
  tagline: "Programming, self\u2011improvement, and various stuff"
  #actions:
  #  - theme: brand
  #    text: OverPy
  #    link: /overpy
  #  - theme: alt
  #    text: API Examples
  #    link: /api-examples

  #The build puts this image in the page, as a data URI (transformPageData in .vitepress/config.mjs), for instant loading: else the gradient is visible without the image while it is loading, which is ugly
  image:
    src: /pfp.jpg
    #Decoded before the page is painted, not after
    decoding: sync
  actions:
    - theme: alt
      text: GitHub
      link: https://github.com/Zezombye
    - theme: alt
      text: Twitter
      link: https://x.com/Zezombye
    - theme: alt
      text: YouTube
      link: https://youtube.com/Zezombye

---
