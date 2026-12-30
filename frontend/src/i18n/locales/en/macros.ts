const macros = {
  title: 'OBS macros',
  description: 'Trigger AdvSS macros in OBS directly from the board.',
  actions: {
    new: 'New macro',
    connection: 'AdvSS connection',
    hideConnection: 'Hide connection',
    clearSearch: 'Clear search',
  },
  connection: {
    connected_one: '{{count}} connected client',
    connected_other: '{{count}} connected clients',
    disconnected: 'Disconnected',
    checking: 'Checking…',
    error: 'Status: {{message}}',
    hint: 'OBS protocol = No · WebSocket trigger with each macro event.',
  },
  search: {
    placeholder: 'Search macros',
    label: 'Search macros',
  },
  count_one: '{{count}} macro',
  count_other: '{{count}} macros',
  card: {
    triggerLabel: 'Trigger {{name}}',
    editLabel: 'Edit {{name}}',
  },
  loading: 'Loading macros…',
  empty: {
    title: 'No macros yet',
    description: 'Create your first macro to trigger it from the board or a control panel.',
  },
  noResults: {
    title: 'No macros found',
    description: 'No macros match "{{query}}". Try a different search.',
  },
  toast: {
    noClients: 'No AdvSS clients connected. Check {{url}} (OBS protocol = No).',
  },
  modal: {
    createTitle: 'New macro',
    editTitle: 'Edit macro',
    loading: 'Loading…',
    nameLabel: 'Name',
    eventLabel: 'Event',
    eventPlaceholder: 'stream-starting',
    thumbnailLabel: 'Thumbnail',
    cancel: 'Cancel',
    save: 'Save',
    saving: 'Saving…',
    saveHint: 'Save (Ctrl+Enter)',
    delete: 'Delete',
    deleting: 'Deleting…',
    errors: {
      nameRequired: 'Name is required.',
      eventRequired: 'Event is required.',
      waitImage: 'Wait for the image to finish loading before saving.',
    },
  },
  delete: {
    title: 'Delete macro?',
    description: 'This will permanently delete "{{name}}". This action cannot be undone.',
    cancel: 'Cancel',
    confirm: 'Delete',
    deleting: 'Deleting…',
  },
} as const;

export default macros;
