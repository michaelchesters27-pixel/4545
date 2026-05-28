const DEFAULT_TZ = process.env.BOT_TIMEZONE || 'Europe/London';

function londonParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: DEFAULT_TZ,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false, weekday: 'short'
  }).formatToParts(date).reduce((acc, p) => { acc[p.type] = p.value; return acc; }, {});
  return parts;
}

function londonStamp(date = new Date()) {
  const p = londonParts(date);
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}:${p.second}`;
}

function londonDateKey(date = new Date()) {
  const p = londonParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

function londonMinutes(date = new Date()) {
  const p = londonParts(date);
  return Number(p.hour) * 60 + Number(p.minute);
}

function inWindow(nowMinutes, win) {
  const [sh, sm] = String(win.start).split(':').map(Number);
  const [eh, em] = String(win.end).split(':').map(Number);
  const start = sh * 60 + sm;
  const end = eh * 60 + em;
  return nowMinutes >= start && nowMinutes <= end;
}

function isWeekday(date = new Date()) {
  const p = londonParts(date);
  return !['Sat', 'Sun'].includes(p.weekday);
}

function isInActiveWindow(settings, date = new Date()) {
  if (!isWeekday(date) && settings.weekend_mode !== 'full_scan') return false;
  const mins = londonMinutes(date);
  const windows = settings.active_windows || [];
  return windows.some(w => w.enabled !== false && inWindow(mins, w));
}

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60000);
}

module.exports = { londonParts, londonStamp, londonDateKey, londonMinutes, isInActiveWindow, addMinutes, DEFAULT_TZ };
