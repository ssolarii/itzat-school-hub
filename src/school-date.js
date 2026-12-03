const zone = 'America/Belize';
const dateParts = new Intl.DateTimeFormat('en-GB', {timeZone: zone, year: 'numeric', month: 'long', day: '2-digit'});
const clock = new Intl.DateTimeFormat('en-US', {timeZone: zone, hour: 'numeric', minute: '2-digit'});

function asDate(value) {
  return new Date(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T12:00:00Z' : value);
}

export function schoolDate(value) {
  const date = asDate(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = Object.fromEntries(dateParts.formatToParts(date).map(({type, value}) => [type, value]));
  return parts.day + ' ' + parts.month + ', ' + parts.year;
}

export function schoolDateTime(value) {
  const date = asDate(value);
  return Number.isFinite(date.getTime()) ? schoolDate(date) + ' · ' + clock.format(date) : '';
}
