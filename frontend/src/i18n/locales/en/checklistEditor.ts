const checklistEditor = {
  tabs: {
    itemBehavior: 'Item behavior',
  },
  panel: {
    maxDisplayLabel: 'Max display time (seconds, 0 = until manual hide)',
    maxDisplayHint:
      'Applies when the checklist is shown manually or is already visible. Item toggle previews use their own timeout in Item behavior.',
  },
  itemBehavior: {
    sectionTitle: 'Item behavior',
    sectionDescription:
      'Controls what happens on the overlay when items are checked or unchecked.',
    toggleLabel: 'Show on overlay when a visible item is checked or unchecked',
    toggleHint: 'Only items in visible columns and groups trigger the overlay.',
    timeoutLabel: 'Hide item preview after',
    timeoutUnit: 'seconds',
    timeoutHint:
      'Applies when the overlay opens because of an item toggle. If the checklist is already visible, its own auto-hide setting still applies.',
    previewNote:
      'Preview on this page is local and does not depend on OBS or on these timeouts.',
  },
} as const;

export default checklistEditor;
