// H29: remembers which payment-proof folders exist before the run, so global teardown can sweep the ones the run made.
// Global setup and teardown run in the same Playwright process, so an environment variable carries it across.
import { proofFolders } from './proofs.ts'

export const PROOF_BASELINE_ENV = 'E2E_PROOF_FOLDERS_BEFORE'

export default async function setup() {
  process.env[PROOF_BASELINE_ENV] = JSON.stringify(await proofFolders())
}
