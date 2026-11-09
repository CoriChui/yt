import assert from 'node:assert/strict';
import { test } from 'node:test';

import { floatingVisible, heavyOutsiders, parseLayout } from '../lib/session.mjs';

const LAYOUT = (hide, floatingPanes) => `layout {
    cwd "/repo"
    tab name="main" focus=true hide_floating_panes=${hide} {
        pane split_direction="vertical" {
            pane command="asciinema" name="agent" cwd="." focus=true size="50%" {
                args "rec" "--quiet"
            }
            pane command="zsh" name="notes" cwd="notes" size="50%" {
            }
        }
        pane command="node" name="status" size=1 borderless=true {
        }
        floating_panes {
${floatingPanes.map((n) => `            pane name="${n}" cwd="." {\n            }`).join('\n')}
        }
    }
}`;

test('layout: agent pane commands and floating panes', () => {
  const l = parseLayout(LAYOUT(false, ['shell', 'publish']));
  assert.deepEqual(l.panes, { agent: 'asciinema', notes: 'zsh', status: 'node' });
  assert.equal(l.floating, 2);
  assert.equal(floatingVisible(l), true);
  assert.equal(floatingVisible(parseLayout(LAYOUT(true, ['shell']))), false);
  assert.equal(floatingVisible(parseLayout(LAYOUT(false, []))), false);
});

test('heavy processes outside the session are flagged, the session and OBS are not', () => {
  const ps = `
    1     0   1.0 launchd
    100   1  50.0 zellij
    101 100 400.0 agent-node
    200   1 300.0 /Applications/OBS.app/Contents/MacOS/OBS
    300   1 760.0 ffmpeg
    301   1  90.0 python
  `;
  assert.deepEqual(heavyOutsiders(ps, { keepRoots: [100] }).map((p) => p.comm), ['ffmpeg']);
});

test('layout: which named panes are floating', async () => {
  const { parseLayout: p } = await import('../lib/session.mjs');
  const kdl = `layout {
    tab name="main" focus=true hide_floating_panes=false {
        pane split_direction="vertical" {
            pane command="asciinema" name="agent" cwd="." size="50%" {
            }
        }
        pane command="node" name="status" size=1 borderless=true {
        }
        floating_panes {
            pane command="asciinema" name="notes" cwd="notes" {
            }
        }
    }
}`;
  const l = p(kdl);
  assert.deepEqual(l.floatingNames, ['notes']);
  assert.equal(l.panes.notes, 'asciinema');
});

test('pane ids by title from list-panes', async () => {
  const { paneIds } = await import('../lib/session.mjs');
  const text = 'PANE_ID  TYPE  TITLE\nplugin_0  plugin  (.) - file:/x.wasm\nterminal_0  terminal  agent\nterminal_2  terminal  notes\nterminal_4  terminal  …/youtube/sample/agent\n';
  assert.deepEqual(paneIds(text), { '(.) - file:/x.wasm': 'plugin_0', agent: 'terminal_0', notes: 'terminal_2', '…/youtube/sample/agent': 'terminal_4' });
});

test('floating panes on screen beyond what preflight was told to allow', async () => {
  const { extraFloating, preflightOptions } = await import('../lib/session.mjs');
  const shown = (names) => parseLayout(LAYOUT(false, names));
  // no options: any floating pane on screen counts
  assert.equal(extraFloating(shown(['shell'])), 1);
  assert.equal(extraFloating(parseLayout(LAYOUT(true, ['shell']))), 0);
  // --allow-floating 1: the one pane a tool runs from
  assert.equal(extraFloating(shown(['shell']), { allow: 1 }), 0);
  assert.equal(extraFloating(shown(['shell', 'lazygit']), { allow: 1 }), 1);
  // --ignore-floating tool-: a tool's own panes never count
  assert.equal(extraFloating(shown(['tool-a', 'tool-b']), { ignorePrefix: 'tool-' }), 0);
  assert.equal(extraFloating(shown(['tool-a', 'shell']), { ignorePrefix: 'tool-' }), 1);
  // an unnamed floating pane (the owner's Ctrl b w shell) is never ignored by name
  const unnamed = LAYOUT(false, []).replace('floating_panes {\n', 'floating_panes {\n            pane cwd="." {\n            }\n');
  assert.equal(parseLayout(unnamed).floating, 1);
  assert.equal(extraFloating(parseLayout(unnamed), { ignorePrefix: 'tool-' }), 1);
  assert.equal(extraFloating(parseLayout(unnamed), { allow: 1 }), 0);

  assert.deepEqual(preflightOptions([]), { allow: 0, ignorePrefix: null });
  assert.deepEqual(preflightOptions(['--allow-floating', '1', '--ignore-floating', 'tool-']), { allow: 1, ignorePrefix: 'tool-' });
  assert.throws(() => preflightOptions(['--allow-floating', 'x']), /--allow-floating takes a number/);
  assert.throws(() => preflightOptions(['--ignore-floating']), /--ignore-floating takes a name prefix/);
  assert.throws(() => preflightOptions(['--bogus']), /unknown option/);
});

test('layout: floating panes are found whatever the indent', () => {
  const dump = (indent) => ['layout {', `${indent}tab name="main" hide_floating_panes=false {`, `${indent}${indent}pane command="asciinema" name="agent" cwd="." {`, `${indent}${indent}}`, `${indent}${indent}floating_panes {`, `${indent}${indent}${indent}pane name="shell" cwd="." {`, `${indent}${indent}${indent}}`, `${indent}${indent}}`, `${indent}}`, '}'].join('\n');
  for (const indent of ['  ', '    ', '\t']) {
    const l = parseLayout(dump(indent));
    assert.equal(l.floating, 1, JSON.stringify(indent));
    assert.deepEqual(l.floatingNames, ['shell']);
    assert.deepEqual(l.panes, { agent: 'asciinema' });
  }
});
