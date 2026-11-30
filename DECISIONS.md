# Engineering decisions

## Local development

- The workspace uses the Node.js 24 LTS patch pinned in `.nvmrc` for development and CI. The root manifest sets the minimum security patch on each supported LTS line and pins the pnpm version for reproducible installs.
- The workspace script is named `setup`. Developers invoke it with `pnpm run setup` or `bash scripts/setup.sh`. pnpm reserves the shorter spelling for its own shell installer. [pnpm run](https://pnpm.io/cli/run) · [pnpm setup](https://pnpm.io/cli/setup)
- Use PostgreSQL on loopback port 5432 with a named volume. Keep port 3000 for Next.js and use Mailpit to inspect local SMTP traffic. Redis is an optional Compose profile.
- Generate development secrets per checkout, persist them in the ignored root environment file, and reuse them on subsequent runs.
- Keep local schema synchronization separate from deployment. Use a direct connection for database administration when supplied and fall back to the normal connection for local development.
