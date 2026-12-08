import { inlineSign } from './direction.css';

export const flipX = (length: string) => `calc(${length} * ${inlineSign})`;
