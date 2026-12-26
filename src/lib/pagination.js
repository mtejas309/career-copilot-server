const { positiveId } = require('./validation');
const { check } = require('./http');

// Keep existing clients on their full array until they opt into paging.
function pagination({ page, limit }) {
  if (page === undefined && limit === undefined) return {};
  const number = page === undefined ? 1 : positiveId(page);
  const take = limit === undefined ? 25 : positiveId(limit);
  check(number && take && take <= 100 && (number - 1) * take <= 100000,
    400, 'Use a positive page, limit 1-100 and offset up to 100000');
  return { skip: (number - 1) * take, take };
}
module.exports = { pagination };
