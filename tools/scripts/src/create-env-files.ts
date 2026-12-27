// Part of `pnpm bootstrap`: gives each app a .env file to start from (ADR 0015).
import { constants } from 'node:fs'
import { copyFile, glob } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Copies each app's `.env.example` to `.env`, unless it already has one.
 * Returns the files it created.
 */
export async function createEnvFiles(root: string): Promise<string[]> {
  const created: string[] = []

  for await (const example of glob('apps/*/.env.example', { cwd: root })) {
    const file = example.replace(/\.example$/, '')

    if (await copyIfMissing(join(root, example), join(root, file))) {
      created.push(file)
    }
  }

  return created.sort()
}

async function copyIfMissing(from: string, to: string): Promise<boolean> {
  try {
    // Fails if the file exists, so it can never overwrite one.
    await copyFile(from, to, constants.COPYFILE_EXCL)

    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      return false
    }

    throw error
  }
}

if (import.meta.main) {
  const created = await createEnvFiles(join(import.meta.dirname, '../../..'))

  for (const file of created) {
    console.log(`Created ${file}. Check whether any values need filling in.`)
  }
}
