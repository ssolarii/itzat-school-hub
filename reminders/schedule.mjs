import {dateKey, getLessons, resolveDate} from '../src/schedule.js';
import {groupDisplayLessons} from '../src/display-lessons.js';
import {defaultReminders} from '../src/reminder-preferences.js';

export function dueClassReminders(document, group, now, preferences = defaultReminders) {
  if (!preferences.classStart && !preferences.classEnd) return [];
  if (!Object.hasOwn(document.groups, group) || document.archivedGroups?.includes(group)) return [];
  const timeZone = document.settings.timezone || 'America/Belize';
  const date = dateKey(now, timeZone);
  const clock = new Intl.DateTimeFormat('en-GB', {timeZone, timeStyle: 'medium', hourCycle: 'h23'}).format(now);
  const [hour, minute, second] = clock.split(':').map(Number);
  const secondsNow = hour * 3600 + minute * 60 + second;
  const slots = resolveDate(date, document).profile?.slots;
  const seconds = time => {
    const [hour, minute] = time.split(':').map(Number);
    return hour * 3600 + minute * 60;
  };

  return groupDisplayLessons(getLessons(date, group, document), slots).flatMap(lesson => {
    if (lesson.subject === 'A') return [];
    const id = `${date}-${lesson.session}`;
    const subject = document.subjects[lesson.subject]?.name || lesson.subject;
    const starts = seconds(lesson.start), ends = seconds(lesson.end);
    const upcoming = [
      {enabled: preferences.classStart, kind: 'next-class', id, time: starts, minutes: preferences.startMinutes,
        body: `${subject} starts at ${lesson.start}${lesson.room ? ` · Room ${lesson.room}` : ''}.`},
      {enabled: preferences.classEnd && secondsNow >= starts, kind: 'class-end', id: id + '-end',
        time: ends, minutes: preferences.endMinutes, body: `${subject} ends at ${lesson.end}.`}
    ];
    return upcoming.flatMap(({enabled, kind, id, time, minutes, body}) => {
      const ttl = time - secondsNow;
      const minimumTtl = Math.max(0, minutes * 60 - 60);
      return enabled && ttl <= minutes * 60 && ttl > minimumTtl
        ? [{id, kind, body, ttl, minimumTtl}] : [];
    });
  });
}
