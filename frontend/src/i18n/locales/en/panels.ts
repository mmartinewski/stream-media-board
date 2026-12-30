const panels = {
  title: 'Control panels',
  description: 'Create and open control panels with macros, clips, GIFs, and text.',
  actions: {
    new: 'New panel',
    creating: 'Creating…',
    open: 'Open',
    more: 'Actions for {{name}}',
    menuLabel: 'Panel actions',
    editLayout: 'Edit layout',
    duplicate: 'Duplicate',
    duplicating: 'Duplicating…',
    rename: 'Rename',
    delete: 'Delete',
    deleting: 'Deleting…',
    clearSearch: 'Clear search',
  },
  search: {
    placeholder: 'Search panels',
    label: 'Search panels',
  },
  count_one: '{{count}} panel',
  count_other: '{{count}} panels',
  card: {
    updated: 'Updated {{date}}',
    openLabel: 'Open panel {{name}}',
    deleteLabel: 'Delete panel {{name}}',
  },
  loading: 'Loading panels…',
  empty: {
    title: 'No panels yet',
    description: 'Create your first panel to arrange macros, clips, GIFs, and text.',
  },
  noResults: {
    title: 'No panels found',
    description: 'No panels match "{{query}}". Try a different search.',
  },
  delete: {
    title: 'Delete panel?',
    description: 'This will permanently delete "{{name}}" and its layout. This action cannot be undone.',
    cancel: 'Cancel',
    confirm: 'Delete',
    deleting: 'Deleting…',
    keepOne: 'You need to keep at least one panel.',
  },
  duplicate: {
    name: '{{name}} (copy)',
    numberedName: '{{name}} (copy {{index}})',
  },
  rename: {
    title: 'Rename panel',
    description: 'Change the name shown on this page and in the panel header.',
    label: 'Panel name',
    cancel: 'Cancel',
    save: 'Save',
    saving: 'Saving…',
  },
  toast: {
    renamed: 'Panel renamed to "{{name}}".',
  },
  defaultName: 'New panel',
} as const;

export default panels;
