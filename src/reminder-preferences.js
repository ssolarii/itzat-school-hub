export const leadTimes = [1, 2, 5, 10, 15, 20, 30];
export const defaultReminders = {
  classStart: true, startMinutes: 5, classEnd: false, endMinutes: 5,
  announcements: false, updates: false
};

export function reminderPreferences(value) {
  if (value == null) return {...defaultReminders};
  if (typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid notification settings');
  const settings = {...defaultReminders, ...value};
  const {classStart, startMinutes, classEnd, endMinutes, announcements, updates} = settings;
  if (![classStart, classEnd, announcements, updates].every(enabled => typeof enabled === 'boolean')
    || !leadTimes.includes(startMinutes) || !leadTimes.includes(endMinutes)) throw Error('Invalid notification settings');
  return {classStart, startMinutes, classEnd, endMinutes, announcements, updates};
}
