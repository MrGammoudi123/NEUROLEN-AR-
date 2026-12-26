/** Absolute URL of a public asset, correct under any deployment sub-path. */
export const asset = (path: string) => new URL(path, document.baseURI).href;
