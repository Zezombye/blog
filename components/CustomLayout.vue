<template>
    <Layout>
        <template #home-features-before>
            <AllArticles/>
        </template>
        <template #doc-bottom>
            <AllArticles v-if="frontmatter.otherArticles !== false"/>
        </template>
        <template #aside-outline-before>
            <AsideTitle/>
        </template>
    </Layout>
</template>

<script setup>
import DefaultTheme from 'vitepress/theme-without-fonts'
import { useData } from 'vitepress';
import AllArticles from './AllArticles.vue';
import AsideTitle from './AsideTitle.vue';
const Layout = DefaultTheme.Layout;
// Pages can set "otherArticles: false", as they can set "aside: false"
const { frontmatter } = useData();
</script>
