import { VisualEditingComponent } from '@sanity/astro/visual-editing/component';

export default function SanityPreview() {
  return <VisualEditingComponent refresh={async () => { window.location.reload(); }} />;
}
