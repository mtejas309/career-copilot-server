require('dotenv').config({ quiet: true });
const ai = require('../src/lib/modelRouter');

ai.checkAvailability().then(results => {
  console.log(JSON.stringify({ configured: ai.status(), models: results }, null, 2));
  if (results.some(result => !result.reachable)) process.exitCode = 1;
});
