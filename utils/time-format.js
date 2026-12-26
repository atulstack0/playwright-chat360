'use strict';
/**
 * Port of `TimeFormatCoveterToMoengage`.
 * "2025-09-12 11:16:25"  ->  "12 Sep 2025, 11:16 AM"   (pattern d MMM yyyy, h:mm a)
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function convertTimeFormat(inputDateTime) {
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(String(inputDateTime).trim());
  if (!match) throw new Error(`Expected "yyyy-MM-dd HH:mm:ss" but received "${inputDateTime}"`);
  const [, year, month, day, hour24, minute, second] = match.map(Number);
  const check = new Date(year, month - 1, day, hour24, minute, second);
  if (
    month < 1 || month > 12 ||
    day < 1 || day > 31 ||
    hour24 > 23 || minute > 59 || second > 59 ||
    check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day
  ) {
    throw new Error(`Invalid date/time "${inputDateTime}"`);
  }
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const meridiem = hour24 >= 12 ? 'PM' : 'AM';
  return `${day} ${MONTHS[month - 1]} ${year}, ${hour12}:${String(minute).padStart(2, '0')} ${meridiem}`;
}

module.exports = { convertTimeFormat };
