import type { RefObject } from 'react';
import { templateLimits } from '../../server/template-categories.mjs';
import { categoryGroups, type TemplateCategory, type TemplateDetails } from './template-data';
import { t } from '../i18n/text.ts';

/** Nom, description et catégorie, à la publication comme à la modification. */
export default function TemplateFields({ field, values, busy }: { /** Envoi en cours : la suite ne partirait pas avec lui. */ busy?: boolean; field: RefObject<HTMLInputElement | null>; values?: Partial<TemplateDetails> }) {
  return <>
    <label>{t('Nom du modèle')}<input ref={field} readOnly={busy} name="name" required maxLength={templateLimits.name} defaultValue={values?.name} autoComplete="off" onFocus={event => event.currentTarget.select()}/></label>
    <label>{t('Description (facultative)')}<textarea readOnly={busy} name="description" rows={2} maxLength={templateLimits.description} defaultValue={values?.description} placeholder={t('À quoi sert ce modèle ?')}/></label>
    <label>{t('Catégorie')}<select name="category" defaultValue={values?.category ?? 'other'}>{categoryGroups.map(group => <optgroup key={group.id} label={group.name}>
      {group.categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</optgroup>)}</select></label>
  </>;
}

export function readTemplateFields(form: HTMLFormElement): TemplateDetails {
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? '').trim();
  return { name: text('name'), description: text('description'), category: text('category') as TemplateCategory };
}
