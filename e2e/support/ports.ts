// Dev-server ports for the e2e run. Defaults match supabase/config.toml's redirect URLs and `OWNER_GUIDE_URL`; a worktree
// that must run at the same time as another sets `E2E_PORT` / `E2E_SITE_PORT` (docs/ops/LOCAL-STACK.md).
export const E2E_PORT = Number(process.env.E2E_PORT ?? 5179)
export const E2E_SITE_PORT = Number(process.env.E2E_SITE_PORT ?? 5180)
