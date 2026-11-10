import Markdoc, { type Schema } from '@markdoc/markdoc';

export const postDocument: Schema = {
  ...Markdoc.nodes.document,
  transform(node, config) {
    const children = node.transformChildren(config);
    const title = config.variables?.postTitle;
    if (typeof title === 'string') {
      const first = children[0];
      if (
        Markdoc.Tag.isTag(first) &&
        first.name === 'h1' &&
        first.children.every((child) => typeof child === 'string') &&
        first.children.join('') === title
      ) {
        children.shift();
      }
      for (const child of children) {
        if (Markdoc.Tag.isTag(child) && child.name === 'h1') child.name = 'h2';
      }
    }
    return new Markdoc.Tag('article', node.transformAttributes(config), children);
  },
};

// Saved overlays may predate the document transform. Keep their resolved image URLs.
export function normalizeSavedPostHtml(html: string, title: string) {
  const heading = Markdoc.renderers.html(new Markdoc.Tag('h1', {}, [title]));
  const prefix = '<article>' + heading;
  const body = html.startsWith(prefix) ? '<article>' + html.slice(prefix.length) : html;
  return body.replace(/<(\/?)h1(?=>|\s)/g, '<$1h2');
}
