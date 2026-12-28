/**
 * Minimal recursive TypeScript module loader for Node VM test suites.
 * Resolves relative `.ts`/`.tsx` imports (including barrel re-exports) with
 * per-graph caching while preserving caller-injected globals and overrides.
 *
 * @author Yusuf F. Adiputera
 */

import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import vm from 'node:vm';

/**
 * Resolves a relative module specifier to a concrete `.ts`/`.tsx` file path.
 *
 * @param fromFile Absolute path of the importing module.
 * @param specifier Relative import specifier starting with `.`.
 * @return Resolved absolute file path.
 * @throws Error if no matching file exists.
 */
function resolveRelativeTsFile(fromFile, specifier) {
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // continue searching
    }
  }
  throw new Error(`Unable to resolve relative module "${specifier}" from ${fromFile}`);
}

/**
 * Loads a TypeScript entry file and all of its relative dependencies inside a Node VM context.
 *
 * @param entryPath Path to the entry `.ts` or `.tsx` file.
 * @param options Optional VM globals, custom `require` fallback, compiler options, and filename label.
 * @return Exports object of the loaded entry module.
 */
export function loadTsGraph(
  entryPath,
  {
    globals = {},
    externalRequire,
    compilerOptions = {},
    transformSource,
  } = {},
) {
  const cache = new Map();
  const rootAbs = path.resolve(entryPath);

  const loadFile = (absPath) => {
    if (cache.has(absPath)) {
      return cache.get(absPath);
    }
    const rawSource = fs.readFileSync(absPath, 'utf8');
    const source = transformSource ? transformSource(rawSource, absPath) : rawSource;
    const compiled = ts.transpileModule(source, {
      fileName: absPath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        ...compilerOptions,
      },
    }).outputText;

    const moduleObj = { exports: {} };
    cache.set(absPath, moduleObj.exports);

    const localRequire = (id) => {
      if (id.startsWith('.')) {
        return loadFile(resolveRelativeTsFile(absPath, id));
      }
      if (externalRequire) {
        return externalRequire(id, absPath);
      }
      throw new Error(`Unexpected non-relative import "${id}" in ${absPath}`);
    };

    vm.runInNewContext(
      compiled,
      {
        ...globals,
        exports: moduleObj.exports,
        module: moduleObj,
        require: localRequire,
      },
      { filename: absPath },
    );

    return moduleObj.exports;
  };

  return loadFile(rootAbs);
}
