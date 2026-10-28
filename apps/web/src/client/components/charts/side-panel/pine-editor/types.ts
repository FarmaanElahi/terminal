/** A script row as the editor sees it. The manifest omits source by default. */
export interface ScriptEntry {
  id: string;
  name: string;
  language: string;
  version: number;
  isFavorite: boolean;
  updatedAt: number;
  addable: boolean;
  script?: string;
}

/** Full script, fetched only after the user selects a row. */
export interface ScriptRecord {
  id: string;
  name: string;
  source: string;
  language: string;
  version: number;
  isFavorite: boolean;
  createdAt: number;
  updatedAt: number;
}
