# aram_telegram_digest_mcp

A local MCP server that uses TDLib to read Telegram direct messages, groups, channels, and forum topics that your account can access. When you ask Codex to read messages, it queries the specified chat.

## Setup

Requires Node.js 24 or later. To set up a new session, get your `api_id` and `api_hash` from **API development tools** at [my.telegram.org](https://my.telegram.org/apps). Run these commands from the project directory:

```sh
npm ci
npm run setup
```

The setup script prompts you for your app credentials, phone number, and Telegram sign-in code. If Telegram asks for your two-step verification password, enter it in the same terminal. The prompts hide what you type.

The server reads the app credentials from `.local/credentials.json` and uses the saved TDLib session. If you need to sign in again, the setup script reuses the credentials in that file. Git ignores the `.local/` directory. To revoke access, terminate the `aram_telegram_digest_mcp` session under **Devices** in Telegram.

To set up a shortcut for course announcements, set `courseTopicLink` in `.local/settings.json`. Use a private forum topic link such as `https://t.me/c/<group_id>/<topic_id>` or copy a link to a message in the topic from Telegram.

## Usage

Once the Telegram session is set up, register the MCP server with Codex from the project directory:

```sh
codex mcp add aram_telegram_digest_mcp -- "$(command -v node)" "$(pwd -P)/server.js"
```

You can also configure it in the Codex app under **Settings → MCP servers**. Choose **STDIO**, enter the absolute path to Node.js in **Command**, and add the absolute path to `server.js` in **Arguments**. Restart the MCP client and use `/mcp` to check the connection.

| Tool | What it does |
|---|---|
| `find_telegram_chats` | Finds chats by title or username. With no search query, lists chats from the main list or the archive. |
| `list_telegram_topics` | Lists topics in a selected group, including closed topics that your account can access. |
| `read_telegram_chat` | Reads a selected chat or topic and returns text, captions, attachment types, and message links when Telegram provides them. |
| `read_course_news` | Reads the topic specified by `courseTopicLink` in the local settings file. |

You can request up to 100 messages per call. To fetch older messages, pass the returned `next_before_message_id` as `before_message_id`. TDLib may return fewer messages per page. Attachments stay in Telegram.
