import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { getTdjson } from 'prebuilt-tdlib';
import { configure, createClient } from 'tdl';

export const localDirectory = fileURLToPath(new URL('./.local/', import.meta.url));
export const credentialsPath = new URL('./.local/credentials.json', import.meta.url);
const settingsPath = new URL('./.local/settings.json', import.meta.url);

configure({ tdjson: getTdjson(), verbosityLevel: 0 });

export async function openTelegram(loginOptions = undefined) {
  const credentials = await readFile(credentialsPath, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') {
      throw new Error('Run npm run setup in the project directory to sign in to Telegram.');
    }
    throw error;
  });
  const { apiId, apiHash, databaseEncryptionKey } = JSON.parse(credentials);
  const databaseDirectory = fileURLToPath(new URL('./.local/database/', import.meta.url));
  const filesDirectory = fileURLToPath(new URL('./.local/files/', import.meta.url));

  await mkdir(databaseDirectory, { recursive: true, mode: 0o700 });
  await mkdir(filesDirectory, { recursive: true, mode: 0o700 });

  const client = createClient({
    apiId,
    apiHash,
    databaseDirectory,
    databaseEncryptionKey,
    filesDirectory,
    tdlibParameters: {
      device_model: 'aram_telegram_digest_mcp',
      use_chat_info_database: true,
      use_message_database: false,
      use_secret_chats: false,
    },
  });

  client.on('error', (error) => {
    console.error('Telegram client error', error.name, error.code ?? '');
  });

  try {
    await client.login(loginOptions ?? (() => {
      throw new Error('Telegram needs authorization. Run npm run setup in the project directory.');
    }));
    return client;
  } catch (error) {
    await client.close();
    throw error;
  }
}

export async function findChats(client, { query, archive, limit }) {
  const result = query
    ? await client.invoke({ _: 'searchChatsOnServer', query: query.replace(/^@/, ''), limit })
    : await client.invoke({
      _: 'getChats',
      chat_list: { _: archive ? 'chatListArchive' : 'chatListMain' },
      limit,
    });

  const chats = await Promise.all(result.chat_ids.map((chatId) =>
    client.invoke({ _: 'getChat', chat_id: chatId })));
  return chats.map((chat) => ({
    chat_id: chat.id,
    title: chat.title,
    type: chat.type.is_channel ? 'channel' : chat.type._,
  }));
}

export async function listTopics(client, { chat_id, query, limit, cursor }) {
  const result = await client.invoke({
    _: 'getForumTopics',
    chat_id,
    query,
    limit,
    ...cursor,
  });

  const { next_offset_date, next_offset_message_id, next_offset_forum_topic_id } = result;
  const nextCursor = result.topics.length && next_offset_forum_topic_id
    ? {
      offset_date: next_offset_date,
      offset_message_id: next_offset_message_id,
      offset_forum_topic_id: next_offset_forum_topic_id,
    }
    : null;

  return {
    topics: result.topics.map(({ info }) => ({
      topic_id: info.forum_topic_id,
      name: info.name,
      is_closed: info.is_closed,
    })),
    next_cursor: nextCursor,
  };
}

export async function readChat(client, { chat_id, topic_id, before_message_id, limit }) {
  const chat = await client.invoke({ _: 'getChat', chat_id });
  const topic = topic_id === undefined ? undefined : await client.invoke({
    _: 'getForumTopic',
    chat_id,
    forum_topic_id: topic_id,
  });
  const history = await client.invoke({
    ...(topic ? { _: 'getForumTopicHistory', forum_topic_id: topic_id } : { _: 'getChatHistory' }),
    chat_id,
    from_message_id: before_message_id ?? 0,
    offset: 0,
    limit: before_message_id ? Math.min(limit + 1, 100) : limit,
  });

  const page = history.messages.filter((message) =>
    message.chat_id === chat_id &&
    (topic_id === undefined || message.topic_id?.forum_topic_id === topic_id) &&
    (before_message_id === undefined || message.id < before_message_id)).slice(0, limit);

  const messages = await Promise.all(page.map(async (message) => {
    const text = message.content.text?.text ?? message.content.caption?.text ?? null;
    const canHaveLink = chat.type._ === 'chatTypeSupergroup';
    const link = canHaveLink ? await getMessageLink(client, message) : null;

    return {
      message_id: message.id,
      topic_id: message.topic_id?.forum_topic_id ?? null,
      published_at: new Date(message.date * 1000).toISOString(),
      type: message.content._,
      text,
      link,
    };
  }));

  return {
    chat: { chat_id, title: chat.title },
    topic: topic?.info.name ?? null,
    messages,
    next_before_message_id: messages.at(-1)?.message_id ?? null,
  };
}

async function getMessageLink(client, message) {
  try {
    const { link } = await client.invoke({
      _: 'getMessageLink',
      chat_id: message.chat_id,
      message_id: message.id,
      in_message_thread: message.topic_id?._ === 'messageTopicForum',
    });
    return link;
  } catch (error) {
    if ([400, 403, 404].includes(error.code)) return null;
    throw error;
  }
}

export async function readCourseNews(client, limit) {
  const settings = await readFile(settingsPath, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') {
      throw new Error('Set courseTopicLink in .local/settings.json to enable read_course_news.');
    }
    throw error;
  });
  const { courseTopicLink } = JSON.parse(settings);
  const match = /^https:\/\/t\.me\/c\/\d+\/(\d+)(?:\/\d+)?$/.exec(courseTopicLink);
  if (!match) {
    throw new Error('courseTopicLink must be a private Telegram forum topic or message link.');
  }

  const resolved = await client.invoke({ _: 'getMessageLinkInfo', url: courseTopicLink });
  if (!resolved.chat_id) {
    throw new Error('Telegram could not resolve the course group. Check the signed-in account.');
  }

  const result = await readChat(client, {
    chat_id: resolved.chat_id,
    topic_id: Number(match[1]),
    limit,
  });
  return {
    topic: result.topic,
    messages: result.messages
      .filter(({ text }) => text)
      .map(({ published_at, text, link }) => ({ published_at, text, link })),
  };
}
