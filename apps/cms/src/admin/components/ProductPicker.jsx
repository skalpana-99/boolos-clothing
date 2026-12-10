/*
 * The "product" custom field: pick the shop product a Product story belongs to, from the shop's own list (name, not
 * the long ID), with that product's ERP photos shown underneath. The value saved is the product's storefront uid. Sample
 * content may name a product by its handle instead; it shows as that product and is saved as its uid once changed.
 */
import { useEffect, useState } from 'react';
import { Combobox, ComboboxOption, Field, Flex } from '@strapi/design-system';
import { useFetchClient, useField } from '@strapi/strapi/admin';

const ProductPicker = ({ name, label, hint, required, disabled }) => {
  const field = useField(name);
  const [products, setProducts] = useState(null);
  const [problem, setProblem] = useState(null);

  const { get } = useFetchClient(); // sends the signed-in admin's token: the list is admin-only
  useEffect(() => {
    get('/shop-products/list')
      .then(({ data }) => setProducts(data.products))
      .catch((err) => setProblem(err?.response?.data?.error ?? 'The shop could not be reached. Try again in a minute.'));
  }, []);

  const chosen = products?.find((p) => p.uid === field.value || p.handle === field.value);
  return (
    <Field.Root name={name} required={required} hint={hint} error={field.error ?? problem ?? undefined}>
      <Field.Label>{label}</Field.Label>
      <Combobox
        value={chosen?.uid ?? field.value ?? ''}
        onChange={(uid) => {
          field.onChange(name, uid ?? null);
          // Fill the ERP title and slug straight away (the server sets them again on save, from the shop).
          const p = products?.find((x) => x.uid === uid);
          if (p && !name.includes('.')) {
            field.onChange('productName', p.title);
            field.onChange('handle', p.handle);
          }
        }}
        disabled={disabled}
        loading={!products && !problem}
        placeholder="Choose a product"
        autocomplete={{ type: 'list', filter: 'contains' }}
      >
        {(products ?? []).map((p) => (
          <ComboboxOption key={p.uid} value={p.uid}>{p.title}</ComboboxOption>
        ))}
      </Combobox>
      <Field.Hint />
      <Field.Error />
      {chosen?.images?.length > 0 && (
        <Flex gap={2} paddingTop={2} wrap="wrap">
          {chosen.images.map((i) => (
            <img key={i.url} src={i.url} alt={i.alt} title={i.url} width={56} height={56} style={{ objectFit: 'cover', borderRadius: 4 }} />
          ))}
        </Flex>
      )}
    </Field.Root>
  );
};

export default ProductPicker;
