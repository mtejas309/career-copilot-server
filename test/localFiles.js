const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const JSZip = require('jszip');

module.exports = async function exercise(base, owner, other, tx, doc) {
  const root = base.replace('/documents', '');
  async function request(user, method, path, status, body) {
    const headers = { Authorization: 'Bearer ' + jwt.sign({ userId: user.id }, process.env.JWT_SECRET) };
    const res = await fetch(root + path, { method, headers, body });
    assert.equal(res.status, status, path);
    if (res.headers.get('content-type').startsWith('application/octet-stream')) {
      assert.match(res.headers.get('cache-control'), /no-store/);
      return Buffer.from(await res.arrayBuffer());
    }
    return res.json();
  }
  const path = '/documents/' + doc.id + '/download';
  assert.equal(doc.original.name, 'study.txt');
  assert.equal('fileMeta' in doc, false);
  await request(other, 'POST', path, 404);
  assert.equal((await request(owner, 'POST', path, 200)).toString(), 'Practice SQL');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Practice SQL</w:t></w:r></w:p></w:body></w:document>');
  const bytes = await zip.generateAsync({ type: 'nodebuffer' });
  const form = new FormData();
  form.append('resume', new Blob([bytes]), 'example.docx');
  const resume = await request(owner, 'POST', '/resume/upload', 201, form);
  const list = await request(owner, 'GET', '/resume/files', 200);
  assert.equal(list[0].original.size, bytes.length);
  assert.equal('fileMeta' in list[0], false);
  assert.deepEqual(await request(other, 'GET', '/resume/files', 200), []);
  const file = '/resume/files/' + resume.id;
  await request(other, 'POST', file + '/download', 404);
  await request(other, 'DELETE', file, 404);
  assert.deepEqual(await request(owner, 'POST', file + '/download', 200), bytes);
  const saved = await tx.resume.findUnique({ where: { id: resume.id } });
  await request(owner, 'DELETE', file, 200);
  await request(owner, 'POST', file + '/download', 404);
  assert.equal(await tx.fileRemoval.count({ where: { fileMeta: { equals: saved.fileMeta } } }), 1);
  console.log('Private upload, download, ownership and deletion passed');
};
