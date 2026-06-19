import type { BenchmarkFramework, FrameworkManifest } from './types'
import { SNAPSHOT_FRAMEWORK, makeFramework } from './snapshot'
import { ITBENCH_SRE_FRAMEWORK } from './itbench'

// SNAPSHOT_FRAMEWORK handles any dataset already shaped as {id, prompt, reference, rubric}
// (e.g. OpsEval). ITBench SRE parses ITBench scenario indexes.
export const BUILT_IN_FRAMEWORKS: BenchmarkFramework[] = [ITBENCH_SRE_FRAMEWORK, SNAPSHOT_FRAMEWORK]

export function getBuiltInFramework(id: string): BenchmarkFramework | undefined {
  return BUILT_IN_FRAMEWORKS.find((f) => f.id === id)
}

/** Build a framework from an uploaded custom manifest (JSON). Pure data, no
 *  code execution. `id` and `name` are optional — they default if missing. */
export function frameworkFromManifest(manifest: FrameworkManifest): BenchmarkFramework {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error(
      'Custom framework file must be a JSON object, e.g. { "name": "My framework", "fields": { "prompt": "...", "reference": "..." } }. ' +
        '(To upload benchmark data, use "Add snapshot" instead of "Add manifest".)',
    )
  }
  const name = (manifest.name || '').trim() || 'Custom framework'
  const id =
    (manifest.id || '').trim() ||
    name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') ||
    'custom-framework'
  return makeFramework({ ...manifest, id, name })
}
