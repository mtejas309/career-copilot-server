const assert = require('node:assert/strict');

module.exports = async function checkHistory(base, tx, owner, other) {
  const url = new URL('/api/chat/history', base);
  async function page(query, account = owner) {
    const response = await fetch(url + '?' + query, { headers: { Authorization: 'Bearer ' + account.token } });
    assert.equal(response.status, 200);
    return response.json();
  }
  const timestamp = new Date('2030-01-01T00:00:00Z');
  const insert = (account, content) => tx.chatMessage.create({
    data: { userId: account.id, role: 'user', content, createdAt: timestamp },
  });
  const a = await insert(owner, 'A');
  const foreign = await insert(other, 'Private');
  const b = await insert(owner, 'B');
  const c = await insert(owner, 'C');
  const newest = await page('recent=2');
  assert.deepEqual(newest.map(x => x.id), [b.id, c.id]);
  await insert(owner, 'D');
  const before = 'recent=1&before=' + b.id;
  const earlier = await page(before);
  assert.equal(earlier[0].id, a.id);
  assert.equal(earlier[0].createdAt, newest[0].createdAt);
  assert.deepEqual(await page(before, other), []);
  assert.deepEqual(await page('recent=3&before=' + foreign.id), []);
  await tx.chatMessage.delete({ where: { id: b.id } });
  assert.deepEqual(await page(before), []);
  await tx.chatMessage.deleteMany({ where: { createdAt: timestamp, userId: { in: [owner.id, other.id] } } });
  console.log('History cursors, equal timestamps, concurrent writes and account isolation passed');
};
