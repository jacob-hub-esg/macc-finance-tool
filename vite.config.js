import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In GitHub Actions, GITHUB_REPOSITORY is "owner/repo".
// This auto-sets the base path so assets load correctly on Pages —
// no manual edit needed.
const repo = process.env.GITHUB_REPOSITORY?.split('/')[1]

export default defineConfig({
  plugins: [react()],
  base: repo ? `/${repo}/` : '/',
})
