const checklists = {
  title: 'Checklists',
  description: 'Manage the checklists shown on your overlay and choose which one is on air.',
  actions: {
    new: 'New checklist',
    creating: 'Creating…',
    edit: 'Edit',
    show: 'Show on overlay',
    hide: 'Hide overlay',
    more: 'Actions for {{name}}',
    menuLabel: 'Checklist actions',
    delete: 'Delete',
    deleting: 'Deleting…',
    clearSearch: 'Clear search',
  },
  search: {
    placeholder: 'Search checklists',
    label: 'Search checklists',
  },
  count_one: '{{count}} checklist',
  count_other: '{{count}} checklists',
  card: {
    onAir: 'On air',
    editLabel: 'Edit checklist {{name}}',
  },
  loading: 'Loading checklists…',
  empty: {
    title: 'No checklists yet',
    description: 'Create your first checklist to show tasks and notes on your overlay.',
  },
  noResults: {
    title: 'No checklists found',
    description: 'No checklists match "{{query}}". Try a different search.',
  },
  delete: {
    title: 'Delete checklist?',
    description: 'This will permanently delete "{{name}}" and its items. This action cannot be undone.',
    cancel: 'Cancel',
    confirm: 'Delete',
    deleting: 'Deleting…',
  },
  defaultName: 'New checklist',
} as const;

export default checklists;
