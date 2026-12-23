import assert from 'node:assert/strict';
import test from 'node:test';
import { call } from '../src/client.ts';
import { startServer } from '../src/daemon/server.ts';
import { isolate, post, publish } from './helpers.ts';

test(
  'views group by sanitized origin, keep separate counts and load resolved rows on demand',
  { timeout: 15000 },
  async (t) => {
    isolate(t);
    const { info, stop } = await startServer();
    t.after(stop);
    const html = async (path: string) => (await fetch(info.localUrl + path)).text();
    const a = await publish(info, 'A', { title: 'One action', gitRemote: 'git@example.com:team/demo.git' });
    const b = await publish(info, 'B', {
      title: 'Two brief',
      cwd: '/another/checkout',
      kind: 'brief',
      gitRemote: 'https://name:secret@example.com/team/demo.git?token=removed',
    });
    const other = await publish(info, 'C', { cwd: '/elsewhere/demo', title: 'Different directory' });
    for (let i = 0; i < 23; i++) {
      const { uid } = await publish(info, 'history', { cardId: 'id' + i, title: 'History only ' + i, kind: 'brief' });
      assert.ok((await post(info, uid, {}, 'read')).ok);
    }
    const inbox = await html('/');
    assert.doesNotMatch(inbox, /History only|secret|token=removed|-webkit-line-clamp/);
    const project = await html('/?project=git%3Aexample.com%2Fteam%2Fdemo');
    for (const uid of [a.uid, b.uid]) assert.ok(project.includes(uid));
    assert.ok(!project.includes(other.uid));
    assert.match(project, /1 pending decisions/);
    assert.match(project, /1 unread briefs/);
  const foldedCounts = /id="projects" open><summary>(.+?)<\/summary>/.exec(project)![1];
  assert.match(foldedCounts, /1 pending decisions/);
  assert.doesNotMatch(foldedCounts, /2 pending decisions/);
    assert.equal((await html('/?view=history')).match(/History only/g)?.length, 20);
    assert.equal((await html('/?view=history&page=2')).match(/History only/g)?.length, 3);
    assert.equal((await html('/?view=history&q=History+only+17')).match(/History only 17<\/a>/g)?.length, 1);
    assert.doesNotMatch(await html('/?view=archive'), /History only/);
    assert.doesNotMatch(await html('/?q=%22%3E%3Cscript%3Ebad%3C%2Fscript%3E'), /<script>bad/);
  },
);

test(
  'a silent session and a revisited decision expose live and published context separately',
  { timeout: 15000 },
  async (t) => {
    isolate(t);
    const { info, stop } = await startServer();
    t.after(stop);
    const html = async (path: string) => (await fetch(info.localUrl + path)).text();
    const update = (params: object) => call(info, '/api/sessions/A/task', { cwd: '/demo', ...params });
    await update({
      action: 'set',
      goal: 'Inspect models',
      activity: 'Original activity',
      constraints: ['Keep <red>'],
      plan: [{ id: 'check', title: 'Review models', status: 'working' }],
    });
    assert.match(await html('/?view=active'), /Inspect models/);
    const { uid } = await publish(info, 'A', { title: 'First edition', html: '<p>Original body</p>' });
    const path = '/cards/' + uid;
    const first = await html(path);
    assert.doesNotMatch(first, /50% - 50vw/);
    const revision = /revision = "([^"]+)"/.exec(first)![1];
    const res = await post(info, uid, { committedState: { choice: 'repair' }, note: 'Keep <details> & revise' });
    assert.ok(res.ok);
    const { commitId } = await res.json();
    await call(info, '/api/commits/' + commitId + '/ack', {});
    await update({ action: 'update', activity: 'Now repairing' });
    const panel = await html(path + '?panel=roadmap');
    assert.match(panel, /Now repairing/);
    assert.doesNotMatch(panel, /iframe|Original body|Original activity/);
    await publish(info, 'A', { title: 'Second edition' });
    const past = await html(path + '?revision=' + revision);
    for (const text of [
      'First edition',
      'Original body',
      'Original activity',
      'Now repairing',
      'Keep &lt;red&gt;',
      'Keep &lt;details&gt; &amp; revise',
      'repair',
    ]) {
      assert.ok(past.includes(text), text);
    }
    assert.doesNotMatch(past, /data-action="commit"|data-archive=/);
    assert.ok((await html(path)).includes('?revision=' + revision));
    await update({ action: 'complete' });
    assert.match(await html('/?view=archive'), /Inspect models/);
    assert.match(await html('/'), /Second edition/);
  },
);

test('returning to a project follows the grouped session even if origin was missing at publication', async (t) => {
  isolate(t);
  const { info, stop } = await startServer();
  t.after(stop);
  const html = async (path: string) => (await fetch(info.localUrl + path)).text();
  await call(info, '/api/sessions/A/task', {
    action: 'set',
    cwd: '/demo',
    goal: 'Verify release',
    plan: [{ id: 'review', title: 'Review', status: 'working' }],
  });
  const early = await publish(info, 'A', { cardId: 'first', title: 'Before origin' });
  const current = await publish(info, 'A', {
    cardId: 'second',
    title: 'After origin',
    gitRemote: 'git@example.org:studio/repo.git',
  });
  await publish(info, 'B', { cwd: '/other', title: 'Another project' });
  for (const { uid } of [early, current]) {
    const card = await html('/cards/' + uid);
    const projectLink = /class="return" href="([^"]+)"/.exec(card)![1].replaceAll('&amp;', '&');
    const inbox = await html(projectLink);
    assert.ok(inbox.includes('Before origin') && inbox.includes('After origin'));
    assert.ok(!inbox.includes('Another project'));
  }
});
