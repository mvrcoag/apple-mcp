function run([operation, json]) {
  const args = JSON.parse(json);
  const calendarApp = Application('com.apple.iCal');
  if (!calendarApp.running()) {
    const scripting = Application.currentApplication();
    scripting.includeStandardAdditions = true;
    scripting.doShellScript('/usr/bin/open -g /System/Applications/Calendar.app');
  }
  const allCalendars = calendarApp.calendars();
  const calendars = args.calendarName ? allCalendars.filter(calendar => calendar.name() === args.calendarName) : allCalendars;
  if (args.calendarName && calendars.length !== 1) throw Error('Calendar name did not resolve to one calendar.');

  function lookup(calendar) {
    const events = calendar.events.whose({ uid: args.eventId })();
    if (events.length !== 1) throw Error('Event ID did not resolve to one event.');
    return events[0];
  }
  function describe(event, calendarName) {
    return {
      id: event.uid(), calendarName, title: event.summary(),
      start: event.startDate().toISOString(), end: event.endDate().toISOString(),
      allDay: event.alldayEvent(), location: event.location() || '',
      notes: event.description() || '', recurrence: event.recurrence() || null,
    };
  }
  function changes() {
    const properties = {};
    if ('title' in args) properties.summary = args.title;
    if ('start' in args) properties.startDate = new Date(args.start);
    if ('end' in args) properties.endDate = new Date(args.end);
    if ('allDay' in args) properties.alldayEvent = args.allDay;
    if ('location' in args) properties.location = args.location;
    if ('notes' in args) properties.description = args.notes;
    return properties;
  }

  if (operation === 'calendars') {
    const names = calendars.map(calendar => calendar.name());
    return JSON.stringify(calendars.map((calendar, index) => ({
      name: names[index], writable: calendar.writable(), unique: names.indexOf(names[index]) === names.lastIndexOf(names[index]),
    })));
  }
  if (operation === 'list') {
    const start = new Date(args.start);
    const end = new Date(args.end);
    const query = args.query?.toLowerCase();
    const candidates = calendars.flatMap(calendar => {
      const calendarName = calendar.name();
      return calendar.events.whose({
        _and: [{ startDate: { _lessThan: end } }, { endDate: { _greaterThan: start } }],
      })().map(event => ({ event, calendarName, start: event.startDate() }));
    });
    candidates.sort((a, b) => a.start - b.start);
    const matches = [];
    for (const { event, calendarName } of candidates) {
      if (query && ![event.summary(), event.location(), event.description()]
        .some(value => String(value || '').toLowerCase().includes(query))) continue;
      matches.push(describe(event, calendarName));
      if (matches.length === args.limit) break;
    }
    return JSON.stringify(matches);
  }

  const calendar = calendars[0];
  if (operation === 'read') return JSON.stringify(describe(lookup(calendar), args.calendarName));
  if (!calendar.writable()) throw Error('Calendar is read-only.');
  if (operation === 'create') {
    const event = calendarApp.Event(changes());
    calendar.events.push(event);
    return JSON.stringify(describe(event, args.calendarName));
  }

  const event = lookup(calendar);
  if (operation === 'update') {
    const properties = changes();
    if ((properties.startDate || event.startDate()) >= (properties.endDate || event.endDate())) {
      throw Error('Start must be earlier than end.');
    }
    event.properties = properties;
    return JSON.stringify(describe(event, args.calendarName));
  }
  if (operation === 'delete') {
    calendarApp.delete(event);
    return JSON.stringify({ id: args.eventId, deleted: true });
  }
  throw Error('Unknown calendar operation.');
}
