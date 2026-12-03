/**
 * Id sequences for the in-memory collections (data/*.js).
 *
 * An id is never handed out twice, even after the row that had it is deleted: reservations,
 * payments, ratings, interests and deletion requests reference events by id, so a reused event id
 * would silently attach those old records to an unrelated new event. The counter only goes up,
 * like nextUserId in data/authStore.js.
 *
 * Each call to next() also skips past any id already present in the collection, so rows added
 * directly (seed data, tests) can never collide with a generated id.
 */

/**
 * Highest id currently in a collection (0 when it is empty).
 * @param {Array<Object>} collection
 * @param {string} idField
 * @returns {number}
 */
function maxId(collection, idField) {
  let max = 0;
  for (const item of collection) {
    if (Number.isSafeInteger(item[idField]) && item[idField] > max) max = item[idField];
  }
  return max;
}

/**
 * Creates the id generator of one collection.
 * @example const nextEventId = createIdSequence(events, 'eventID'); nextEventId(); // 111
 * @param {Array<Object>} collection - the live array (rows may be added or removed later)
 * @param {string} [idField='id'] - the name of the id field (e.g. "eventID")
 * @returns {() => number} returns a new id on every call, strictly greater than every earlier one
 */
export function createIdSequence(collection, idField = 'id') {
  let last = maxId(collection, idField);
  return function next() {
    last = Math.max(last, maxId(collection, idField)) + 1;
    return last;
  };
}
