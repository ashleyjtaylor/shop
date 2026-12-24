# @shop/vitest-config

Shared Vitest settings. See ADR 0016 for what each kind of test covers.

| Kind | File name | Command |
|---|---|---|
| Unit | `src/**/*.test.ts` | `pnpm test` |
| Service (real databases and queues) | `src/**/*.service.test.ts` | `pnpm test:service` |

Unit tests print a coverage report and write a browsable one to `coverage/`. There is no minimum.

## Add it to a project

`vitest.config.ts`:

```ts
export { default } from "@shop/vitest-config";
```

`package.json`:

```json
{
  "scripts": {
    "test": "vitest run --project unit --coverage",
    "test:service": "vitest run --project service"
  },
  "devDependencies": {
    "@shop/vitest-config": "workspace:*",
    "vitest": "catalog:"
  }
}
```

Leave out `test:service` if the project has no service tests.

To re-run tests as you edit, run `pnpm exec vitest --project unit` in the project's folder.
