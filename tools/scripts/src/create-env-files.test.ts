import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createEnvFiles } from './create-env-files.ts'

describe('createEnvFiles', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'create-env-files-'))
    await mkdir(join(root, 'apps/orders'), { recursive: true })
    await mkdir(join(root, 'apps/web'), { recursive: true })
    await writeFile(join(root, 'apps/orders/.env.example'), 'PORT=3000')
  })

  afterEach(async () => {
    await rm(root, { recursive: true })
  })

  it('should copy the example for each app that has one', async () => {
    expect(await createEnvFiles(root)).toEqual(['apps/orders/.env'])
    expect(await readFile(join(root, 'apps/orders/.env'), 'utf8')).toBe(
      'PORT=3000',
    )
  })

  it('should not overwrite an existing file', async () => {
    await writeFile(join(root, 'apps/orders/.env'), 'PORT=4000')

    expect(await createEnvFiles(root)).toEqual([])
    expect(await readFile(join(root, 'apps/orders/.env'), 'utf8')).toBe(
      'PORT=4000',
    )
  })

  it('should do nothing when there are no apps', async () => {
    await rm(join(root, 'apps'), { recursive: true })

    expect(await createEnvFiles(root)).toEqual([])
  })
})
