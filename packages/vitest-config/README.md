# @shop/vitest-config

Shared Vitest settings. See ADR 0016 for what each kind of test covers.

| Kind | Where | Command |
|---|---|---|
| Unit | Next to the code: `src/saga.ts` and `src/saga.test.ts` | `pnpm test` |
| Service (real databases and queues) | In `tests/`, for example `tests/checkout.test.ts` | `pnpm test:service` |

Unit tests print a coverage report and write a browsable one to `coverage/`. There is no minimum.

Unit test names start with "should": `it('should reject an expired reservation')`.

## Add it to a project

`vitest.config.ts`:

```ts
export { default } from '@shop/vitest-config';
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

If the project has service tests, add `tests` to `include` in its `tsconfig.json`. If not, leave out `test:service`.

To re-run tests as you edit, run `pnpm exec vitest --project unit` in the project's folder.
