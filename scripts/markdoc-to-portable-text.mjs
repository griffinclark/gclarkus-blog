import Markdoc from '@markdoc/markdoc';

export function toPortableText(source, { title, imageUrl = path => path } = {}) {
  const ast = Markdoc.parse(source);
  let sequence = 0;
  const key = () => 'b' + (++sequence);
  const blocks = [];

  function inline(nodes, marks, markDefs) {
    return nodes.flatMap(node => {
      if (node.type === 'inline') return inline(node.children, marks, markDefs);
      if (node.type === 'text' || node.type === 'code' || node.type === 'softbreak' || node.type === 'hardbreak') {
        return [{
          _type: 'span',
          _key: key(),
          text: node.attributes.content ?? '\n',
          marks: node.type === 'code' ? [...marks, 'code'] : marks,
        }];
      }
      const decorator = { strong: 'strong', em: 'em', s: 'strike-through' }[node.type];
      if (decorator) return inline(node.children, [...marks, decorator], markDefs);
      if (node.type === 'link') {
        const definition = { _type: 'link', _key: key(), href: node.attributes.href };
        markDefs.push(definition);
        return inline(node.children, [...marks, definition._key], markDefs);
      }
      if (node.type === 'tag' && node.tag === 'socialLinks') return [{ _type: 'socialLinks', _key: key() }];
      throw new Error('Unsupported inline Markdoc node: ' + (node.tag ?? node.type));
    });
  }

  function paragraph(nodes, attributes = {}) {
    const markDefs = [];
    let text = [];
    const flush = () => {
      if (!text.length) return;
      const children = inline(text, [], markDefs);
      blocks.push({ _type: 'block', _key: key(), style: 'normal', ...attributes, markDefs: [...markDefs], children });
      text = [];
      markDefs.length = 0;
    };
    const parts = nodes.flatMap(node => node.type === 'inline' ? node.children : [node]);
    for (const part of parts) {
      if (part.type === 'image') {
        flush();
        blocks.push({
          _type: 'externalImage', _key: key(),
          url: imageUrl(part.attributes.src), alt: part.attributes.alt ?? '',
          ...(part.attributes.title ? { caption: part.attributes.title } : {}),
        });
      } else {
        text.push(part);
      }
    }
    flush();
  }

  function visit(node, level = 1) {
    if (node.errors?.length) throw new Error('Invalid Markdoc ' + node.type);
    switch (node.type) {
      case 'paragraph':
      case 'inline':
        paragraph(node.children);
        break;
      case 'heading':
        paragraph(node.children, { style: 'h' + Math.max(title ? 2 : 1, node.attributes.level) });
        break;
      case 'list':
        for (const item of node.children) {
          for (const child of item.children) {
            if (child.type === 'list') {
              visit(child, level + 1);
            } else {
              if (!['paragraph', 'inline'].includes(child.type)) throw new Error('Unsupported list content: ' + child.type);
              paragraph(child.children, { listItem: node.attributes.ordered ? 'number' : 'bullet', level });
            }
          }
        }
        break;
      case 'hr':
        blocks.push({ _type: 'separator', _key: key() });
        break;
      case 'blockquote':
        for (const child of node.children) paragraph(child.children, { style: 'blockquote' });
        break;
      case 'fence':
        blocks.push({ _type: 'codeBlock', _key: key(), code: node.attributes.content, ...(node.attributes.language ? { language: node.attributes.language } : {}) });
        break;
      case 'tag': {
        const { url, title: label, caption, description, items } = node.attributes;
        if (node.tag === 'video') {
          blocks.push({ _type: 'video', _key: key(), url, ...(label ? { title: label } : {}), ...(caption ? { caption } : {}) });
        } else if (node.tag === 'checklist') {
          blocks.push({ _type: 'checklist', _key: key(), title: label, description, items });
        } else {
          throw new Error('Unsupported Markdoc tag: ' + node.tag);
        }
        break;
      }
      default:
        throw new Error('Unsupported Markdoc node: ' + node.type);
    }
  }

  for (const [index, node] of ast.children.entries()) {
    const heading = node.children.flatMap(child => child.type === 'inline' ? child.children : [child]);
    if (index === 0 && node.type === 'heading' && node.attributes.level === 1 && title &&
        heading.every(child => child.type === 'text') && heading.map(child => child.attributes.content).join('') === title) {
      continue;
    }
    visit(node);
  }
  return blocks;
}
