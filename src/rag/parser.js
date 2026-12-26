const { parentPort, workerData } = require('node:worker_threads');
const buffer = Buffer.from(workerData.buffer);

async function extract() {
  if (workerData.kind === 'pdf' && buffer.subarray(0, 5).toString() === '%PDF-') {
    return (await require('pdf-parse')(Uint8Array.from(buffer))).text;
  }
  if (workerData.kind === 'docx' && buffer.readUInt32LE(0) === 0x04034b50) {
    const zip = await require('jszip').loadAsync(buffer);
    const entries = Object.values(zip.files);
    const bytes = entries.reduce((total, file) => total + (file.dir ? 0 : file._data.uncompressedSize), 0);
    if (!zip.file('word/document.xml') || !zip.file('[Content_Types].xml') ||
        entries.length > 1000 || !Number.isSafeInteger(bytes) || bytes > 20000000) return null;
    return (await require('mammoth').extractRawText({ buffer })).value;
  }
  return null;
}
extract().then(text => parentPort.postMessage(text), () => parentPort.postMessage(null));
