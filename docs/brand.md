# Brand & UI System

Helium uses **shadcn/ui** (`base-nova` / Base UI primitives + Lucide icons) themed with the Up Bank palette and a smiley coral balloon mark.

## Palette & Theme

Dark-first (`.dark` on `<html>`), with a light mode toggle (`src/client/components/ThemeToggle.tsx`, persisted in `localStorage` under `helium-theme`).

Semantic shadcn tokens and Up color tokens live in `src/client/index.css`:

- `up-coral` (`#FF7A64`) → `--primary`, `--ring`
- `up-yellow` (`#FFEF6B`) → `--accent`
- `up-charcoal` (`#242430`) → dark `--background`, light `--foreground`
- `up-surface` (`#2E2E3D`) → dark `--card`, `--popover`
- `up-pink` (`#FF8BB5`) → supporting accent (balloon cheeks, charts)

## Component Conventions

- Generated UI primitives live in `src/client/components/ui/` (configured via `components.json` with `@/*` → `src/client/*`).
- Base UI uses the `render` prop for composition (not Radix's `asChild`).
- Add new shadcn components via:

  ```bash
  docker compose run --rm app pnpm dlx shadcn@latest add <component>
  ```

## Logo Assets

- `public/favicon.svg` — standalone SVG favicon (64×64 viewBox)
- `src/client/components/HeliumLogo.tsx` — React SVG component (`size`, `className`, `label`)
