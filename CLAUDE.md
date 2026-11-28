# SoCal Quiz Bot

## Project Overview

A Discord quiz bot that runs timed quiz games in rounds, played inside Discord: in a text channel or a voice channel's text chat. The web client is only for quizmasters (editing, control room, results, settings); players never use it. Each round has its own time per question; at the end of each round the bot posts the round scores and the game totals, and at the end of the game it congratulates the top three. Quizmasters (a Discord role) run games from Discord and edit questions, including images, in the web client. The bot uses Discord HTTP interactions and the REST API only, with no gateway WebSocket.

The system has two parts:
- **Backend**: TypeScript Azure Functions handling Discord interactions, quiz orchestration, and a REST API for question management
- **Web Client**: React + Vite SPA (`web_client/`) for editing question banks via a browser UI, using shadcn/ui + Tailwind CSS

## Architecture

- **Azure Functions v4** (Node.js programming model v4) — HTTP triggers for Discord interactions, OAuth relay, and question bank CRUD
- **Azure Durable Functions** — orchestrates quiz sessions (step-function style), advancing questions on a timer
- **Azure Table Storage** — stores question banks, guild data, quiz state
- **Azure Blob Storage** — stores question/explanation images, generates pre-signed URLs for Discord
- **Discord API** — slash commands and modal interactions via `@discordjs/rest` and `discord-api-types`, verified with `discord-verify`
- **Discord OAuth2** — users authenticate via Discord; guild ownership/roles gate access to question editing
- **Azure Static Web Apps** — hosts the web client (free tier), with built-in API proxy to Azure Functions

## Tech Stack & Targets

- **TypeScript 7** (native Go compiler). Target `ES2025`, `NodeNext` modules, `rewriteRelativeImportExtensions`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `isolatedModules`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`
- **Node.js 24** — runtime for local work, CI and Azure Functions (`.nvmrc` pins it; CI reads it with `node-version-file`)
- **ESM only** — `"type": "module"` in package.json, `NodeNext` module resolution
- **No enums, no namespaces, no parameter properties** — `erasableSyntaxOnly` keeps the source runnable by Node.js type stripping
- **Vitest 5** — test runner, runs `.ts` files directly; `npm run typecheck` type-checks `src`, `shared` and `tests`
- **oxlint + Prettier** — linting (`npm run lint`, type-aware through tsgolint, configured in `.oxlintrc.json`) and formatting. ESLint is gone because typescript-eslint cannot run on TypeScript 7. oxlint honours `eslint-disable` comments, so never add one; fix the code
- **sharp** — image processing
- **React 19 + Vite 8** — web client SPA framework
- **shadcn/ui (Base UI) + Tailwind CSS 4** — web client UI components and styling
- **TanStack Query** — data fetching and caching for the web client

## Project Structure

```
src/
  functions/         # Azure Function HTTP triggers and orchestrator
  handlers/          # Business logic: bot service, quiz management, commands
    actions/         # Individual Discord slash commands
  util/              # Storage clients, auth, config, helpers
shared/              # Shared TypeScript interfaces (used by both backend and web client)
tests/
  unit/              # Vitest unit tests
  helpers/           # Test utilities (interaction generators, mocks)
web_client/          # React + Vite question editor SPA
  src/
    api/             # API client, TanStack Query hooks
    auth/            # Discord OAuth2 PKCE flow, auth context
    components/      # Reusable UI components
    pages/           # Route pages
main.bicep           # Azure infrastructure as code
```

## Key Commands

```bash
# Backend
npm run build        # Compile TypeScript
npm run typecheck    # Type-check src, shared and tests
npm test             # Run tests (vitest, no build step needed)
npm run coverage     # Run tests with coverage
npm start            # Start Azure Functions locally (builds first)

# Web Client
cd web_client
npm run build        # TypeScript check + Vite production build
npm run dev          # Start Vite dev server with API proxy to localhost:7071
```

## Conventions

- Import local files by their `.ts` name (`./quizRounds.ts`); `rewriteRelativeImportExtensions` turns them into `.js` on build. Tests use relative paths too, not an alias
- Use `import type` for type-only imports (enforced by `verbatimModuleSyntax`)
- Use `satisfies` with discord-api-types request types (such as `RESTPostAPIGuildScheduledEventJSONBody`) so Discord request bodies are checked against the API
- Use ES2025 built-ins where they fit: `Map.groupBy`/`Object.groupBy`, `Set` methods, iterator helpers, `Promise.try`, `RegExp.escape`, `toSorted`/`findLast`. For dates and times use `Temporal`, imported from `temporal-polyfill` (`import { Temporal } from "temporal-polyfill"`); Node.js 24 has no built-in `Temporal`, and on Node.js 26 the import can be dropped. Only the Azure SDK and Durable Functions APIs that require `Date` get one, converted at the call. Do not use other ESNext-only APIs such as `Map.getOrInsertComputed`; the `ES2025` target keeps them out
- Never patch built-in prototypes
- Use `as const` objects + type unions instead of enums
- Use explicit field declarations instead of constructor parameter properties
- Use `crypto.randomUUID()` instead of uuid package
- Use `rm -rf` instead of rimraf
- Use iterator helpers (`.map()`, `.filter()`, `.toArray()`) on Map/Set iterators where applicable
- Use `Set.difference()`, `Set.intersection()` etc. for set operations
- Optional interface properties that may be explicitly set to undefined should use `?: T | undefined`
- Shared types between backend and web client live in `shared/` — backend re-exports them from `src/*.interfaces.ts`
- `QuizState` crosses Durable Functions as JSON, so it holds plain objects and arrays only: no `Map`, `Set` or class instances
- The orchestrator keeps one external-event task per name (`EventWaits`) and cancels timers that lose a race; do not create a fresh `waitForExternalEvent` per phase
- Azure Tables only stores primitive columns: store lists with `toJsonProperties`/`fromJsonProperties` (`src/util/tableJson.ts`)
- Discord modals hold at most five Label components; use `createLabeledTextInput`/`createImageUpload`, not action rows
- Quizmaster checks go through `QuizMasterAccess`: owner, Manage Server, or the guild's quizmaster Discord role (`GuildQuizConfig.quizMasterRoleId`)

## Documentation & Type Annotations

- Add JSDoc docstrings (`/** ... */`) to all public methods and exported functions
- Use `@param` and `@returns` tags for methods with non-trivial parameters or return values
- Add meaningful inline comments where logic is non-obvious — explain *why*, not *what*
- Add explicit type annotations throughout: function parameters, return types, variable declarations where the type isn't immediately obvious from the initializer
- Interface and type properties should have brief inline JSDoc comments when the name alone isn't self-explanatory
- oxlint enforces `explicit-function-return-type` and `explicit-module-boundary-types` as errors

## Goals

The end goal is a polished Discord quiz system where:
1. Server admins authenticate via Discord OAuth and manage question banks through the web UI
2. Questions support rich media — images, formatted text, explanations with images
3. Quizzes run as durable orchestrations: a new question posts every 10 seconds with multiple-choice answers
4. Users answer via Discord interactions, scores are tracked and displayed
5. Access control is enforced — only users with appropriate Discord permissions/roles can add or edit questions
