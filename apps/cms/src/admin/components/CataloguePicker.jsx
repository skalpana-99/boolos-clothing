/*
 * The "catalogue" custom field: pick one of the shop's ERP collections, categories or deals (the field's `options.list`
 * says which), by name. The value saved is its handle (a deal's id). They are all made in the ERP, never here.
 */
import { useEffect, useState } from 'react';
import { Combobox, ComboboxOption, Field } from '@strapi/design-system';
import { useFetchClient, useField } from '@strapi/strapi/admin';

const CataloguePicker = ({ name, label, hint, required, disabled, attribute }) => {
  const field = useField(name);
  const list = { collection: 'collections', deal: 'deals' }[attribute?.options?.list] ?? 'categories';
  const [items, setItems] = useState(null);
  const [problem, setProblem] = useState(null);

  const { get } = useFetchClient(); // admin-only list, sent with the signed-in admin's token
  useEffect(() => {
    get('/shop-products/list')
      .then(({ data }) => setItems(data[list] ?? []))
      .catch((err) => setProblem(err?.response?.data?.error ?? 'The shop could not be reached. Try again in a minute.'));
  }, [list]);

  // A handle the shop no longer has still shows, so the editor sees what is saved and can change it.
  const known = items?.some((i) => i.handle === field.value);
  return (
    <Field.Root name={name} required={required} hint={hint} error={field.error ?? problem ?? undefined}>
      <Field.Label>{label}</Field.Label>
      <Combobox
        value={field.value ?? ''}
        onChange={(handle) => field.onChange(name, handle ?? null)}
        onClear={() => field.onChange(name, null)}
        disabled={disabled}
        loading={!items && !problem}
        placeholder={{ collections: 'Any collection', deals: 'Choose a deal' }[list] ?? 'Any category'}
        autocomplete={{ type: 'list', filter: 'contains' }}
      >
        {field.value && items && !known && <ComboboxOption value={field.value}>{`${field.value} (not in the shop now)`}</ComboboxOption>}
        {(items ?? []).map((i) => (
          <ComboboxOption key={i.handle} value={i.handle}>{i.title}</ComboboxOption>
        ))}
      </Combobox>
      <Field.Hint />
      <Field.Error />
    </Field.Root>
  );
};

export default CataloguePicker;
