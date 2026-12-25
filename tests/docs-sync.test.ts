import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

describe('Task 7: documentation sync and repository hygiene', () => {
    const migrationFiles = readdirSync(resolve(root, 'supabase/migrations'))
        .filter((file) => file.endsWith('.sql'))
        .sort()
    const migrationCount = migrationFiles.length
    const latestMigration = migrationFiles[migrationFiles.length - 1]

    const testFiles = readdirSync(resolve(root, 'tests'))
        .filter((file) => file.endsWith('.test.ts'))
        .sort()
    const testFileCount = testFiles.length

    it('should document the exact on-disk migration count and latest migration in README.md', () => {
        const readme = readRepoFile('README.md')

        assert.ok(migrationCount > 0, 'Expected at least one migration file on disk')
        assert.ok(latestMigration, 'Expected a latest migration filename')

        assert.match(
            readme,
            new RegExp(`\\b${migrationCount}\\s+ordered PostgreSQL migrations\\b`),
            `README.md must report ${migrationCount} ordered PostgreSQL migrations`
        )
        assert.match(
            readme,
            new RegExp(`\\ball\\s+${migrationCount}\\s+migrations\\b`),
            `README.md CI summary must report all ${migrationCount} migrations`
        )
        assert.ok(
            readme.includes(latestMigration),
            `README.md must mention latest migration ${latestMigration}`
        )
        const escapedLatestMigration = latestMigration.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        assert.match(
            readme,
            new RegExp(`^${migrationCount}\\.\\s+\`${escapedLatestMigration}\``, 'm'),
            `README.md numbered migration list must end at ${migrationCount}. \`${latestMigration}\``
        )
    })

    it('should document the exact on-disk migration count and latest migration in DoctorsPro.md', () => {
        const prd = readRepoFile('DoctorsPro.md')

        assert.match(
            prd,
            new RegExp(`\\b${migrationCount}\\s+migrations\\b`),
            `DoctorsPro.md must report ${migrationCount} migrations`
        )
        assert.match(
            prd,
            new RegExp(`\\b${migrationCount}\\s+ordered migrations\\b`),
            `DoctorsPro.md verification baseline must report ${migrationCount} ordered migrations`
        )
        assert.ok(
            prd.includes(latestMigration),
            `DoctorsPro.md must mention latest migration ${latestMigration}`
        )
    })

    it('should document the exact on-disk test file count in README.md and DoctorsPro.md', () => {
        const readme = readRepoFile('README.md')
        const prd = readRepoFile('DoctorsPro.md')

        assert.match(
            readme,
            new RegExp(`\\bacross\\s+${testFileCount}\\s+files\\b`),
            `README.md scripts section must report across ${testFileCount} files`
        )
        assert.match(
            readme,
            new RegExp(`\\b${testFileCount}\\s+TypeScript\\s+(?:test\\s+)?suites\\b`),
            `README.md project structure must report ${testFileCount} TypeScript suites/test files`
        )
        assert.match(
            prd,
            new RegExp(`\\bacross\\s+${testFileCount}\\s+test files\\b`),
            `DoctorsPro.md verification baseline must report across ${testFileCount} test files`
        )
    })

    it('should document the latest migration in CHANGELOG.md', () => {
        const changelog = readRepoFile('CHANGELOG.md')
        assert.ok(
            changelog.includes(latestMigration),
            `CHANGELOG.md must mention latest migration ${latestMigration}`
        )
    })

    it('should ignore test-results/ in .gitignore', () => {
        const gitignore = readRepoFile('.gitignore')
        assert.match(
            gitignore,
            /^\s*\/?test-results\/\s*$/m,
            '.gitignore must contain a test-results/ entry'
        )
    })
})
