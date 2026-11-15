/**
 * Computes the next sequential integer id for a mock-data collection.
 * @param {Array<Object>} collection - array of objects with a numeric id-like field
 * @param {string} [idField='id'] - the name of the id field (e.g. "eventID")
 * @returns {number}
 */
export function getNextId(collection, idField = 'id') {
  if (collection.length === 0) return 1;
  return Math.max(...collection.map((item) => item[idField])) + 1;
}
