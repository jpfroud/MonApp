import type { RefObject } from 'react';
import { templateCategories, templateLimits } from '../../server/template-categories.mjs';
import type { TemplateCategory, TemplateDetails } from './template-data';

/** Nom, description et catégorie, à la publication comme à la modification. */
export default function TemplateFields({ field, values }: { field: RefObject<HTMLInputElement | null>; values?: Partial<TemplateDetails> }) {
  return <>
    <label>Nom du modèle<input ref={field} name="name" required maxLength={templateLimits.name} defaultValue={values?.name} autoComplete="off" onFocus={event => event.currentTarget.select()}/></label>
    <label>Description (facultative)<textarea name="description" rows={2} maxLength={templateLimits.description} defaultValue={values?.description} placeholder="À quoi sert ce modèle ?"/></label>
    <label>Catégorie<select name="category" defaultValue={values?.category ?? 'other'}>{templateCategories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
  </>;
}

export function readTemplateFields(form: HTMLFormElement): TemplateDetails {
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? '').trim();
  return { name: text('name'), description: text('description'), category: text('category') as TemplateCategory };
}
