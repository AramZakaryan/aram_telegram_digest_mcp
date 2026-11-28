import { randomBytes } from 'node:crypto';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

import { credentialsPath, localDirectory, openTelegram } from './telegram.js';

async function main() {
  if (!process.stdin.isTTY) throw new Error('Run setup in an interactive terminal.');

  const prompt = createInterface({
    input: process.stdin,
    output: new Writable({ write(_chunk, _encoding, done) { done(); } }),
    terminal: true,
  });
  prompt.on('SIGINT', () => process.kill(process.pid, 'SIGINT'));

  const ask = async (label) => {
    process.stderr.write(label);
    try {
      return (await prompt.question('')).trim();
    } finally {
      process.stderr.write('\n');
    }
  };

  try {
    await access(credentialsPath).catch(async (error) => {
      if (error.code !== 'ENOENT') throw error;
      console.log('Enter the app credentials from https://my.telegram.org/apps.');
      const apiId = Number(await ask('api_id: '));
      const apiHash = await ask('api_hash: ');
      if (!Number.isSafeInteger(apiId) || apiId < 1 || !/^[a-f0-9]{32}$/i.test(apiHash)) {
        throw new Error('Expected a numeric api_id and a 32-character hexadecimal api_hash.');
      }

      await mkdir(localDirectory, { recursive: true, mode: 0o700 });
      await writeFile(credentialsPath, JSON.stringify({
        apiId,
        apiHash,
        databaseEncryptionKey: randomBytes(32).toString('hex'),
      }), { flag: 'wx', mode: 0o600 });
    });

    const client = await openTelegram({
      getPhoneNumber: () => ask('Telegram phone number with country code: '),
      getAuthCode: () => ask('Telegram login code: '),
      getPassword: () => ask('Telegram two-step verification password: '),
      getEmailAddress: () => ask('Telegram login email: '),
      getEmailCode: () => ask('Telegram email code: '),
      getName: () => { throw new Error('Use an existing Telegram account.'); },
    });

    try {
      await client.invoke({ _: 'getMe' });
      console.log('Telegram session verified. The MCP server can use this session.');
    } finally {
      await client.close();
    }
  } finally {
    prompt.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
