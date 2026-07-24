import rss from '@astrojs/rss';
import { getPublishedPosts, getPostHref } from '@lib/posts';
import { SITE } from '@lib/site';

export async function GET(context: { site?: URL }) {
  const posts = await getPublishedPosts();

  return rss({
    title: SITE.title,
    description: SITE.description,
    site: context.site ?? SITE.url,
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.publishedOn,
      link: getPostHref(post),
      categories: post.data.tags,
    })),
    customData: '<language>en-us</language>',
  });
}
