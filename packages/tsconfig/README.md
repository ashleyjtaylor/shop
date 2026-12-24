# @shop/tsconfig

Shared TypeScript settings. Every project extends one preset:

| Preset | Use it for |
|---|---|
| `node` | Services, packages and scripts that run in Node |
| `react` | `web` |
| `cdk` | `infra` and each app's `infra` |
| `base` | Settings shared by the others. Don't extend it directly. |

## Add it to a project

`package.json`:

```json
{
  "scripts": {
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "@shop/tsconfig": "workspace:*",
    "@types/node": "catalog:"
  }
}
```

`react` projects don't need `@types/node`.

`tsconfig.json`:

```json
{
  "extends": "@shop/tsconfig/node.json",
  "include": ["src"]
}
```

## Good to know

- Relative imports include the extension: `import { add } from './add.ts'`.
- Type-only imports use `import type`.
- `enum`, `namespace` and constructor parameter properties are errors, so Node can run every file directly, without a build.
- Reading an array item or an unknown key may give `undefined`, so check it first.
