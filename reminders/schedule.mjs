import {dateKey, getLessons, resolveDate} from '../src/schedule.js';
import {groupDisplayLessons} from '../src/display-lessons.js';

export function dueClassReminders(document, group, now) {
  if (!Object.hasOwn(document.groups, group) || document.archivedGroups?.includes(group)) return [];
  const timeZone = document.settings.timezone || 'America/Belize';
  const date = dateKey(now, timeZone);
  const clock = new Intl.DateTimeFormat('en-GB', {timeZone, timeStyle: 'medium', hourCycle: 'h23'}).format(now);
  const [hour, minute, second] = clock.split(':').map(Number);
  const secondsNow = hour * 3600 + minute * 60 + second;
  const slots = resolveDate(date, document).profile?.slots;

  return groupDisplayLessons(getLessons(date, group, document), slots).flatMap(lesson => {
    if (lesson.subject === 'A') return [];
    const [startHour, startMinute] = lesson.start.split(':').map(Number);
    const secondsUntilStart = startHour * 3600 + startMinute * 60 - secondsNow;
    if (secondsUntilStart > 300 || secondsUntilStart <= 240) return [];
    return [{
      id: `${date}-${lesson.session}`,
      ttl: secondsUntilStart,
      body: `${document.subjects[lesson.subject]?.name || lesson.subject} starts at ${lesson.start}${lesson.room ? ` · Room ${lesson.room}` : ''}.`
    }];
  });
}
