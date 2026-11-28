[![codecov](https://codecov.io/gh/glennawatson/socal.quiz/graph/badge.svg?token=A97VS6OVIP)](https://codecov.io/gh/glennawatson/socal.quiz)
[![Deploy Discord Quiz Bot](https://github.com/glennawatson/socal.quiz/actions/workflows/deploy.yml/badge.svg)](https://github.com/glennawatson/socal.quiz/actions/workflows/deploy.yml)
[![CodeQL](https://github.com/glennawatson/socal.quiz/actions/workflows/github-code-scanning/codeql/badge.svg)](https://github.com/glennawatson/socal.quiz/actions/workflows/github-code-scanning/codeql)

# SoCal Quiz Bot

A Discord quiz bot for timed multiple-choice quiz games. A game is played in rounds: each round has its own time per question, players answer with buttons, and at the end of every round the bot posts the round's scores and the running game totals. When the game ends it congratulates the winner and shows the top three. Quizmasters run games from Discord and edit questions, with pictures, in a companion web editor.

The bot talks to Discord only over HTTPS. Discord sends interactions to an Azure Functions endpoint, and the bot replies and posts messages through Discord's REST API, so no gateway WebSocket connection is needed.

## Architecture

| Component | Technology |
|---|---|
| Backend | TypeScript 7, Azure Functions v4 (Node.js programming model v4) |
| Quiz orchestration | Azure Durable Functions: one orchestration per channel drives rounds, question timers and quizmaster controls |
| Data storage | Azure Table Storage (question banks, guild data, quiz settings and rounds) |
| Image storage | Azure Blob Storage (question/explanation images, pre-signed URLs) |
| Discord integration | HTTP interactions, `@discordjs/rest`, `@discordjs/builders`, `discord-api-types`, `discord-verify`; Components V2 results and Label/File Upload modals |
| Auth | Discord OAuth2 (PKCE flow); the server owner, Manage Server, and the quizmaster Discord role can edit |
| Web client | React 19, Vite, shadcn/ui, Tailwind CSS 4, TanStack Query + Table, React Hook Form + Zod |
| Hosting | Azure Static Web Apps (web client), Azure Functions (API) |
| Infrastructure | Bicep (`main.bicep`) |
| Image processing | sharp |
| Testing | Vitest 5 |
| Linting | oxlint (type-aware through tsgolint) + Prettier |

## How a game works

1. A quizmaster runs `/start_quiz` with a question bank. The bank's rounds are played in order; a bank without rounds is played as one round.
2. Each round is announced, then each question is posted with answer buttons. A player's first answer counts, and a correct answer scores one point. Only the player sees which answer they picked.
3. When a question's time runs out, the answer and explanation are revealed.
4. At the end of each round the bot posts that round's scores and the game totals.
5. After the last round the bot congratulates the winner and lists the top three (🥇🥈🥉) and the final standings.

In **automatic** mode the game runs through the selected questions on its own timers. In **manual** mode it waits for the quizmaster's `/next_question` between questions and rounds.

## Quizmasters

Quizmasters are members of a Discord role chosen with `/set_quizmaster_role` or on the web editor's settings page. When the bot first joins a server it uses an existing "Quiz Master" (or older "QuizAdmin") role, or creates a "Quiz Master" role. The server owner and anyone with Manage Server are always quizmasters. Only server managers can change which role it is.

## Discord Slash Commands

Commands with a bank name option support autocomplete.

| Command | Who | Description |
|---|---|---|
| `/start_quiz` | Quizmaster | Start a game from a bank. Options: `mode` (automatic or manual), `questions` (play only these question numbers as one round, such as `1,3,5-7`), `round` (play one round of the bank) |
| `/next_question` | Quizmaster | Close the current question early, or move on to the next question or round |
| `/skip_round` | Quizmaster | End the current round now and show its scores |
| `/stop_quiz` | Quizmaster | Stop the game |
| `/add_question_to_bank` | Quizmaster | Add a question, with an optional picture uploaded straight from Discord. A new bank name starts a new bank |
| `/edit_question` | Quizmaster | Edit a question, chosen by its number in the bank |
| `/delete_question_from_bank` | Quizmaster | Delete a question from a bank |
| `/delete_question_bank` | Quizmaster | Delete a whole bank |
| `/set_quizmaster_role` | Manage Server | Choose the Discord role whose members are quizmasters |

## Web editor

Quizmasters sign in with Discord to create and edit question banks, add question, answer and explanation images, and set up each bank's rounds: a name, the seconds per question, and which questions it plays. The settings page sets the server's defaults and, for server managers, the quizmaster role.

## Prerequisites

- Node.js v22 (see `.nvmrc`; use `nvm use` to activate)
- Azure account (Azure Functions + Azure Storage)
- Discord application with bot token and slash commands configured

## Setup

### Install dependencies

```bash
nvm use
npm install
cd web_client && npm install
```

### Environment variables

Create a `.env` file in the root directory:

```env
DISCORD_BOT_TOKEN=<your_discord_bot_token>
DISCORD_CLIENT_ID=<your_discord_client_id>
DISCORD_CLIENT_SECRET=<your_discord_client_secret>
DISCORD_PUBLIC_KEY=<your_discord_public_key>
AZURE_STORAGE_CONNECTION_STRING=<your_azure_storage_connection_string>
AZURE_STORAGE_ACCOUNT_KEY=<your_azure_storage_account_key>
AZURE_STORAGE_ACCOUNT_NAME=<your_azure_storage_account_name>
CLIENT_ID=<oauth_client_id>
CLIENT_SECRET=<oauth_client_secret>
REDIRECT_URI=<oauth_redirect_uri>
```

For local development, Azure Functions also uses `local.settings.json` (gitignored).

### Run locally

```bash
# Backend (Azure Functions on http://localhost:7071)
npm start

# Web client (Vite dev server with API proxy to localhost:7071)
cd web_client
npm run dev
```

### Build

```bash
# Backend
npm run build

# Web client
cd web_client
npm run build
```

### Test

```bash
npm test             # Run tests
npm run coverage     # Run tests with coverage
```

## Project Structure

```
src/
  functions/           Azure Function HTTP triggers and orchestrator
  handlers/            Business logic: bot service, quiz management, commands
    actions/           Individual Discord slash commands
  util/                Storage clients, auth, config, helpers
shared/                Shared TypeScript interfaces (backend + web client)
tests/
  unit/                Vitest unit tests
  helpers/             Test utilities (interaction generators, mocks)
web_client/            React + Vite question editor SPA
  src/
    api/               API client, TanStack Query hooks
    auth/              Discord OAuth2 PKCE flow, auth context
    components/        Reusable UI components
    pages/             Route pages
main.bicep             Azure infrastructure as code
```

## CI/CD

- **GitHub Actions** runs tests, linting, and deploys to Azure on push to `main`
- **CodeQL** scans for security vulnerabilities
- **Codecov** tracks test coverage

## Deployment

Infrastructure is defined in `main.bicep`. The Azure Functions backend and Azure Static Web Apps frontend are deployed via the GitHub Actions workflow in `.github/workflows/deploy.yml`.

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.
