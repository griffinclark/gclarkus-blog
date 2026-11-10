export function normalizePostTitle(title: string) {
  const text = title.trim();
  const heading = /^#{1,6}(?:[ \t]+|$)(.*)$/.exec(text);
  return heading ? heading[1].replace(/(?:^|[ \t]+)#+$/, '').trim() : text;
}
