const panels = {
  title: 'Panels',
  description: 'Create and open control panels with macros, clips, GIFs, and text.',
  actions: {
    new: 'New panel',
    creating: 'Creating…',
    open: 'Open',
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
    confirm: 'Delete panel "{{name}}"?',
    keepOne: 'You need to keep at least one panel.',
  },
  defaultName: 'New panel',
} as const;

export default panels;
