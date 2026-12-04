import { CHAT_LENGTH } from '../shared/protocol.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import type { Input } from './input.ts';

/*
 * Chat in the lobby (a box under the player list) and in the match (lines at the
 * left edge; Enter opens the input). Text only ever goes in via textContent.
 */

type ChatLine = Extract<ServerMessage, { t: 'chat' }>;

const KEEP = 40;
const SHOWN_IN_MATCH = 8;

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export class Chat {
  private readonly input: Input;
  private readonly send: (text: string) => void;

  constructor(input: Input, send: (text: string) => void) {
    this.input = input;
    this.send = send;
    for (const form of [$<HTMLFormElement>('chat-lobby-form'), $<HTMLFormElement>('chat-hud-form')]) {
      const field = form.querySelector('input')!;
      field.maxLength = CHAT_LENGTH;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = field.value.trim();
        if (text) this.send(text);
        field.value = '';
        // In the match the keys belong to the game again straight away.
        if (form.id === 'chat-hud-form') this.close();
      });
    }
    $('chat-hud-form').querySelector('input')!.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
    $('chat-hud-form').querySelector('input')!.addEventListener('blur', () => this.close());
  }

  /** Enter in a running match. */
  open(): void {
    const form = $('chat-hud-form');
    if (!form.hidden) return;
    form.hidden = false;
    $('chat-hud').classList.add('typing');
    this.input.typing(true);
    form.querySelector('input')!.focus();
  }

  close(): void {
    const form = $<HTMLFormElement>('chat-hud-form');
    if (form.hidden) return;
    form.hidden = true;
    form.reset();
    $('chat-hud').classList.remove('typing');
    this.input.typing(false);
    form.querySelector('input')!.blur();
  }

  add(line: ChatLine): void {
    for (const list of [$('chat-lobby-log'), $('chat-hud-log')]) {
      const row = document.createElement('li');
      const name = document.createElement('b');
      name.textContent = line.name;
      name.style.setProperty('--c', line.color);
      const text = document.createElement('span');
      text.textContent = line.text;
      row.append(name, ' ', text);
      // Older messages sent on joining do not pop up over the game.
      if (line.old) row.classList.add('old');
      list.append(row);
      while (list.children.length > (list.id === 'chat-hud-log' ? SHOWN_IN_MATCH : KEEP)) list.firstElementChild!.remove();
    }
    const log = $('chat-lobby-log');
    log.scrollTop = log.scrollHeight;
  }

  clear(): void {
    this.close();
    $('chat-lobby-log').replaceChildren();
    $('chat-hud-log').replaceChildren();
  }
}
