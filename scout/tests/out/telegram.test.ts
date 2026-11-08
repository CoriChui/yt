import { describe, it, expect, beforeEach, vi } from 'vitest';
import { jsonResponse, stubFetch } from '../helpers.js';
import { config } from '../../src/config.js';
import { sendTelegram } from '../../src/out/telegram.js';

const TOKEN = '123:SECRET-token';
beforeEach(() => Object.assign(config, { tgToken: TOKEN, tgChatId: '-100', tgThreadId: '7', dryRun: false }));

describe('sendTelegram', () => {
  it('dry-run prints and never calls fetch', async () => {
    config.dryRun = true;
    const f = stubFetch();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(await sendTelegram('<b>hi</b>')).toBe(true);
    expect(f).not.toHaveBeenCalled();
    expect(log.mock.calls.flat().join(' ')).toContain('hi');
  });

  it('posts HTML to the thread', async () => {
    const f = stubFetch(jsonResponse({ ok: true }));
    expect(await sendTelegram('<b>hi</b>')).toBe(true);
    const body = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body).toMatchObject({ chat_id: '-100', message_thread_id: 7, parse_mode: 'HTML', text: '<b>hi</b>' });
  });

  it('returns false on an API error and never logs the token', async () => {
    stubFetch(jsonResponse({ ok: false, description: 'Bad Request: can not parse entities' }, 400));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await sendTelegram('<b>broken')).toBe(false);
    expect(err.mock.calls.flat().join(' ')).not.toContain('SECRET');
  });
});
