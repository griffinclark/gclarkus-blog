import { useEffect, useId, useState } from 'react';
import { useClient, type ArrayOfPrimitivesInputProps, type InputProps } from 'sanity';

// Raw perspective, so tags that so far exist only on drafts are suggested too.
const TAGS_QUERY = '*[_type == "post"].tags[]';

export function TagsInput(props: ArrayOfPrimitivesInputProps) {
  const client = useClient({ apiVersion: '2025-02-19' });
  const listId = useId();
  const [knownTags, setKnownTags] = useState<string[]>([]);

  useEffect(() => {
    let current = true;
    client
      .fetch<Array<string | null>>(TAGS_QUERY, {}, { perspective: 'raw' })
      .then((tags) => {
        if (!current) return;
        const trimmed = tags.map((tag) => tag?.trim()).filter((tag): tag is string => !!tag);
        setKnownTags([...new Set(trimmed)].sort((a, b) => a.localeCompare(b)));
      })
      .catch((error) => console.error('Could not load tag suggestions.', error));
    return () => {
      current = false;
    };
  }, [client]);

  const chosen = new Set(props.value);
  const renderInput = (inputProps: InputProps) =>
    props.renderInput({
      ...inputProps,
      elementProps: Object.assign({}, inputProps.elementProps, { list: listId }),
    } as InputProps);

  return (
    <>
      <datalist id={listId}>
        {knownTags.filter((tag) => !chosen.has(tag)).map((tag) => <option key={tag} value={tag} />)}
      </datalist>
      {props.renderDefault({ ...props, renderInput } as ArrayOfPrimitivesInputProps)}
    </>
  );
}
