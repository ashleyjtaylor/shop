import { glob } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Subscriptions } from '@shop/messaging/subscriptions'

/** Loads `apps/<app>/src/subscriptions.ts` for every app that has one. */
export async function loadSubscriptions(
  root: string,
): Promise<Subscriptions[]> {
  const files: string[] = []

  for await (const file of glob('apps/*/src/subscriptions.ts', { cwd: root })) {
    files.push(file)
  }

  return Promise.all(files.sort().map((file) => load(root, file)))
}

async function load(root: string, file: string): Promise<Subscriptions> {
  const module = await import(pathToFileURL(join(root, file)).href)
  const subscriptions: Subscriptions | undefined = module.default
  const folder = file.split(sep)[1]

  if (!subscriptions) {
    throw new Error(`${file} has no default export`)
  }

  // Probably copied from another app. It would take over that app's queue.
  if (subscriptions.app !== folder) {
    throw new Error(
      `${file} says app: '${subscriptions.app}', but it's in apps/${folder}`,
    )
  }

  return subscriptions
}
