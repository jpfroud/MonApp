import { Fragment } from 'react';
import { keyName, mac } from './key-names';

/** Texte où ce qui est entre accents graves se dessine comme une touche, au nom qu’elle porte sur cet ordinateur. */
export const Keys = ({ value }: { value: string }) => value.split('`').map((part, index) => index % 2
  ? <kbd key={index}>{keyName(part, mac)}</kbd> : <Fragment key={index}>{part}</Fragment>);
