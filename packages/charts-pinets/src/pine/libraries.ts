import { MapImportResolver, resolveImports } from "pinets";

/** A library import as PineTS reports it to the host resolver. */
export interface PineLibraryImport {
  /** `user/library/version`, exactly as written in the import statement. */
  path: string;
  user: string;
  name: string;
  version: number;
  /** Path of the importing library; absent for the chart script itself. */
  importer?: string;
}

/**
 * Host-owned source for Pine libraries. The chart/workspace never stores
 * library source; this resolver is the host's source library seam.
 */
export type PineLibraryResolver =
  | ((path: string, info: PineLibraryImport) =>
      | string
      | null
      | undefined
      | Promise<string | null | undefined>)
  | { resolve(path: string, info: PineLibraryImport): Promise<string | null> };

const IMPORT_STATEMENT = /^[ \t]*import[ \t]+[^\s/]+\/[^\s/]+\/\d+/m;

/** Resolve the transitive source graph for every library a script imports. */
export async function resolveLibraries(
  source: string,
  resolver: PineLibraryResolver | undefined,
): Promise<Record<string, string> | undefined> {
  if (!resolver || !IMPORT_STATEMENT.test(source)) return undefined;
  const fn = typeof resolver === "function"
    ? resolver
    : (path: string, info: PineLibraryImport) => resolver.resolve(path, info);
  const libraries = await resolveImports(source, fn);
  return Object.keys(libraries).length ? libraries : undefined;
}

const linkers = new WeakMap<Record<string, string>, MapImportResolver>();

/**
 * One linker per resolved library map. Reusing it keeps PineTS's transpile
 * cache stable across ticks and re-runs.
 */
export function linkerFor(libraries: Record<string, string>): MapImportResolver {
  let linker = linkers.get(libraries);
  if (!linker) {
    linker = new MapImportResolver({ libraries });
    linkers.set(libraries, linker);
  }
  return linker;
}
