[![codecov](https://codecov.io/gh/glennawatson/socal.quiz/graph/badge.svg?token=A97VS6OVIP)](https://codecov.io/gh/glennawatson/socal.quiz)
[![CI](https://github.com/glennawatson/socal.quiz/actions/workflows/pr.yml/badge.svg)](https://github.com/glennawatson/socal.quiz/actions/workflows/pr.yml)
[![CodeQL](https://github.com/glennawatson/socal.quiz/actions/workflows/github-code-scanning/codeql/badge.svg)](https://github.com/glennawatson/socal.quiz/actions/workflows/github-code-scanning/codeql)

# SoCal Quiz Bot

A Discord quiz bot. Games are played right in a Discord channel, or in the text chat of a voice channel so players can talk while they answer. Questions, answer buttons, countdowns, reveals and scores are all posted in Discord. A game runs in rounds: at the end of each round the bot posts the round's scores and the running game totals, and when the game ends it congratulates the winner and shows the top three. Quizmasters run games with slash commands. A companion website lets them edit questions, with pictures, steer a running game, and see past results.

The bot talks to Discord only over HTTPS. Discord sends interactions to an Azure Functions endpoint, and the bot replies and posts messages through Discord's REST API, so no gateway WebSocket connection is needed.

## Architecture

| Component | Technology |
|---|---|
| Backend | TypeScript 7, Azure Functions v4 (Node.js programming model v4) |
| Quiz orchestration | Azure Durable Functions: one orchestration per channel drives rounds, question timers, live answer counts and quizmaster controls |
| Data storage | Azure Table Storage (question banks, guild data, quiz settings, player stats, game history) |
| Image storage | Azure Blob Storage (question/explanation images, pre-signed URLs) |
| Discord integration | HTTP interactions, `@discordjs/rest`, `@discordjs/builders`, `discord-api-types`, `discord-verify`; Components V2 results, Label/File Upload modals, Scheduled Events |
| Auth | Discord OAuth2 (PKCE flow); the server owner, Manage Server, and the quizmaster Discord role can edit |
| Web client | React 19, Vite, shadcn/ui, Tailwind CSS 4, TanStack Query |
| Image processing | sharp |
| Testing | Vitest 5 |
| Linting | oxlint (type-aware through tsgolint) + Prettier |

## How a game works

1. A quizmaster runs `/start_quiz` in a text channel or a voice channel's chat, or starts it from the website's control room. The bank's rounds play in order; a bank without rounds plays as one round.
2. Each round is announced, then each question is posted with its answers on the buttons and a live countdown. The post shows how many have answered as answers come in.
3. A player's first answer counts. Only the player sees their confirmation.
4. When time runs out the question closes: the buttons are disabled and show how many picked each answer, with the right one in green. The bot reveals the answer and explanation, and edits each player's confirmation to say privately whether they were right and what they scored.
5. At the end of each round the bot posts that round's scores, the game totals and, with teams, the team standings.
6. After the last round the bot congratulates the winner, lists the top three (🥇🥈🥉) and the final standings, announces new achievements, and passes on the champion role.

In **automatic** mode the game runs on its own timers. In **manual** mode it waits for the quizmaster's `/next_question` between questions and rounds.

### Question types

| Type | How players answer |
|---|---|
| Multiple choice | Pick one of up to six buttons |
| True or false | Two buttons |
| Type the answer | Press **Answer** and type it. Capitals, accents and small typos are forgiven |
| Closest number | Type a number. Answers within the tolerance count; if nobody is that close, the nearest guess wins |
| Put in order | The items are shown shuffled; type their letters in the right order |

Any question can have a hint. Players press **Hint** to see it privately, at the cost of half the points. A multiple-choice question with four or more answers and no written hint offers a 50:50 instead.

### Scoring

A right answer is worth 100 points, times the question's points (×1 to ×3) and the round's multiplier, such as a double-points final round. These options can be turned on per server or per bank:

- **Speed bonus**: faster right answers score more, down to half points at the buzzer.
- **Streak bonus**: +10 for each answer in a row, up to +50.
- **Wagers**: 🔥 buttons win half as many points again, or lose half if wrong.
- **Sudden-death tie-breaker**: a tie for first plays one spare question between the tied players, and the fastest right answer wins.

### Formats

- **Classic**: everyone plays every question and the highest score wins.
- **Last one standing**: a wrong or missed answer knocks a player out; the game ends when one is left.
- **Three lives**: like last one standing, but each wrong or missed answer costs one of three lives. The reveal names who lost a life and who is out.
- **Fastest finger**: only the quickest right answer to each question scores. The reveal names who got there first.
- In the knockout formats, a question nobody gets right costs nobody a life, so a game always ends with a winner.
- The format is set on the settings page, and a quizmaster can pick a different one for a single game in `/start_quiz` or the control room.
- **Teams**: pick Discord roles as teams. Each player counts for their first team role, and a team scores its members' average.

### Leaderboards, achievements and schedules

Every game adds to each player's weekly, monthly and all-time totals, shown with `/leaderboard` and `/stats`. Players earn achievements such as First victory, Hat trick, On fire (5 in a row) and Perfect round. A champion role can be given to each game's winner.

Quizzes can start by themselves on chosen days and times. Set the number of questions to 1 for a daily question. The bot can create a Discord Scheduled Event for each one, so members get a reminder. For a voice channel the event points at the call.

The bot's messages to players are in English, Spanish, French or German, following the server's language or a language set in the settings.

## Quizmasters

Quizmasters are members of a Discord role chosen with `/set_quizmaster_role` or on the website's settings page. When the bot first joins a server it uses an existing "Quiz Master" (or older "QuizAdmin") role, or creates a "Quiz Master" role. The server owner and anyone with Manage Server are always quizmasters. Only server managers can change which role it is.

### Fixing mistakes

- **During a game**, `/adjust_player` changes a player's score or place straight away. The control room shows the change, and the round and final results include it. A player who is removed has no score, the game does not count for them, and their later answers are ignored.
- **After a game**, `/void_game` takes the game back off everyone's leaderboard totals for all time and for the month and week it was played, and removes it from the history. Run `/start_quiz` to play it again. Achievements earned in a voided game are kept. Games saved before this command existed are voided from their scores: points, the game, wins and podiums.
- `/adjust_stats` and `/reset_stats` fix one player's saved totals directly.

## Bot permissions

Invite the bot with the `bot` and `applications.commands` scopes. Set the application's Interactions Endpoint URL to the deployed `interactions` function, since the bot gets everything over HTTP and never opens a gateway connection. The slash commands are registered globally, so they appear in every server the bot joins; a timer re-registers them within ten minutes of a deployment that changes them.

Pictures are stored per server. The bot only downloads pictures uploaded from a file on the website or attached in Discord.

| Permission | Why |
|---|---|
| View Channels, Send Messages | Post questions, reveals and results in the quiz channel, or in a voice channel's chat |
| Embed Links | Show question pictures and "Did you know?" cards |
| Manage Roles | Create the "Quiz Master" role on joining, and hand the champion role to each game's winners. The bot's own role must sit above both roles |
| Create Events | Create a Discord event for each scheduled quiz (optional) |
| Connect | Hold a scheduled quiz's event in a voice channel |

A scheduled event in a stage channel also needs Manage Channels, Mute Members and Move Members. Without them the bot creates an external event that names the stage instead.

## Discord Slash Commands

Commands with a bank name option support autocomplete.

| Command | Who | Description |
|---|---|---|
| `/start_quiz` | Quizmaster | Start a game from a bank. Options: `mode` (automatic or manual), `format` (classic, last one standing, three lives or fastest finger), `questions` (play only these question numbers, such as `1,3,5-7`), `round` (play one round), `count` (play this many random questions), `tag` (only questions with this tag), `shuffle`. A game already running in the channel must be stopped first; schedules skip a channel with a game in progress |
| `/next_question` | Quizmaster | Close the current question early, or move on to the next question or round |
| `/skip_round` | Quizmaster | End the current round now and show its scores |
| `/extend_time` | Quizmaster | Give the open question more seconds |
| `/pause_quiz`, `/resume_quiz` | Quizmaster | Stop and restart the question's clock |
| `/stop_quiz` | Quizmaster | Stop the game |
| `/add_question_to_bank` | Quizmaster | Add a question, with an optional picture uploaded straight from Discord. A new bank name starts a new bank |
| `/edit_question` | Quizmaster | Edit a question, chosen by its number in the bank |
| `/delete_question_from_bank` | Quizmaster | Delete a question from a bank |
| `/delete_question_bank` | Quizmaster | Delete a whole bank |
| `/web_editor` | Quizmaster | Get private buttons that open the website's question editor (straight to a bank if one is named), control room and settings |
| `/adjust_player` | Quizmaster | Fix a player in the game running in this channel: add or take away points, set their game total, bring them back in after a knockout, or remove them from the game |
| `/adjust_stats` | Quizmaster | Add to or take from a player's saved leaderboard points, wins and games (all time, this month and this week) |
| `/reset_stats` | Quizmaster | Clear a player's saved totals and achievements in every period; needs `confirm` set to True |
| `/void_game` | Quizmaster | Undo a finished game's points and stats and remove it from the history, so it can be played again |
| `/set_quizmaster_role` | Manage Server | Choose the Discord role whose members are quizmasters |
| `/leaderboard` | Anyone | The server's top players this week, this month or all time |
| `/stats` | Anyone | A player's totals and achievements, shown privately |
| `/practice` | Anyone | Five private practice questions from a bank, outside any game |

## Website

Quizmasters sign in with Discord. The website is for running the game behind the scenes; players only ever use Discord. `/web_editor` links straight to it, and after signing in the site opens the page the link asked for.

- **Question banks**: write questions of every type, add question, answer and explanation pictures, hints, tags and points, and see a preview of the Discord post. Plan rounds with their own time and points multiplier.
- **Import and export**: paste a plain-text list, load or save a CSV spreadsheet or JSON file, or pull questions from Open Trivia DB.
- **Control room**: start a quiz in a text or voice channel, watch the open question, countdown, answer count and leaderboard, and pause, add time, move on, skip the round or stop.
- **Results**: past games with their winners, the questions players found hardest, and the leaderboards.
- **Settings**: quizmaster role, pace, language, format, scoring options, teams, champion role, schedules and messages between questions.

## Prerequisites

- Node.js 24 (see `.nvmrc`)
- Azure account (Azure Functions + Azure Storage)
- Discord application with bot token and slash commands configured

## Setup

### Install dependencies

```bash
npm install
cd web_client && npm install
```

### Environment variables

Azure Functions reads these from the `Values` section of `local.settings.json` (gitignored) when run locally:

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
WEB_CLIENT_URL=<website_address>   # optional; where /web_editor sends quizmasters, such as http://localhost:5173
```

`main.bicep` sets `WEB_CLIENT_URL` to the Static Web App's address.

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
npm run typecheck    # Type-check the backend and the tests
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

- **GitHub Actions** lints, tests and builds the backend and web client on every pull request and push to `main`
- **CodeQL** scans for security vulnerabilities
- **Codecov** tracks test coverage

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.
