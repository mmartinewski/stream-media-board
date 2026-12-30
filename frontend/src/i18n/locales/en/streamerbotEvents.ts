const streamerbotEvents = {
  title: 'Streamer.bot events',
  description: 'Review received webhooks and inspect their payloads.',
  filters: {
    from: 'From',
    to: 'To',
    type: 'Type',
    allTypes: 'All types',
    apply: 'Apply filters',
  },
  results: {
    loading: 'Loading events…',
    showing: 'Showing {{start}}–{{end}} of {{total}}',
    previous: 'Previous',
    next: 'Next',
  },
  table: {
    received: 'Received',
    type: 'Type',
    alert: 'Alert',
    status: 'Status',
    view: 'View',
    viewLabel: 'View event {{id}}',
    emptyValue: '—',
    ok: 'OK',
    error: 'Error',
  },
  empty: {
    title: 'No events found',
    description: 'Adjust the filters or wait for new webhooks.',
  },
  detail: {
    title: 'Event #{{id}}',
    dialogLabel: 'Event details',
    loading: 'Loading event…',
    received: 'Received',
    type: 'Type',
    alert: 'Alert',
    status: 'Status',
    payload: 'Payload JSON',
    generatedAlert: 'Generated alert',
    close: 'Close',
  },
} as const;

export default streamerbotEvents;
