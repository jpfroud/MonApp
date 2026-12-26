import { useLayoutEffect } from 'react';
import BoardPanel from '../board-panels/BoardPanel';
import { ObjectRow } from '../board-panels/ObjectRow';
import SearchPanel from '../board-panels/SearchPanel';
import type { VisitorSearching } from './use-visitor-search';
import { t } from '../i18n/text.ts';

/** Volet « Rechercher » d’un visiteur : celui des membres, sans les auteurs ni le remplacement. */
export default function VisitorSearch({ searching, selectedIds }: { searching: VisitorSearching; selectedIds: readonly string[] }) {
  const { field, search, scene, results, pages, shown, change, close, pick, reveal } = searching;
  useLayoutEffect(() => { field.current?.focus({ preventScroll: true }); }, [field]);
  return scene && <BoardPanel title={t('Rechercher')} icon="search" closeOnEscape="idle" close={close}>
    <SearchPanel field={field} ready search={search} change={change} scene={scene} results={results} pages={pages}>
      {shown.map(object => <ObjectRow key={object.id} object={object} selected={selectedIds.includes(object.id)} select={pick} reveal={reveal}/>)}
    </SearchPanel>
  </BoardPanel>;
}
