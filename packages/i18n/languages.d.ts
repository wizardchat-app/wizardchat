type Tree = { [key: string]: string | Tree };

export const SOURCE: string;
export const MIN_COMPLETION: number;
export const COMPLETE: string[];
export function baseKey(key: string): string;
export function flatten(node: Tree, prefix?: string): [string, string][];
export function completion(source: Tree, target: Tree): number;
export function shippedLanguages(locales: Record<string, Tree>): string[];
